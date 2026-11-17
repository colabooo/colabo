use std::io::{BufRead, Write};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

use serde_json::{Value, json};

use crate::contract::CONTRACT;

const INSTRUCTIONS: &str = "Colabo is a live slide editor the user is watching. Every change you make is animated with your own cursor. Slides are 1280×720 px; coordinates are px from the top-left. Typical loop: outline → apply a small batch with a clear label → render to look at the result → fix. Never claim a slide is done without rendering it. If a call fails with user_editing or paused_by_user, the user is busy — wait or work elsewhere. Elements the user locked (locked in the outline, and anything inside a locked group) cannot be changed, moved or deleted by apply (error locked); leave them or ask the user to unlock. If apply fails with stale, the user edited that element after you last read it: call outline or slide_get, keep their change and redo yours on top. An apply batch is validated atomically before anything changes; if playback is stopped by the user midway, earlier ops stay applied and the error says so. deck_open and deck_save only take absolute paths ending in .colabo. apply returns lint warnings for the slides you changed; fix overflow, contrast, overlap and off-canvas before moving on. Call lint with no slide before declaring a deck done. Add motion only after a slide's content is final, sparingly (see colabo-motion); check each click with render step. If the user wants a file, call export (pptx to edit in PowerPoint, pdf to share) and pass on any font warning.";

