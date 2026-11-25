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
/// deck on one in a file dialog; agent-supplied paths refuse them earlier (src/ai/bridge.ts).
fn checked_path<'a>(path: &'a str, extensions: &[&str]) -> Result<&'a Path, String> {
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

#[tauri::command]
pub fn write_file(request: Request<'_>) -> Result<(), String> {
    let path: String = serde_json::from_str(
        request
            .headers()
            .get("x-colabo-path")
            .and_then(|value| value.to_str().ok())
            .ok_or("missing x-colabo-path header")?,
    )
    .map_err(|e| format!("invalid path: {e}"))?;
    let InvokeBody::Raw(data) = request.body() else {
        return Err("expected raw file bytes".into());
    };
    write_bytes(&path, data)
}

fn write_bytes(path: &str, data: &[u8]) -> Result<(), String> {
    write_atomic(checked_path(path, &WRITE_EXTENSIONS)?, data)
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

fn write_atomic(target: &Path, data: &[u8]) -> Result<(), String> {
    let path = target.display().to_string();
    // A fresh name opened with create_new never truncates someone's file or follows a planted link.
    let name: String = target.file_name().unwrap_or_default().to_string_lossy().chars().take(48).collect();
    let tmp = target.with_file_name(format!(".{name}.{}.tmp", uuid::Uuid::new_v4().simple()));
    let mut file = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&tmp)
        .map_err(|e| format!("{path}: {e}"))?;
    let result = (|| -> io::Result<()> {
        file.write_all(data)?;
        file.sync_all()?;
        drop(file);
        replace_file(&tmp, target)
    })();
    result.map_err(|e| {
        let _ = fs::remove_file(&tmp);
        format!("{path}: {e}")
    })
}

/// Renames `from` over `to` and makes the rename itself durable before returning, so a caller
/// may then delete its recovery copy.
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
            fs::File::open(parent)?.sync_all()?;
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

/// ffmpeg answers on PATH (the MP4 export's fallback when the web view has no H.264 VideoEncoder). Async, as is
/// ffmpeg_mp4: off the main thread, so the window keeps responding while ffmpeg runs.
#[tauri::command]
pub async fn ffmpeg_available() -> bool {
    std::process::Command::new("ffmpeg").arg("-version").stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null())
        .status().is_ok_and(|s| s.success())
}

/// The concat list ffmpeg reads: each distinct frame for its length at `fps`, in microseconds rounded up (so with
/// `fps=…:round=down` every change lands on its own frame, measured with ffmpeg 9); the last named twice, as the
/// concat demuxer drops the last duration otherwise (the run cuts the video at the total with -t).
fn concat_list(frames: &[(usize, u64)], fps: u64) -> String {
    let mut out = String::from("ffconcat version 1.0\n");
    for (i, (_, n)) in frames.iter().enumerate() {
        let us = (n * 1_000_000).div_ceil(fps);
        out += &format!("file f{i:05}.png\nduration {}.{:06}\n", us / 1_000_000, us % 1_000_000);
    }
    if !frames.is_empty() {
        out += &format!("file f{:05}.png\n", frames.len() - 1);
    }
    out
}

/// Encodes the MP4 export's frames with ffmpeg: the body is the PNGs back to back, `x-colabo-frames` their
/// [byte length, frame count] pairs, `x-colabo-path` the .mp4 to write (replaced atomically). Arguments are passed
/// to ffmpeg directly, never through a shell; the work folder is a fresh temp one, removed afterwards.
#[tauri::command]
pub async fn ffmpeg_mp4(request: Request<'_>) -> Result<(), String> {
    let header = |name: &str| request.headers().get(name).and_then(|v| v.to_str().ok()).ok_or(format!("missing {name} header"));
    let path: String = serde_json::from_str(header("x-colabo-path")?).map_err(|e| format!("invalid path: {e}"))?;
    let frames: Vec<(usize, u64)> = serde_json::from_str(header("x-colabo-frames")?).map_err(|e| format!("invalid frames: {e}"))?;
    let target = checked_path(&path, &["mp4"])?;
    let InvokeBody::Raw(data) = request.body() else { return Err("expected raw frame bytes".into()) };
    encode_with_ffmpeg(target, data, &frames)
}

