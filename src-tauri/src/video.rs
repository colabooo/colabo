//! The MP4 export's fallback where the web view has no H.264 VideoEncoder: ffmpeg, when it is on PATH.
use std::fs;
use std::io::{self, Read};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::ipc::{InvokeBody, Request};

use crate::files::{checked_path, write_atomic};

const TEMP: &str = "colabo-mp4-";
/// The ffmpeg at work and its work folder, so the app's exit leaves neither.
static RUNNING: Mutex<Option<(Child, PathBuf)>> = Mutex::new(None);

/// A child process without a window: a Windows GUI app's child opens a console of its own unless told not to.
fn quiet(program: &str) -> Command {
    #[allow(unused_mut)] // Windows only
    let mut command = Command::new(program);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    command
}

fn kill(child: &mut Child) {
    // A package manager's ffmpeg.exe may be a launcher: its own child goes with it.
    #[cfg(windows)]
    let _ = quiet("taskkill").args(["/T", "/F", "/PID", &child.id().to_string()]).stdout(Stdio::null()).stderr(Stdio::null()).status();
    let _ = child.kill();
    let _ = child.wait();
}

/// Runs `command` to its end, at most `limit`; its error output in the error.
fn run(mut command: Command, dir: &Path, limit: Duration) -> Result<(), String> {
    let mut slot = RUNNING.lock().unwrap_or_else(|e| e.into_inner());
    if slot.is_some() {
        return Err("ffmpeg is already at work on another export".into());
    }
    let mut child = command.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::piped()).spawn().map_err(|e| format!("ffmpeg: {e}"))?;
    let mut pipe = child.stderr.take().expect("piped");
    *slot = Some((child, dir.to_path_buf()));
    drop(slot);
    // Read as it comes: a full pipe would stop ffmpeg.
    let errors = std::thread::spawn(move || {
        let mut all = Vec::new();
        let _ = pipe.read_to_end(&mut all);
        String::from_utf8_lossy(&all).trim().chars().take(2000).collect::<String>()
    });
    let started = Instant::now();
    let status = loop {
        let mut slot = RUNNING.lock().unwrap_or_else(|e| e.into_inner());
        let Some((child, _)) = slot.as_mut() else { return Err("Colabo is closing".into()) };
        match child.try_wait() {
            Ok(Some(status)) => {
                *slot = None;
                break status;
            }
            Ok(None) if started.elapsed() < limit => {}
            stuck => {
                kill(child);
                *slot = None;
                return Err(match stuck {
                    Err(e) => format!("ffmpeg: {e}"),
                    _ => format!("ffmpeg did not finish within {} s and was stopped", limit.as_secs()),
                });
            }
        }
        drop(slot);
        std::thread::sleep(Duration::from_millis(50));
    };
    if status.success() {
        return Ok(());
    }
    let why = errors.join().unwrap_or_default();
    Err(format!("ffmpeg failed ({status}){}{why}", if why.is_empty() { "" } else { ": " }))
}

/// On the app's exit: no ffmpeg left running, no work folder left behind.
pub fn stop() {
    if let Some((mut child, dir)) = RUNNING.lock().unwrap_or_else(|e| e.into_inner()).take() {
        kill(&mut child);
        let _ = fs::remove_dir_all(dir);
    }
}

/// On the app's start (one runs at a time): work folders an app that was ended left behind.
pub fn clean_temp() {
    for entry in fs::read_dir(std::env::temp_dir()).into_iter().flatten().flatten() {
        if entry.file_name().to_string_lossy().starts_with(TEMP) {
            let _ = fs::remove_dir_all(entry.path());
        }
    }
}

/// Whether ffmpeg answers on PATH.
#[tauri::command]
pub async fn ffmpeg_available() -> bool {
    blocking(|| available("ffmpeg")).await.unwrap_or(false)
}

fn available(program: &str) -> bool {
    let Ok(mut child) = quiet(program).arg("-version").stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).spawn() else { return false };
    let started = Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(status)) => return status.success(),
            Ok(None) if started.elapsed() < Duration::from_secs(10) => std::thread::sleep(Duration::from_millis(20)),
            _ => {
                kill(&mut child);
                return false;
            }
        }
    }
}

/// A wait of seconds or minutes: on a thread kept for such, not one of the runtime's few.
async fn blocking<T: Send + 'static>(f: impl FnOnce() -> T + Send + 'static) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(f).await.map_err(|e| e.to_string())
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

