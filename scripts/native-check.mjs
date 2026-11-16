// Destructive lifecycle checks belong only on a fresh, disposable hosted runner.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

const scripts = dirname(fileURLToPath(import.meta.url));
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
export function requireDisposableRunner(env, platform) {
  assert.ok(env.GITHUB_ACTIONS === "true" && env.RUNNER_ENVIRONMENT === "github-hosted" && isAbsolute(env.RUNNER_TEMP ?? ""), "native acceptance requires a disposable GitHub-hosted runner");
  assert.ok(["darwin", "win32"].includes(platform), "native acceptance requires macOS or Windows");
}
export function ownedPids(processes, executables, platform) {
  const normalize = path => platform === "win32" ? path.replaceAll("/", "\\").toLowerCase() : path;
  return processes.filter(item => Number.isInteger(item.pid) && item.pid > 1 && executables.some(path => normalize(path) === normalize(item.path))).map(item => item.pid);
}
export function run(command, args, options = {}) {
  const { onOutput, ...spawnOptions } = options;
  const started = Date.now();
  const result = spawnSync(command, args, { encoding: "utf8", timeout: 210_000, maxBuffer: 4 * 1024 * 1024, ...spawnOptions });
  if (onOutput) onOutput(result.stdout ?? "");
  assert.ok(!result.error && result.status === 0, `command failed: ${basename(command)} (exit ${result.status ?? "none"}, code ${result.error?.code ?? "none"}, signal ${result.signal ?? "none"}, elapsed ${Date.now() - started} ms)`);
  return result.stdout;
}
async function call(binary, cwd, name, args = {}) {
  const child = spawn(binary, ["mcp"], { cwd, stdio: ["pipe", "pipe", "ignore"] });
  try {
    return await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`MCP deadline: ${name}`)), 45_000);
      const finish = (error, result) => { clearTimeout(timer); error ? reject(error) : resolve(result); };
      child.on("error", () => finish(new Error("MCP spawn failed")));
      child.on("exit", () => finish(new Error("MCP exited before reply")));
      child.stdin.on("error", () => finish(new Error("MCP input closed")));
      const send = message => child.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...message }) + "\n");
      createInterface({ input: child.stdout }).on("line", line => {
        try {
          const message = JSON.parse(line);
          assert.ok(!message.error && !message.result?.isError, `MCP failed: ${name}`);
          if (message.id === 1) {
            send({ method: "notifications/initialized" });
            send({ id: 2, method: "tools/call", params: { name, arguments: args } });
          } else if (message.id === 2) finish(null, message.result);
        } catch { finish(new Error(`Invalid MCP result: ${name}`)); }
      });
      send({ id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "package-acceptance", version: "0" } } });
    });
  } finally {
    child.kill();
  }
}

