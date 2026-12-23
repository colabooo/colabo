use std::io::{BufRead, Write};
use std::process::{Command, Stdio};
use std::sync::LazyLock;
use std::time::{Duration, Instant};

use serde_json::{Value, json};

use crate::contract::CONTRACT;

const INSTRUCTIONS: &str = "Colabo is a live slide editor the user is watching. Every change you make is animated with your own cursor. Slides are 1280×720 px; coordinates are px from the top-left. Typical loop: outline → apply a small batch with a clear label → render to look at the result → fix. Never claim a slide is done without rendering it. If a call fails with user_editing or paused_by_user, the user is busy — wait or work elsewhere. If it fails with app_timeout, the error says whether it was not run (cancelled; retry) or is still running (do not resend; outline answers at once and says what is running and how a timed-out call ended). Elements the user locked (locked in the outline, and anything inside a locked group) cannot be changed, moved or deleted by apply (error locked); leave them or ask the user to unlock. If apply fails with stale, the user edited that element after you last read it: call outline or slide_get, keep their change and redo yours on top. An apply batch is validated atomically before anything changes; if playback is stopped by the user midway, earlier ops stay applied and the error says so. undo with an apply's label takes it back while it is the last change. deck_open and deck_save only take absolute paths ending in .colabo. apply returns lint warnings for the slides you changed; fix overflow, contrast, overlap and off-canvas before moving on. Call lint with no slide before declaring a deck done. Start a deck with setTheme: a preset and a recipe (plain, keynote, launch, pitch, editorial, lesson, report, ir, review), which name its layouts and rhythm. A new deck starts on theme plain and recipe plain: build it with the plain-* layouts unless the user asks for another style, and put each slide's sources in its notes. Set titles, display text and key numbers in the run font \"heading\" (the theme's heading face and weight). For a cover, statement, section, numbers, chart, image, steps or closing, insert a component (apply insertComponent; outline with components: true lists them, the user's own too), and vary layouts from slide to slide. Add motion only after a slide's content is final, sparingly (see colabo-motion); check each click with render step and each transition with render transition (0.25, 0.5, 0.75). If the user wants a file, call export (pptx to edit in PowerPoint, pdf to share, mp4 to play) and pass on any font warning.";

/// The tool catalog, rendered from src/ai/tools.ts by `npm run gen:tools`.
static TOOLS: LazyLock<Value> = LazyLock::new(|| serde_json::from_str(include_str!("../../src/shared/tools.json")).expect("src/shared/tools.json"));

/// Maps a bridge ToolResult to an MCP tools/call result.
fn map_result(r: &Value) -> Value {
    if r["ok"] != true {
        let error = r["error"].as_str().unwrap_or("unknown error");
        return json!({ "content": [{ "type": "text", "text": error }], "isError": true });
    }
    let mut content = vec![json!({ "type": "text", "text": r["text"].as_str().unwrap_or("") })];
    if let Some(image) = r["image"].as_str() {
        content.push(json!({ "type": "image", "data": image, "mimeType": "image/png" }));
    }
    json!({ "content": content })
}

/// One JSON-RPC message in, at most one response out. `call(tool, args, client)` returns a bridge ToolResult.
/// `client` is the MCP client's name, remembered from initialize.
fn dispatch(msg: &Value, client: &mut Option<String>, call: impl FnOnce(&str, &Value, Option<&str>) -> Value) -> Option<Value> {
    let id = msg.get("id")?.clone();
    let method = msg.get("method")?.as_str().unwrap_or(""); // no method: a client response, ignore it
    let params = &msg["params"];
    let result = match method {
        "initialize" => {
            *client = params["clientInfo"]["name"].as_str().map(String::from);
            json!({
                "protocolVersion": params["protocolVersion"].as_str().unwrap_or("2025-06-18"),
                "capabilities": { "tools": {} },
                "serverInfo": { "name": "colabo", "version": env!("CARGO_PKG_VERSION") },
                "instructions": INSTRUCTIONS,
            })
        }
        "ping" => json!({}),
        "tools/list" => json!({ "tools": *TOOLS }),
        "tools/call" => {
            let args = match &params["arguments"] {
                Value::Null => json!({}),
                v => v.clone(),
            };
            map_result(&call(params["name"].as_str().unwrap_or(""), &args, client.as_deref()))
        }
        m => {
            let error = json!({ "code": -32601, "message": format!("method not found: {m}") });
            return Some(json!({ "jsonrpc": "2.0", "id": id, "error": error }));
        }
    };
    Some(json!({ "jsonrpc": "2.0", "id": id, "result": result }))
}

