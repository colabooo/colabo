//! `colabo.com`, the console front for the window-subsystem `colabo.exe` on Windows.
//!
//! cmd and PowerShell do not wait for a window-subsystem program: the prompt returns before its
//! output and its exit code is lost. Both resolve `colabo` to `colabo.com` before `colabo.exe`
//! (PATHEXT order), and they wait for this console program. It runs `colabo.exe` from its own
//! folder with the same arguments and standard handles, waits, and returns its exit code.

use std::ffi::OsStr;

/// How `colabo.exe` treats its first argument; this must follow the dispatch in src-tauri/src/main.rs.
#[derive(Debug, PartialEq)]
enum Mode {
    /// install, uninstall, --help, -h: attaches to our console, so it gets Ctrl+C itself.
    Cli,
    /// mcp: never attaches; Ctrl+C reaches only us, and ending us must end it.
    Mcp,
    /// Anything else opens the app window, which the shell should not wait for.
    App,
}

fn mode(first: Option<&OsStr>) -> Mode {
    match first.and_then(OsStr::to_str) {
        Some("install" | "uninstall" | "--help" | "-h") => Mode::Cli,
        Some("mcp") => Mode::Mcp,
        _ => Mode::App,
    }
}

#[cfg(windows)]
fn main() {
    use std::process::{Command, Stdio};

    let args: Vec<_> = std::env::args_os().skip(1).collect();
    let exe = match std::env::current_exe() {
        Ok(path) => path.with_file_name("colabo.exe"),
        Err(e) => fail(&e.to_string()),
    };
    let mut command = Command::new(&exe);
    command.args(&args);
    let mode = mode(args.first().map(|a| a.as_os_str()));
    if mode == Mode::App {
        // Null stdio still lets Windows hand our inheritable standard handles to the app, which
        // would keep a caller's pipe open until the window closes.
        win::stop_stdio_inheritance();
        command.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
        if let Err(e) = command.spawn() {
            fail(&format!("cannot start {}: {e}", exe.display()));
        }
        return;
    }
    if mode == Mode::Cli {
        win::outlive_ctrl_c();
    }
    let child = match command.spawn() {
        Ok(child) => child,
        Err(e) => fail(&format!("cannot start {}: {e}", exe.display())),
    };
    // However we end (Ctrl+C on mcp, a closed console, a kill), colabo.exe must not outlive us.
    win::end_with_us(&child);
    let mut child = child;
    match child.wait() {
        Ok(status) => std::process::exit(status.code().unwrap_or(1)),
        Err(e) => fail(&e.to_string()),
    }
}

#[cfg(windows)]
mod win {
    use std::ffi::c_void;
    use std::os::windows::io::AsRawHandle;

    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn SetConsoleCtrlHandler(handler: Option<unsafe extern "system" fn(u32) -> i32>, add: i32) -> i32;
        fn GetStdHandle(kind: u32) -> *mut c_void;
        fn SetHandleInformation(handle: *mut c_void, mask: u32, flags: u32) -> i32;
        fn CreateJobObjectW(attributes: *const c_void, name: *const u16) -> *mut c_void;
        fn SetInformationJobObject(job: *mut c_void, class: i32, info: *const c_void, length: u32) -> i32;
        fn AssignProcessToJobObject(job: *mut c_void, process: *mut c_void) -> i32;
    }

    /// Ctrl+C reaches every process on the console; colabo.exe handles it, and we stay to return its
    /// exit code. A handler, not SetConsoleCtrlHandler(NULL, TRUE): that flag is inherited.
    pub fn outlive_ctrl_c() {
        unsafe extern "system" fn handled(_event: u32) -> i32 {
            1
        }
        // SAFETY: registers a static function that touches no state.
        unsafe {
            SetConsoleCtrlHandler(Some(handled), 1);
        }
    }

    pub fn stop_stdio_inheritance() {
        for kind in [-10_i32 as u32, -11_i32 as u32, -12_i32 as u32] {
            // SAFETY: only the inheritance flag of our own standard handle changes; invalid or
            // missing handles make the call fail harmlessly.
            unsafe {
                let handle = GetStdHandle(kind);
                if !handle.is_null() && handle != usize::MAX as *mut c_void {
                    SetHandleInformation(handle, 1, 0);
                }
            }
        }
    }

    /// Puts the child in a job that is killed when our last handle to it closes, i.e. when we exit.
    /// The job handle is deliberately leaked: it must live exactly as long as this process.
    pub fn end_with_us(child: &std::process::Child) {
        // JOBOBJECT_EXTENDED_LIMIT_INFORMATION is 144 bytes on 64-bit Windows (the only target we
        // ship); LimitFlags is the DWORD at byte 16, i.e. the low half of the third u64.
        const SIZE: usize = 144;
        const KILL_ON_JOB_CLOSE: u64 = 0x2000;
        let mut info = [0u64; SIZE / 8];
        info[2] = KILL_ON_JOB_CLOSE;
        // SAFETY: the info buffer matches the extended-limit layout and outlives the call; a failure
        // only means the child may outlive us, as it would without a job.
        unsafe {
            let job = CreateJobObjectW(std::ptr::null(), std::ptr::null());
            if job.is_null() {
                return;
            }
            if SetInformationJobObject(job, 9, info.as_ptr().cast(), SIZE as u32) != 0 {
                AssignProcessToJobObject(job, child.as_raw_handle());
            }
        }
    }
}

#[cfg(windows)]
fn fail(message: &str) -> ! {
    eprintln!("colabo: {message}");
    std::process::exit(1)
}

#[cfg(not(windows))]
fn main() {
    eprintln!("colabo-console is the Windows console front; run colabo directly");
    std::process::exit(1)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn follows_colabo_exe_dispatch() {
        let m = |a: &str| mode(Some(OsStr::new(a)));
        for cli in ["install", "uninstall", "--help", "-h"] {
            assert_eq!(m(cli), Mode::Cli, "{cli}");
        }
        assert_eq!(m("mcp"), Mode::Mcp);
        for app in ["instal", "--version", "deck.colabo", "INSTALL"] {
            assert_eq!(m(app), Mode::App, "{app}");
        }
        assert_eq!(mode(None), Mode::App);
    }
}
