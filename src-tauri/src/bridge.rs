use std::collections::HashMap;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::mpsc::{Sender, channel};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde_json::{Value, json};
use crate::contract::CONTRACT;
use tauri::ipc::{InvokeBody, Request as IpcRequest, Response as IpcResponse};
use tauri::{AppHandle, Emitter, Manager, State};
use tiny_http::{Header, Request, Response, Server};

/// A call the bridge waits on; `started` once the editor took it from its queue. `payload`: the event that asked the
/// page for it, sent again to a reloaded page while the call has not started (it never ran, so it can run there).
struct Pending {
    tx: Sender<Value>,
    started: bool,
    payload: Value,
}

#[derive(Default)]
pub struct Bridge {
    pending: Mutex<HashMap<String, Pending>>,
    ready: AtomicBool,
    /// The app shows a startup dialog (unsaved-change recovery) and calls wait for the user's answer.
    waiting: AtomicBool,
    /// The editor's state carried over a page reload the editor asked for (`ai_recycle`), until the new page takes it.
    carried: Mutex<Option<Vec<u8>>>,
    /// The web process ended on its own: the reloaded page restores the recovery draft without asking.
    crashed: AtomicBool,
    /// When the web process last ended on its own (not by a recycle).
    last_crash: Mutex<Option<Instant>>,
    /// It ended again within `CRASH_LOOP_WINDOW`: the deck itself may kill the page, so the draft is asked about.
    crashed_again: AtomicBool,
}

/// Two crashes this close together read as a loop the restored draft may cause.
#[cfg(any(target_os = "macos", test))]
const CRASH_LOOP_WINDOW: Duration = Duration::from_secs(60);

/// What an agent is told when the page's web process ends under its call. Only macOS reports that (main.rs).
#[cfg(any(target_os = "macos", test))]
const WEB_PROCESS_GONE: &str = "app_reloaded: Colabo's page stopped while this call ran (its web process ended, for example out of memory) and is reloading with the unsaved work restored; this call's result is lost. Call outline to see the deck, then retry";

/// What a reloading page picks up (`ai_resume`).
#[derive(Debug, PartialEq)]
enum Resume {
    Carried(Vec<u8>),
    Crashed,
    CrashedAgain,
    Nothing,
}

impl Bridge {
    /// Why tool calls cannot run yet as (code, error), or None once the editor listens.
    fn unavailable(&self) -> Option<(&'static str, &'static str)> {
        if self.ready.load(Ordering::SeqCst) {
            None
        } else if self.waiting.load(Ordering::SeqCst) {
            Some(("app_waiting_for_user", "app_waiting_for_user: Colabo is showing a dialog asking whether to recover unsaved changes. Ask the user to answer it in the Colabo window, then retry"))
        } else {
            Some(("app_starting", "app_starting"))
        }
    }

    /// A (re)loading webview has lost its listener: calls it had started fail now (they would only time out); calls it
    /// had not started wait for the new page (`unstarted`).
    fn drain(&self) {
        fail_started(&mut self.pending.lock().unwrap(), "app_reloaded: the app reloaded; retry the call");
    }

    /// The events of the calls waiting that no page has started, for a page that just started listening.
    fn unstarted(&self) -> Vec<Value> {
        self.pending.lock().unwrap().values().filter(|p| !p.started).map(|p| p.payload.clone()).collect()
    }

    /// The web process ended (wry would only reload the page, leaving the call in flight to wait out its two minutes):
    /// the calls it was running fail now, new ones are told the app is starting until the reloaded page listens.
    #[cfg(any(target_os = "macos", test))]
    pub fn terminated(&self) {
        self.terminated_at(Instant::now());
    }

    #[cfg(any(target_os = "macos", test))]
    fn terminated_at(&self, now: Instant) {
        eprintln!("colabo: the page's web process ended; reloading the page");
        let mut pending = self.pending.lock().unwrap();
        self.ready.store(false, Ordering::SeqCst);
        self.crashed.store(true, Ordering::SeqCst);
        // A recycle has handed its state over first: it ends the process on purpose and is no crash.
        if self.carried.lock().unwrap().is_none() {
            let mut last = self.last_crash.lock().unwrap();
            self.crashed_again.store(last.is_some_and(|t| now.duration_since(t) < CRASH_LOOP_WINDOW), Ordering::SeqCst);
            *last = Some(now);
        }
        fail_started(&mut pending, WEB_PROCESS_GONE);
    }

