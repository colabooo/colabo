import { invoke } from "@tauri-apps/api/core";
import { isNetworkPath } from "../editor/images";

/** The two paths name one file, as the OS compares them: its Unicode form, and on Windows its case and slashes; what that
 * does not settle (a case-insensitive Mac disk, a `..`) the app asks the file system (files.rs same_file), never of a
 * network path. */
export async function sameFile(a: string, b: string): Promise<boolean> {
  const norm = (p: string) => (/^[A-Za-z]:[\\/]/.test(p) ? p.replace(/\\/g, "/").toLowerCase() : p).normalize("NFC");
  if (norm(a) === norm(b)) return true;
  const full = (p: string) => /^(\/|[A-Za-z]:[\\/])/.test(p) && !isNetworkPath(p);
  return full(a) && full(b) && (await invoke<boolean>("same_file", { a, b }).catch(() => false)) === true;
}
