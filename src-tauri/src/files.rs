use std::fs;
use std::io::{self, Read, Write};
use std::path::Path;
use std::sync::LazyLock;
use tauri::ipc::{InvokeBody, Request, Response};

use crate::contract::CONTRACT;

// The webview is not trusted with the whole disk: these mirror what the app really opens and saves.
/// Decks, and the images an import reads.
static READ_EXTENSIONS: LazyLock<Vec<&str>> = LazyLock::new(|| with_decks(&[&CONTRACT.image_extensions]));
/// Decks and exports.
static WRITE_EXTENSIONS: LazyLock<Vec<&str>> = LazyLock::new(|| with_decks(&[&CONTRACT.export_formats]));
/// Existence checks guard saves and exports, but may ask about anything readable too.
static EXISTS_EXTENSIONS: LazyLock<Vec<&str>> =
    LazyLock::new(|| with_decks(&[&CONTRACT.export_formats, &CONTRACT.image_extensions]));

fn with_decks(lists: &[&'static Vec<String>]) -> Vec<&'static str> {
    let mut all = vec!["colabo"];
    for extension in lists.iter().flat_map(|list| list.iter()) {
        if !all.contains(&extension.as_str()) {
            all.push(extension);
        }
    }
    all
}
const MAX_READ: u64 = 512 * 1024 * 1024;

/// An absolute path with an allowed extension; device namespaces and relative paths are refused
/// before touching the file system. Network shares stay allowed here because the user may pick a
/// deck on one in a file dialog; agent-supplied paths refuse them earlier (src/ai/exportTool.ts).
pub(crate) fn checked_path<'a>(path: &'a str, extensions: &[&str]) -> Result<&'a Path, String> {
    let fail = |why: String| Err(format!("{path}: {why}"));
    if path.contains('\0') {
        return fail("invalid path".into());
    }
    let p = Path::new(path);
    if !p.is_absolute() {
        return fail("path must be absolute".into());
    }
    #[cfg(windows)]
    {
        use std::path::{Component, Prefix};
        let plain = matches!(p.components().next(), Some(Component::Prefix(pre)) if matches!(pre.kind(), Prefix::Disk(_) | Prefix::UNC(..)));
        if !plain {
            return fail("device paths are not allowed".into());
        }
        // A colon past the drive names an alternate data stream (file.txt:hidden.png).
        if path[2..].contains(':') {
            return fail("invalid path".into());
        }
    }
    let extension = p.extension().and_then(|e| e.to_str()).map(str::to_ascii_lowercase);
    if !extension.is_some_and(|e| extensions.contains(&e.as_str())) {
        return fail(format!("file type is not allowed (expected .{})", extensions.join(", .")));
    }
    Ok(p)
}

#[tauri::command]
pub fn read_file(path: String) -> Result<Response, String> {
    let checked = checked_path(&path, &READ_EXTENSIONS)?;
    read_capped(checked, MAX_READ)
        .map(Response::new)
        .map_err(|e| format!("{path}: {e}"))
}

/// Checks the size before allocating, and stops at the cap if the file grows while being read.
pub(crate) fn read_capped(path: &Path, max: u64) -> io::Result<Vec<u8>> {
    let too_large = || io::Error::new(io::ErrorKind::FileTooLarge, format!("file is too large (limit {} MB)", max >> 20));
    let file = fs::File::open(path)?;
    let len = file.metadata()?.len();
    if len > max {
        return Err(too_large());
    }
    let mut bytes = Vec::with_capacity(len as usize);
    file.take(max + 1).read_to_end(&mut bytes)?;
    if bytes.len() as u64 > max {
        return Err(too_large());
    }
    Ok(bytes)
}

#[tauri::command]
pub fn path_exists(path: String) -> Result<bool, String> {
    Ok(checked_path(&path, &EXISTS_EXTENSIONS)?.exists())
}