/// Encodes the MP4 export's frames with ffmpeg and writes `x-colabo-path` (replaced atomically). The body: the length
/// of a JSON list (4 bytes, little-endian), the list ([byte length, frame count] of each frame: too long for a header),
/// the PNGs back to back. Arguments are passed to ffmpeg directly, never through a shell; the work folder is a fresh
/// temp one, removed afterwards.
#[tauri::command]
pub async fn ffmpeg_mp4(request: Request<'_>) -> Result<(), String> {
    let header = request.headers().get("x-colabo-path").and_then(|v| v.to_str().ok()).ok_or("missing x-colabo-path header")?;
    let path: String = serde_json::from_str(header).map_err(|e| format!("invalid path: {e}"))?;
    checked_path(&path, &["mp4"])?;
    let InvokeBody::Raw(data) = request.body() else { return Err("expected raw frame bytes".into()) };
    let data = data.clone();
    blocking(move || {
        let (frames, pngs) = split(&data)?;
        encode("ffmpeg", &std::env::temp_dir(), Path::new(&path), pngs, &frames, None)
    })
    .await?
}

/// Each frame's [byte length, frame count].
type Frames = Vec<(usize, u64)>;

fn split(data: &[u8]) -> Result<(Frames, &[u8]), String> {
    let short = || "the frame list is cut short".to_string();
    let n = u32::from_le_bytes(data.get(..4).ok_or_else(short)?.try_into().map_err(|_| short())?) as usize;
    let list = data[4..].get(..n).ok_or_else(short)?;
    Ok((serde_json::from_slice(list).map_err(|e| format!("invalid frames: {e}"))?, &data[4 + n..]))
}