    /// The editor reloads its page (`carried`: its state for the new page). Refused while a call is running; calls
    /// waiting that it has not started go to the new page, and new ones are told the app is starting (`colabo mcp`
    /// retries) until it listens. Checked and set under the lock `route` registers calls under.
    fn recycle(&self, carried: Vec<u8>) -> bool {
        let pending = self.pending.lock().unwrap();
        if pending.values().any(|p| p.started) || !self.ready.load(Ordering::SeqCst) {
            return false;
        }
        self.ready.store(false, Ordering::SeqCst);
        eprintln!("colabo: the page hands over its state ({} KB) to be reloaded", carried.len() / 1024);
        *self.carried.lock().unwrap() = Some(carried);
        true
    }

    fn resume(&self) -> Resume {
        match self.carried.lock().unwrap().take() {
            // A recycle ends the process on purpose: the page comes back with its state, not as after a crash.
            Some(bytes) => {
                self.crashed.store(false, Ordering::SeqCst);
                self.crashed_again.store(false, Ordering::SeqCst);
                Resume::Carried(bytes)
            }
            None if self.crashed.swap(false, Ordering::SeqCst) => {
                if self.crashed_again.swap(false, Ordering::SeqCst) { Resume::CrashedAgain } else { Resume::Crashed }
            }
            None => Resume::Nothing,
        }
    }

    /// The editor may run the call only while the bridge still waits for it and no page started it already (one sent
    /// again to a reloaded page arrives twice when the reload is called off); a call given up on never runs late.
    fn start(&self, rid: &str) -> bool {
        self.pending.lock().unwrap().get_mut(rid).is_some_and(|p| !std::mem::replace(&mut p.started, true))
    }

    /// Stops waiting for a call: its result if it came just now, else the timeout error saying whether it ran.
    fn give_up(&self, rid: &str, rx: &std::sync::mpsc::Receiver<Value>) -> (u16, Value) {
        let started = self.pending.lock().unwrap().remove(rid).is_some_and(|p| p.started);
        match rx.try_recv() {
            Ok(v) => (200, v),
            Err(_) => fail(504, timeout_error(started, CONTRACT.bridge_timeout_secs)),
        }
    }
}

fn fail_started(pending: &mut HashMap<String, Pending>, error: &str) {
    pending.retain(|_, p| {
        if p.started {
            let _ = p.tx.send(json!({ "ok": false, "error": error }));
        }
        !p.started
    });
}

/// Agents go by the app_timeout prefix; the rest says whether the call can still change the deck.
fn timeout_error(started: bool, secs: u64) -> String {
    if started {
        format!("app_timeout: still running: Colabo started this call but it did not finish within {secs} s. It may still complete, so do not resend it blindly; call outline (it does not wait for running work), whose first lines say what is still running and how a call that timed out ended")
    } else {
        format!("app_timeout: not run: the call waited {secs} s in Colabo's queue behind earlier work and was cancelled; it will not run later. Call outline to see the deck, then retry")
    }
}

/// Keeps macOS App Nap off while an agent call is in flight: with the window covered or the screen locked,
/// macOS would otherwise throttle the app's timers and event handling and stretch the call to minutes.
#[cfg(target_os = "macos")]
struct Awake(objc2::rc::Retained<objc2::runtime::AnyObject>);

#[cfg(target_os = "macos")]
fn awake() -> Option<Awake> {
    use objc2::{class, msg_send, rc::Retained, runtime::AnyObject};
    // NSActivityUserInitiatedAllowingIdleSystemSleep: no App Nap, but the machine may still sleep.
    // (0x00FF_FFFF is NSActivityUserInitiated, which also holds off idle system sleep: bit 20.)
    const OPTIONS: u64 = 0x00FF_FFFF & !(1 << 20);
    objc2::rc::autoreleasepool(|_| unsafe {
        let info: *mut AnyObject = msg_send![class!(NSProcessInfo), processInfo];
        let reason: *mut AnyObject = msg_send![class!(NSString), stringWithUTF8String: c"Agent tool call".as_ptr()];
        let activity: Option<Retained<AnyObject>> = msg_send![info, beginActivityWithOptions: OPTIONS, reason: reason];
        activity.map(Awake)
    })
}

