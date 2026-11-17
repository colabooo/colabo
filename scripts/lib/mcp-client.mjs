// `colabo mcp` over stdio for the smoke and native checks: one JSON-RPC message per line,
// replies matched by id. Errors carry fixed messages (native-check uploads them); the raw
// detail, if any, is on `error.detail`. scripts/mcp-protocol.mjs keeps its own transport.
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";

export function connect(binary, { cwd, stderr = "ignore" } = {}) {
  const child = spawn(binary, ["mcp"], { cwd, stdio: ["pipe", "pipe", stderr] });
  const waiting = new Map();
  let nextId = 1, failure = null;
  const fail = (message, detail) => {
    failure ??= Object.assign(new Error(message), { detail });
    for (const { reject } of waiting.values()) reject(failure);
    waiting.clear();
  };
  child.on("error", e => fail("MCP spawn failed", e.message));
  child.on("exit", code => fail("MCP exited before reply", `exited with ${code}`));
  child.stdin.on("error", () => fail("MCP input closed"));
  createInterface({ input: child.stdout }).on("line", line => {
    let message;
    try { message = JSON.parse(line); } catch { return fail("MCP wrote a non-JSON line", line.slice(0, 200)); }
    waiting.get(message.id)?.resolve(message);
    waiting.delete(message.id);
  });
  const send = message => child.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...message }) + "\n");
  /** Resolves with the whole response message, `error` included. */
  const request = (method, params) => failure ? Promise.reject(failure) : new Promise((resolve, reject) => {
    const id = nextId++;
    waiting.set(id, { resolve, reject });
    send({ id, method, params });
  });
  return {
    request,
    async initialize(clientName) {
      const response = await request("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: clientName, version: "0" } });
      send({ method: "notifications/initialized" });
      return response;
    },
    close() {
      child.removeAllListeners("exit");
      child.kill();
    },
  };
}