/// The two deck paths are one directory entry: what a write to either replaces (write_atomic renames over the entry, so a
/// link to the file is another one). Off the main thread: a mapped network drive can take its time.
#[tauri::command(async)]
pub fn same_file(a: String, b: String) -> bool {
    let (Ok(a), Ok(b)) = (checked_path(&a, &["colabo"]), checked_path(&b, &["colabo"])) else { return false };
    let dir = |p: &Path| p.parent().and_then(|d| fs::canonicalize(d).ok());
    if dir(a).is_none() || dir(a) != dir(b) {
        return false;
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        let id = |p: &Path| fs::symlink_metadata(p).ok().filter(|m| m.nlink() == 1).map(|m| (m.dev(), m.ino()));
        id(a).is_some() && id(a) == id(b)
    }
    #[cfg(not(unix))]
    {
        // The name on the disk, as the disk reads the one given: its case rules, and two Unicode forms of one name are two files.
        // A link is its own entry, and one that is not there yet has no name on the disk: by the name given.
        let on_disk = |p: &Path| fs::symlink_metadata(p).ok().filter(|m| !m.is_symlink()).and_then(|_| fs::canonicalize(p).ok());
        match (on_disk(a), on_disk(b)) {
            (Some(x), Some(y)) => x == y,
            (None, None) => a.file_name().zip(b.file_name()).is_some_and(|(x, y)| x.eq_ignore_ascii_case(y)),
            _ => false,
        }
    }
}

/// Modified time (ns) and size: what another program's write changes. None: no file there.
fn stamp_at(path: &Path) -> Option<String> {
    let meta = fs::metadata(path).ok()?;
    let modified = meta.modified().ok()?.duration_since(std::time::UNIX_EPOCH).ok()?.as_nanos();
    Some(format!("{modified}:{}", meta.len()))
}

/// The stamp of the deck at `path` as it is now, for a later `write_file` to compare.
#[tauri::command]
pub fn file_stamp(path: String) -> Result<Option<String>, String> {
    Ok(stamp_at(checked_path(&path, &["colabo"])?))
}

/// Writes the body to the path in `x-colabo-path`; returns the written file's stamp. With `x-colabo-expect`, a file
/// there whose stamp differs (another program wrote it) is left as it is and the error starts with `file_changed:`.
#[tauri::command]
pub fn write_file(request: Request<'_>) -> Result<Option<String>, String> {
    let header = |name: &str| request.headers().get(name).and_then(|value| value.to_str().ok());
    let path: String = serde_json::from_str(header("x-colabo-path").ok_or("missing x-colabo-path header")?)
        .map_err(|e| format!("invalid path: {e}"))?;
    let InvokeBody::Raw(data) = request.body() else {
        return Err("expected raw file bytes".into());
    };
    write_bytes(&path, data, header("x-colabo-expect"))
}

fn write_bytes(path: &str, data: &[u8], expect: Option<&str>) -> Result<Option<String>, String> {
    write_stamped(checked_path(path, &WRITE_EXTENSIONS)?, data, expect)
}

