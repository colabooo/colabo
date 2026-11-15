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

#[cfg(windows)]
fn prevent_handle_inheritance(handle: *mut std::ffi::c_void) -> std::io::Result<()> {
    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn SetHandleInformation(handle: *mut std::ffi::c_void, mask: u32, flags: u32) -> i32;
    }
    // SAFETY: only the inheritance flag changes; the process retains its open handle.
    if unsafe { SetHandleInformation(handle, 1, 0) } == 0 {
        return Err(std::io::Error::last_os_error());
    }
    Ok(())
}

#[cfg(windows)]
pub fn prevent_stdio_inheritance() -> std::io::Result<()> {
    use std::ffi::c_void;
    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn GetStdHandle(kind: u32) -> *mut c_void;
    }
    for kind in [-10_i32 as u32, -11_i32 as u32, -12_i32 as u32] {
        // SAFETY: GetStdHandle returns the current process's standard handle without taking ownership.
        let handle = unsafe { GetStdHandle(kind) };
        if !handle.is_null() && handle != -1_isize as *mut c_void {
            prevent_handle_inheritance(handle)?;
        }
    }
    Ok(())
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;
    use std::io::{Read, Write};
    use std::os::windows::io::AsRawHandle;

    #[test]
    fn clearing_inheritance_preserves_active_pipe_io() {
        #[link(name = "kernel32")]
        unsafe extern "system" {
            fn SetHandleInformation(handle: *mut std::ffi::c_void, mask: u32, flags: u32) -> i32;
            fn GetHandleInformation(handle: *mut std::ffi::c_void, flags: *mut u32) -> i32;
        }
        let (mut reader, mut writer) = std::io::pipe().unwrap();
        let handle = writer.as_raw_handle();
        let mut flags = 0;
        // SAFETY: writer owns this valid handle and flags is a live stack output pointer.
        unsafe {
            assert_ne!(SetHandleInformation(handle, 1, 1), 0);
            assert_ne!(GetHandleInformation(handle, &mut flags), 0);
        }
        assert_ne!(flags & 1, 0);
        prevent_handle_inheritance(handle).unwrap();
        // SAFETY: the writer still owns the same open handle.
        assert_ne!(unsafe { GetHandleInformation(handle, &mut flags) }, 0);
        assert_eq!(flags & 1, 0);
        writer.write_all(b"pipe remains usable").unwrap();
        drop(writer);
        let mut bytes = Vec::new();
        reader.read_to_end(&mut bytes).unwrap();
        assert_eq!(bytes, b"pipe remains usable");
        assert!(prevent_handle_inheritance(std::ptr::null_mut()).is_err());
    }
}
