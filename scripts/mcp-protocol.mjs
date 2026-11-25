// Transport-only by default; --launch also checks cold-start tools/call and pipe EOF.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

// move and click come twice: by coordinates, and by a target element.
const pointerActions = ["move", "click", "drag", "type", "move", "click"];
const expectedNames = ["deck_new", "deck_open", "deck_save", "outline", "slide_get", "apply", "undo", "lint", "render", "export", "pointer", "screenshot"];

function checkProtocol(command, args, deadline = 5000, launch = false) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ["pipe", "pipe", "pipe"] });
    const waiting = new Map();
    let nextId = 1;
    let closing = false;
    let settled = false;
    let exitTimer;
    let stderr = "";
    const fail = (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(exitTimer);
      for (const pending of waiting.values()) {
        clearTimeout(pending.timer);
        pending.reject(error);
      }
      waiting.clear();
      child.kill();
      child.stdin.destroy();
      child.stdout.destroy();
      child.stderr.destroy();
      reject(new Error(`${error.message}${stderr ? `; stderr: ${stderr.trim()}` : ""}`));
    };
    child.on("error", fail);
    child.stdin.on("error", fail);
    child.stderr.on("data", (data) => { stderr = (stderr + data).slice(-4096); });
    child.on("close", (code, signal) => {
      if (settled) return;
      if (!closing) return fail(new Error(`exited before protocol completed (code ${code}, signal ${signal})`));
      if (code !== 0) return fail(new Error(`exit code ${code}, signal ${signal}`));
      settled = true;
      clearTimeout(exitTimer);
      resolve();
    });
    if (!child.stdout) return fail(new Error("missing stdout pipe"));
    child.stdout.on("error", fail);
    createInterface({ input: child.stdout }).on("line", (line) => {
      if (settled) return;
      try {
        let message;
        try { message = JSON.parse(line); }
        catch { throw new Error(`non-JSON stdout: ${line.slice(0, 200)}`); }
        assert.ok(message && !Array.isArray(message) && message.jsonrpc === "2.0"
          && Object.hasOwn(message, "id")
          && Object.hasOwn(message, "result") !== Object.hasOwn(message, "error"), "malformed JSON-RPC response");
        const pending = waiting.get(message.id);
        assert.ok(pending, `unexpected or duplicate response id: ${JSON.stringify(message.id)}`);
        assert.ok(!Object.hasOwn(message, "error"), `JSON-RPC error: ${JSON.stringify(message.error)}`);
        waiting.delete(message.id);
        clearTimeout(pending.timer);
        pending.resolve(message.result);
      } catch (error) { fail(error); }
    }).on("close", () => {
      if (!settled && !closing) fail(new Error("stdout closed before protocol completed"));
    });
    const send = (message) => child.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...message }) + "\n");
    const request = (method, params) => new Promise((resolve, reject) => {
      if (settled) return reject(new Error("child already failed"));
      const id = nextId++;
      const requestDeadline = method === "tools/call" ? 45_000 : deadline;
      const timer = setTimeout(() => fail(new Error(`${method} deadline (${requestDeadline} ms)`)), requestDeadline);
      waiting.set(id, { resolve, reject, timer });
      send({ id, method, ...(params && { params }) });
    });
    (async () => {
      const init = await request("initialize", {
        protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "colabo-protocol", version: "0" },
      });
      assert.ok(init?.protocolVersion === "2025-06-18" && init?.serverInfo?.name === "colabo"
        && typeof init.serverInfo.version === "string" && init.capabilities?.tools
        && typeof init.capabilities.tools === "object" && !Array.isArray(init.capabilities.tools), "malformed initialize result");
      if (settled) return;
      send({ method: "notifications/initialized" });
      const list = await request("tools/list");
      if (settled) return;
      assert.ok(Array.isArray(list?.tools) && list.tools.every(tool => typeof tool?.name === "string"
        && tool.inputSchema?.type === "object"), "malformed tools/list result");
      assert.deepEqual(list.tools.map(tool => tool.name).sort(), [...expectedNames].sort(), "tool names must match the final twelve-tool surface");
      const pointer = list.tools.find(tool => tool.name === "pointer").inputSchema;
      assert.deepEqual(pointer.oneOf?.map(variant => variant.properties?.action?.enum?.[0]), pointerActions, "pointer action schemas");
      assert.ok(pointer.oneOf.every(variant => variant.type === "object" && variant.additionalProperties === false
        && variant.required?.includes("action")), "pointer variants must be strict objects");
      const screenshot = list.tools.find(tool => tool.name === "screenshot").inputSchema;
      assert.deepEqual(Object.keys(screenshot.properties ?? {}).sort(), ["chrome", "overwrite", "path"], "screenshot takes only path, overwrite and chrome");
      assert.equal(screenshot.additionalProperties, false, "screenshot schema must be strict");
      if (launch) {
        const result = await request("tools/call", { name: "outline", arguments: {} });
        if (settled) return;
        assert.ok(!result?.isError && result?.content?.some(item => item.type === "text"), "launched app tool call failed");
      }
      closing = true;
      exitTimer = setTimeout(() => fail(new Error(`exit deadline (${deadline} ms)`)), deadline);
      child.stdin.end();
    })().catch(fail);
  });
}

