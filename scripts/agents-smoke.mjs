// E2E smoke for several agents on one deck: two `colabo mcp` clients with different clientInfo.name drive the running
// (or auto-launched) app; then an element-targeted pointer and an MP4 export. Usage:
//   node scripts/agents-smoke.mjs [absolute-executable] [screenshot-dir]
// Edits a disposable deck and refuses to replace unsaved work, as scripts/mcp-smoke.mjs does.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";
import { connect } from "./lib/mcp-client.mjs";
import { decodePng } from "./lib/screen.mjs";

const bin = process.argv[2] ?? fileURLToPath(new URL(`../src-tauri/target/debug/colabo${process.platform === "win32" ? ".exe" : ""}`, import.meta.url));
const shots = process.argv[3] ?? join(tmpdir(), "colabo-agents-smoke");
if (!isAbsolute(bin) || !isAbsolute(shots)) { console.error("Usage: node scripts/agents-smoke.mjs [absolute-executable] [absolute-screenshot-dir]"); process.exit(1); }
mkdirSync(shots, { recursive: true });

const a = connect(bin, { stderr: "inherit" }), b = connect(bin, { stderr: "inherit" });
const done = (code) => { a.close(); b.close(); process.exit(code); };
const step = (name, pass, detail = "") => { console.log(`${pass ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`); if (!pass) done(1); };
setTimeout(() => step("overall timeout (300 s)", false), 300_000).unref();
const call = async (c, name, args = {}) => (await c.request("tools/call", { name, arguments: args })).result;
const text = (r) => r.content.filter((c) => c.type === "text").map((c) => c.text).join("\n");
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

step("initialize agent-a", (await a.initialize("agent-a")).result?.serverInfo?.name === "colabo");
step("initialize agent-b", (await b.initialize("agent-b")).result?.serverInfo?.name === "colabo");
const fresh = await call(a, "deck_new");
if (fresh.isError) step("deck_new", false, text(fresh));

// AC-2: A reads, B changes the slide, A's next apply names B; then nothing more to say.
const box = (name, x, y, fill) => ({ op: "add", slide: 0, element: { type: "shape", geometry: "rect", name, x, y, w: 240, h: 160, fill } });
step("A adds a box", !(await call(a, "apply", { label: "A box", ops: [box("box-a", 160, 200, "accent1")] })).isError);
await call(a, "outline");
step("B adds a box", !(await call(b, "apply", { label: "B box", ops: [box("box-b", 760, 200, "surface")] })).isError);
const noted = text(await call(a, "apply", { label: "A moves", ops: [{ op: "update", target: "box-a", props: { y: 240 } }] }));
step("A's apply names B's change", /Other agents:\n- agent-b changed slide 1 \[s_\w+\] index 0 after you last read it/.test(noted), noted.split("\n").find((l) => l.includes("agent-b")));
const quiet = text(await call(a, "apply", { label: "A again", ops: [{ op: "update", target: "box-a", props: { y: 260 } }] }));
step("no note when nothing changed since", !quiet.includes("Other agents"));

// AC-3: pointer by element.
const ids = Object.fromEntries([...text(await call(a, "outline")).matchAll(/"(box-[ab])" \[(e_\w+)\]/g)].map((m) => [m[1], m[2]]));
step("outline lists both boxes", ids["box-a"] && ids["box-b"], JSON.stringify(ids));
const clicked = await call(b, "pointer", { action: "click", target: { element: ids["box-b"] } });
step("click target box-b", !clicked.isError, text(clicked));
const sel = text(await call(a, "outline")).split("\n")[0];
step("the click selected box-b", sel.includes("box-b"), sel);
const missing = await call(a, "pointer", { action: "move", target: { element: "e_nope" } });
step("missing id says why", missing.isError && text(missing).startsWith("element_not_found:"), text(missing));
const coords = await call(a, "pointer", { action: "move", x: 10, y: 10 });
step("coordinate move still works", !coords.isError, text(coords));