#[cfg(target_os = "macos")]
impl Drop for Awake {
    fn drop(&mut self) {
        use objc2::{class, msg_send, runtime::AnyObject};
        objc2::rc::autoreleasepool(|_| unsafe {
            let info: *mut AnyObject = msg_send![class!(NSProcessInfo), processInfo];
            let _: () = msg_send![info, endActivity: &*self.0];
        });
    }
}

#[cfg(not(target_os = "macos"))]
fn awake() -> Option<()> {
    None
}

fn new_token() -> String {
    uuid::Uuid::new_v4().simple().to_string()
}

/// Authenticated calls handled at once; each holds a thread for up to two minutes while the editor answers.
/// Counted only after the token check, so unauthenticated connections cannot use up the slots.
const MAX_IN_FLIGHT: usize = 8;
static IN_FLIGHT: AtomicUsize = AtomicUsize::new(0);

struct Slot(&'static AtomicUsize);

impl Drop for Slot {
    fn drop(&mut self) {
        self.0.fetch_sub(1, Ordering::SeqCst);
    }
}

fn acquire(in_flight: &'static AtomicUsize, max: usize) -> Option<Slot> {
    // Counted first; a refused slot is dropped here, which gives the count back.
    let slot = Slot(in_flight);
    (in_flight.fetch_add(1, Ordering::SeqCst) < max).then_some(slot)
}

pub fn start(app: AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    let server = Server::http("127.0.0.1:0").map_err(|e| e.to_string())?;
    let port = server.server_addr().to_ip().ok_or("bridge: no ip address")?.port();
    let token = new_token();
    write_session(port, &token)?;
    app.manage(Bridge::default());

    std::thread::spawn(move || {
        for req in server.incoming_requests() {
            let (app, token) = (app.clone(), token.clone());
            std::thread::spawn(move || handle(&app, &token, req));
        }
    });
    Ok(())
}

pub fn session_path() -> Option<PathBuf> {
    dirs::home_dir().map(|home| home.join(".colabo").join("session.json"))
}

/// On clean exit: a session file left behind would point MCP clients at a port another process may take.
pub fn remove_session() {
    if let Some(path) = session_path() {
        remove_session_at(&path, std::process::id());
    }
}

/// Only our own file: a newer instance may have replaced it.
fn remove_session_at(path: &Path, pid: u32) {
    let ours = std::fs::read_to_string(path)
        .ok()
        .and_then(|raw| serde_json::from_str::<Value>(&raw).ok())
        .is_some_and(|session| session["pid"] == pid);
    if ours {
        let _ = std::fs::remove_file(path);
    }
}

fn write_session(port: u16, token: &str) -> std::io::Result<()> {
    write_session_at(&session_path().ok_or(std::io::ErrorKind::NotFound)?, port, token)
}

/// Published whole (a fresh private file renamed over the old one), so `colabo mcp` never reads it half-written.
fn write_session_at(path: &Path, port: u16, token: &str) -> std::io::Result<()> {
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir)?;
    }
    let body = json!({ "port": port, "token": token, "pid": std::process::id() }).to_string();
    let tmp = path.with_file_name(format!("session-{}.tmp", new_token()));
    let mut opts = std::fs::OpenOptions::new();
    opts.write(true).create_new(true);
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::mode(&mut opts, 0o600);
    let mut f = opts.open(&tmp)?;
    let result = (|| {
        f.write_all(body.as_bytes())?;
        f.sync_all()?;
        drop(f);
        crate::files::replace_file(&tmp, path)
    })();
    if result.is_err() {
        let _ = std::fs::remove_file(&tmp);
    }
    result
}

fn handle(app: &AppHandle, token: &str, mut req: Request) {
    let reply = route(app, token, &mut req);
    respond(req, reply);
}

fn respond(req: Request, (status, body): (u16, Value)) {
    let header = Header::from_bytes("Content-Type", "application/json").unwrap();
    let _ = req.respond(Response::from_string(body.to_string()).with_status_code(status).with_header(header));
}

fn fail(status: u16, error: impl Into<String>) -> (u16, Value) {
    (status, json!({ "ok": false, "error": error.into() }))
}

/// A refusal `colabo mcp` acts on: it goes by `code`; `error` is the text the agent sees.
fn refuse(code: &str, error: &str) -> (u16, Value) {
    (503, json!({ "ok": false, "code": code, "error": error }))
}

