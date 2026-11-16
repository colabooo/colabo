use std::{
    fs::{self, File, OpenOptions},
    io::{self, Write},
    path::{Path, PathBuf},
    sync::Mutex,
};
use tauri::ipc::{InvokeBody, Request, Response};

pub struct RecoveryStore {
    root: PathBuf,
    operations: Mutex<()>,
    _process_lock: File,
}

impl RecoveryStore {
    pub fn open(app_data: PathBuf) -> io::Result<Self> {
        let root = app_data.join("recovery");
        let mut directory = fs::DirBuilder::new();
        directory.recursive(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::DirBuilderExt;
            directory.mode(0o700);
        }
        directory.create(&root)?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            fs::set_permissions(&root, fs::Permissions::from_mode(0o700))?;
        }
        let process_lock = Self::private_options()
            .create(true)
            .truncate(false)
            .open(root.join("store.lock"))?;
        process_lock.try_lock().map_err(|e| match e {
            fs::TryLockError::WouldBlock => io::Error::new(
                io::ErrorKind::WouldBlock,
                "recovery is already in use by another Colabo instance",
            ),
            fs::TryLockError::Error(e) => {
                io::Error::other(format!("recovery is already in use or unavailable: {e}"))
            }
        })?;
        Ok(Self {
            root,
            operations: Mutex::new(()),
            _process_lock: process_lock,
        })
    }

    fn private_options() -> OpenOptions {
        let mut options = OpenOptions::new();
        options.read(true).write(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.mode(0o600);
        }
        options
    }

    fn read(&self) -> io::Result<Option<Vec<u8>>> {
        let _operation = self
            .operations
            .lock()
            .map_err(|_| io::Error::other("recovery operation lock poisoned"))?;
        match fs::read(self.root.join("draft.zip")) {
            Ok(bytes) => Ok(Some(bytes)),
            Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(None),
            Err(e) => Err(e),
        }
    }

    fn write(&self, data: &[u8]) -> io::Result<()> {
        let _operation = self
            .operations
            .lock()
            .map_err(|_| io::Error::other("recovery operation lock poisoned"))?;
        let temporary = self
            .root
            .join(format!("draft-{}.tmp", uuid::Uuid::new_v4()));
        let mut file = Self::private_options().create_new(true).open(&temporary)?;
        let result = (|| {
            file.write_all(data)?;
            file.sync_all()?;
            drop(file);
            self.replace(&temporary)
        })();
        if result.is_err() {
            let _ = fs::remove_file(&temporary);
        }
        result
    }

    fn replace(&self, temporary: &Path) -> io::Result<()> {
        // Durable like a save: a crash right after must not lose the draft the user was told is kept.
        crate::files::replace_file(temporary, &self.root.join("draft.zip"))
    }

    fn clear(&self) -> io::Result<()> {
        let _operation = self
            .operations
            .lock()
            .map_err(|_| io::Error::other("recovery operation lock poisoned"))?;
        match fs::remove_file(self.root.join("draft.zip")) {
            Ok(()) => Ok(()),
            Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(()),
            Err(e) => Err(e),
        }
    }
}

/// Kinds of set-aside drafts; each keeps its newest few copies.
const SET_ASIDE_KINDS: [&str; 2] = ["discarded", "draft-unreadable"];
const SET_ASIDE_KEEP: usize = 3;

impl RecoveryStore {
    /// Renames the draft to `<kind>-<unix ms>.zip` instead of deleting it, so a discard the user regrets
    /// (or a draft this version cannot read) can still be recovered by hand. Returns the new file name,
    /// or None when there is no draft. Only the newest SET_ASIDE_KEEP copies of a kind are kept.
    fn set_aside(&self, kind: &str) -> io::Result<Option<String>> {
        if !SET_ASIDE_KINDS.contains(&kind) {
            return Err(io::Error::new(
                io::ErrorKind::InvalidInput,
                format!("unknown recovery kind: {kind}"),
            ));
        }
        let _operation = self
            .operations
            .lock()
            .map_err(|_| io::Error::other("recovery operation lock poisoned"))?;
        let mut stamp = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map_or(0, |d| d.as_millis());
        let mut name = format!("{kind}-{stamp}.zip");
        while self.root.join(&name).exists() {
            stamp += 1;
            name = format!("{kind}-{stamp}.zip");
        }
        match fs::rename(self.root.join("draft.zip"), self.root.join(&name)) {
            Ok(()) => {}
            Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(None),
            Err(e) => return Err(e),
        }
        // Pruning is best effort: a copy that cannot be removed now goes on a later set-aside.
        let mut copies: Vec<(u128, PathBuf)> = fs::read_dir(&self.root)?
            .filter_map(|entry| {
                let path = entry.ok()?.path();
                let stamp = path
                    .file_name()?
                    .to_str()?
                    .strip_prefix(kind)?
                    .strip_prefix('-')?
                    .strip_suffix(".zip")?
                    .parse()
                    .ok()?;
                Some((stamp, path))
            })
            .collect();
        copies.sort_by_key(|(stamp, _)| std::cmp::Reverse(*stamp));
        for (_, old) in copies.iter().skip(SET_ASIDE_KEEP) {
            let _ = fs::remove_file(old);
        }
        Ok(Some(name))
    }
}