// AC-1: two cursors at once, each fading on its own.
const pixels = async (name) => {
  const path = join(shots, `${name}.png`);
  rmSync(path, { force: true });
  const r = await call(a, "screenshot", { path });
  const img = decodePng(Buffer.from(r.content.find((c) => c.type === "image").data, "base64"));
  // Agent slot 1's teal (light and dark theme values), and slot 0's orange label fill.
  const count = (cols) => { let n = 0; for (let i = 0; i < img.rgba.length; i += 4) if (cols.some((c) => c.every((v, k) => Math.abs(img.rgba[i + k] - v) <= 6))) n++; return n; };
  return { path, teal: count([[0x0b, 0x7a, 0x5e], [0x14, 0xa3, 0x7f]]), orange: count([[0xf2, 0x4e, 0x1e], [0xff, 0x7a, 0x45]]) };
};
await call(a, "pointer", { action: "move", target: { element: ids["box-a"], anchor: "top-left" } });
await call(b, "pointer", { action: "move", target: { element: ids["box-b"], anchor: "bottom-right" } });
const both = await pixels("both-cursors");
step("both cursors drawn", both.teal > 20 && both.orange > 20, JSON.stringify(both));
await wait(2000);
await call(b, "pointer", { action: "move", target: { element: ids["box-b"] } });
await wait(1600);
const onlyB = await pixels("a-faded-b-shown");
step("A faded on its own, B still shown", onlyB.teal > 20, JSON.stringify(onlyB));
await wait(3500);
const none = await pixels("both-faded");
step("B faded too", none.teal < both.teal / 4, JSON.stringify(none));

// AC-7: a 3-slide deck with animations and transitions, exported to MP4.
const hold = 3;
const built = await call(a, "apply", { label: "Video deck", ops: [
  { op: "addSlide" }, { op: "addSlide" },
  { op: "add", slide: 1, element: { type: "text", name: "body", x: 160, y: 420, w: 600, h: 80, paragraphs: [{ runs: [{ text: "Second", size: 40 }] }] } },
  { op: "add", slide: 2, element: { type: "shape", geometry: "rect", name: "box-a", x: 700, y: 300, w: 240, h: 160, fill: "accent1" } },
  { op: "setAnimations", slide: 0, animations: [{ target: "box-b", kind: "entrance", effect: "fade", trigger: "withPrevious", duration: 400 }] },
  { op: "setAnimations", slide: 1, animations: [{ target: "body", kind: "entrance", effect: "float", duration: 400 }] },
  { op: "setTransition", slide: 1, transition: { effect: "fade", duration: 400 } },
  { op: "setTransition", slide: 2, transition: { effect: "morph", duration: 700 } },
] });
step("build the video deck", !built.isError, text(built).split("\n")[0]);
const mp4 = join(shots, "deck.mp4");
const started = Date.now();
const exported = await call(a, "export", { format: "mp4", path: mp4, overwrite: true, hold });
step("export mp4", !exported.isError && existsSync(mp4), `${text(exported)} in ${((Date.now() - started) / 1000).toFixed(1)} s`);
const expected = 4 * hold + 0.4 + 0.7; // 4 click states (slide 2 has one click) + fade + morph
try {
  const probe = execFileSync("ffprobe", ["-v", "error", "-count_frames", "-show_entries", "format=duration:stream=codec_name,width,height,avg_frame_rate,nb_read_frames", "-of", "json", mp4]).toString();
  const p = JSON.parse(probe), s = p.streams[0], seconds = Number(p.format.duration);
  writeFileSync(join(shots, "deck.ffprobe.json"), probe);
  step("mp4 is H.264 1920×1080 at 30 fps", s.codec_name === "h264" && s.width === 1920 && s.height === 1080 && s.avg_frame_rate === "30/1", JSON.stringify(s));
  step(`mp4 lasts ${expected} s ± 0.5`, Math.abs(seconds - expected) <= 0.5, `${seconds} s, ${s.nb_read_frames} frames decoded`);
} catch (e) {
  step("ffprobe the mp4", false, e.message);
}
done(0);