/// A bundled font hand-off file, as the webview names it: `/fonts/<family id>/<file>.ttf|otf|txt`.
fn font_asset_path(path: &str) -> bool {
    let parts: Vec<&str> = path.split('/').collect();
    let file_ok = |f: &str| {
        !f.starts_with('.') && f.chars().all(|c| c.is_ascii_alphanumeric() || "._-".contains(c))
            && [".ttf", ".otf", ".txt"].iter().any(|e| f.ends_with(e))
    };
    matches!(parts.as_slice(), ["", "fonts", id, file] if !id.is_empty() && id.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-') && file_ok(file))
}

/// The name a hand-off file gets in the folder: the font file's own, a licence prefixed by its family
/// (`/fonts/inter/OFL.txt` → `inter-OFL.txt`) so families do not overwrite each other's.
fn handoff_name(path: &str) -> String {
    let mut parts = path.rsplit('/');
    let (file, id) = (parts.next().unwrap_or_default(), parts.next().unwrap_or_default());
    if file.ends_with(".txt") { format!("{id}-{file}") } else { file.to_string() }
}

/// Writes `files` (name → bytes) into `<pptx stem>-fonts/` beside the PPTX; returns that folder.
fn write_font_folder(pptx: &str, files: &[(String, Vec<u8>)]) -> Result<String, String> {
    let target = checked_path(pptx, &["pptx"])?;
    let stem = target.file_stem().unwrap_or_default().to_string_lossy();
    let dir = target.with_file_name(format!("{stem}-fonts"));
    fs::create_dir_all(&dir).map_err(|e| format!("{}: {e}", dir.display()))?;
    for (name, bytes) in files {
        write_atomic(&dir.join(name), bytes)?;
    }
    Ok(dir.display().to_string())
}

/// Saves the bundled font files a PPTX uses (and their licences) next to it, for the recipient to install. Only
/// files the app itself ships are copied: the webview names them, the bytes come from the app's own assets.
#[tauri::command]
pub fn save_font_files(app: tauri::AppHandle, pptx: String, files: Vec<String>) -> Result<String, String> {
    let resolver = app.asset_resolver();
    let mut out = Vec::new();
    for path in &files {
        // The resolver falls back to index.html for unknown paths, so the file must be one of the listed assets.
        let known = font_asset_path(path) && resolver.iter().any(|(key, _)| key.trim_start_matches('/') == &path[1..]);
        let asset = known.then(|| resolver.get(path.clone())).flatten().ok_or_else(|| format!("{path}: not a bundled font file"))?;
        out.push((handoff_name(path), asset.bytes));
    }
    write_font_folder(&pptx, &out)
}

pub(crate) fn write_atomic(target: &Path, data: &[u8]) -> Result<(), String> {
    write_stamped(target, data, None).map(drop)
}

/// write_atomic, refusing (before the rename) to replace a file whose stamp is not `expect`; returns the new file's stamp.
fn write_stamped(target: &Path, data: &[u8], expect: Option<&str>) -> Result<Option<String>, String> {
    let mut changed = false;
    let path = target.display().to_string();
    // A fresh name opened with create_new never truncates someone's file or follows a planted link.
    let name: String = target.file_name().unwrap_or_default().to_string_lossy().chars().take(48).collect();
    let tmp = target.with_file_name(format!(".{name}.{}.tmp", uuid::Uuid::new_v4().simple()));
    let mut file = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&tmp)
        .map_err(|e| format!("{path}: {e}"))?;
    let result = (|| -> io::Result<Option<String>> {
        // The new file takes the old one's permissions, and a file its owner made read-only is not replaced.
        #[cfg(unix)]
        if let Ok(old) = fs::metadata(target) {
            use std::os::unix::fs::PermissionsExt;
            if old.permissions().mode() & 0o200 == 0 {
                return Err(io::Error::new(io::ErrorKind::PermissionDenied, "the file is read-only"));
            }
            file.set_permissions(old.permissions())?;
        }
        file.write_all(data)?;
        file.sync_all()?;
        drop(file);
        // Read once closed (Windows may set the write time at close); the rename keeps it.
        let stamp = stamp_at(&tmp);
        // A file deleted or moved away meanwhile is written again.
        if expect.is_some_and(|expect| stamp_at(target).is_some_and(|now| now != expect)) {
            changed = true;
            return Err(io::Error::other("changed"));
        }
        replace_file(&tmp, target)?;
        Ok(stamp)
    })();
    result.map_err(|e| {
        let _ = fs::remove_file(&tmp);
        if changed { format!("file_changed: {path}: changed on disk since it was opened or saved") } else { format!("{path}: {e}") }
    })
}