// Constant-time compare so the token cannot be guessed byte by byte from timing.
fn same(a: &[u8], b: &[u8]) -> bool {
    a.len() == b.len() && a.iter().zip(b).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

fn route(app: &AppHandle, token: &str, req: &mut Request) -> (u16, Value) {
    if req.method() != &tiny_http::Method::Post || req.url() != "/call" {
        return fail(404, "not_found");
    }
    let expected = format!("Bearer {token}");
    let authed = req
        .headers()
        .iter()
        .any(|h| h.field.equiv("Authorization") && same(h.value.as_str().as_bytes(), expected.as_bytes()));
    if !authed {
        return fail(401, "unauthorized");
    }
    let Some(_slot) = acquire(&IN_FLIGHT, MAX_IN_FLIGHT) else {
        return refuse("app_busy", "app_busy: too many tool calls in flight; retry when one finishes");
    };

    let mut raw = Vec::new();
    if let Err(e) = req.as_reader().take(CONTRACT.max_request_bytes + 1).read_to_end(&mut raw) {
        return fail(400, format!("bad_request: {e}"));
    }
    if raw.len() as u64 > CONTRACT.max_request_bytes {
        return fail(413, "too_large");
    }
    let body: Value = match serde_json::from_slice(&raw) {
        Ok(v) => v,
        Err(e) => return fail(400, format!("bad_request: {e}")),
    };
    let Some(tool) = body.get("tool").and_then(Value::as_str) else {
        return fail(400, "bad_request: 'tool' must be a string");
    };
    let args = match body.get("args") {
        None | Some(Value::Null) => json!({}),
        Some(v @ Value::Object(_)) => v.clone(),
        Some(_) => return fail(400, "bad_request: 'args' must be an object"),
    };

    let mut payload = request_payload(tool, args, &body);

    let bridge = app.state::<Bridge>();
    let rid = new_token();
    let (tx, rx) = channel();
    {
        // Under the lock `recycle` checks: a call is either registered before a page reload starts, or refused.
        let mut pending = bridge.pending.lock().unwrap();
        if let Some((code, error)) = bridge.unavailable() {
            return refuse(code, error);
        }
        payload["rid"] = json!(rid);
        pending.insert(rid.clone(), Pending { tx, started: false, payload: payload.clone() });
    }
    let _awake = awake();
    let result = match app.emit("ai-request", payload) {
        Err(e) => fail(500, format!("emit failed: {e}")),
        Ok(()) => match rx.recv_timeout(Duration::from_secs(CONTRACT.bridge_timeout_secs)) {
            Ok(v) => (200, v),
            Err(_) => return bridge.give_up(&rid, &rx),
        },
    };
    bridge.pending.lock().unwrap().remove(&rid);
    result
}

/// The event body for the app; a client or session that is no string is dropped, not refused.
fn request_payload(tool: &str, args: Value, body: &Value) -> Value {
    let mut payload = json!({ "tool": tool, "args": args });
    for key in ["client", "session"] {
        if let Some(v) = body[key].as_str() {
            payload[key] = json!(v);
        }
    }
    payload
}

#[tauri::command]
pub fn ai_ready(app: AppHandle, bridge: State<Bridge>) {
    bridge.drain();
    bridge.carried.lock().unwrap().take(); // a reload that did not happen (the editor changed meanwhile), or one taken
    bridge.ready.store(true, Ordering::SeqCst);
    // Calls the old page never started (it reloaded first) run here.
    let waiting = bridge.unstarted();
    eprintln!("colabo: the page listens; {} waiting call(s) sent to it", waiting.len());
    for payload in waiting {
        if let Err(e) = app.emit("ai-request", payload) {
            eprintln!("colabo: could not send a waiting call to the page: {e}");
        }
    }
}

/// The editor asks to reload its page between calls, handing over its state (raw bytes); false: a call is waiting.
#[tauri::command]
pub fn ai_recycle(request: IpcRequest<'_>, bridge: State<Bridge>) -> Result<bool, String> {
    let InvokeBody::Raw(data) = request.body() else {
        return Err("expected raw state bytes".into());
    };
    Ok(bridge.recycle(data.clone()))
}

/// For a page starting: the state carried over a recycle (bytes), "crashed" after the web process ended,
/// "crashed_again" when it ended twice within a minute (the page asks before restoring), else null.
#[tauri::command]
pub fn ai_resume(bridge: State<Bridge>) -> IpcResponse {
    match bridge.resume() {
        Resume::Carried(bytes) => IpcResponse::new(bytes),
        Resume::Crashed => IpcResponse::new("\"crashed\"".to_owned()),
        Resume::CrashedAgain => IpcResponse::new("\"crashed_again\"".to_owned()),
        Resume::Nothing => IpcResponse::new("null".to_owned()),
    }
}

/// The page's web process (its pid), from the WKWebView; None where unknown.
#[cfg(target_os = "macos")]
fn web_pid(webview: &tauri::Webview) -> Option<i32> {
    let (tx, rx) = channel();
    webview
        .with_webview(move |w| {
            use objc2::{msg_send, runtime::AnyObject, sel};
            let view = w.inner() as *mut AnyObject;
            // SAFETY: `inner` is the live WKWebView on the main thread; the private selector is checked first.
            let pid: i32 = unsafe {
                let known: bool = msg_send![view, respondsToSelector: sel!(_webProcessIdentifier)];
                if known { msg_send![view, _webProcessIdentifier] } else { 0 }
            };
            let _ = tx.send(pid);
        })
        .ok()?;
    rx.recv_timeout(Duration::from_secs(2)).ok().filter(|p| *p > 0)
}

/// The page's web process footprint in MB (what WebKit's own memory limit goes by); None where unknown.
#[tauri::command]
pub async fn web_footprint(webview: tauri::Webview) -> Option<u64> {
    #[cfg(target_os = "macos")]
    {
        let pid = web_pid(&webview)?;
        let mut info: libc::rusage_info_v0 = unsafe { std::mem::zeroed() };
        // SAFETY: a v0 buffer for the v0 flavour.
        let ok = unsafe { libc::proc_pid_rusage(pid, libc::RUSAGE_INFO_V0, &mut info as *mut _ as *mut libc::rusage_info_t) } == 0;
        ok.then_some(info.ri_phys_footprint / (1024 * 1024))
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = webview;
        None
    }
}

/// Ends the page's web process once the page has handed its state over (`ai_recycle`): a reload alone keeps the same
/// process and what WebKit holds in it. The termination handler then loads the page in a new one. False: no process
/// to end (the page reloads itself instead).
#[tauri::command]
pub async fn web_restart(webview: tauri::Webview) -> bool {
    #[cfg(target_os = "macos")]
    {
        let Some(pid) = web_pid(&webview) else { return false };
        eprintln!("colabo: ending web process {pid} to free its memory (the page's state is carried over)");
        // SAFETY: a plain signal to the page's own web content process.
        unsafe { libc::kill(pid, libc::SIGKILL) == 0 }
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = webview;
        false
    }
}

#[tauri::command]
pub fn ai_not_ready(bridge: State<Bridge>) {
    bridge.drain();
    bridge.ready.store(false, Ordering::SeqCst);
}

#[tauri::command]
pub fn ai_waiting(bridge: State<Bridge>, waiting: bool) {
    bridge.waiting.store(waiting, Ordering::SeqCst);
}

/// Whether the editor may run this call now (false: the bridge already answered app_timeout).
#[tauri::command]
pub fn ai_start(bridge: State<Bridge>, rid: String) -> bool {
    bridge.start(&rid)
}

/// Whether the caller still waited for this result (false: it was told app_timeout).
#[tauri::command]
pub fn ai_respond(bridge: State<Bridge>, rid: String, result: Value) -> bool {
    bridge.pending.lock().unwrap().get(&rid).is_some_and(|p| p.tx.send(result).is_ok())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn in_flight_calls_are_capped_until_one_finishes() {
        static COUNT: AtomicUsize = AtomicUsize::new(0);
        let mut slots: Vec<_> = (0..3).map(|_| acquire(&COUNT, 3).unwrap()).collect();
        assert!(acquire(&COUNT, 3).is_none());
        slots.pop();
        assert!(acquire(&COUNT, 3).is_some());
        drop(slots);
        assert_eq!(COUNT.load(Ordering::SeqCst), 0);
    }

    #[test]
    fn app_nap_is_held_off_for_a_call_and_released_after() {
        let first = awake();
        let second = awake(); // calls overlap
        #[cfg(target_os = "macos")]
        assert!(first.is_some() && second.is_some());
        let _ = (first, second); // releases both; `drop` of the `Option<()>` stand-in is a clippy error off macOS
    }

    #[test]
    fn a_reload_fails_the_calls_it_was_running_and_keeps_the_others_for_the_new_page() {
        let bridge = Bridge::default();
        let (tx, rx) = channel();
        let (tx2, rx2) = channel();
        bridge.pending.lock().unwrap().insert("r1".into(), Pending { tx, started: true, payload: json!({"rid": "r1"}) });
        bridge.pending.lock().unwrap().insert("r2".into(), Pending { tx: tx2, started: false, payload: json!({"rid": "r2", "tool": "render"}) });
        bridge.drain();
        assert_eq!(rx.recv().unwrap()["error"], "app_reloaded: the app reloaded; retry the call");
        assert!(rx2.try_recv().is_err(), "a call no page started is not failed");
        assert_eq!(bridge.unstarted(), vec![json!({"rid": "r2", "tool": "render"})]);
        assert!(bridge.start("r2"));
        assert!(bridge.unstarted().is_empty(), "once started it is not sent again");
        assert!(!bridge.start("r2"), "nor run twice");
    }

    #[test]
    fn a_timed_out_call_says_whether_it_ran_and_never_starts_late() {
        let bridge = Bridge::default();
        let wait = |rid: &str| {
            let (tx, rx) = channel();
            bridge.pending.lock().unwrap().insert(rid.into(), Pending { tx, started: false, payload: json!({}) });
            rx
        };
        let queued = wait("queued");
        let (status, body) = bridge.give_up("queued", &queued);
        assert_eq!(status, 504);
        assert!(body["error"].as_str().unwrap().starts_with("app_timeout: not run: "));
        assert!(!bridge.start("queued"), "a call given up on is dropped when the editor reaches it");

        let running = wait("running");
        assert!(bridge.start("running"));
        let (_, body) = bridge.give_up("running", &running);
        assert!(body["error"].as_str().unwrap().starts_with("app_timeout: still running: "));

        // The result landing as the wait ends is passed on, not reported as a timeout.
        let late = wait("late");
        bridge.pending.lock().unwrap()["late"].tx.send(json!({ "ok": true })).unwrap();
        assert_eq!(bridge.give_up("late", &late), (200, json!({ "ok": true })));
        assert!(bridge.pending.lock().unwrap().is_empty());
    }

    #[test]
    fn a_web_process_that_ends_fails_its_calls_at_once_and_the_new_page_restores_without_asking() {
        let bridge = Bridge::default();
        bridge.ready.store(true, Ordering::SeqCst);
        let (tx, rx) = channel();
        bridge.pending.lock().unwrap().insert("r1".into(), Pending { tx, started: true, payload: json!({}) });
        let (tx2, _rx2) = channel();
        bridge.pending.lock().unwrap().insert("r2".into(), Pending { tx: tx2, started: false, payload: json!({"rid": "r2"}) });
        bridge.terminated();
        assert_eq!(rx.recv_timeout(Duration::from_millis(10)).unwrap()["error"], WEB_PROCESS_GONE);
        assert_eq!(bridge.unstarted(), vec![json!({"rid": "r2"})], "the queued call runs on the reloaded page");
        assert_eq!(bridge.unavailable(), Some(("app_starting", "app_starting")), "new calls are retried by colabo mcp, not sent to a dead page");
        assert_eq!(bridge.resume(), Resume::Crashed);
        assert_eq!(bridge.resume(), Resume::Nothing, "taken once");
    }

    #[test]
    fn a_recycle_waits_for_no_running_call_and_hands_its_state_to_the_next_page_once() {
        let bridge = Bridge::default();
        assert!(!bridge.recycle(vec![1]), "not while the page is not listening");
        bridge.ready.store(true, Ordering::SeqCst);
        let (tx, _rx) = channel();
        bridge.pending.lock().unwrap().insert("r1".into(), Pending { tx, started: true, payload: json!({}) });
        assert!(!bridge.recycle(vec![1]), "a call is running: it would be lost with the page");
        assert!(bridge.ready.load(Ordering::SeqCst));
        bridge.pending.lock().unwrap().get_mut("r1").unwrap().started = false;
        assert!(bridge.recycle(vec![7, 8]), "a call not started yet goes to the new page");
        assert_eq!(bridge.unavailable(), Some(("app_starting", "app_starting")));
        bridge.terminated(); // the recycle ends the process on purpose
        assert_eq!(bridge.resume(), Resume::Carried(vec![7, 8]));
        assert!(!bridge.crashed.load(Ordering::SeqCst), "the next page load is not taken for a crash");
        assert_eq!(bridge.resume(), Resume::Nothing);
    }

    #[test]
    fn a_second_crash_within_a_minute_is_reported_once_so_the_page_asks_before_restoring() {
        let bridge = Bridge::default();
        let t0 = Instant::now();
        let s = Duration::from_secs;
        bridge.terminated_at(t0);
        assert_eq!(bridge.resume(), Resume::Crashed, "one crash restores silently as before");
        bridge.terminated_at(t0 + s(30));
        assert_eq!(bridge.resume(), Resume::CrashedAgain);
        assert_eq!(bridge.resume(), Resume::Nothing, "taken once");
        bridge.terminated_at(t0 + s(100));
        assert_eq!(bridge.resume(), Resume::Crashed, "70 s after the last crash");

        // A recycle between crashes is not counted.
        bridge.ready.store(true, Ordering::SeqCst);
        assert!(bridge.recycle(vec![1]));
        bridge.terminated_at(t0 + s(110));
        assert_eq!(bridge.resume(), Resume::Carried(vec![1]));
        bridge.terminated_at(t0 + s(120));
        assert_eq!(bridge.resume(), Resume::CrashedAgain, "20 s after the crash at 100 s; the recycle at 110 s is no crash");

        // Recycles instead of crashes are not counted either.
        let bridge = Bridge::default();
        for i in 0..2 {
            bridge.ready.store(true, Ordering::SeqCst);
            assert!(bridge.recycle(vec![i]));
            bridge.terminated_at(t0 + s(i as u64));
            assert_eq!(bridge.resume(), Resume::Carried(vec![i]));
        }
        bridge.terminated_at(t0 + s(2));
        assert_eq!(bridge.resume(), Resume::Crashed);
    }

    #[test]
    fn unavailable_says_why_until_ready() {
        let bridge = Bridge::default();
        assert_eq!(bridge.unavailable(), Some(("app_starting", "app_starting")));
        bridge.waiting.store(true, Ordering::SeqCst);
        let (code, error) = bridge.unavailable().unwrap();
        assert_eq!(code, "app_waiting_for_user");
        assert!(error.starts_with("app_waiting_for_user: "));
        bridge.waiting.store(false, Ordering::SeqCst);
        bridge.ready.store(true, Ordering::SeqCst);
        assert_eq!(bridge.unavailable(), None);
    }


    #[test]
    fn exit_removes_only_this_process_session_file() {
        let dir = std::env::temp_dir().join(format!("colabo-session-{}", uuid::Uuid::new_v4()));
        let path = dir.join("session.json");
        write_session_at(&path, 1, "old").unwrap();
        write_session_at(&path, 4242, "tok").unwrap();
        #[cfg(unix)]
        assert_eq!(std::os::unix::fs::PermissionsExt::mode(&std::fs::metadata(&path).unwrap().permissions()) & 0o777, 0o600);
        assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 1, "no temporary file is left behind");
        let session: Value = serde_json::from_str(&std::fs::read_to_string(&path).unwrap()).unwrap();
        assert_eq!(session, json!({ "port": 4242, "token": "tok", "pid": std::process::id() }));
        remove_session_at(&path, std::process::id().wrapping_add(1));
        assert!(path.exists(), "another instance's session must stay");
        remove_session_at(&path, std::process::id());
        assert!(!path.exists());
        remove_session_at(&path, std::process::id()); // already gone: nothing to do
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn request_payload_keeps_only_a_string_client_and_session() {
        let p = |body: Value| request_payload("t", json!({"a": 1}), &body);
        assert_eq!(p(json!({})), json!({"tool": "t", "args": {"a": 1}}));
        assert_eq!(p(json!({"client": "claude", "session": "s1"})), json!({"tool": "t", "args": {"a": 1}, "client": "claude", "session": "s1"}));
        assert_eq!(p(json!({"client": 42, "session": null})), json!({"tool": "t", "args": {"a": 1}}));
        assert_eq!(p(json!({"client": {"name": "x"}})), json!({"tool": "t", "args": {"a": 1}}));
    }
}
