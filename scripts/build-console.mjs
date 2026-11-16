// Builds colabo.com, the Windows console front (src-tauri/console), for the NSIS installer:
//   node scripts/build-console.mjs [--target <triple>]
// The result is src-tauri/target/console/colabo.com, which src-tauri/tauri.console.conf.json bundles.
import { execFileSync } from "node:child_process";
import { copyFileSync } from "node:fs";
import { join, resolve } from "node:path";

const args = process.argv.slice(2);
const at = args.indexOf("--target");
const target = at >= 0 ? args[at + 1] : undefined;
if ((at >= 0 && !target) || args.length !== (target ? 2 : 0)) throw new Error("usage: node scripts/build-console.mjs [--target <triple>]");

const dir = resolve("src-tauri/target/console");
execFileSync("cargo", ["build", "--release", "--locked", "--manifest-path", "src-tauri/console/Cargo.toml", "--target-dir", dir, ...(target ? ["--target", target] : [])], { stdio: "inherit" });
const built = join(dir, ...(target ? [target] : []), "release", "colabo-console.exe");
copyFileSync(built, join(dir, "colabo.com"));
console.log(`wrote ${join(dir, "colabo.com")}`);