const APPLY_OPS: &str = r##"Array of ops, applied in order. Every op with an example:
- add text (optional "index" = z-order insert position, default on top): {"op":"add","slide":0,"element":{"type":"text","name":"title","x":80,"y":64,"w":1120,"h":120,"paragraphs":[{"runs":[{"text":"Q3 results","size":56,"bold":true}]}]}}
- add shape: {"op":"add","slide":0,"element":{"type":"shape","geometry":"rect","x":80,"y":240,"w":400,"h":240,"fill":"accent1","radius":0}} — geometry: rect | roundRect | ellipse | triangle | line; stroke: {color, width}; shadow: {color, blur, x, y} (px; color usually a translucent #hex such as #00000040); shapes may also have paragraphs.
- add image: {"op":"add","slide":0,"element":{"type":"image","name":"photo","path":"/absolute/photo.png","x":80,"y":240,"w":400,"h":240,"fit":"cover"}} — PNG, JPEG, GIF and WebP only; path must be absolute with matching extension and magic bytes. WebP is converted to PNG, SVG is rejected. Omitted dimensions keep the original aspect ratio within 640px. fit: cover (default) | contain | fill. crop: {l,t,r,b}, each 0–1; l+r and t+b must each be less than 1. Use update props {"path":"/absolute/replacement.jpg"} to replace an image, preserving its box, crop and fit. Imported bytes live in the .colabo archive, outside deck JSON; assetId reuses an already imported image.
- add table: {"op":"add","slide":0,"element":{"type":"table","name":"results","x":280,"y":240}} — defaults to 3×3, 720×240. columns are column widths and rows are row heights (px); w/h are their sums. cells is rows.length × columns.length, each cell {paragraphs, fill?, verticalAlign?, rowSpan?, colSpan?}. Merged regions may not overlap or extend outside the table; covered cells must have paragraphs:[] and no spans. Text defaults to 18px, top left, with 8px margins; stroke defaults to {color:"muted",width:1}. update w/h scales tracks; update columns/rows recomputes w/h. To change structure/merge, update the full columns/rows/cells together; preserve nonempty paragraphs in the merged anchor. Do not delete the last row or column.
- updateCell: {"op":"updateCell","target":"results","row":0,"col":0,"props":{"paragraphs":[{"runs":[{"text":"Region"}]}],"fill":"accent1","verticalAlign":"middle"}} — zero-based visible anchor only, never a covered cell; props may contain paragraphs, fill, verticalAlign. AI and UI use the same validation and failed batches are atomic.
- update: {"op":"update","target":"title","props":{"y":80}} — target = element id or name (pass slide if the name exists on several slides); a prop set to null removes it; id and type cannot be changed.
- delete: {"op":"delete","target":"e_ab12cd"}
- reorder: {"op":"reorder","target":"title","index":0} (index = z-order, 0 = back)
  delete and reorder also accept "slide" to disambiguate a name used on several slides.
- group: {"op":"group","targets":["card-1","card-2"],"name":"cards"} — targets on one slide with the same parent (optional "slide"); the group takes the topmost target's z place and its id is in Created; the targets' animations are removed. ungroup: {"op":"ungroup","target":"cards"} — children go back to the group's place; its animations are removed. Groups nest. Children keep slide coordinates; a group's x/y/w/h is the union of its children: update x/y moves them all, w/h scales them (font sizes stay). Groups, tables and charts cannot be rotated (PowerPoint draws tables and charts unrotated); groups have no children prop in update. add with "parent":"cards" puts an element inside a group ("index" is then within the group); add may also take a whole {"type":"group","children":[...]}. delete/reorder/update work on children (reorder index within the parent); deleting a group's last child deletes the group. Animation targets and morph pairs are top-level elements only (animate the group, not a child).
- addSlide: {"op":"addSlide","index":1,"background":"bg"}
- deleteSlide: {"op":"deleteSlide","slide":2}
- duplicateSlide: {"op":"duplicateSlide","slide":0} — copies a slide (new ids, same element names) — the starting point for a morph; optional "index" (default: right after the source). The new slide id is in Created. Animations and the transition are copied too — usually setAnimations [] on the copy before morphing.
- moveSlide: {"op":"moveSlide","slide":"s_x","index":0}
- updateSlide: {"op":"updateSlide","slide":0,"props":{"background":"surface","notes":"..."}}
- setAnimations: {"op":"setAnimations","slide":0,"animations":[{"target":"title","kind":"entrance","effect":"fade"},{"target":"step-1","kind":"entrance","effect":"float","trigger":"withPrevious","delay":100}]} — replaces the slide's whole list, in playback order; pass an animation's existing id to keep it (animation ids are shown by slide_get). kind: entrance | emphasis | exit. effect: entrance/exit → appear, fade, fly, wipe, zoom, float; emphasis → pulse, spin, grow. from (fly, wipe): left | right | top | bottom. trigger: onClick (default) | withPrevious (starts with the previous item, plus its own delay) | afterPrevious (starts after everything before it in that click has finished, plus its own delay). delay/duration in ms (delay default 0; duration default 500, appear 0).
- setTransition: {"op":"setTransition","slide":1,"transition":{"effect":"morph","duration":700}} — effect none | fade | push | wipe | morph; morph animates elements with the same name from the previous slide; from for push/wipe. duration in ms (default 400; morph 700, none 0).
- setTheme: {"op":"setTheme","theme":{"colors":{"accent1":"#0f766e"},"fonts":{"body":"Pretendard"}}} — all text in the app uses fonts.body unless a run sets font; fonts.heading only goes into the exported PPTX theme, so give title runs "font" to change their face.
Element fields: id (generated), name (unique per slide, groups included; optional, defaults to text-1, shape-1, …), x, y, w, h (default 64, 64, 400, 100), rotation (deg), opacity (0–1), locked (set by the user; you may set locked:true but never unlock — any op that would change, reorder, group, ungroup or delete a locked element, anything inside a locked group, a group holding one, or a slide holding one fails with "locked: '<name>' is locked by the user; …"; setAnimations on it is fine). Text: paragraphs[{align: left|center|right, runs[{text, bold, italic, underline, color, size, font}]}], verticalAlign top|middle|bottom. Colors are theme tokens (bg, surface, text, muted, accent1, or any token you add with setTheme) or #hex; setTheme color values must be #hex.
Validated atomically before anything changes; if playback is stopped by the user midway, earlier ops stay applied and the error says so. A batch is one undo step for the user. Errors start with op[i] (the failing op index) and usually suggest the fix. The result lists the created ids, a deck summary (slide count, deleted slides) and the outline of only the slides this batch changed, added or moved; call outline to see the rest."##;

fn tool(name: &str, description: &str, properties: Value, required: &[&str]) -> Value {
    json!({
        "name": name,
        "description": description,
        "inputSchema": { "type": "object", "properties": properties, "required": required },
    })
}

fn pointer_tool() -> Value {
    let coordinate = json!({ "type": "number", "minimum": 0 });
    let point = json!({ "type": "object", "properties": { "x": coordinate, "y": coordinate }, "required": ["x", "y"], "additionalProperties": false });
    let mut pointer = tool("pointer", "Operate the editor with a virtual pointer in viewport CSS pixels, origin top-left, excluding the native title bar. Actions own a separate virtual target and caret; they never move the OS pointer or take physical focus. Native dialogs are unsupported. Prefer apply for document changes. Returns after the visible action and commit complete; user pause, presenting and physical edits take priority.", json!({}), &[]);
    pointer["inputSchema"]["oneOf"] = json!([
        { "type": "object", "properties": { "action": { "type": "string", "enum": ["move"] }, "x": coordinate, "y": coordinate }, "required": ["action", "x", "y"], "additionalProperties": false },
        { "type": "object", "properties": { "action": { "type": "string", "enum": ["click"] }, "x": coordinate, "y": coordinate, "clicks": { "type": "integer", "enum": [1, 2] } }, "required": ["action", "x", "y"], "additionalProperties": false },
        { "type": "object", "properties": { "action": { "type": "string", "enum": ["drag"] }, "from": point, "to": point }, "required": ["action", "from", "to"], "additionalProperties": false },
        { "type": "object", "properties": { "action": { "type": "string", "enum": ["type"] }, "text": { "type": "string", "maxLength": CONTRACT.max_request_bytes - 64 } }, "required": ["action", "text"], "additionalProperties": false },
    ]);
    pointer
}

fn tools() -> Value {
    let slide_ref = json!({ "type": ["string", "integer"], "description": "Slide id or 0-based index" });
    let mut screenshot = tool("screenshot", "PNG of the visible webview viewport, including editor panels and virtual cursor, in viewport CSS pixels with origin top-left; native title bar excluded. Read-only, including while paused or presenting. Inspect actual coordinates before pointer actions; prefer apply for document changes. Native dialogs are unsupported.", json!({}), &[]);
    screenshot["inputSchema"]["additionalProperties"] = json!(false);
    json!([
        tool("deck_new", "Start a new empty deck (fails with unsaved_changes if the current deck has unsaved edits; save first or ask the user).", json!({}), &[]),
        tool("deck_open", "Open a .colabo file.", json!({ "path": { "type": "string", "description": "Absolute path ending in .colabo" } }), &["path"]),
        tool("deck_save", "Save the deck to a .colabo file. path is required the first time. Once the document has a path, saving to a different path writes a copy; the user's document keeps its own path. Replacing another existing file requires overwrite: true, which replaces it permanently; pass it only with the user's explicit OK.", json!({ "path": { "type": "string", "description": "Absolute local path ending in .colabo" }, "overwrite": { "type": "boolean", "description": "Permanently replace an existing file other than the current deck; only with the user's explicit OK" } }), &[]),
        tool("outline", "Compact text listing of every slide and element (ids, names, boxes, text, locked, image asset ids). The first line says which slide the user is viewing and what they have selected or are editing — use it for \"this slide\" or \"the selected box\". Cheap; call it before editing.", json!({}), &[]),
        tool("slide_get", "Full JSON of one slide. slide = slide id or 0-based index.", json!({ "slide": slide_ref }), &["slide"]),
        tool("apply", "Apply a batch of edit ops to the deck, animated with your cursor.", json!({
            "ops": { "type": "array", "items": { "type": "object" }, "description": APPLY_OPS },
            "label": { "type": "string", "description": "Short present-tense description shown next to your cursor, e.g. 'Adding title'" },
        }), &["ops", "label"]),
        tool("lint", "Design checks for one slide (id or 0-based index) or the whole deck: overflow, contrast, overlap, off-canvas, alignment near-misses, font count, AI-default palette, emoji bullets, text density. apply already returns these for the slides you changed; call it with no slide before declaring a deck done.", json!({ "slide": slide_ref }), &[]),
        tool("render", "PNG of a slide (default: the slide the user is viewing). Use it to check your work visually.", json!({
            "slide": slide_ref,
            "step": { "type": "integer", "minimum": 0, "description": "step = number of clicks (0 = state on entering the slide); omit to see every element." },
        }), &[]),
        pointer_tool(),
        screenshot,
        tool("export", "Write the deck as .pptx (editable, with animations, transitions and morph), .pdf (optionally one page per click step) or .png (one slide). Use when the user asks for a file; the path must be absolute and its extension must match the format. An existing file is never replaced unless you pass overwrite: true (ask the user first).", json!({
            "format": { "type": "string", "enum": CONTRACT.export_formats },
            "path": { "type": "string", "description": "Absolute file path ending in .pptx, .pdf or .png" },
            "steps": { "type": "boolean", "description": "pdf only: one page per click step instead of one per slide" },
            "slide": { "type": ["string", "integer"], "description": "png only: slide id or 0-based index (default: the slide the user is viewing)" },
            "overwrite": { "type": "boolean", "description": "Replace the file if it already exists (default false: refuse)" },
        }), &["format", "path"]),
    ])
}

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
        "tools/list" => json!({ "tools": tools() }),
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

/// An older app ignores the extra `client` field.
fn call_body(tool: &str, args: &Value, client: Option<&str>) -> Value {
    let mut body = json!({ "tool": tool, "args": args });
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
        assert!(r["result"]["instructions"].as_str().unwrap().contains("If the user wants a file, call export"));
    }

    #[test]
    fn notification_gets_no_response() {
        let msg = json!({"jsonrpc":"2.0","method":"notifications/initialized"});
        assert!(dispatch(&msg, &mut None, no_call).is_none());
    }

    #[test]
    fn tools_list_has_eleven_tools() {
        let r = dispatch(&json!({"jsonrpc":"2.0","id":"a","method":"tools/list"}), &mut None, no_call).unwrap();
        let tools = r["result"]["tools"].as_array().unwrap();
        assert_eq!(tools.len(), 11);
        let mut names: Vec<_> = tools.iter().map(|t| t["name"].as_str().unwrap()).collect();
        names.sort_unstable();
        assert_eq!(names, vec!["apply", "deck_new", "deck_open", "deck_save", "export", "lint", "outline", "pointer", "render", "screenshot", "slide_get"]);
        assert!(tools.iter().any(|t| t["name"] == "lint"));
        let find = |n: &str| tools.iter().find(|t| t["name"] == n).unwrap();
        let ops = find("apply")["inputSchema"]["properties"]["ops"]["description"].as_str().unwrap();
        assert!(ops.contains(r#""op":"setAnimations""#) && ops.contains(r#""op":"setTransition""#));
        assert!(ops.contains(r#""op":"duplicateSlide""#) && ops.contains(r#""trigger":"withPrevious","delay":100"#));
        assert_eq!(ops.matches("- setAnimations").count(), 1);
        assert!(ops.contains("add image") && ops.contains("matching extension and magic bytes") && ops.contains("SVG is rejected"));
        assert_eq!(find("render")["inputSchema"]["properties"]["step"]["type"], "integer");
        assert_eq!(find("deck_save")["inputSchema"]["properties"]["overwrite"]["type"], "boolean");
        assert!(find("deck_save")["description"].as_str().unwrap().contains("overwrite: true"));
        let export = &find("export")["inputSchema"];
        assert_eq!(export["properties"]["format"]["enum"], json!(["pptx", "pdf", "png"]));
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
        let all = tools();
        let find = |name: &str| all.as_array().unwrap().iter().find(|t| t["name"] == name).unwrap();
        let pointer = &find("pointer")["inputSchema"];
        let variants = pointer["oneOf"].as_array().unwrap();
        assert_eq!(variants.len(), 4);
        for (variant, (action, required)) in variants.iter().zip([
            ("move", json!(["action", "x", "y"])),
            ("click", json!(["action", "x", "y"])),
            ("drag", json!(["action", "from", "to"])),
            ("type", json!(["action", "text"])),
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
        assert_eq!(screenshot["properties"], json!({}));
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
        assert_eq!(call_body("outline", &json!({}), Some("codex")), json!({"tool":"outline","args":{},"client":"codex"}));
        assert_eq!(call_body("outline", &json!({}), None), json!({"tool":"outline","args":{}}));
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