fn encode(program: &str, temp: &Path, target: &Path, data: &[u8], frames: &[(usize, u64)], limit: Option<Duration>) -> Result<(), String> {
    if frames.iter().try_fold(0usize, |t, f| t.checked_add(f.0)) != Some(data.len()) {
        return Err("frame lengths do not add up to the body".into());
    }
    let dir = temp.join(format!("{TEMP}{}", uuid::Uuid::new_v4().simple()));
    fs::create_dir(&dir).map_err(|e| format!("{}: {e}", dir.display()))?;
    let result = (|| -> Result<(), String> {
        let io = |e: io::Error| format!("{}: {e}", dir.display());
        let mut at = 0;
        for (i, (len, _)) in frames.iter().enumerate() {
            fs::write(dir.join(format!("f{i:05}.png")), &data[at..at + len]).map_err(io)?;
            at += len;
        }
        fs::write(dir.join("list.txt"), concat_list(frames, 30)).map_err(io)?;
        let out = dir.join("out.mp4");
        let seconds = frames.iter().map(|f| f.1).sum::<u64>() as f64 / 30.0;
        let mut ffmpeg = quiet(program);
        ffmpeg
            .args(["-hide_banner", "-nostdin", "-loglevel", "error", "-y", "-f", "concat", "-i", "list.txt"])
            // RGB becomes BT.601 unless told, which players show as BT.709 at this size: shifted colours.
            .args(["-vf", "fps=30:round=down,scale=1920:1080:out_color_matrix=bt709:out_range=tv,format=yuv420p,setparams=range=tv:colorspace=bt709:color_primaries=bt709:color_trc=iec61966-2-1", "-t", &format!("{seconds:.6}")])
            .args(["-c:v", "libx264", "-crf", "16", "-movflags", "+faststart"])
            .arg(&out)
            .current_dir(&dir);
        run(ffmpeg, &dir, limit.unwrap_or(Duration::from_secs(300 + 4 * seconds as u64)))?;
        write_atomic(target, &fs::read(&out).map_err(io)?)
    })();
    let _ = fs::remove_dir_all(&dir);
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    // A 1×1 PNG.
    const PNG: &[u8] = &[
        137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0, 144, 119, 83, 222, 0, 0, 0, 12, 73, 68, 65, 84, 8, 215, 99, 248, 207, 192, 0, 0, 3, 1, 1, 0, 201, 254, 146,
        239, 0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130,
    ];
    // ffmpeg runs one at a time (RUNNING): so do these.
    static ONE: Mutex<()> = Mutex::new(());

    fn folder() -> PathBuf {
        let dir = std::env::temp_dir().join(format!("colabo-video-{}", uuid::Uuid::new_v4().simple()));
        fs::create_dir_all(dir.join("work")).unwrap();
        dir
    }
    fn program(dir: &Path, windows: &str, unix: &str) -> String {
        let path = dir.join(if cfg!(windows) { "fake.cmd" } else { "fake.sh" });
        fs::write(&path, if cfg!(windows) { windows } else { unix }).unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            fs::set_permissions(&path, fs::Permissions::from_mode(0o755)).unwrap();
        }
        path.display().to_string()
    }
    fn left(dir: &Path) -> usize {
        fs::read_dir(dir.join("work")).unwrap().count()
    }

    #[test]
    fn concat_list_times_each_frame_and_repeats_the_last() {
        assert_eq!(
            concat_list(&[(10, 90), (20, 1)], 30),
            "ffconcat version 1.0\nfile f00000.png\nduration 3.000000\nfile f00001.png\nduration 0.033334\nfile f00001.png\n"
        );
    }

    #[test]
    fn the_body_is_a_list_and_the_frames() {
        let list = br#"[[2,90],[1,1]]"#;
        let body = [&(list.len() as u32).to_le_bytes()[..], list, b"abc"].concat();
        assert_eq!(split(&body).unwrap(), (vec![(2, 90), (1, 1)], &b"abc"[..]));
        for bad in [&b""[..], b"abc", &[255, 0, 0, 0, 1], &[2, 0, 0, 0, b'x', b'y']] {
            assert!(split(bad).is_err());
        }
    }

    #[test]
    fn ffmpeg_encodes_the_frames_for_their_lengths_in_the_colours_players_expect_when_it_is_on_path() {
        let _one = ONE.lock().unwrap_or_else(|e| e.into_inner());
        if !available("ffmpeg") {
            eprintln!("ffmpeg not on PATH: skipped");
            return;
        }
        let dir = folder();
        let out = dir.join("한글 a.mp4");
        encode("ffmpeg", &dir.join("work"), &out, &[PNG, PNG].concat(), &[(PNG.len(), 15), (PNG.len(), 30)], None).unwrap();
        let probe = Command::new("ffprobe")
            .args(["-v", "error", "-show_entries", "format=duration:stream=codec_name,width,height,nb_frames,pix_fmt,color_range,color_space,color_transfer", "-of", "csv=p=0"]).arg(&out).output();
        if let Ok(p) = probe {
            let text = String::from_utf8_lossy(&p.stdout).to_string();
            assert!(text.contains("h264,1920,1080,yuv420p,tv,bt709,iec61966-2-1,45"), "{text}");
            let seconds: f64 = text.lines().last().unwrap().trim().parse().unwrap();
            assert!((seconds - 1.5).abs() < 0.1, "{seconds}");
        }
        assert!(encode("ffmpeg", &dir.join("work"), &out, PNG, &[(PNG.len() + 1, 1)], None).is_err());
        // Not an image: ffmpeg's own words, and the file that was there stays as it was.
        let before = fs::read(&out).unwrap();
        let bad = encode("ffmpeg", &dir.join("work"), &out, b"not a png", &[(9, 1)], None).unwrap_err();
        assert!(bad.starts_with("ffmpeg failed"), "{bad}");
        assert_eq!(fs::read(&out).unwrap(), before);
        // A target that cannot be written.
        assert!(encode("ffmpeg", &dir.join("work"), &dir.join("none/a.mp4"), PNG, &[(PNG.len(), 1)], None).is_err());
        assert_eq!(left(&dir), 0);
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn an_ffmpeg_that_is_missing_dies_or_hangs_is_an_error_and_leaves_nothing() {
        let _one = ONE.lock().unwrap_or_else(|e| e.into_inner());
        let dir = folder();
        let out = dir.join("a.mp4");
        let run = |program: &str, limit: Option<Duration>| encode(program, &dir.join("work"), &out, PNG, &[(PNG.len(), 1)], limit).unwrap_err();
        assert!(run(&dir.join("no-such-program").display().to_string(), None).starts_with("ffmpeg: "));
        let dies = program(&dir, "@echo off\r\necho Unknown encoder 1>&2\r\nexit /b 3\r\n", "#!/bin/sh\necho Unknown encoder >&2\nexit 3\n");
        let said = run(&dies, None);
        assert!(said.starts_with("ffmpeg failed (") && said.ends_with("): Unknown encoder"), "{said}");
        let hangs = program(&dir, "@echo off\r\n:a\r\ngoto a\r\n", "#!/bin/sh\nexec sleep 60\n");
        let started = Instant::now();
        assert!(run(&hangs, Some(Duration::from_millis(700))).contains("did not finish"));
        assert!(started.elapsed() < Duration::from_secs(20));
        // The app's exit in the middle of one.
        let (work, again) = (dir.join("work"), hangs.clone());
        let target = out.clone();
        let busy = std::thread::spawn(move || encode(&again, &work, &target, PNG, &[(PNG.len(), 1)], None));
        while RUNNING.lock().unwrap().is_none() {
            std::thread::sleep(Duration::from_millis(10));
        }
        stop();
        assert!(busy.join().unwrap().is_err());
        assert!(!available(&dir.join("no-such-program").display().to_string()));
        assert!(!out.exists());
        assert_eq!(left(&dir), 0);
        fs::remove_dir_all(&dir).unwrap();
    }
}