#[tauri::command]
pub fn recovery_read(store: tauri::State<'_, RecoveryStore>) -> Result<Response, String> {
    store
        .read()
        .map(|bytes| match bytes {
            Some(bytes) => Response::new(bytes),
            None => Response::new("null".to_owned()),
        })
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn recovery_write(request: Request<'_>, store: tauri::State<'_, RecoveryStore>) -> Result<(), String> {
    let InvokeBody::Raw(data) = request.body() else {
        return Err("expected raw recovery bytes".into());
    };
    store.write(data).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn recovery_clear(store: tauri::State<'_, RecoveryStore>) -> Result<(), String> {
    store.clear().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn recovery_set_aside(
    kind: String,
    store: tauri::State<'_, RecoveryStore>,
) -> Result<Option<String>, String> {
    store.set_aside(&kind).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    struct TempRoot(std::path::PathBuf);
    impl TempRoot {
        fn new() -> Self {
            Self(std::env::temp_dir().join(format!("colabo-recovery-{}", uuid::Uuid::new_v4())))
        }
    }
    impl Drop for TempRoot {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn missing_read_exact_replacement_and_repeated_clear() {
        let root = TempRoot::new();
        let store = RecoveryStore::open(root.0.clone()).unwrap();
        assert_eq!(store.read().unwrap(), None);
        store.clear().unwrap();
        let first = [0, 255, 1, 2, 3];
        store.write(&first).unwrap();
        assert_eq!(store.read().unwrap(), Some(first.to_vec()));
        store.write(b"replacement").unwrap();
        assert_eq!(store.read().unwrap(), Some(b"replacement".to_vec()));
        store.clear().unwrap();
        store.clear().unwrap();
        assert_eq!(store.read().unwrap(), None);
        let names: Vec<_> = std::fs::read_dir(&store.root)
            .unwrap()
            .map(|e| e.unwrap().file_name())
            .collect();
        assert_eq!(names, vec![std::ffi::OsString::from("store.lock")]);
    }

    #[test]
    fn failed_replacement_preserves_previous_archive() {
        let root = TempRoot::new();
        let store = RecoveryStore::open(root.0.clone()).unwrap();
        store.write(b"previous valid archive").unwrap();
        // A missing source fails on every platform without deleting the current archive.
        let candidate = store.root.join("missing-candidate");
        assert_eq!(store.replace(&candidate).unwrap_err().kind(), io::ErrorKind::NotFound);
        assert_eq!(
            store.read().unwrap(),
            Some(b"previous valid archive".to_vec())
        );
        store.write(b"next valid archive").unwrap();
        assert_eq!(store.read().unwrap(), Some(b"next valid archive".to_vec()));
    }

    #[test]
    fn failed_write_cleans_its_temporary_archive() {
        let root = TempRoot::new();
        let store = RecoveryStore::open(root.0.clone()).unwrap();
        let destination = store.root.join("draft.zip");
        std::fs::create_dir(&destination).unwrap();
        assert!(store.write(b"cannot replace a directory").is_err());
        assert!(destination.is_dir());
        assert!(std::fs::read_dir(&store.root).unwrap().all(|entry| {
            !entry
                .unwrap()
                .file_name()
                .to_string_lossy()
                .ends_with(".tmp")
        }));
    }

    #[test]
    fn second_store_is_locked_out_until_owner_drops() {
        let root = TempRoot::new();
        let store = RecoveryStore::open(root.0.clone()).unwrap();
        store.write(b"owned draft").unwrap();
        assert!(RecoveryStore::open(root.0.clone()).is_err());
        let child = std::process::Command::new(std::env::current_exe().unwrap())
            .args(["--exact", "recovery::tests::lock_child", "--nocapture"])
            .env("COLABO_RECOVERY_LOCK_TEST_ROOT", &root.0)
            .output()
            .unwrap();
        assert!(
            child.status.success(),
            "{}",
            String::from_utf8_lossy(&child.stdout)
        );
        assert_eq!(store.read().unwrap(), Some(b"owned draft".to_vec()));
        drop(store);
        let reopened = RecoveryStore::open(root.0.clone()).unwrap();
        assert_eq!(reopened.read().unwrap(), Some(b"owned draft".to_vec()));
    }

    #[test]
    fn lock_child() {
        if let Some(root) = std::env::var_os("COLABO_RECOVERY_LOCK_TEST_ROOT") {
            let err = RecoveryStore::open(root.into()).err().unwrap();
            assert_eq!(err.kind(), io::ErrorKind::WouldBlock);
        }
    }

    #[test]
    fn writes_and_clears_wait_for_the_store_operation_lock() {
        for clear in [false, true] {
            let root = TempRoot::new();
            let store = std::sync::Arc::new(RecoveryStore::open(root.0.clone()).unwrap());
            store.write(b"draft").unwrap();
            let guard = store.operations.lock().unwrap();
            let (started_tx, started_rx) = std::sync::mpsc::channel();
            let (done_tx, done_rx) = std::sync::mpsc::channel();
            let other = store.clone();
            let worker = std::thread::spawn(move || {
                started_tx.send(()).unwrap();
                if clear {
                    other.clear()
                } else {
                    other.write(b"replacement")
                }
                .unwrap();
                done_tx.send(()).unwrap();
            });
            started_rx.recv().unwrap();
            assert!(
                done_rx
                    .recv_timeout(std::time::Duration::from_millis(50))
                    .is_err()
            );
            assert_eq!(
                std::fs::read(store.root.join("draft.zip")).unwrap(),
                b"draft"
            );
            drop(guard);
            done_rx
                .recv_timeout(std::time::Duration::from_secs(5))
                .unwrap();
            worker.join().unwrap();
            assert_eq!(
                store.read().unwrap(),
                if clear {
                    None
                } else {
                    Some(b"replacement".to_vec())
                }
            );
        }
    }

    #[test]
    fn set_aside_keeps_the_newest_three_copies_per_kind() {
        let root = TempRoot::new();
        let store = RecoveryStore::open(root.0.clone()).unwrap();
        assert_eq!(store.set_aside("discarded").unwrap(), None);
        let mut names = Vec::new();
        for i in 0..5u8 {
            store.write(&[i]).unwrap();
            names.push(store.set_aside("discarded").unwrap().unwrap());
            assert_eq!(store.read().unwrap(), None);
        }
        store.write(b"unreadable").unwrap();
        let unreadable = store.set_aside("draft-unreadable").unwrap().unwrap();
        assert!(unreadable.starts_with("draft-unreadable-") && unreadable.ends_with(".zip"));
        assert_eq!(
            std::fs::read(store.root.join(&unreadable)).unwrap(),
            b"unreadable"
        );
        for (i, name) in names.iter().enumerate() {
            assert!(name.starts_with("discarded-") && name.ends_with(".zip"));
            let kept = std::fs::read(store.root.join(name));
            if i < 2 {
                assert!(kept.is_err(), "{name} should be pruned");
            } else {
                assert_eq!(kept.unwrap(), vec![i as u8]);
            }
        }
        assert!(store.set_aside("../draft").is_err());
    }

    #[cfg(unix)]
    #[test]
    fn files_and_directory_are_private() {
        use std::os::unix::fs::PermissionsExt;
        let root = TempRoot::new();
        let store = RecoveryStore::open(root.0.clone()).unwrap();
        store.write(b"private draft").unwrap();
        for (path, mode) in [
            (store.root.clone(), 0o700),
            (store.root.join("store.lock"), 0o600),
            (store.root.join("draft.zip"), 0o600),
        ] {
            assert_eq!(
                std::fs::metadata(path).unwrap().permissions().mode() & 0o777,
                mode
            );
        }
    }
}