pub fn run() {
    let mut out = std::io::stdout().lock();
    let mut client = None;
    for line in std::io::stdin().lock().lines() {
        let Ok(line) = line else { break };
        if line.trim().is_empty() {
            continue;
        }
        let response = match serde_json::from_str::<Value>(&line) {
            Ok(msg) => dispatch(&msg, &mut client, call_app),
            Err(e) => Some(json!({ "jsonrpc": "2.0", "id": null, "error": { "code": -32700, "message": format!("parse error: {e}") } })),
        };
        if let Some(r) = response {
            let _ = writeln!(out, "{r}").and_then(|_| out.flush());
        }
    }
}

enum Fail {
    /// The app is not there: launch it, then retry.
    Down(String),
    /// The app is there but not usable yet: retry.
    Retry(String),
    /// The app is up and says why it cannot take the call now: retry, and if time runs out pass its
    /// reason on as is (asking whether the app is installed would mislead the agent).
    Busy(String),
    /// Retrying will not help.
    Final(String),
}

/// Only a refused or unresolvable connection means the app is down; a timeout or a reset
/// mid-request means it was running, so launching another instance would be wrong.
fn classify(kind: ureq::ErrorKind, reason: String) -> Fail {
    match kind {
        ureq::ErrorKind::ConnectionFailed | ureq::ErrorKind::Dns => Fail::Down(reason),
        _ => Fail::Final(reason),
    }
}

/// This process is one MCP session: what it applied, only it may undo.
static SESSION: LazyLock<String> = LazyLock::new(|| uuid::Uuid::new_v4().simple().to_string());

/// An older app ignores the extra `client` and `session` fields.
fn call_body(tool: &str, args: &Value, client: Option<&str>) -> Value {
    let mut body = json!({ "tool": tool, "args": args, "session": *SESSION });
    if let Some(c) = client {
        body["client"] = json!(c);
    }
    body
}

/// The port and token of a running app's session file.
fn parse_session(raw: &str, path: &std::path::Path, alive: impl Fn(u64) -> bool) -> Result<(u64, String), Fail> {
    // The app publishes the file whole, so a corrupt one stays corrupt.
    let corrupt = || Fail::Final(format!("corrupt session file; delete {} and retry", path.display()));
    let session: Value = serde_json::from_str(raw).map_err(|_| corrupt())?;
    let (Some(port), Some(token)) = (session["port"].as_u64(), session["token"].as_str()) else {
        return Err(corrupt());
    };
    // A crashed app leaves its file behind, and another process may now listen on that port.
    if !session["pid"].is_null() && !session["pid"].as_u64().is_some_and(alive) {
        return Err(Fail::Down("the app is not running (stale session file)".into()));
    }
    Ok((port, token.to_owned()))
}

/// Whether a process with this id exists; a process we may not inspect still counts.
#[cfg(windows)]
fn process_alive(pid: u64) -> bool {
    use std::ffi::c_void;
    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn OpenProcess(access: u32, inherit: i32, pid: u32) -> *mut c_void;
        fn GetExitCodeProcess(process: *mut c_void, code: *mut u32) -> i32;
        fn CloseHandle(handle: *mut c_void) -> i32;
    }
    const PROCESS_QUERY_LIMITED_INFORMATION: u32 = 0x1000;
    const STILL_ACTIVE: u32 = 259;
    const ERROR_ACCESS_DENIED: i32 = 5;
    let Ok(pid) = u32::try_from(pid) else { return false };
    // SAFETY: the handle is checked for null, only queried, and closed once.
    unsafe {
        let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if process.is_null() {
            return std::io::Error::last_os_error().raw_os_error() == Some(ERROR_ACCESS_DENIED);
        }
        let mut code = 0;
        let queried = GetExitCodeProcess(process, &mut code) != 0;
        CloseHandle(process);
        !queried || code == STILL_ACTIVE
    }
}

/// Whether a process with this id exists; a process we may not signal still counts.
#[cfg(unix)]
fn process_alive(pid: u64) -> bool {
    unsafe extern "C" {
        fn kill(pid: i32, signal: i32) -> i32;
    }
    const EPERM: i32 = 1;
    // 0 and negative ids address process groups, never a single app.
    let Some(pid) = i32::try_from(pid).ok().filter(|&p| p > 0) else { return false };
    // SAFETY: signal 0 only checks for existence and permission; nothing is delivered.
    let found = unsafe { kill(pid, 0) } == 0;
    found || std::io::Error::last_os_error().raw_os_error() == Some(EPERM)
}

