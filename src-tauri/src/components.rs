//! The user's component library: one `<id>.component` file per component in the app data folder, next to
//! recovery. The webview encodes and checks the files (src/core/components/userFile.ts); this side only keeps every
//! path inside the folder and writes atomically.
use std::{
    fs,
    io::{self, Write},
    path::PathBuf,
};
use tauri::ipc::{InvokeBody, Request, Response};

const EXT: &str = "component";
/// The webview refuses bigger components before writing; reads stop here too.
const MAX: u64 = 64 * 1024 * 1024;
/// Listing stops here; a folder with more is not something the app made.
const MAX_FILES: usize = 500;

pub struct ComponentStore {
    root: PathBuf,
}

/// Ids the app makes (`my-` + [a-z0-9-]); nothing else can name a path, so `..`, separators and drive letters never reach the disk.
fn checked(id: &str) -> Result<&str, String> {
    let ok = id.len() <= 64
        && id.strip_prefix("my-").is_some_and(|rest| !rest.is_empty())
        && id.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-');
    if ok { Ok(id) } else { Err(format!("invalid component id '{id}'")) }
}

/// The cause of a file error as a stable word the webview words for people (src/editor/library.ts):
/// `<cause>: <id>: <OS text>`. The agent reads the same line.
fn cause(e: &io::Error) -> &'static str {
    match e.kind() {
        io::ErrorKind::PermissionDenied | io::ErrorKind::ReadOnlyFilesystem => "denied",
        io::ErrorKind::StorageFull | io::ErrorKind::QuotaExceeded => "full",
        io::ErrorKind::FileTooLarge => "too_large",
        io::ErrorKind::NotFound => "missing",
        _ => "io",
    }
}
fn failed(id: &str, e: &io::Error) -> String {
    format!("{}: {id}: {e}", cause(e))
}

impl ComponentStore {
    pub fn open(app_data: PathBuf) -> io::Result<Self> {
        let root = app_data.join("components");
        fs::create_dir_all(&root)?;
        Ok(Self { root })
    }

    fn path(&self, id: &str) -> Result<PathBuf, String> {
        Ok(self.root.join(format!("{}.{EXT}", checked(id)?)))
    }

    /// Ids of the files that look like components, sorted; other files are left alone.
    fn list(&self) -> io::Result<Vec<String>> {
        let mut ids: Vec<String> = fs::read_dir(&self.root)?
            .filter_map(|entry| {
                let name = entry.ok()?.file_name().into_string().ok()?;
                let id = name.strip_suffix(&format!(".{EXT}"))?;
                checked(id).ok().map(String::from)
            })
            .collect();
        ids.sort();
        ids.truncate(MAX_FILES);
        Ok(ids)
    }

    fn read(&self, id: &str) -> Result<Vec<u8>, String> {
        let path = self.path(id)?;
        crate::files::read_capped(&path, MAX).map_err(|e| failed(id, &e))
    }

    /// Without `replace` an existing file is kept: a new component never overwrites one (say, a file the
    /// webview could not list or read). One process writes here (the recovery lock), so check-then-rename holds.
    fn write(&self, id: &str, data: &[u8], replace: bool) -> Result<(), String> {
        let path = self.path(id)?;
        if data.len() as u64 > MAX {
            return Err(format!("too_large: {id}: component is too large (limit {} MB)", MAX >> 20));
        }
        if !replace && path.exists() {
            return Err(format!("exists: {id}: a component file with this id already exists"));
        }
        // A fresh name opened with create_new never truncates a file or follows a planted link.
        let tmp = self.root.join(format!(".{id}.{}.tmp", uuid::Uuid::new_v4().simple()));
        let result = (|| -> io::Result<()> {
            let mut file = fs::OpenOptions::new().write(true).create_new(true).open(&tmp)?;
            file.write_all(data)?;
            file.sync_all()?;
            drop(file);
            crate::files::replace_file(&tmp, &path)
        })();
        result.map_err(|e| {
            let _ = fs::remove_file(&tmp);
            failed(id, &e)
        })
    }

    fn delete(&self, id: &str) -> Result<(), String> {
        match fs::remove_file(self.path(id)?) {
            Err(e) if e.kind() != io::ErrorKind::NotFound => Err(failed(id, &e)),
            _ => Ok(()),
        }
    }
}

/// Shows a component file in the system file manager (Finder selects it), so the user can look at, move or remove a file
/// the library could not read. Only files in the folder, by checked id.
fn reveal(path: &std::path::Path) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    let mut command = std::process::Command::new("open");
    #[cfg(target_os = "macos")]
    command.arg("-R").arg(path);
    #[cfg(windows)]
    let mut command = std::process::Command::new("explorer");
    #[cfg(windows)]
    command.arg(format!("/select,{}", path.display()));
    #[cfg(not(any(target_os = "macos", windows)))]
    let mut command = std::process::Command::new("xdg-open");
    #[cfg(not(any(target_os = "macos", windows)))]
    command.arg(path.parent().unwrap_or(path));
    command.spawn().map(drop).map_err(|e| format!("{}: {e}", cause(&e)))
}

