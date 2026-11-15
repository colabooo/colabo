use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{AppHandle, Emitter, Manager, RunEvent, State};

#[derive(Default)]
pub struct CloseState {
    approved: AtomicBool,
}

impl CloseState {
    fn approve(&self) {
        self.approved.store(true, Ordering::SeqCst);
    }
}

// Consume approval once so the exit requested by finish_close cannot prompt recursively.
fn route_exit(state: &CloseState, editor_open: bool, prevent: impl FnOnce(), notify: impl FnOnce()) {
    if editor_open && !state.approved.swap(false, Ordering::SeqCst) {
        prevent();
        notify();
    }
}

pub fn on_event(app: &AppHandle, event: RunEvent) {
    if let RunEvent::ExitRequested { api, .. } = event {
        route_exit(&app.state::<CloseState>(), app.get_webview_window("main").is_some(), || api.prevent_exit(), || {
            let _ = app.emit("app-close-requested", ());
        });
    }
}

#[tauri::command]
pub fn finish_close(app: AppHandle, state: State<CloseState>) {
    state.approve();
    app.exit(0);
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::Cell;

    #[test]
    fn unconfirmed_application_exits_are_prevented_and_sent_to_the_editor() {
        let state = CloseState::default();
        let prevented = Cell::new(0);
        let notified = Cell::new(0);
        for _ in 0..2 {
            route_exit(&state, true, || prevented.set(prevented.get() + 1), || notified.set(notified.get() + 1));
        }
        assert_eq!(prevented.get(), 2);
        assert_eq!(notified.get(), 2);
    }

    #[test]
    fn confirmed_exit_passes_once_without_another_prompt() {
        let state = CloseState::default();
        state.approve();
        route_exit(&state, true, || panic!("confirmed exit was blocked"), || panic!("duplicate prompt"));
        let prevented = Cell::new(false);
        let notified = Cell::new(false);
        route_exit(&state, true, || prevented.set(true), || notified.set(true));
        assert!(prevented.get());
        assert!(notified.get());
    }

    #[test]
    fn exits_when_the_main_window_is_already_gone() {
        route_exit(&CloseState::default(), false, || panic!("no editor remains"), || panic!("no listener remains"));
    }

}
