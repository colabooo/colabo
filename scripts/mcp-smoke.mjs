// E2E smoke: drive `colabo mcp` over stdio against the running (or auto-launched) app.
import { unzipSync, strFromU8 } from "fflate";
import { spawn } from "node:child_process";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

const bin = process.argv[2] ?? fileURLToPath(new URL(`../src-tauri/target/debug/colabo${process.platform === "win32" ? ".exe" : ""}`, import.meta.url));
if (!isAbsolute(bin) || process.argv.length > 3) {
  console.error("Usage: node scripts/mcp-smoke.mjs [absolute-executable]");
  process.exit(1);
}
const child = spawn(bin, ["mcp"], { stdio: ["pipe", "pipe", "inherit"] });
const waiting = new Map();
const temporary = new Set();
createInterface({ input: child.stdout }).on("line", (line) => {
  let msg;
  try {
    msg = JSON.parse(line);
  } catch {
    step("stdout carries only JSON-RPC", false, `non-JSON line: ${line.slice(0, 200)}`);
  }
  if (msg.error) step(`request ${msg.id}`, false, `JSON-RPC error ${msg.error.code}: ${msg.error.message}`);
  waiting.get(msg.id)?.(msg);
  waiting.delete(msg.id);
});

let nextId = 1;
const send = (msg) => child.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...msg }) + "\n");
const request = (method, params) =>
  new Promise((resolve) => {
    const id = nextId++;
    waiting.set(id, resolve);
    send({ id, method, params });
  });
const call = async (name, args = {}) => (await request("tools/call", { name, arguments: args })).result;
const text = (r) => r.content.filter((c) => c.type === "text").map((c) => c.text).join("\n");

child.on("error", (e) => step("spawn colabo mcp", false, e.message));
child.on("exit", (code) => step("mcp server stays up", false, `exited with ${code}`));