fn try_call(tool: &str, args: &Value, client: Option<&str>) -> Result<Value, Fail> {
    let path = crate::bridge::session_path().ok_or(Fail::Down("no home directory".into()))?;
    let raw = std::fs::read_to_string(&path).map_err(|e| Fail::Down(format!("no session file ({e})")))?;
    let (port, token) = parse_session(&raw, &path, process_alive)?;
    let resp = ureq::post(&format!("http://127.0.0.1:{port}/call"))
        // Longer than the bridge's own wait, so its app_timeout answer arrives first.
        .timeout(Duration::from_secs(CONTRACT.bridge_timeout_secs + 10))
        .set("Authorization", &format!("Bearer {token}"))
        .set("Content-Type", "application/json")
        .send_string(&call_body(tool, args, client).to_string());
    let resp = match resp {
        Ok(r) => r,
        Err(ureq::Error::Status(401, _)) => return Err(Fail::Retry("unauthorized (stale session file?)".into())),
        Err(ureq::Error::Status(503, r)) => return Err(not_ready(&r.into_string().unwrap_or_default())),
        Err(ureq::Error::Status(_, r)) => r,
        Err(e @ ureq::Error::Transport(_)) => return Err(classify(e.kind(), e.to_string())),
    };
    let status = resp.status();
    // into_reader has no size cap, unlike into_string; render PNGs can be several MB.
    serde_json::from_reader(resp.into_reader()).or_else(|e| Ok(json!({ "ok": false, "error": format!("bad response (HTTP {status}): {e}") })))
}

/// Forwards one tool call to the running app, starting the app if it is not up.
fn call_app(tool: &str, args: &Value, client: Option<&str>) -> Value {
    let deadline = Instant::now() + Duration::from_secs(15);
    let mut launched = false;
    loop {
        let (reason, busy) = match try_call(tool, args, client) {
            Ok(v) => return v,
            Err(Fail::Retry(r)) => (r, false),
            Err(Fail::Busy(r)) => (r, true),
            Err(Fail::Final(r)) => return unreachable(&r),
            Err(Fail::Down(r)) => {
                if !launched && Instant::now() < deadline {
                    launched = true;
                    if let Err(e) = launch() {
                        eprintln!("colabo mcp: could not launch the app: {e}");
                    }
                }
                (r, false)
            }
        };
        if Instant::now() >= deadline {
            return if busy { json!({ "ok": false, "error": reason }) } else { unreachable(&reason) };
        }
        std::thread::sleep(Duration::from_millis(500));
    }
}

/// The app's own reason for not taking calls yet, sorted by its code; anything unreadable counts as still starting.
fn not_ready(body: &str) -> Fail {
    let v = serde_json::from_str::<Value>(body).unwrap_or_default();
    let reason = v["error"].as_str().unwrap_or("app_starting").to_owned();
    let busy = match v["code"].as_str() {
        Some(code) => matches!(code, "app_waiting_for_user" | "app_busy"),
        // Apps before the bridge sent a code (an older app still running after an update) are known by prefix.
        None => reason.starts_with("app_waiting_for_user") || reason.starts_with("app_busy"),
    };
    if busy { Fail::Busy(reason) } else { Fail::Retry(reason) }
}

fn unreachable(reason: &str) -> Value {
    let error = format!("app_unreachable: {reason}. Is the Colabo app installed and allowed to start?");
    json!({ "ok": false, "error": error })
}

