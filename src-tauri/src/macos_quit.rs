use std::sync::OnceLock;
use objc2::{class, ffi, msg_send, sel, MainThreadMarker, runtime::{AnyClass, AnyObject, ClassBuilder, Sel}};
use tauri::{AppHandle, Emitter};

static APP: OnceLock<AppHandle> = OnceLock::new();

// AppKit terminate: bypasses Tauri ExitRequested; cancel it and use the same editor decision.
extern "C-unwind" fn should_terminate(_: &AnyObject, _: Sel, _: &AnyObject) -> usize {
    let _ = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        if let Some(app) = APP.get() { let _ = app.emit("app-close-requested", ()); }
    }));
    0 // NSTerminateCancel (NSApplicationTerminateReply is NSUInteger)
}

fn install_hook(delegate: &AnyClass) -> Result<(), &'static str> {
    let selector = sel!(applicationShouldTerminate:);
    if delegate.instance_method(selector).is_some() { return Err("application termination handler already exists"); }
    let mut builder = ClassBuilder::new(c"ColaboTerminationHandler", class!(NSObject)).ok_or("termination handler class already exists")?;
    // Let objc2 derive both the IMP and exact NSUInteger/object type encoding from the typed callback.
    unsafe { builder.add_method(selector, should_terminate as extern "C-unwind" fn(_, _, _) -> _); }
    let method = builder.register().instance_method(selector).ok_or("termination handler missing")?;
    // Extend the existing delegate class only; its object, ivars and other methods stay intact.
    let added = unsafe { ffi::class_addMethod(delegate as *const AnyClass as *mut AnyClass, selector, method.implementation(), ffi::method_getTypeEncoding(method)) };
    if added.as_bool() { Ok(()) } else { Err("could not install application termination handler") }
}

pub fn install(app: &AppHandle) -> Result<(), &'static str> {
    let _main = MainThreadMarker::new().ok_or("termination handler requires the main thread")?;
    let application: *mut AnyObject = unsafe { msg_send![class!(NSApplication), sharedApplication] };
    let delegate: *mut AnyObject = unsafe { msg_send![application, delegate] };
    let delegate = unsafe { delegate.as_ref() }.ok_or("application delegate missing")?;
    APP.set(app.clone()).map_err(|_| "termination handler already initialized")?;
    install_hook(delegate.class())
}

#[cfg(test)]
mod tests {
    use super::*;
    use objc2::{class, msg_send, rc::Retained, sel, runtime::{AnyObject, Sel, ClassBuilder}};

    extern "C-unwind" fn existing(_: &AnyObject, _: Sel) -> usize { 17 }

    #[test]
    fn termination_hook_cancels_appkit_quit_and_preserves_the_existing_delegate() {
        let mut builder = ClassBuilder::new(c"ColaboQuitTestDelegate", class!(NSObject)).unwrap();
        unsafe { builder.add_method(sel!(existingValue), existing as extern "C-unwind" fn(_, _) -> _); }
        let class = builder.register();
        install_hook(class).unwrap();
        let delegate: Retained<AnyObject> = unsafe { msg_send![class, new] };
        let before: usize = unsafe { msg_send![&*delegate, existingValue] };
        let reply: usize = unsafe { msg_send![&*delegate, applicationShouldTerminate: &*delegate] };
        assert_eq!(before, 17);
        assert_eq!(reply, 0); // NSTerminateCancel
        assert!(install_hook(class).is_err(), "never overwrite another termination handler");
    }
}