async function main() {
  requireDisposableRunner(process.env, process.platform);
  const [inputBinary, packageDirectory] = process.argv.slice(2);
  assert.ok(inputBinary && isAbsolute(inputBinary) && existsSync(inputBinary) && process.argv.length <= 4, "pass an absolute release executable and optional bundle directory");
  const windows = process.platform === "win32";
  const sessionDirectory = join(homedir(), ".colabo");
  const appData = windows ? join(process.env.APPDATA, "xyz.colabo.app") : join(homedir(), "Library/Application Support/xyz.colabo.app");
  const installation = windows ? join(process.env.LOCALAPPDATA, "Colabo") : join(homedir(), "Applications/Colabo.app");
  for (const path of [sessionDirectory, appData, ...(packageDirectory ? [installation] : [])]) assert.ok(!existsSync(path), "refusing pre-existing Colabo state or installation");
  const work = mkdtempSync(join(process.env.RUNNER_TEMP, "colabo-native-"));
  const log = join(process.env.RUNNER_TEMP, "colabo-native-check.log");
  const lines = [];
  const record = message => { lines.push(message); writeFileSync(log, lines.join("\n") + "\n"); console.log(message); };
  const recordChecks = output => {
    for (const line of output.split("\n")) {
      const safe = /^(PASS|FAIL) [^—\r\n]+/.exec(line)?.[0].trim();
      if (safe) record(safe);
    }
  };
  let binary = inputBinary;
  const installedBinary = windows ? join(installation, "colabo.exe") : join(installation, "Contents/MacOS/colabo");
  const consoleFront = join(installation, "colabo.com");
  const executables = [inputBinary, installedBinary];
  const powershell = (script, env = {}) => run("pwsh", ["-NoProfile", "-NonInteractive", "-Command", `$ErrorActionPreference = 'Stop'; ${script}`], { env: { ...process.env, ...env }, cwd: work });
  const processes = () => windows
    ? JSON.parse(powershell("ConvertTo-Json -Compress -InputObject @(Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath } | ForEach-Object { @{ pid = [int]$_.ProcessId; path = $_.ExecutablePath } })"))
    : run("ps", ["-axo", "pid=,comm="]).trim().split("\n").map(line => { const match = /^\s*(\d+)\s+(.+)$/.exec(line); return match ? { pid: Number(match[1]), path: match[2] } : {}; });
  assert.equal(ownedPids(processes(), executables, process.platform).length, 0, "refusing existing Colabo process");
  const stop = async () => {
    for (const pid of ownedPids(processes(), executables, process.platform)) {
      if (windows) run("taskkill", ["/PID", String(pid), "/T", "/F"]);
      else process.kill(pid, "SIGKILL");
    }
    for (let i = 0; i < 50; i++) {
      if (!ownedPids(processes(), executables, process.platform).length) break;
      await delay(100);
    }
    assert.equal(ownedPids(processes(), executables, process.platform).length, 0, "app cleanup failed");
    rmSync(join(sessionDirectory, "session.json"), { force: true });
  };
  let mounted = false;
  const mount = join(work, "volume");
  let installer;
  const install = () => {
    if (windows) run(installer, ["/S"], { cwd: work });
    else { mkdirSync(dirname(installation), { recursive: true }); run("ditto", [join(mount, "Colabo.app"), installation]); }
    assert.ok(existsSync(installedBinary), "installed executable missing from current-user location");
    binary = installedBinary;
  };
  const uninstall = async () => {
    if (windows && existsSync(installedBinary)) {
      assert.ok(existsSync(join(installation, "uninstall.exe")), "installed NSIS uninstaller missing");
      run(join(installation, "uninstall.exe"), ["/S"], { cwd: work });
      for (let i = 0; i < 120 && (existsSync(installedBinary) || existsSync(consoleFront)); i++) await delay(500);
      assert.ok(!existsSync(installedBinary), "NSIS uninstall did not remove executable");
      assert.ok(!existsSync(consoleFront), "NSIS uninstall did not remove colabo.com");
    } else if (!windows) rmSync(installation, { recursive: true, force: true });
  };
  try {
    if (packageDirectory) {
      assert.ok(isAbsolute(packageDirectory), "bundle directory must be absolute");
      const directory = join(packageDirectory, windows ? "nsis" : "dmg");
      const packages = readdirSync(directory).filter(name => name.endsWith(windows ? "-setup.exe" : ".dmg"));
      assert.equal(packages.length, 1, "expected exactly one native installer");
      installer = join(directory, packages[0]);
      if (!windows) { run("hdiutil", ["attach", installer, "-readonly", "-nobrowse", "-mountpoint", mount]); mounted = true; }
      install();
      record("PASS clean current-user package installation");
      if (windows) {
        // Shells resolve `colabo` to colabo.com (PATHEXT) and wait for it; it must pass output and exit codes through.
        assert.ok(existsSync(consoleFront), "installed console front colabo.com missing");
        assert.match(run(consoleFront, ["install", "--help"], { cwd: work }), /Usage: colabo install/);
        const refused = spawnSync(consoleFront, ["install", "--agent", "nope"], { cwd: work, encoding: "utf8", timeout: 60_000 });
        assert.ok(refused.status === 1 && /--agent needs claude or codex/.test(refused.stderr), "colabo.com did not pass through the CLI error and exit code");
        record("PASS installed colabo.com passes CLI output and exit codes through");
      }
    }
    const help = run(binary, ["install", "--help"], { cwd: work });
    assert.match(help, /Usage: colabo install/);
    run(process.execPath, [join(scripts, "mcp-protocol.mjs"), binary], { cwd: work });
    record("PASS installed/native CLI and eleven-tool protocol from outside source checkout");
    run(process.execPath, [join(scripts, "mcp-protocol.mjs"), "--launch", binary], { cwd: work, onOutput: recordChecks });
    record("PASS cold-start MCP tools/call, stdin EOF and stdout/stderr closure");
    assert.ok(existsSync(join(sessionDirectory, "session.json")), "MCP did not launch the app");
    const session = JSON.parse(readFileSync(join(sessionDirectory, "session.json"), "utf8"));
    assert.ok(ownedPids(processes(), [binary], process.platform).includes(session.pid), "launched GUI must remain alive after MCP pipe EOF");
    const sessionBytes = readFileSync(join(sessionDirectory, "session.json"));
    const second = spawnSync(binary, [], { cwd: work, encoding: "utf8", timeout: 60_000 });
    assert.equal(second.status, 0, "second instance must exit cleanly while the first holds the recovery lock");
    if (!windows) assert.match(second.stderr, /Colabo is already running/);
    assert.ok(readFileSync(join(sessionDirectory, "session.json")).equals(sessionBytes), "second instance changed session.json");
    assert.ok(ownedPids(processes(), [binary], process.platform).includes(session.pid), "first instance must survive a second launch");
    record("PASS second instance exits cleanly and leaves the running app and session intact");
    run(process.execPath, [join(scripts, "mcp-smoke.mjs"), binary], { cwd: work, onOutput: recordChecks });
    record("PASS native GUI smoke: basic virtual move/click/type/drag, screenshots and exports (no Vite)");
    const deck = join(work, "preserved.colabo");
    await call(binary, work, "deck_save", { path: deck });
    const hash = () => createHash("sha256").update(readFileSync(deck)).digest("hex");
    const before = hash();
    await stop();
    if (packageDirectory) {
      install();
      assert.equal(hash(), before, "reinstall changed saved deck");
      await call(binary, work, "deck_open", { path: deck });
      const outline = await call(binary, work, "outline");
      assert.ok(outline.content.some(item => item.type === "text" && item.text.includes("Smoke test")), "reinstalled app did not read saved deck");
      await stop();
      record("PASS same-version reinstall and installed MCP reopen preserve saved deck");
      await uninstall();
      assert.equal(hash(), before, "uninstall changed saved deck");
      record("PASS uninstall preserves saved deck bytes");
      record("NOT TESTED cross-version upgrade: first release has no historical package");
    }
  } catch (error) {
    // Keep uploaded diagnostics free of session tokens, document contents, and subprocess output.
    record(`FAIL native acceptance: ${error.message}`);
    throw error;
  } finally {
    await stop();
    if (packageDirectory) await uninstall();
    if (mounted) run("hdiutil", ["detach", mount]);
    rmSync(sessionDirectory, { recursive: true, force: true });
    rmSync(appData, { recursive: true, force: true });
    rmSync(work, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { await main(); } catch (error) { console.error(error.message); process.exitCode = 1; }
}