#[tauri::command]
pub fn component_reveal(id: String, store: tauri::State<'_, ComponentStore>) -> Result<(), String> {
    let path = store.path(&id)?;
    if !path.exists() {
        return Err(format!("missing: {id}: no such component file"));
    }
    reveal(&path)
}

#[tauri::command]
pub fn component_list(store: tauri::State<'_, ComponentStore>) -> Result<Vec<String>, String> {
    store.list().map_err(|e| format!("{}: components folder: {e}", cause(&e)))
}

#[tauri::command]
pub fn component_read(id: String, store: tauri::State<'_, ComponentStore>) -> Result<Response, String> {
    store.read(&id).map(Response::new)
}

#[tauri::command]
pub fn component_write(request: Request<'_>, store: tauri::State<'_, ComponentStore>) -> Result<(), String> {
    let id = request
        .headers()
        .get("x-colabo-component")
        .and_then(|value| value.to_str().ok())
        .ok_or("missing x-colabo-component header")?;
    let InvokeBody::Raw(data) = request.body() else {
        return Err("expected raw component bytes".into());
    };
    let replace = request.headers().get("x-colabo-replace").is_some_and(|v| v == "1");
    store.write(id, data, replace)
}

#[tauri::command]
pub fn component_delete(id: String, store: tauri::State<'_, ComponentStore>) -> Result<(), String> {
    store.delete(&id)
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Temp(ComponentStore, PathBuf);
    impl Temp {
        fn new() -> Self {
            let data = std::env::temp_dir().join(format!("colabo-components-{}", uuid::Uuid::new_v4()));
            Self(ComponentStore::open(data.clone()).unwrap(), data)
        }
    }
    impl Drop for Temp {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.1);
        }
    }

    #[test]
    fn writes_lists_reads_replaces_and_deletes() {
        let t = Temp::new();
        let s = &t.0;
        assert_eq!(s.list().unwrap(), Vec::<String>::new());
        s.write("my-card-2", b"two", false).unwrap();
        s.write("my-card", b"one", false).unwrap();
        assert!(s.write("my-card", b"new", false).unwrap_err().starts_with("exists: my-card: "));
        s.write("my-card", b"replaced", true).unwrap();
        assert_eq!(s.list().unwrap(), ["my-card", "my-card-2"]);
        assert_eq!(s.read("my-card").unwrap(), b"replaced");
        s.delete("my-card").unwrap();
        s.delete("my-card").unwrap();
        assert_eq!(s.list().unwrap(), ["my-card-2"]);
        assert!(s.read("my-card").unwrap_err().starts_with("missing: my-card: "));
        // Only the component files are there: no temporaries left behind.
        let names: Vec<_> = fs::read_dir(&s.root).unwrap().map(|e| e.unwrap().file_name()).collect();
        assert_eq!(names, [std::ffi::OsString::from("my-card-2.component")]);
    }

    #[test]
    fn refuses_ids_that_could_leave_the_folder() {
        let t = Temp::new();
        for id in ["../my-x", "my-../x", "my-a/b", "my-a\\b", "C:my-x", "my-", "card", "my-Card", "my-x.component", "my-\u{0}", &format!("my-{}", "a".repeat(62))] {
            assert!(t.0.write(id, b"x", true).unwrap_err().starts_with("invalid component id"), "{id}");
            assert!(t.0.read(id).is_err(), "{id}");
            assert!(t.0.delete(id).is_err(), "{id}");
        }
        assert_eq!(fs::read_dir(&t.0.root).unwrap().count(), 0);
        assert!(!t.1.join("my-x").exists());
    }

    #[test]
    fn listing_skips_other_files_and_reads_stop_at_the_cap() {
        let t = Temp::new();
        for name in ["notes.txt", "My-Card.component", "my-x.component.bak", ".my-x.123.tmp", "my-ok.component"] {
            fs::write(t.0.root.join(name), b"x").unwrap();
        }
        assert_eq!(t.0.list().unwrap(), ["my-ok"]);
        assert!(t.0.write("my-big", &vec![0; MAX as usize + 1], true).unwrap_err().starts_with("too_large: my-big: "));
        let big = fs::File::create(t.0.root.join("my-huge.component")).unwrap();
        big.set_len(MAX + 1).unwrap();
        assert!(t.0.read("my-huge").unwrap_err().starts_with("too_large: my-huge: "));
    }

    #[test]
    fn errors_name_their_cause_first() {
        assert_eq!(cause(&io::Error::from(io::ErrorKind::PermissionDenied)), "denied");
        assert_eq!(cause(&io::Error::from(io::ErrorKind::ReadOnlyFilesystem)), "denied");
        assert_eq!(cause(&io::Error::from(io::ErrorKind::StorageFull)), "full");
        assert_eq!(cause(&io::Error::from(io::ErrorKind::NotFound)), "missing");
        assert_eq!(cause(&io::Error::other("x")), "io");
        assert_eq!(failed("my-a", &io::Error::from(io::ErrorKind::StorageFull)), "full: my-a: no storage space");
    }
}
