import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { connect } from "./mcp-client.mjs";

// `node mcp` runs this fake server from the working directory: it answers out of order, and the
// tool named "garble" or "quit" breaks the transport.
const server = `
const lines = [];
require("node:readline").createInterface({ input: process.stdin }).on("line", line => {
  const m = JSON.parse(line);
  lines.push(m.method);
  if (m.method === "initialize") return console.log(JSON.stringify({ jsonrpc: "2.0", id: m.id, result: { serverInfo: { name: "fake" } } }));
  if (m.method !== "tools/call") return;
  if (m.params.name === "garble") return console.log("not json");
  if (m.params.name === "quit") process.exit(3);
  const reply = { jsonrpc: "2.0", id: m.id, result: { seen: lines.slice(), args: m.params.arguments } };
  setTimeout(() => console.log(JSON.stringify(reply)), m.params.arguments.wait);
});`;

test("correlates replies, initializes once and reports transport failures with fixed messages", async () => {
  const cwd = mkdtempSync(join(tmpdir(), "colabo-mcp-client-"));
  writeFileSync(join(cwd, "mcp"), server);
  try {
    const client = connect(process.execPath, { cwd });
    assert.equal((await client.initialize("test")).result.serverInfo.name, "fake");
    const [slow, fast] = await Promise.all([
      client.request("tools/call", { name: "a", arguments: { wait: 50 } }),
      client.request("tools/call", { name: "b", arguments: { wait: 0 } }),
    ]);
    assert.deepEqual([slow.result.args.wait, fast.result.args.wait], [50, 0]);
    assert.deepEqual(slow.result.seen, ["initialize", "notifications/initialized", "tools/call"]);
    await assert.rejects(client.request("tools/call", { name: "garble", arguments: {} }), e => e.message === "MCP wrote a non-JSON line" && e.detail === "not json");
    await assert.rejects(client.request("tools/call", { name: "b", arguments: {} }), /non-JSON/);
    client.close();

    const quitting = connect(process.execPath, { cwd });
    await quitting.initialize("test");
    await assert.rejects(quitting.request("tools/call", { name: "quit", arguments: {} }), e => e.message === "MCP exited before reply" && e.detail === "exited with 3");
    quitting.close();

    const missing = connect(join(cwd, "missing-binary"), { cwd });
    await assert.rejects(missing.initialize("test"), /MCP spawn failed|MCP input closed/);
    missing.close();
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