fn encode_with_ffmpeg(target: &Path, data: &[u8], frames: &[(usize, u64)]) -> Result<(), String> {
    if frames.iter().map(|f| f.0).sum::<usize>() != data.len() {
        return Err("frame lengths do not add up to the body".into());
    }
    let dir = std::env::temp_dir().join(format!("colabo-mp4-{}", uuid::Uuid::new_v4().simple()));
    fs::create_dir(&dir).map_err(|e| format!("{}: {e}", dir.display()))?;
    let result = (|| -> Result<(), String> {
        let io = |e: io::Error| e.to_string();
        let mut at = 0;
        for (i, (len, _)) in frames.iter().enumerate() {
            fs::write(dir.join(format!("f{i:05}.png")), &data[at..at + len]).map_err(io)?;
            at += len;
        }
        fs::write(dir.join("list.txt"), concat_list(frames, 30)).map_err(io)?;
        let out = dir.join("out.mp4");
        let total = format!("{:.6}", frames.iter().map(|f| f.1).sum::<u64>() as f64 / 30.0);
        let run = std::process::Command::new("ffmpeg")
            .args(["-hide_banner", "-loglevel", "error", "-y", "-f", "concat", "-i", "list.txt", "-vf", "fps=30:round=down,scale=1920:1080", "-t", &total])
            .args(["-c:v", "libx264", "-pix_fmt", "yuv420p", "-movflags", "+faststart"])
            .arg(&out).current_dir(&dir).output().map_err(|e| format!("ffmpeg: {e}"))?;
        if !run.status.success() {
            return Err(format!("ffmpeg failed: {}", String::from_utf8_lossy(&run.stderr).trim()));
        }
        write_atomic(target, &fs::read(&out).map_err(io)?)
    })();
    let _ = fs::remove_dir_all(&dir);
    result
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
    fn concat_list_times_each_frame_and_repeats_the_last() {
        assert_eq!(
            super::concat_list(&[(10, 90), (20, 1)], 30),
            "ffconcat version 1.0\nfile f00000.png\nduration 3.000000\nfile f00001.png\nduration 0.033334\nfile f00001.png\n"
        );
    }

    #[test]
    fn ffmpeg_encodes_the_frames_for_their_lengths_when_it_is_on_path() {
        if !tauri::async_runtime::block_on(super::ffmpeg_available()) {
            eprintln!("ffmpeg not on PATH: skipped");
            return;
        }
        // A 1×1 PNG, shown for 15 frames, then again for 30: 1.5 s.
        let png = [137u8, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0, 144, 119, 83, 222, 0, 0, 0, 12, 73, 68, 65, 84, 8, 215, 99, 248, 207, 192, 0, 0, 3, 1, 1, 0, 201, 254, 146, 239, 0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130];
        let dir = std::env::temp_dir().join(format!("colabo-ffmpeg-{}", uuid::Uuid::new_v4().simple()));
        std::fs::create_dir_all(&dir).unwrap();
        let out = dir.join("a.mp4");
        super::encode_with_ffmpeg(&out, &[png, png].concat(), &[(png.len(), 15), (png.len(), 30)]).unwrap();
        let probe = std::process::Command::new("ffprobe")
            .args(["-v", "error", "-show_entries", "format=duration:stream=codec_name,width,height,nb_frames", "-of", "csv=p=0"]).arg(&out).output();
        if let Ok(p) = probe {
            let text = String::from_utf8_lossy(&p.stdout).to_string();
            assert!(text.contains("h264,1920,1080,45"), "{text}");
            let seconds: f64 = text.lines().last().unwrap().trim().parse().unwrap();
            assert!((seconds - 1.5).abs() < 0.1, "{seconds}");
        }
        assert!(super::encode_with_ffmpeg(&out, &png, &[(png.len() + 1, 1)]).is_err());
        let _ = std::fs::remove_dir_all(&dir);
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
        write_bytes(&path, b"first").unwrap();
        write_bytes(&path, b"second").unwrap();
        assert_eq!(std::fs::read(dir.join("deck.colabo")).unwrap(), b"second");
        assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 1);
        let short = std::env::temp_dir().join(format!("colabo-sep-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&short).unwrap();
        let mixed = format!("{}/slide-01.png", short.display());
        write_bytes(&mixed, b"png").unwrap();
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
        write_bytes(&path, &[0, 255, 42]).unwrap();
        assert_eq!(std::fs::read(&path).unwrap(), [0, 255, 42]);
        write_bytes(&path, &[1]).unwrap();
        assert_eq!(std::fs::read(&path).unwrap(), [1]);
        assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 1);
        std::fs::remove_dir_all(dir).unwrap();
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
        assert!(write_bytes(&path, b"x").unwrap_err().contains("file type is not allowed"));
        assert!(write_bytes("relative.colabo", b"x").unwrap_err().contains("path must be absolute"));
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
        write_bytes(&path, b"deck").unwrap();
        assert_eq!(std::fs::read(&path).unwrap(), b"deck");
        assert_eq!(std::fs::read(&foreign).unwrap(), b"not ours");
        assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 2);
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn failed_rename_removes_the_tmp_file() {
        // The target is a non-empty directory, so the write succeeds and the rename fails.
        let dir = std::env::temp_dir().join(format!("colabo-write-{}", std::process::id()));
        let target = dir.join("out.pdf");
        std::fs::create_dir_all(target.join("child")).unwrap();
        let path = target.display().to_string();
        assert!(write_bytes(&path, &[1, 2, 3]).is_err());
        let names: Vec<_> = std::fs::read_dir(&dir).unwrap().map(|e| e.unwrap().file_name()).collect();
        assert_eq!(names, vec![std::ffi::OsString::from("out.pdf")]);
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