function done(code) {
  child.removeAllListeners("exit");
  child.kill();
  for (const path of temporary) rmSync(path, { force: true });
  process.exit(code);
}
function step(name, pass, detail = "") {
  console.log(`${pass ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
  if (!pass) done(1);
}
setTimeout(() => step("overall timeout (180 s)", false), 180_000).unref();

const init = await request("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "smoke", version: "0" } });
step("initialize", init.result?.serverInfo?.name === "colabo");
send({ method: "notifications/initialized" });

const list = await request("tools/list");
const expectedNames = ["deck_new", "deck_open", "deck_save", "outline", "slide_get", "apply", "lint", "render", "export", "pointer", "screenshot"];
step("tools/list has exactly eleven tools", JSON.stringify(list.result?.tools?.map(t => t.name).sort()) === JSON.stringify(expectedNames.sort()), list.result?.tools?.map(t => t.name).join(", "));

const fresh = await call("deck_new");
if (fresh.isError && text(fresh).startsWith("unsaved_changes")) {
  console.log("FAIL deck_new — the open deck has unsaved changes; save or close it in Colabo, then rerun.");
  done(1);
}
step("deck_new", !fresh.isError, text(fresh).split("\n")[0]);

const applied = await call("apply", {
  label: "Smoke test",
  ops: [
    { op: "add", slide: 0, element: { type: "text", name: "title", x: 80, y: 64, w: 1120, h: 120, paragraphs: [{ runs: [{ text: "Smoke test", size: 56, bold: true }] }] } },
    { op: "add", slide: 0, element: { type: "shape", geometry: "rect", x: 80, y: 240, w: 400, h: 240, fill: "accent1" } },
    // Deliberate overflow: several lines of 32px text in a 40px-high box.
    { op: "add", slide: 0, element: { type: "text", name: "cramped", x: 560, y: 240, w: 300, h: 40, paragraphs: [{ runs: [{ text: "This sentence is far too long to fit inside such a small box", size: 32 }] }] } },
  ],
});
step("apply", !applied.isError, text(applied).split("\n")[0]);
step("apply reports the overflow", /\[text-overflow\] slide 1 \[s_\w+\] "cramped" \[e_\w+\]: /.test(text(applied)), text(applied).split("Lint:")[1]?.trim());

const lint = await call("lint");
step("lint returns text", !lint.isError && text(lint).length > 0, text(lint).split("\n")[0]);

const out = await call("outline");
step("outline contains title", !out.isError && text(out).includes("Smoke test"));

const imagePath = join(tmpdir(), `colabo-smoke-image-${process.pid}.png`);
temporary.add(imagePath);
writeFileSync(imagePath, Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==", "base64"));
const addedImage = await call("apply", { label:"Smoke image", ops:[{op:"add",slide:0,element:{type:"image",name:"photo",path:imagePath,x:940,y:300,w:160,h:160,fit:"contain"}}] });
rmSync(imagePath,{force:true});
step("apply imports PNG", !addedImage.isError && text(addedImage).includes('image "photo"'), text(addedImage).split("\n")[0]);
const wrongImage = await call("apply",{label:"Reject relative image",ops:[{op:"add",slide:0,element:{type:"image",path:"relative.png"}}]});
step("image paths must be absolute", wrongImage.isError && text(wrongImage)==="op[0]: image path must be absolute",text(wrongImage));

const shot = await call("render");
const image = shot.content?.find((c) => c.type === "image");
step("render returns an image", !shot.isError && image?.mimeType === "image/png" && image.data.length > 1000, `${image?.data.length ?? 0} base64 chars`);

// Separate known-layout interaction fixture. app.css defines a 44px header, 200px
// slide list and 240px Inspector; Canvas fits 1280×720 with a 40px margin.
// No native window/title-bar offsets or platform toolbar coordinates are used.
async function viewportShot() {
  const result = await call("screenshot");
  const image = result.content?.find(c => c.type === "image");
  const dimensions = /^Viewport (\d+)×(\d+) CSS px; origin top-left; native title bar excluded$/.exec(text(result));
  const png = Buffer.from(image?.data ?? "", "base64");
  step("screenshot returns viewport PNG", !result.isError && image?.mimeType === "image/png" && dimensions
    && png.length > 24 && png.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])));
  const width = Number(dimensions[1]), height = Number(dimensions[2]);
  step("screenshot dimensions match CSS viewport", png.readUInt32BE(16) === width && png.readUInt32BE(20) === height, `${width}×${height}`);
  step("known-layout viewport is supported", width >= 1000 && height >= 650 && width <= 4096 && height <= 2160, `${width}×${height}`);
  return { width, height };
}
const viewport = await viewportShot();
const pointerMove = await call("pointer", { action: "move", x: viewport.width / 2, y: viewport.height / 2 });
step("virtual move completes", !pointerMove.isError, text(pointerMove));
const movedViewport = await viewportShot();
step("safe screenshot follows virtual move", JSON.stringify(movedViewport) === JSON.stringify(viewport));
const beforeInvalid = text(await call("slide_get", { slide: 0 }));
for (const coordinates of [{ x: -1, y: 0 }, { x: viewport.width, y: 0 }, { x: 0, y: viewport.height }]) {
  const invalid = await call("pointer", { action: "click", ...coordinates });
  step("pointer rejects out-of-viewport coordinates", invalid.isError && text(invalid).startsWith("invalid_request:"), text(invalid));
}
step("invalid coordinates never mutate the deck", text(await call("slide_get", { slide: 0 })) === beforeInvalid);
const fixture = await call("apply", { label: "Pointer interaction fixture", ops: [
  { op: "add", slide: 0, element: { type: "text", name: "pointer-fixture", x: 560, y: 420, w: 280, h: 100, paragraphs: [{ runs: [{ text: "Pointer before", size: 24 }] }] } },
] });
step("create known-layout text fixture", !fixture.isError, text(fixture).split("\n")[0]);
const canvasWidth = viewport.width - 200 - 240, canvasHeight = viewport.height - 44;
const zoom = Math.min((canvasWidth - 80) / 1280, (canvasHeight - 80) / 720);
const point = (x, y) => ({ x: 200 + (canvasWidth - 1280 * zoom) / 2 + x * zoom, y: 44 + (canvasHeight - 720 * zoom) / 2 + y * zoom });
const activation = await call("pointer", { action: "click", clicks: 2, ...point(600, 445) });
step("activate known-layout virtual text target", !activation.isError, text(activation));
const typed = await call("pointer", { action: "type", text: "Pointer 한글🙂" });
step("virtual type commits", !typed.isError, text(typed));
const afterType = JSON.parse(text(await call("slide_get", { slide: 0 }))).elements.find(e => e.name === "pointer-fixture");
step("virtual typing uses the expected fixture", afterType?.paragraphs?.[0]?.runs?.map(r => r.text).join("") === "Pointer 한글🙂");
// Land exactly on the existing rectangle bottom (y480), so snapping stays stable at small zoom.
const dragged = await call("pointer", { action: "drag", from: point(600, 445), to: point(640, 505) });
step("known-layout drag completes", !dragged.isError, text(dragged));
const afterDrag = JSON.parse(text(await call("slide_get", { slide: 0 }))).elements.find(e => e.name === "pointer-fixture");
step("drag committed before subsequent read", afterDrag?.x === 600 && afterDrag?.y === 480, JSON.stringify({ x: afterDrag?.x, y: afterDrag?.y }));
await viewportShot();
const removedFixture = await call("apply", { label: "Remove pointer fixture", ops: [{ op: "delete", target: "pointer-fixture" }] });
step("remove interaction fixture", !removedFixture.isError);

const anim = await call("apply", { label: "Smoke motion", ops: [{ op: "setAnimations", slide: 0, animations: [{ target: "title", kind: "entrance", effect: "fade" }] }] });
step("apply setAnimations", !anim.isError, text(anim).split("\n")[0]);

const first = await call("render", { step: 0 });
const firstImage = first.content?.find((c) => c.type === "image");
step("render step 0 returns an image", !first.isError && firstImage?.mimeType === "image/png" && firstImage.data.length > 1000, text(first));
step("render step 0 reports the click", text(first).includes("step 0 of 1"), text(first));

const full = await call("render");
step("render without step counts the clicks", !full.isError && text(full).includes("1 click steps"), text(full));

const morph = await call("apply", {
  label: "Smoke morph",
  ops: [
    { op: "duplicateSlide", slide: 0 },
    { op: "update", target: "title", slide: 1, props: { y: 200 } },
    { op: "setTransition", slide: 1, transition: { effect: "morph" } },
  ],
});
step("apply duplicateSlide + morph", !morph.isError, text(morph).split("\n")[0]);
const after = text(await call("outline"));
step("outline shows 2 slides and the morph", (after.match(/^Slide \d+ /gm) ?? []).length === 2 && after.includes("transition: morph"), after);

const magic = { pptx: [0x50, 0x4b], pdf: [0x25, 0x50, 0x44, 0x46], png: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] };
for (const [format, sig] of Object.entries(magic)) {
  const path = join(tmpdir(), `colabo-smoke-${process.pid}-${Date.now()}.${format}`);
  temporary.add(path);
  const r = await call("export", { format, path, ...(format === "pdf" && { steps: true }) });
  const head = existsSync(path) ? [...readFileSync(path).subarray(0, sig.length)] : [];
  if (format === "pptx" && existsSync(path)) {
    const parts=unzipSync(readFileSync(path));
    const media=Object.keys(parts).filter(p=>p.startsWith("ppt/media/"));
    step("PPTX includes shared image media",media.length===1 && strFromU8(parts["ppt/slides/slide1.xml"]).includes("<p:pic>"),media.join(", "));
  }
  const again = await call("export", { format, path });
  rmSync(path, { force: true });
  step(`export ${format}`, !r.isError && sig.every((b, i) => head[i] === b), text(r));
  step(`export ${format} refuses to overwrite`, again.isError && text(again).includes("pass overwrite: true"), text(again));
}
const relative = await call("export", { format: "pdf", path: "out.pdf" });
step("export rejects a relative path", relative.isError && text(relative) === "export: path must be absolute", text(relative));

done(0);