/// Renames `from` over `to` and makes the rename itself durable before returning, so a caller
/// may then delete its recovery copy. Once the rename is done, a failure to make it durable is logged, not returned.
pub(crate) fn replace_file(from: &Path, to: &Path) -> io::Result<()> {
    #[cfg(windows)]
    {
        #[link(name = "kernel32")]
        unsafe extern "system" {
            fn MoveFileExW(existing: *const u16, new: *const u16, flags: u32) -> i32;
        }
        const MOVEFILE_REPLACE_EXISTING: u32 = 0x1;
        const MOVEFILE_WRITE_THROUGH: u32 = 0x8;
        let (from, to) = (wide(from)?, wide(to)?);
        // SAFETY: both buffers are NUL-terminated UTF-16 strings that outlive the call.
        if unsafe { MoveFileExW(from.as_ptr(), to.as_ptr(), MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH) } == 0 {
            return Err(io::Error::last_os_error());
        }
        Ok(())
    }
    #[cfg(not(windows))]
    {
        fs::rename(from, to)?;
        #[cfg(unix)]
        {
            let parent = to.parent().filter(|p| !p.as_os_str().is_empty()).unwrap_or(Path::new("."));
            // The file is already replaced, so a failed sync of its folder is no failed save.
            if let Err(e) = fs::File::open(parent).and_then(|dir| dir.sync_all()) {
                eprintln!("colabo: {}: could not sync the folder after saving: {e}", to.display());
            }
        }
        Ok(())
    }
}

/// A NUL-terminated wide path; like std, long paths take the \\?\ form, which needs a normalized absolute path.
#[cfg(windows)]
fn wide(path: &Path) -> io::Result<Vec<u16>> {
    use std::os::windows::ffi::OsStrExt;
    let mut units: Vec<u16> = path.as_os_str().encode_wide().collect();
    if units.len() >= 248 {
        let full: Vec<u16> = std::path::absolute(path)?.as_os_str().encode_wide().collect();
        let verbatim: Vec<u16> = r"\\?\".encode_utf16().collect();
        let unc: Vec<u16> = r"\\".encode_utf16().collect();
        units = if full.starts_with(&verbatim) {
            full
        } else if let Some(share) = full.strip_prefix(unc.as_slice()) {
            r"\\?\UNC\".encode_utf16().chain(share.iter().copied()).collect()
        } else {
            verbatim.into_iter().chain(full).collect()
        };
    }
    if units.contains(&0) {
        return Err(io::Error::new(io::ErrorKind::InvalidInput, "path contains a NUL character"));
    }
    units.push(0);
    Ok(units)
}

