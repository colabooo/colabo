import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

export function checkVersions(versions) {
  const entries = Object.entries(versions);
  if (!entries.length || entries.some(([, value]) => typeof value !== "string" || !value.trim())) throw new Error("missing version");
  if (new Set(entries.map(([, value]) => value)).size !== 1) throw new Error("version mismatch");
  return entries[0][1];
}

export function readVersions(root = fileURLToPath(new URL("../", import.meta.url))) {
  const read = path => readFileSync(resolve(root, path), "utf8");
  const npm = JSON.parse(read("package.json"));
  const lock = JSON.parse(read("package-lock.json"));
  const cargo = read("src-tauri/Cargo.toml").split(/^\[/m).find(section => section.startsWith("package]"));
  const cargoLock = read("src-tauri/Cargo.lock").split("[[package]]").filter(section => /^name = "colabo"$/m.test(section));
  if (cargoLock.length !== 1) throw new Error("missing version in Cargo.lock");
  const version = section => /^version = "([^"]+)"$/m.exec(section ?? "")?.[1];
  return { npm: npm.version, npmLock: lock.version, npmLockRoot: lock.packages?.[""]?.version,
    cargo: version(cargo), cargoLock: version(cargoLock[0]), tauri: JSON.parse(read("src-tauri/tauri.conf.json")).version,
    console: version(read("src-tauri/console/Cargo.toml").split(/^\[/m).find(section => section.startsWith("package]"))) };
}

export function checkTag(tag, version) {
  if (tag !== `v${version}`) throw new Error("release tag must exactly match v<app version>");
}

export function requireSigning(platform, env) {
  const keys = platform === "macos"
    ? ["APPLE_CERTIFICATE", "APPLE_CERTIFICATE_PASSWORD", "APPLE_SIGNING_IDENTITY", "APPLE_ID", "APPLE_PASSWORD", "APPLE_TEAM_ID"]
    : platform === "windows" ? ["WINDOWS_CERTIFICATE", "WINDOWS_CERTIFICATE_PASSWORD", "WINDOWS_TIMESTAMP_URL"] : null;
  if (!keys) throw new Error("unsupported signing platform");
  const missing = keys.filter(key => typeof env[key] !== "string" || !env[key].trim());
  if (missing.length) throw new Error(`Missing signing variables: ${missing.join(", ")}`);
  if (platform === "macos" && !env.APPLE_SIGNING_IDENTITY.startsWith("Developer ID Application: ")) {
    throw new Error("Invalid signing variable: APPLE_SIGNING_IDENTITY (Developer ID Application required)");
  }
  if (platform === "windows") {
    let url;
    try { url = new URL(env.WINDOWS_TIMESTAMP_URL); } catch { /* Report the variable name only. */ }
    if (!url || !["http:", "https:"].includes(url.protocol) || url.username || url.password) throw new Error("Invalid signing variable: WINDOWS_TIMESTAMP_URL");
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = process.argv.slice(2);
    const version = checkVersions(readVersions());
    if (args[0] === "--signed" && args.length === 2) requireSigning(args[1], process.env);
    else if (args[0] === "--tag" && args.length === 2) checkTag(args[1], version);
    else if (args.length) throw new Error("Usage: release-check.mjs [--signed macos|windows | --tag v<version>]");
    console.log("PASS release validation");
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