/// Starts this same binary without arguments (the app), detached from our stdio and process group.
fn launch() -> std::io::Result<()> {
    // Null stdio alone still lets Windows inherit the original MCP pipe handles.
    #[cfg(windows)]
    crate::console::prevent_stdio_inheritance()?;
    let mut cmd = Command::new(std::env::current_exe()?);
    cmd.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
    #[cfg(unix)]
    std::os::unix::process::CommandExt::process_group(&mut cmd, 0);
    cmd.spawn().map(drop)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn no_call(_: &str, _: &Value, _: Option<&str>) -> Value {
        panic!("bridge must not be called")
    }

    #[test]
    fn not_ready_sorts_the_app_reason_by_its_code() {
        let sort = |body: &str| match not_ready(body) {
            Fail::Busy(r) => ("busy", r),
            Fail::Retry(r) => ("retry", r),
            _ => panic!("not ready is always retried"),
        };
        let waiting = "app_waiting_for_user: answer the dialog";
        assert_eq!(sort(&json!({"ok":false,"code":"app_waiting_for_user","error":waiting}).to_string()), ("busy", waiting.into()));
        let busy = "app_busy: too many tool calls in flight; retry when one finishes";
        assert_eq!(sort(&json!({"ok":false,"code":"app_busy","error":busy}).to_string()), ("busy", busy.into()));
        assert_eq!(sort(r#"{"ok":false,"code":"app_starting","error":"app_starting"}"#), ("retry", "app_starting".into()));
        // A code-less body from an older app is sorted by its prefix.
        assert_eq!(sort(&json!({"ok":false,"error":waiting}).to_string()), ("busy", waiting.into()));
        assert_eq!(sort(&json!({"ok":false,"error":busy}).to_string()), ("busy", busy.into()));
        assert_eq!(sort(r#"{"ok":false,"error":"app_starting"}"#), ("retry", "app_starting".into()));
        // An unreadable body (an older or broken app) still means "not ready yet".
        assert_eq!(sort("<html>"), ("retry", "app_starting".into()));
        assert_eq!(
            unreachable("app_starting")["error"],
            "app_unreachable: app_starting. Is the Colabo app installed and allowed to start?"
        );
    }

    #[test]
    fn initialize_echoes_protocol_version() {
        let msg = json!({"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05"}});
        let r = dispatch(&msg, &mut None, no_call).unwrap();
        assert_eq!(r["id"], 1);
        assert_eq!(r["result"]["protocolVersion"], "2024-11-05");
        assert!(r["result"]["capabilities"]["tools"].is_object());
        assert_eq!(r["result"]["serverInfo"]["name"], "colabo");
        assert!(r["result"]["instructions"].as_str().unwrap().contains("1280×720"));
        assert!(r["result"]["instructions"].as_str().unwrap().contains("apply returns lint warnings"));
        assert!(r["result"]["instructions"].as_str().unwrap().contains("Call lint with no slide before declaring a deck done."));
        assert!(r["result"]["instructions"].as_str().unwrap().contains("see colabo-motion"));
        assert!(r["result"]["instructions"].as_str().unwrap().contains("outline with components: true"));
        assert!(r["result"]["instructions"].as_str().unwrap().contains("If the user wants a file, call export"));
    }

    #[test]
    fn notification_gets_no_response() {
        let msg = json!({"jsonrpc":"2.0","method":"notifications/initialized"});
        assert!(dispatch(&msg, &mut None, no_call).is_none());
    }

    #[test]
    fn tools_list_has_twelve_tools() {
        let r = dispatch(&json!({"jsonrpc":"2.0","id":"a","method":"tools/list"}), &mut None, no_call).unwrap();
        let tools = r["result"]["tools"].as_array().unwrap();
        assert_eq!(tools.len(), 12);
        let mut names: Vec<_> = tools.iter().map(|t| t["name"].as_str().unwrap()).collect();
        names.sort_unstable();
        assert_eq!(names, vec!["apply", "deck_new", "deck_open", "deck_save", "export", "lint", "outline", "pointer", "render", "screenshot", "slide_get", "undo"]);
        assert!(tools.iter().any(|t| t["name"] == "lint"));
        let find = |n: &str| tools.iter().find(|t| t["name"] == n).unwrap();
        let ops = find("apply")["inputSchema"]["properties"]["ops"]["description"].as_str().unwrap();
        assert!(ops.contains(r#""op":"setAnimations""#) && ops.contains(r#""op":"setTransition""#));
        assert!(ops.contains(r#""op":"duplicateSlide""#) && ops.contains(r#""type":"image""#) && ops.contains(r#""highlight":["#));
        assert_eq!(ops.matches("- setAnimations").count(), 1);
        // The rest of each op is in the colabo-deck skill's kb/ops.md, which apply's description points to.
        let full = include_str!("../../skills/colabo-deck/kb/ops.md");
        assert!(ops.ends_with("Every op in full: the colabo-deck skill, kb/ops.md."));
        assert!(full.contains(r#""trigger":"withPrevious","delay":100"#));
        assert!(full.contains("### Image") && full.contains("matching extension and magic bytes") && full.contains("SVG is rejected"));
        assert!(full.contains(r#"mask `"ellipse"`"#) && full.contains(r#""highlight":["Q4"]"#) && full.contains(r#""images":{"photo":"#) && full.contains(r#""field":"slideNumber""#));
        assert_eq!(find("render")["inputSchema"]["properties"]["step"]["type"], "integer");
        assert_eq!(find("render")["inputSchema"]["properties"]["transition"]["type"], "number");
        assert_eq!(find("deck_save")["inputSchema"]["properties"]["overwrite"]["type"], "boolean");
        assert!(find("deck_save")["description"].as_str().unwrap().contains("overwrite: true"));
        let export = &find("export")["inputSchema"];
        assert_eq!(export["properties"]["format"]["enum"], json!(["pptx", "pdf", "png", "mp4"]));
        assert_eq!(export["properties"]["hold"]["type"], "number");
        assert_eq!(export["properties"]["steps"]["type"], "boolean");
        assert_eq!(export["properties"]["slide"]["type"], json!(["string", "integer"]));
        assert_eq!(export["required"], json!(["format", "path"]));
        assert_eq!(export["properties"]["overwrite"]["type"], "boolean");
        let desc = find("export")["description"].as_str().unwrap();
        assert!(desc.contains("the path must be absolute and its extension must match the format") && desc.contains("overwrite: true"));
        for t in tools {
            assert!(t["name"].is_string());
            assert!(t["description"].is_string());
            assert_eq!(t["inputSchema"]["type"], "object");
        }
    }

    #[test]
    fn pointer_and_screenshot_schemas_are_strict() {
        let all = &*TOOLS;
        let find = |name: &str| all.as_array().unwrap().iter().find(|t| t["name"] == name).unwrap();
        let pointer = &find("pointer")["inputSchema"];
        let variants = pointer["oneOf"].as_array().unwrap();
        assert_eq!(variants.len(), 6);
        for (variant, (action, required)) in variants.iter().zip([
            ("move", json!(["action", "x", "y"])),
            ("click", json!(["action", "x", "y"])),
            ("drag", json!(["action", "from", "to"])),
            ("type", json!(["action", "text"])),
            ("move", json!(["action", "target"])),
            ("click", json!(["action", "target"])),
        ]) {
            assert_eq!(variant["type"], "object");
            assert_eq!(variant["additionalProperties"], false);
            assert_eq!(variant["required"], required);
            assert_eq!(variant["properties"]["action"]["enum"], json!([action]));
        }
        for variant in &variants[..2] {
            for axis in ["x", "y"] {
                assert_eq!(variant["properties"][axis]["type"], "number");
                assert_eq!(variant["properties"][axis]["minimum"], 0);
            }
        }
        assert_eq!(variants[1]["properties"]["clicks"]["enum"], json!([1, 2]));
        for variant in &variants[4..] {
            let target = &variant["properties"]["target"];
            assert_eq!(target["required"], json!(["element"]));
            assert_eq!(target["additionalProperties"], false);
            assert_eq!(target["properties"]["anchor"]["enum"][0], "center");
        }
        for end in ["from", "to"] {
            let point = &variants[2]["properties"][end];
            assert_eq!(point["required"], json!(["x", "y"]));
            assert_eq!(point["additionalProperties"], false);
            for axis in ["x", "y"] {
                assert_eq!(point["properties"][axis]["type"], "number");
                assert_eq!(point["properties"][axis]["minimum"], 0);
            }
        }
        assert_eq!(variants[3]["properties"]["text"]["type"], "string");
        assert_eq!(variants[3]["properties"]["text"]["maxLength"], 8 * 1024 * 1024 - 64);
        let screenshot = &find("screenshot")["inputSchema"];
        let types: Vec<_> = ["path", "overwrite", "chrome"].iter().map(|k| screenshot["properties"][k]["type"].as_str().unwrap()).collect();
        assert_eq!(types, ["string", "boolean", "boolean"]);
        assert_eq!(screenshot["properties"].as_object().unwrap().len(), 3);
        assert_eq!(screenshot["additionalProperties"], false);
        assert_eq!(screenshot["required"], json!([]));
    }

    #[test]
    fn client_response_gets_no_response() {
        assert!(dispatch(&json!({"jsonrpc":"2.0","id":7,"result":{}}), &mut None, no_call).is_none());
    }

    #[test]
    fn only_connection_failures_count_as_down() {
        use ureq::ErrorKind::*;
        assert!(matches!(classify(ConnectionFailed, "refused".into()), Fail::Down(_)));
        assert!(matches!(classify(Dns, "dns".into()), Fail::Down(_)));
        assert!(matches!(classify(Io, "timed out".into()), Fail::Final(_)));
        assert!(matches!(classify(ProxyConnect, "x".into()), Fail::Final(_)));
    }

    #[test]
    fn a_session_of_a_dead_app_counts_as_down() {
        let path = std::path::Path::new("session.json");
        let raw = |pid: Value| json!({ "port": 4242, "token": "tok", "pid": pid }).to_string();
        let parse = |raw: &str| parse_session(raw, path, |pid| pid == 7);
        assert!(matches!(parse(&raw(json!(7))), Ok((4242, t)) if t == "tok"));
        assert!(matches!(parse(&raw(json!(8))), Err(Fail::Down(_))));
        assert!(matches!(parse(&raw(json!("7"))), Err(Fail::Down(_))));
        // A file without a pid cannot be checked, so it is tried as before.
        assert!(parse(r#"{"port":4242,"token":"tok"}"#).is_ok());
        assert!(matches!(parse("{"), Err(Fail::Final(_))));
        assert!(matches!(parse(r#"{"port":4242}"#), Err(Fail::Final(_))));
    }

    #[test]
    fn process_alive_tells_running_from_finished() {
        assert!(process_alive(std::process::id().into()));
        let mut child = Command::new(std::env::current_exe().unwrap())
            .args(["--exact", "no::such::test"])
            .stdout(Stdio::null())
            .spawn()
            .unwrap();
        let pid = child.id();
        child.wait().unwrap();
        drop(child);
        assert!(!process_alive(pid.into()));
        assert!(!process_alive(0));
        assert!(!process_alive(u64::MAX));
    }

    #[test]
    fn ping_returns_empty_object() {
        let r = dispatch(&json!({"jsonrpc":"2.0","id":2,"method":"ping"}), &mut None, no_call).unwrap();
        assert_eq!(r["result"], json!({}));
    }

    #[test]
    fn unknown_method_is_method_not_found() {
        let r = dispatch(&json!({"jsonrpc":"2.0","id":3,"method":"nope"}), &mut None, no_call).unwrap();
        assert_eq!(r["error"]["code"], -32601);
        assert_eq!(r["id"], 3);
    }

    #[test]
    fn tools_call_forwards_name_and_arguments() {
        let msg = json!({"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"slide_get","arguments":{"slide":0}}});
        let r = dispatch(&msg, &mut None, |tool, args, client| {
            assert_eq!(tool, "slide_get");
            assert_eq!(args, &json!({"slide":0}));
            assert_eq!(client, None);
            json!({"ok":true,"text":"hi"})
        })
        .unwrap();
        assert_eq!(r["result"]["content"][0]["text"], "hi");
    }

    #[test]
    fn tools_call_carries_the_client_name_from_initialize() {
        let mut client = None;
        let init = json!({"jsonrpc":"2.0","id":1,"method":"initialize","params":{"clientInfo":{"name":"claude-code","version":"1"}}});
        dispatch(&init, &mut client, no_call).unwrap();
        let call = json!({"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"outline"}});
        let mut seen = None;
        dispatch(&call, &mut client, |_, _, c| {
            seen = c.map(String::from);
            json!({"ok":true,"text":""})
        })
        .unwrap();
        assert_eq!(seen.as_deref(), Some("claude-code"));
    }

    #[test]
    fn call_body_has_client_only_when_known() {
        assert_eq!(call_body("outline", &json!({}), Some("codex")), json!({"tool":"outline","args":{},"client":"codex","session":*SESSION}));
        assert_eq!(call_body("outline", &json!({}), None), json!({"tool":"outline","args":{},"session":*SESSION}));
        assert_eq!(SESSION.len(), 32);
    }

    #[test]
    fn maps_ok_text() {
        let r = map_result(&json!({"ok":true,"text":"done"}));
        assert_eq!(r, json!({"content":[{"type":"text","text":"done"}]}));
    }

    #[test]
    fn maps_ok_text_and_image() {
        let r = map_result(&json!({"ok":true,"text":"Slide 1","image":"QUJD"}));
        assert_eq!(
            r,
            json!({"content":[{"type":"text","text":"Slide 1"},{"type":"image","data":"QUJD","mimeType":"image/png"}]})
        );
    }

    #[test]
    fn maps_error() {
        let r = map_result(&json!({"ok":false,"error":"op[0]: bad"}));
        assert_eq!(r, json!({"content":[{"type":"text","text":"op[0]: bad"}],"isError":true}));
    }
}