/// Why a file cannot be written at `path` (a folder that is not there or not ours to write, a file that is read-only or open
/// elsewhere), asked before work that takes minutes. Nothing is left behind.
#[tauri::command(async)]
pub fn check_writable(path: String) -> Result<(), String> {
    let target = checked_path(&path, &WRITE_EXTENSIONS)?;
    let fail = |e: io::Error| format!("{path}: {e}");
    if target.exists() {
        let mut open = fs::OpenOptions::new();
        open.write(true);
        // Replacing it at the end needs delete access too, and fails while any program has it open, however it shares it.
        #[cfg(windows)]
        {
            use std::os::windows::fs::OpenOptionsExt;
            open.access_mode(0x4000_0000 | 0x0001_0000).share_mode(0); // GENERIC_WRITE | DELETE
        }
        open.open(target).map_err(fail)?;
    }
    let probe = target.with_file_name(format!(".colabo-{}.tmp", uuid::Uuid::new_v4().simple()));
    fs::OpenOptions::new().write(true).create_new(true).open(&probe).map_err(fail)?;
    fs::remove_file(&probe).map_err(fail)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn same_file_is_the_os_s_reading_of_the_path() {
        let dir = std::env::temp_dir().join(format!("colabo-same-{}", uuid::Uuid::new_v4().simple()));
        fs::create_dir_all(dir.join("sub")).unwrap();
        let path = |name: &str| dir.join(name).display().to_string();
        let same = |a: &str, b: &str| same_file(path(a), path(b));
        fs::write(dir.join("Deck.colabo"), b"x").unwrap();
        fs::write(dir.join("other.colabo"), b"x").unwrap();
        assert!(same("Deck.colabo", "Deck.colabo"));
        assert!(same("Deck.colabo", "sub/../Deck.colabo"));
        assert!(!same("Deck.colabo", "other.colabo"));
        assert!(!same("Deck.colabo", "sub/Deck.colabo"));
        assert!(!same("Deck.colabo", "missing/Deck.colabo"));
        assert!(!same_file(path("Deck.colabo"), "Deck.colabo".into()));
        // Another case is the same file where the disk says so (Windows, most Macs).
        assert_eq!(same("Deck.colabo", "DECK.colabo"), dir.join("DECK.colabo").exists());
        #[cfg(windows)]
        {
            // One name in two Unicode forms is two files, and so are letters a lower-casing makes one; a save to one is no save
            // of the other, there or not.
            for (x, y) in [("\u{ac00}.colabo", "\u{1100}\u{1161}.colabo"), ("\u{e9}.colabo", "e\u{301}.colabo"), ("\u{1e9e}.colabo", "\u{df}.colabo")] {
                fs::write(dir.join(x), b"one").unwrap();
                assert!(!same(x, y), "{x} {y} (missing)");
                fs::write(dir.join(y), b"two").unwrap();
                assert!(!same(x, y), "{x} {y}");
                assert!(same(y, y) && fs::read(dir.join(x)).unwrap() == b"one");
            }
            assert!(same("\u{ac00}.colabo", "sub/../\u{ac00}.COLABO"));
            fs::write(dir.join("\u{c9}t\u{e9}.colabo"), b"x").unwrap();
            assert!(same("\u{c9}t\u{e9}.colabo", "\u{e9}T\u{c9}.colabo"), "case beyond ASCII is the disk's");
            // A second hard link is another entry.
            fs::hard_link(dir.join("Deck.colabo"), dir.join("hard.colabo")).unwrap();
            assert!(!same("Deck.colabo", "hard.colabo"));
        }
        #[cfg(unix)]
        {
            // A write replaces a link itself, not the file it points at.
            std::os::unix::fs::symlink(dir.join("Deck.colabo"), dir.join("link.colabo")).unwrap();
            assert!(!same("Deck.colabo", "link.colabo"));
        }
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn font_files_go_beside_the_pptx_and_nothing_else_passes() {
        assert!(font_asset_path("/fonts/inter/Inter-Regular.ttf"));
        assert!(font_asset_path("/fonts/pretendard/OFL.txt"));
        for bad in ["/fonts/../etc/passwd.txt", "/fonts/inter/../x.ttf", "fonts/inter/a.ttf", "/fonts/Inter/a.ttf", "/fonts/inter/a.html", "/fonts/inter/.a.ttf", "/fonts/inter/a b.ttf", "/index.html"] {
            assert!(!font_asset_path(bad), "{bad}");
        }
        assert_eq!(handoff_name("/fonts/inter/OFL.txt"), "inter-OFL.txt");
        assert_eq!(handoff_name("/fonts/inter/Inter-Bold.ttf"), "Inter-Bold.ttf");
        let dir = std::env::temp_dir().join(format!("colabo-fonts-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let pptx = dir.join("Deck.pptx").display().to_string();
        let out = write_font_folder(&pptx, &[("OFL.txt".into(), b"licence".to_vec())]).unwrap();
        assert_eq!(out, dir.join("Deck-fonts").display().to_string());
        assert_eq!(std::fs::read(dir.join("Deck-fonts/OFL.txt")).unwrap(), b"licence");
        assert!(write_font_folder(&dir.join("Deck.pdf").display().to_string(), &[]).unwrap_err().contains("file type is not allowed"));
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn check_writable_says_why_not_and_leaves_nothing() {
        let dir = std::env::temp_dir().join(format!("colabo-writable-{}", uuid::Uuid::new_v4().simple()));
        fs::create_dir_all(&dir).unwrap();
        let at = |name: &str| check_writable(dir.join(name).display().to_string());
        at("new.mp4").unwrap();
        assert!(at("none/new.mp4").is_err());
        assert!(at("new.exe").is_err());
        fs::write(dir.join("old.mp4"), b"video").unwrap();
        at("old.mp4").unwrap();
        assert_eq!(fs::read(dir.join("old.mp4")).unwrap(), b"video");
        let read_only = |yes: bool| {
            let mut p = fs::metadata(dir.join("old.mp4")).unwrap().permissions();
            #[allow(clippy::permissions_set_readonly_false)]
            p.set_readonly(yes);
            fs::set_permissions(dir.join("old.mp4"), p).unwrap();
        };
        read_only(true);
        assert!(at("old.mp4").is_err());
        read_only(false);
        #[cfg(windows)]
        {
            // Open in a program that shares it for reading only, as a player does, for reading and writing (3, Python's
            // open), or for everything (7): the replace at the end would fail.
            use std::os::windows::fs::OpenOptionsExt;
            for share in 0..8 {
                let _player = fs::OpenOptions::new().read(true).share_mode(share).open(dir.join("old.mp4")).unwrap();
                assert!(write_atomic(&dir.join("old.mp4"), b"new").is_err(), "{share}");
                assert!(at("old.mp4").is_err(), "{share}");
            }
            at("old.mp4").unwrap();
        }
        fs::create_dir(dir.join("folder.mp4")).unwrap();
        assert!(at("folder.mp4").is_err());
        assert_eq!(fs::read_dir(&dir).unwrap().count(), 2);
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn path_exists_reports_files_and_dirs() {
        let dir = std::env::temp_dir().join(format!("colabo-exists-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let f = dir.join("a.pdf");
        assert!(!path_exists(f.display().to_string()).unwrap());
        std::fs::write(&f, b"x").unwrap();
        assert!(path_exists(f.display().to_string()).unwrap());
        let folder = dir.join("slides.png");
        std::fs::create_dir_all(&folder).unwrap();
        assert!(path_exists(folder.display().to_string()).unwrap());
        assert!(path_exists(dir.display().to_string()).unwrap_err().contains("file type is not allowed"));
        assert!(path_exists("a.pdf".into()).unwrap_err().contains("path must be absolute"));
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn reads_stop_at_the_size_cap() {
        let dir = std::env::temp_dir().join(format!("colabo-cap-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let f = dir.join("big.png");
        std::fs::write(&f, b"1234").unwrap();
        assert_eq!(read_capped(&f, 4).unwrap(), b"1234");
        assert_eq!(read_capped(&f, 3).unwrap_err().kind(), io::ErrorKind::FileTooLarge);
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn allowed_extensions_are_derived_in_their_listed_order() {
        // The order shows in the "expected .colabo, ..." error.
        assert_eq!(*READ_EXTENSIONS, ["colabo", "png", "jpg", "jpeg", "gif", "webp"]);
        assert_eq!(*WRITE_EXTENSIONS, ["colabo", "pptx", "pdf", "png", "mp4"]);
        assert_eq!(*EXISTS_EXTENSIONS, ["colabo", "pptx", "pdf", "png", "mp4", "jpg", "jpeg", "gif", "webp"]);
    }

    #[test]
    fn replace_reports_a_missing_source_and_keeps_the_target() {
        let dir = std::env::temp_dir().join(format!("colabo-replace-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let target = dir.join("deck.colabo");
        std::fs::write(&target, b"kept").unwrap();
        assert_eq!(replace_file(&dir.join("missing"), &target).unwrap_err().kind(), io::ErrorKind::NotFound);
        assert_eq!(std::fs::read(&target).unwrap(), b"kept");
        std::fs::remove_dir_all(dir).unwrap();
    }

    // MoveFileExW does not get std's long-path and separator handling for free.
    #[cfg(windows)]
    #[test]
    fn saves_past_max_path_with_mixed_separators() {
        let root = std::env::temp_dir().join(format!("colabo-long-{}", uuid::Uuid::new_v4()));
        let dir = (0..6).fold(root.clone(), |d, i| d.join(format!("{i}-{}", "x".repeat(40))));
        std::fs::create_dir_all(&dir).unwrap();
        let path = format!("{}/deck.colabo", dir.display());
        assert!(path.len() > 260);
        write_bytes(&path, b"first", None).unwrap();
        write_bytes(&path, b"second", None).unwrap();
        assert_eq!(std::fs::read(dir.join("deck.colabo")).unwrap(), b"second");
        assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 1);
        let short = std::env::temp_dir().join(format!("colabo-sep-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&short).unwrap();
        let mixed = format!("{}/slide-01.png", short.display());
        write_bytes(&mixed, b"png", None).unwrap();
        assert_eq!(std::fs::read(short.join("slide-01.png")).unwrap(), b"png");
        std::fs::remove_dir_all(root).unwrap();
        std::fs::remove_dir_all(short).unwrap();
    }

    #[cfg(windows)]
    #[test]
    fn windows_refuses_alternate_data_streams() {
        assert!(read_file(r"C:\x\notes.txt:hidden.png".into()).err().unwrap().contains("invalid path"));
    }

    #[test]
    fn saves_and_replaces_exact_bytes_at_a_unicode_path() {
        let dir = std::env::temp_dir().join(format!("colabo-save-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("한글 😀.colabo").display().to_string();
        write_bytes(&path, &[0, 255, 42], None).unwrap();
        assert_eq!(std::fs::read(&path).unwrap(), [0, 255, 42]);
        write_bytes(&path, &[1], None).unwrap();
        assert_eq!(std::fs::read(&path).unwrap(), [1]);
        assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 1);
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_save_with_a_stamp_refuses_a_file_changed_since() {
        let dir = std::env::temp_dir().join(format!("colabo-stamp-{}", uuid::Uuid::new_v4().simple()));
        fs::create_dir_all(&dir).unwrap();
        let deck = dir.join("deck.colabo");
        let path = deck.display().to_string();
        let first = write_bytes(&path, b"mine", None).unwrap().unwrap();
        assert_eq!(file_stamp(path.clone()).unwrap().as_deref(), Some(first.as_str()));
        // Matching: written, and the new stamp is the file's.
        let second = write_bytes(&path, b"mine again", Some(&first)).unwrap().unwrap();
        assert_eq!(file_stamp(path.clone()).unwrap(), Some(second.clone()));
        // Another program writes it: a stale stamp refuses and leaves its bytes.
        fs::write(&deck, b"theirs, longer").unwrap();
        assert!(write_bytes(&path, b"mine", Some(&second)).unwrap_err().starts_with("file_changed:"));
        assert_eq!(fs::read(&deck).unwrap(), b"theirs, longer");
        assert_eq!(fs::read_dir(&dir).unwrap().count(), 1);
        // Gone: written again.
        fs::remove_file(&deck).unwrap();
        assert_eq!(file_stamp(path.clone()).unwrap(), None);
        assert!(write_bytes(&path, b"back", Some(&second)).unwrap().is_some());
        assert_eq!(fs::read(&deck).unwrap(), b"back");
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn reads_refuse_relative_network_device_and_unlisted_paths() {
        let dir = std::env::temp_dir().join(format!("colabo-read-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let text = dir.join("secret.txt");
        std::fs::write(&text, b"x").unwrap();
        let error = |p: &str| read_file(p.into()).err().expect(p);
        assert!(error("deck.colabo").contains("path must be absolute"));
        #[cfg(windows)]
        for p in [r"\\?\C:\deck.colabo", r"\\.\C:\deck.colabo", r"\\?\UNC\server\share\deck.colabo"] {
            assert!(error(p).contains("device paths are not allowed"), "{p}");
        }
        // A share the user picked in a dialog passes the check.
        #[cfg(windows)]
        assert!(checked_path(r"\\server\share\deck.colabo", &READ_EXTENSIONS).is_ok());
        assert!(error(&text.display().to_string()).contains("file type is not allowed"));
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn writes_refuse_unlisted_extensions_without_creating_anything() {
        let dir = std::env::temp_dir().join(format!("colabo-ext-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("startup.bat").display().to_string();
        assert!(write_bytes(&path, b"x", None).unwrap_err().contains("file type is not allowed"));
        assert!(write_bytes("relative.colabo", b"x", None).unwrap_err().contains("path must be absolute"));
        assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 0);
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn save_leaves_an_unrelated_tmp_file_alone() {
        let dir = std::env::temp_dir().join(format!("colabo-tmp-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("deck.colabo").display().to_string();
        let foreign = format!("{path}.tmp");
        std::fs::write(&foreign, b"not ours").unwrap();
        write_bytes(&path, b"deck", None).unwrap();
        assert_eq!(std::fs::read(&path).unwrap(), b"deck");
        assert_eq!(std::fs::read(&foreign).unwrap(), b"not ours");
        assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 2);
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn save_keeps_the_file_s_permissions_and_refuses_a_read_only_file() {
        use std::os::unix::fs::PermissionsExt;
        let dir = std::env::temp_dir().join(format!("colabo-mode-{}", uuid::Uuid::new_v4().simple()));
        fs::create_dir_all(&dir).unwrap();
        let deck = dir.join("deck.colabo");
        let mode = || fs::metadata(&deck).unwrap().permissions().mode() & 0o777;
        fs::write(&deck, b"old").unwrap();
        fs::set_permissions(&deck, fs::Permissions::from_mode(0o600)).unwrap();
        write_atomic(&deck, b"new").unwrap();
        assert_eq!((fs::read(&deck).unwrap(), mode()), (b"new".to_vec(), 0o600));
        fs::set_permissions(&deck, fs::Permissions::from_mode(0o400)).unwrap();
        assert!(write_atomic(&deck, b"newer").unwrap_err().contains("read-only"));
        assert_eq!((fs::read(&deck).unwrap(), mode()), (b"new".to_vec(), 0o400));
        assert_eq!(fs::read_dir(&dir).unwrap().count(), 1);
        fs::remove_dir_all(&dir).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn a_failed_folder_sync_after_the_rename_still_reports_the_save() {
        use std::os::unix::fs::PermissionsExt;
        let dir = std::env::temp_dir().join(format!("colabo-sync-{}", uuid::Uuid::new_v4().simple()));
        fs::create_dir_all(&dir).unwrap();
        // Writable and searchable but not readable: the rename works, opening the folder to sync it does not.
        fs::set_permissions(&dir, fs::Permissions::from_mode(0o300)).unwrap();
        let saved = write_atomic(&dir.join("deck.colabo"), b"deck");
        fs::set_permissions(&dir, fs::Permissions::from_mode(0o700)).unwrap();
        saved.unwrap();
        assert_eq!(fs::read(dir.join("deck.colabo")).unwrap(), b"deck");
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn failed_rename_removes_the_tmp_file() {
        // The target is a non-empty directory, so the write succeeds and the rename fails.
        let dir = std::env::temp_dir().join(format!("colabo-write-{}", std::process::id()));
        let target = dir.join("out.pdf");
        std::fs::create_dir_all(target.join("child")).unwrap();
        let path = target.display().to_string();
        assert!(write_bytes(&path, &[1, 2, 3], None).is_err());
        let names: Vec<_> = std::fs::read_dir(&dir).unwrap().map(|e| e.unwrap().file_name()).collect();
        assert_eq!(names, vec![std::ffi::OsString::from("out.pdf")]);
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