async function selfTest() {
  const dir = mkdtempSync(join(tmpdir(), "colabo-protocol-"));
  const fixture = join(dir, "fake child.mjs");
  writeFileSync(fixture, `
import { createInterface } from "node:readline";
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
const mode = process.argv[2];
const names = JSON.parse(process.argv[3]);
const reply = (message) => console.log(JSON.stringify(message));
if (mode === "early-exit") process.exit(0);
// Windows libuv never closes fds 0-2 and stdio streams own duplicate handles, so a live Node child
// cannot close inherited stdout. Node startup made our std handles non-inheritable: exit while a bounded
// descendant holds only stderr past the 1 s self-test deadline, so stdout EOF is the sole prompt signal.
// Detached: Windows libuv kills non-detached children via its kill-on-close job when this process exits.
if (mode === "missing-stdout") {
  spawn(process.execPath, ["-e", "setTimeout(() => {}, 2000)"], { detached: true, stdio: ["ignore", "ignore", "inherit"] });
  process.exit(0);
}
if (mode === "extra-stdout") console.log("unexpected log");
createInterface({ input: process.stdin }).on("line", (line) => {
  const request = JSON.parse(line);
  if (request.id === undefined) return;
  if (mode === "no-response" || (mode === "no-list-response" && request.method === "tools/list")) return;
  if (mode === "leaked-pipes" && request.method === "tools/call") {
    const descendant = spawn(process.execPath, ["-e", "setTimeout(() => {}, 8000)"], { detached: true, stdio: ["ignore", "inherit", "inherit"] });
    writeFileSync(process.argv[4], String(descendant.pid));
    descendant.unref();
  }
  const result = request.method === "initialize"
    ? { protocolVersion: "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "colabo", version: "0" } }
    : request.method === "tools/call" ? { content: [{ type: "text", text: "fixture" }], isError: mode === "tool-error" }
    : { tools: (mode === "missing-tool" ? names.slice(1) : names).map(name => ({ name, inputSchema: {
      type: "object",
      ...(name === "pointer" && mode !== "bad-pointer-schema" && { oneOf: ["move", "click", "drag", "type", "move", "click"].map(action => ({ type: "object", properties: { action: { enum: [action] } }, required: ["action"], additionalProperties: false })) }),
      ...(name === "screenshot" && { properties: { path: { type: "string" }, overwrite: { type: "boolean" }, chrome: { type: "boolean" } }, additionalProperties: mode === "bad-screenshot-schema" }),
    } })) };
  const message = { jsonrpc: "2.0", id: request.id, result };
  if (mode === "unexpected-id") message.id = 999;
  if (mode === "malformed") message.jsonrpc = "1.0";
  if (mode === "malformed-result" || (mode === "malformed-tools" && request.method === "tools/list")) message.result = {};
  if (mode === "rpc-error") { delete message.result; message.error = { code: -1, message: "failed" }; }
  reply(message);
  if (mode === "duplicate" || (mode === "duplicate-list" && request.method === "tools/list")) reply(message);
  if (mode === "late-stdout" && request.method === "tools/list") console.log("unexpected final log");
}).on("close", () => {
  if (mode === "no-exit") setInterval(() => {}, 1000);
  if (mode === "nonzero-exit") process.exitCode = 1;
});
`);
  try {
    const pidFile = join(dir, "descendant.pid");
    const run = (mode, launch = false) => checkProtocol(process.execPath, [fixture, mode, JSON.stringify(expectedNames), pidFile], 1000, launch);
    await run("valid");
    console.log("PASS valid replies and clean EOF exit");
    await run("valid", true);
    console.log("PASS tools/call and clean EOF exit");
    await assert.rejects(run("tool-error", true), /launched app tool call failed/);
    console.log("PASS rejects launched tool error");
    try {
      await assert.rejects(run("leaked-pipes", true), /exit deadline/);
      console.log("PASS rejects descendant-held pipes after successful tools/call and exit zero");
    } finally {
      if (existsSync(pidFile)) {
        try { process.kill(Number(readFileSync(pidFile, "utf8"))); } catch (error) { if (error.code !== "ESRCH") throw error; }
      }
    }
    for (const [mode, error] of [
      ["extra-stdout", /non-JSON stdout/],
      ["unexpected-id", /unexpected or duplicate response id/],
      ["duplicate", /unexpected or duplicate response id/],
      ["duplicate-list", /unexpected or duplicate response id/],
      ["late-stdout", /non-JSON stdout/],
      ["early-exit", /exited before|stdout closed before/],
      ["missing-stdout", /stdout closed before/],
      ["no-response", /initialize deadline/],
      ["no-list-response", /tools\/list deadline/],
      ["malformed", /JSON-RPC response/],
      ["malformed-result", /initialize result/],
      ["malformed-tools", /tools\/list result/],
      ["rpc-error", /JSON-RPC error/],
      ["missing-tool", /tool names/],
      ["bad-pointer-schema", /pointer action schemas/],
      ["bad-screenshot-schema", /screenshot schema must be strict/],
      ["nonzero-exit", /exit code 1/],
      ["no-exit", /exit deadline/],
    ]) {
      const started = Date.now();
      await assert.rejects(run(mode), (actual) => { assert.match(actual.message, error, `${mode}: ${actual.message}`); return true; }, mode);
      assert.ok(Date.now() - started < 3500, `${mode} must fail within its deadline`);
      console.log(`PASS rejects ${mode}`);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

try {
  if (process.argv[2] === "--self-test") {
    await selfTest();
  } else {
    const launch = process.argv[2] === "--launch";
    const bin = process.argv[launch ? 3 : 2];
    assert.ok(bin && isAbsolute(bin) && process.argv.length === (launch ? 4 : 3),
      `Usage: node ${fileURLToPath(import.meta.url)} [--launch] <absolute-executable> | --self-test`);
    await checkProtocol(bin, ["mcp"], 5000, launch);
    if (launch) console.log("PASS app tools/call, stdin EOF, server exit and stdout/stderr closure");
    console.log("PASS initialize, twelve tool names, pointer/screenshot schemas, JSON-RPC-only stdout, and clean exit");
  }
} catch (error) {
  console.error(`FAIL ${error.message}`);
  process.exitCode = 1;
}
