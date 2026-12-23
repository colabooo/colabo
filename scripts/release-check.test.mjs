import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkVersions, checkTag, requireSigning, readVersions } from "./release-check.mjs";

const matching = { npm: "0.1.0", cargo: "0.1.0", tauri: "0.1.0", npmLock: "0.1.0", npmLockRoot: "0.1.0", cargoLock: "0.1.0", console: "0.1.0" };
const apple = ["APPLE_CERTIFICATE", "APPLE_CERTIFICATE_PASSWORD", "APPLE_SIGNING_IDENTITY", "APPLE_ID", "APPLE_PASSWORD", "APPLE_TEAM_ID"];
const windows = ["WINDOWS_CERTIFICATE", "WINDOWS_CERTIFICATE_PASSWORD", "WINDOWS_TIMESTAMP_URL"];
const credentials = keys => Object.fromEntries(keys.map(key => [key, key === "APPLE_SIGNING_IDENTITY" ? "Developer ID Application: fixture" : key === "WINDOWS_TIMESTAMP_URL" ? "https://timestamp.example.test" : "synthetic-secret"]));

test("all package and lockfile versions agree", () => {
  assert.equal(checkVersions(matching), "0.1.0");
  for (const key of Object.keys(matching)) {
    assert.throws(() => checkVersions({ ...matching, [key]: "0.2.0" }), /version mismatch/);
    assert.throws(() => checkVersions({ ...matching, [key]: undefined }), /missing version/);
  }
  assert.equal(checkVersions(readVersions()), readVersions().npm);
});
test("a console program of another version fails the check", () => {
  const root = mkdtempSync(join(tmpdir(), "colabo-release-"));
  try {
    for (const file of ["package.json", "package-lock.json", "src-tauri/Cargo.toml", "src-tauri/Cargo.lock", "src-tauri/tauri.conf.json", "src-tauri/console/Cargo.toml"]) cpSync(file, join(root, file));
    const console = join(root, "src-tauri/console/Cargo.toml");
    writeFileSync(console, readFileSync(console, "utf8").replace(/^version = "[^"]+"$/m, 'version = "9.9.9"'));
    assert.equal(readVersions(root).console, "9.9.9");
    assert.throws(() => checkVersions(readVersions(root)), /version mismatch/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
test("signed release tag is exact and required", () => {
  checkTag("v0.1.0", "0.1.0");
  for (const tag of [undefined, "", "v0.2.0", "0.1.0", "v0.1.0\n"]) assert.throws(() => checkTag(tag, "0.1.0"), /tag/);
});
for (const [platform, keys] of [["macos", apple], ["windows", windows]]) {
  test(`${platform} requires complete credentials without leaking values`, () => {
    assert.throws(() => requireSigning(platform, {}), new RegExp(keys[0]));
    const full = credentials(keys);
    requireSigning(platform, full);
    for (const key of keys) {
      const partial = { ...full, [key]: "  " };
      assert.throws(() => requireSigning(platform, partial), error => error.message === `Missing signing variables: ${key}`);
    }
    assert.throws(() => requireSigning(platform, { [keys[0]]: "do-not-print-me" }), error => !error.message.includes("do-not-print-me"));
  });
}
test("signed mode rejects ad-hoc identities and malformed timestamp endpoints", () => {
  assert.throws(() => requireSigning("macos", { ...credentials(apple), APPLE_SIGNING_IDENTITY: "-" }), /APPLE_SIGNING_IDENTITY/);
  assert.throws(() => requireSigning("windows", { ...credentials(windows), WINDOWS_TIMESTAMP_URL: "secret-invalid-url" }), error => error.message.includes("WINDOWS_TIMESTAMP_URL") && !error.message.includes("secret-invalid-url"));
  assert.throws(() => requireSigning("linux", {}), /platform/);
});
test("CLI signing failure is sanitized and nonzero", () => {
  const env = { ...process.env };
  for (const key of [...apple, ...windows]) delete env[key];
  env.APPLE_CERTIFICATE = "synthetic-secret-never-print";
  const result = spawnSync(process.execPath, ["scripts/release-check.mjs", "--signed", "macos"], { env, encoding: "utf8" });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /APPLE_CERTIFICATE_PASSWORD/);
  assert.ok(!`${result.stdout}${result.stderr}`.includes(env.APPLE_CERTIFICATE));
});
