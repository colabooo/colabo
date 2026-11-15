/// Human CLI commands share the parent's console; MCP and GUI startup never call this.
#[cfg(windows)]
pub fn attach_for_cli() {
    use std::ffi::c_void;

    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn AttachConsole(process_id: u32) -> i32;
        fn GetStdHandle(kind: u32) -> *mut c_void;
        fn GetHandleInformation(handle: *mut c_void, flags: *mut u32) -> i32;
        fn SetStdHandle(kind: u32, handle: *mut c_void) -> i32;
    }

    // SAFETY: these calls use process-owned handles and valid stack output pointers.
    unsafe {
        let saved = [-10_i32 as u32, -11_i32 as u32, -12_i32 as u32].map(|kind| {
            let handle = GetStdHandle(kind);
            let mut flags = 0;
            let valid = !handle.is_null()
                && handle != -1_isize as *mut c_void
                && GetHandleInformation(handle, &mut flags) != 0;
            (kind, handle, valid)
        });
        if AttachConsole(u32::MAX) != 0 {
            // Attaching may replace the standard handle table; keep inherited pipes/files.
            for (kind, handle, valid) in saved {
                if valid {
                    SetStdHandle(kind, handle);
                }
            }
        }
    }
}

#[cfg(not(windows))]
pub fn attach_for_cli() {}
