use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, RunEvent, State, Window, WindowEvent};

/// How long the page has to say it got a close request before the app exits without it (dead, hung or reloading page).
const CLOSE_ACK_TIMEOUT: Duration = Duration::from_secs(3);

#[derive(Default)]
pub struct CloseState {
    approved: AtomicBool,
    /// Close requests sent to the page so far, and the count when it last acknowledged one (`close_ack`).
    requested: AtomicU64,
    acked: AtomicU64,
}

impl CloseState {
    fn approve(&self) {
        self.approved.store(true, Ordering::SeqCst);
    }

    /// A new close request; its number for `unanswered`.
    fn request(&self) -> u64 {
        self.requested.fetch_add(1, Ordering::SeqCst) + 1
    }

    fn ack(&self) {
        self.acked.fetch_max(self.requested.load(Ordering::SeqCst), Ordering::SeqCst);
    }

    fn unanswered(&self, request: u64) -> bool {
        self.acked.load(Ordering::SeqCst) < request
    }
}

/// The page is asked to close (`emit`: by an app-close-requested event; the window's own close event needs none). If it
/// does not acknowledge within the timeout, the app exits as finish_close would: the recovery draft keeps the work.
fn watch_close(app: &AppHandle, emit: bool) {
    let request = app.state::<CloseState>().request();
    if emit {
        let _ = app.emit("app-close-requested", ());
    }
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(CLOSE_ACK_TIMEOUT);
        let state = app.state::<CloseState>();
        if state.unanswered(request) {
            eprintln!("colabo: the page did not answer the close request; exiting");
            state.approve();
            app.exit(0);
        }
    });
}

/// Quit from AppKit or an exit request: the page decides, or the app exits if it cannot.
pub fn request_close(app: &AppHandle) {
    watch_close(app, true);
}

/// The window's close button: Tauri holds the close for the page's listener (one left by a page that died or reloaded
/// still counts), so the same timeout applies.
pub fn on_window_event(window: &Window, event: &WindowEvent) {
    if matches!(event, WindowEvent::CloseRequested { .. }) && window.label() == "main" {
        watch_close(window.app_handle(), false);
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
        route_exit(&app.state::<CloseState>(), app.get_webview_window("main").is_some(), || api.prevent_exit(), || request_close(app));
    }
}

/// The page got a close request (before it prompts or saves), so the app waits for its decision.
#[tauri::command]
pub fn close_ack(state: State<CloseState>) {
    state.ack();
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

    #[test]
    fn a_close_request_the_page_does_not_acknowledge_is_left_to_the_timeout() {
        let state = CloseState::default();
        let first = state.request();
        assert!(state.unanswered(first), "no acknowledgement: the app exits after the timeout");
        state.ack();
        assert!(!state.unanswered(first), "acknowledged: the page decides, however long its prompt stays open");
        let second = state.request();
        assert!(state.unanswered(second), "an earlier acknowledgement does not answer a later request");
        assert!(!state.unanswered(first));
        state.ack();
        assert!(!state.unanswered(second));
    }

}
