import test from "node:test";
import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { ownedPids, requireDisposableRunner, run } from "./native-check.mjs";

test("destructive acceptance refuses local, self-hosted, and incomplete environments", () => {
  const valid = { GITHUB_ACTIONS: "true", RUNNER_ENVIRONMENT: "github-hosted", RUNNER_TEMP: tmpdir() };
  requireDisposableRunner(valid, "darwin");
  requireDisposableRunner(valid, "win32");
  for (const env of [{}, { ...valid, GITHUB_ACTIONS: "false" }, { ...valid, RUNNER_ENVIRONMENT: "self-hosted" }, { ...valid, RUNNER_TEMP: "relative" }]) assert.throws(() => requireDisposableRunner(env, "darwin"), /disposable/);
  assert.throws(() => requireDisposableRunner(valid, "linux"), /macOS or Windows/);
});
test("cleanup selects exact owned executable paths only", () => {
  const rows = [{ pid: 12, path: "/owned/colabo" }, { pid: 13, path: "/other/colabo" }, { pid: 14, path: "/owned/colabo-helper" }, { pid: 1, path: "/owned/colabo" }, { pid: "15", path: "/owned/colabo" }];
  assert.deepEqual(ownedPids(rows, ["/owned/colabo"], "darwin"), [12]);
  assert.deepEqual(ownedPids([{ pid: 20, path: "C:\\Users\\runner\\Colabo.exe" }], ["c:/users/runner/colabo.exe"], "win32"), [20]);
});
test("subprocess checks are bounded and never expose captured output", () => {
  assert.equal(run(process.execPath, ["-e", "process.stdout.write('ok')"]), "ok");
  assert.throws(() => run(process.execPath, ["-e", "console.error('private-fixture'); process.exit(2)"]), error => /exit 2/.test(error.message) && !error.message.includes("private-fixture"));
  assert.throws(() => run(process.execPath, ["-e", "setInterval(()=>{},1000)"], { timeout: 100 }), /timeout\/spawn/);
});
