// E2E smoke: drive `colabo mcp` over stdio against the running (or auto-launched) app.
import { unzipSync, strFromU8 } from "fflate";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";
import { connect } from "./lib/mcp-client.mjs";
import { decodePng, findBox, gridSlidePoints, slidePoint } from "./lib/screen.mjs";

const bin = process.argv[2] ?? fileURLToPath(new URL(`../src-tauri/target/debug/colabo${process.platform === "win32" ? ".exe" : ""}`, import.meta.url));
if (!isAbsolute(bin) || process.argv.length > 3) {
  console.error("Usage: node scripts/mcp-smoke.mjs [absolute-executable]");
  process.exit(1);
}
const client = connect(bin, { stderr: "inherit" });
const temporary = new Set();
const request = async (method, params) => {
  const msg = await client.request(method, params).catch(e => step(e.message, false, e.detail));
  if (msg.error) step(`request ${msg.id}`, false, `JSON-RPC error ${msg.error.code}: ${msg.error.message}`);
  return msg;
};
const call = async (name, args = {}) => (await request("tools/call", { name, arguments: args })).result;
const text = (r) => r.content.filter((c) => c.type === "text").map((c) => c.text).join("\n");

function done(code) {
  client.close();
  for (const path of temporary) rmSync(path, { force: true });
  process.exit(code);
}
function step(name, pass, detail = "") {
  console.log(`${pass ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
  if (!pass) done(1);
}
setTimeout(() => step("overall timeout (180 s)", false), 180_000).unref();

const init = await client.initialize("smoke").catch(e => step(e.message, false, e.detail));
step("initialize", init.result?.serverInfo?.name === "colabo");

// The exact tool surface is checked by scripts/mcp-protocol.mjs.
const list = await request("tools/list");
step("tools/list", list.result?.tools?.length > 0, list.result?.tools?.map(t => t.name).join(", "));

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
step("apply reports the overflow", /\[text-overflow\] slide 1 \[s_\w+\] index 0 "cramped" \[e_\w+\]: /.test(text(applied)), text(applied).split("Lint:")[1]?.trim());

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
step("image paths must be absolute", wrongImage.isError && text(wrongImage)==="op[0] slide 1: image path must be absolute",text(wrongImage));

const shot = await call("render");
const image = shot.content?.find((c) => c.type === "image");
step("render returns an image", !shot.isError && image?.mimeType === "image/png" && image.data.length > 1000, `${image?.data.length ?? 0} base64 chars`);

// Separate known-layout interaction fixture. Canvas points come from where the slide shows up in a
// screenshot; the Inspector, Layers and toolbar points below still assume their app.css sizes.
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
// Cover the slide with a marker colour, find it in a screenshot, then remove it.
const marker = await call("apply", { label: "Find the slide", ops: [{ op: "add", slide: 0, element: { type: "shape", geometry: "rect", name: "smoke-marker", x: 0, y: 0, w: 1280, h: 720, fill: "#ff00ff" } }] });
if (marker.isError) step("add slide marker", false, text(marker));
const markerShot = await call("screenshot");
const slideBox = markerShot.isError ? null : findBox(decodePng(Buffer.from(markerShot.content.find(c => c.type === "image").data, "base64")), [255, 0, 255]);
if (!slideBox) step("find the slide in a screenshot", false, text(markerShot));
const unmarked = await call("apply", { label: "Remove slide marker", ops: [{ op: "delete", target: "smoke-marker" }] });
if (unmarked.isError) step("remove slide marker", false, text(unmarked));
const point = slidePoint(slideBox);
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
const activation = await call("pointer", { action: "click", clicks: 2, ...point(600, 445) });
step("activate known-layout virtual text target", !activation.isError, text(activation));
const typed = await call("pointer", { action: "type", text: "Pointer 한글🙂" });
step("virtual type commits", !typed.isError, text(typed));
const afterType = JSON.parse(text(await call("slide_get", { slide: 0 }))).elements.find(e => e.name === "pointer-fixture");
step("virtual typing uses the expected fixture", afterType?.paragraphs?.[0]?.runs?.map(r => r.text).join("") === "Pointer 한글🙂");
// The editor committed the typed text exactly (update exact: true); an agent's paragraphs keep what they leave unset.
step("typing kept the fixture's own run size", afterType?.paragraphs?.[0]?.runs?.every(r => r.size === 24));
const restyled = await call("apply", { label: "Restyle part of a line", ops: [{ op: "update", target: "pointer-fixture", props: { paragraphs: [{ runs: [{ text: "Pointer ", weight: 700 }, { text: "한글🙂" }] }] } }] });
const afterRestyle = JSON.parse(text(await call("slide_get", { slide: 0 }))).elements.find(e => e.name === "pointer-fixture");
step("update paragraphs keep the size they leave unset", !restyled.isError && afterRestyle?.paragraphs?.[0]?.runs?.map(r => `${r.text}@${r.size}/${r.weight ?? ""}`).join("|") === "Pointer @24/700|한글🙂@24/");
const undone = await call("apply", { label: "Put the typed text back", ops: [{ op: "update", target: "pointer-fixture", exact: true, props: { paragraphs: afterType.paragraphs } }] });
step("exact update restores the typed paragraphs", !undone.isError && JSON.stringify(JSON.parse(text(await call("slide_get", { slide: 0 }))).elements.find(e => e.name === "pointer-fixture").paragraphs) === JSON.stringify(afterType.paragraphs));
// Land exactly on the existing rectangle bottom (y480), so snapping stays stable at small zoom.
const dragged = await call("pointer", { action: "drag", from: point(600, 445), to: point(640, 505) });
step("known-layout drag completes", !dragged.isError, text(dragged));
const afterDrag = JSON.parse(text(await call("slide_get", { slide: 0 }))).elements.find(e => e.name === "pointer-fixture");
step("drag committed before subsequent read", afterDrag?.x === 600 && afterDrag?.y === 480, JSON.stringify({ x: afterDrag?.x, y: afterDrag?.y }));
await viewportShot();

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const slideJSON = async (slide = 0) => {
  const result = await call("slide_get", { slide });
  step("read native interaction slide", !result.isError);
  return JSON.parse(text(result));
};
const pointerStep = async (name, args) => {
  const result = await call("pointer", args);
  step(name, !result.isError, text(result));
};
const expectedElements = (await slideJSON()).elements;
const expectedFixture = expectedElements.find(e => e.name === "pointer-fixture");
const resized = await call("pointer", { action: "drag", from: point(880, 580), to: point(900, 600) });
step("virtual southeast resize completes", !resized.isError, text(resized));
Object.assign(expectedFixture, { w: 300, h: 120 });
step("resize changes only expected fixture dimensions", same((await slideJSON()).elements, expectedElements));

// Interior points from the fixed 240px Inspector/two-column fields; model checks
// fail explicitly if a platform's font metrics or layout no longer fit this fixture.
// Measured at 1440×900 with this text fixture selected: the X box (.num) spans y172–200, its
// scrub label x W-226..W-202 and its input x W-202..W-124.5 (W = viewport width; the panel is
// the last 240px). Click the input at (W-165, 186); the scrub starts on the label's centre (W-214).
await pointerStep("activate Inspector X field", { action: "click", x: viewport.width - 165, y: 186 });
await pointerStep("type Inspector X expression", { action: "type", text: "610" });
expectedFixture.x = 610;
step("Inspector field commits only fixture X", same((await slideJSON()).elements, expectedElements));
await pointerStep("reactivate Inspector X field", { action: "click", x: viewport.width - 165, y: 186 });
const invalidNumber = await call("pointer", { action: "type", text: "1/0" });
step("Inspector rejects invalid numeric expression", invalidNumber.isError && text(invalidNumber).startsWith("invalid_value:"), text(invalidNumber));
step("invalid Inspector expression leaves elements unchanged", same((await slideJSON()).elements, expectedElements));
await pointerStep("scrub Inspector X by twenty CSS pixels", { action: "drag", from: { x: viewport.width - 214, y: 186 }, to: { x: viewport.width - 194, y: 186 } });
expectedFixture.x = 630;
step("Inspector scrub commits only fixture X delta", same((await slideJSON()).elements, expectedElements));
await viewportShot();

const tableFixture = await call("apply", { label: "Native table fixture", ops: [
  { op: "add", slide: 0, element: { type: "table", name: "native-table", x: 600, y: 300, columns: [140, 140], rows: [60, 60], cells: [[{ paragraphs: [] }, { paragraphs: [] }], [{ paragraphs: [] }, { paragraphs: [] }]] } },
] });
step("create native table fixture", !tableFixture.isError, text(tableFixture).split("\n")[0]);
const expectedTableElements = (await slideJSON()).elements;
const expectedTable = expectedTableElements.at(-1);
step("native table fixture has expected bounds", expectedTable.name === "native-table" && expectedTable.w === 280 && expectedTable.h === 120);
await pointerStep("activate native table first cell", { action: "click", clicks: 2, ...point(620, 320) });
await pointerStep("type native table first cell", { action: "type", text: "Native 한글🙂" });
expectedTable.cells[0][0].paragraphs = [{ runs: [{ text: "Native 한글🙂" }] }];
step("table typing changes only the expected cell", same((await slideJSON()).elements, expectedTableElements));

await pointerStep("open Layers tab", { action: "click", x: 92, y: 69 });
// CSS row height24px; the newly added table and text are the first two rows.
await pointerStep("reorder first two Layers rows", { action: "drag", from: { x: 60, y: 111 }, to: { x: 60, y: 135 } });
const reorderedElements = [...expectedTableElements.slice(0, -2), expectedTableElements.at(-1), expectedTableElements.at(-2)];
step("Layers reorder changes only the expected element order", same((await slideJSON()).elements, reorderedElements));
await viewportShot();
const removedFixture = await call("apply", { label: "Remove pointer fixtures", ops: [{ op: "delete", target: "native-table" }, { op: "delete", target: "pointer-fixture" }] });
step("remove native interaction fixtures", !removedFixture.isError);
step("native interaction cleanup restores original slide", same(await slideJSON(), JSON.parse(beforeInvalid)));
await pointerStep("restore Slides tab", { action: "click", x: 32, y: 69 });

const chartAdd = await call("apply", { label: "Smoke chart", ops: [
  { op: "add", slide: 0, element: { type: "chart", name: "smoke-chart", kind: "bar", x: 600, y: 300, w: 480, h: 280, categories: ["A", "B"], series: [{ name: "S", values: [2, 5] }] } },
] });
step("apply adds a chart", !chartAdd.isError && text(await call("outline")).includes('chart:bar "smoke-chart"'), text(chartAdd));
const chartBad = await call("apply", { label: "Reject bad chart", ops: [{ op: "update", target: "smoke-chart", props: { series: [{ name: "S", values: [1] }] } }] });
step("apply rejects mismatched chart data", chartBad.isError && text(chartBad).includes("series 'S' has 1 values but there are 2 categories"), text(chartBad));
const chartRender = await call("render", { slide: 0 });
step("render a slide with a chart", !chartRender.isError && chartRender.content?.some((c) => c.type === "image"));
const lit = await call("apply", { label: "Highlight a bar", ops: [{ op: "update", target: "smoke-chart", props: { highlight: ["B"] } }] });
step("apply highlights a chart category", !lit.isError && text(lit).includes("highlight B"), text(lit).split("\n")[0]);
const litBad = await call("apply", { label: "Reject bad highlight", ops: [{ op: "update", target: "smoke-chart", props: { highlight: ["Z"] } }] });
step("apply lists the categories and series for a bad highlight", litBad.isError && text(litBad).includes("highlight 'Z' is not a category or a series; categories: A, B; series: S"), text(litBad));
// Design system v3: a series highlight on a two-series line names its lines at their ends (no legend).
const litSeries = await call("apply", { label: "Highlight a series", ops: [{ op: "update", target: "smoke-chart", props: { kind: "line", series: [{ name: "S", values: [2, 5] }, { name: "T", values: [3, 4] }], highlight: ["T"] } }] });
step("apply highlights a chart series", !litSeries.isError && text(litSeries).includes("highlight T"), text(litSeries).split("\n")[0]);
const slotPath = join(tmpdir(), `colabo-smoke-slot-${process.pid}.png`);
temporary.add(slotPath);
writeFileSync(slotPath, Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==", "base64"));
const slot = await call("apply", { label: "Smoke image slot", ops: [
  { op: "add", slide: 0, element: { type: "image", name: "smoke-slot", x: 80, y: 300, w: 160, h: 160, mask: "ellipse" } },
  { op: "add", slide: 0, element: { type: "text", name: "smoke-page", x: 1120, y: 668, w: 80, h: 24, paragraphs: [{ runs: [{ text: "", field: "slideNumber", size: 16 }] }] } },
] });
step("apply adds an empty image slot and lint flags it", !slot.isError && /image "smoke-slot" .* empty slot mask=ellipse/.test(text(slot)) && text(slot).includes("[image-slot]"), text(slot).split("Lint:")[1]?.trim());
step("a slide-number field shows the slide's number", text(slot).includes('"smoke-page"') && text(slot).includes("{slideNumber=1}"), text(slot).split("\n").find((l) => l.includes("smoke-page")));
const filled = await call("apply", { label: "Fill the slot", ops: [{ op: "update", target: "smoke-slot", props: { path: slotPath } }] });
rmSync(slotPath, { force: true });
step("apply fills an image slot from a path", !filled.isError && /image "smoke-slot" .* fit=cover asset=img_\w+ mask=ellipse/.test(text(filled)), text(filled).split("\n").find((l) => l.includes("smoke-slot")));
await call("apply", { label: "Remove slot and page number", ops: [{ op: "delete", target: "smoke-slot" }, { op: "delete", target: "smoke-page" }, { op: "update", target: "smoke-chart", props: { kind: "bar", series: [{ name: "S", values: [2, 5] }], highlight: null } }] });
const comp = await call("apply", { label: "Smoke component", ops: [{ op: "insertComponent", slide: 0, component: "quote", x: 80, y: 500, w: 480, text: { "quote-text": "스모크" } }] });
step("apply inserts a component as one group", !comp.isError && /group "quote" \[e_\w+\]/.test(text(comp)) && text(comp).includes("스모크"), text(comp).split("\n")[0]);
const badComp = await call("apply", { label: "Reject unknown component", ops: [{ op: "insertComponent", slide: 0, component: "nope" }] });
step("apply rejects an unknown component", badComp.isError && text(badComp).startsWith("op[0] slide 1: insertComponent: unknown component 'nope'; use one of plain-cover"), text(badComp));
// A plain deck lists the plain layouts in full and the other built-ins by id; all: true lists every one in full.
const library = await call("outline", { components: true }), libraryAll = await call("outline", { components: true, all: true });
step("outline lists the components", !library.isError && text(library).includes("built-in plain-cover") && /other built-ins \(all: true lists their slots\): .*\bquote\b/.test(text(library)) && !text(library).includes("built-in quote")
  && !libraryAll.isError && text(libraryAll).includes("built-in quote"), text(library).split("\n")[1]);
await call("apply", { label: "Remove smoke component", ops: [{ op: "delete", target: "quote" }] });

// Design system v2: theme + recipe, whole-slide layouts with the theme's heading font, Korean type on fill, units,
// deck rhythm and Korean last-line lint, all on slides 2–3 that are removed afterwards.
const styled = await call("apply", { label: "Smoke theme and recipe", ops: [{ op: "setTheme", preset: "noir", recipe: "keynote" }] });
step("setTheme sets a v2 theme and records the recipe", !styled.isError && text(await call("outline")).includes("Style: theme noir; recipe keynote"), text(styled).split("\n")[0]);
const layouts = await call("apply", { label: "Smoke layouts", ops: [
  { op: "addSlide" }, { op: "insertComponent", slide: 1, component: "cover", text: { title: "회의 자료는\n같이 만듭니다" } },
  { op: "addSlide" }, { op: "insertComponent", slide: 2, component: "metric-grid", text: { "metric-1": "38%" } },
  { op: "addSlide" }, { op: "insertComponent", slide: 3, component: "metric-grid" },
  { op: "add", slide: 3, element: { type: "text", name: "orphan", x: 80, y: 0, w: 760, h: 240, paragraphs: [{ lineHeight: 1.3, runs: [{ text: "에이전트가 고치는 동안 사람은 보고 있습니다", size: 48, font: "heading" }] }] } },
] });
const lint3 = text(layouts).split("Lint:")[1] ?? "";
step("layouts insert and lint finds a repeated layout and a Korean one-word last line", !layouts.isError && /\[layout-repeat\] slide 4/.test(lint3) && /\[ko-orphan\] slide 4 .*"orphan"/.test(lint3), lint3.trim());
const cover = JSON.parse(text(await call("slide_get", { slide: 1 })));
const ctitle = cover.elements[0].children.find((e) => e.name === "title");
// A keynote cover is the shown-deck design: centred, display size, the show scale's Hangul line height.
step("a layout's Korean title takes the heading font and the Korean line height", ctitle.paragraphs[0].runs[0].font === "heading" && ctitle.paragraphs[0].lineHeight === 1.18 && ctitle.paragraphs[0].align === "center", JSON.stringify(ctitle.paragraphs[0]));
const metrics = JSON.parse(text(await call("slide_get", { slide: 2 })));
const m1 = metrics.elements[0].children.find((e) => e.name === "metric-1").paragraphs[0].runs.map((r) => `${r.text}@${r.size}`).join(" ");
// One number given draws one (no sample number pads the row, r1).
step("a number slot sets its unit at half size; only the numbers given are drawn", m1 === "38@160 %@80" && metrics.elements[0].children.filter((e) => /^metric-\d$/.test(e.name)).length === 1, m1);
const coverShot = await call("render", { slide: 1 });
step("render draws a v2 layout in a v2 theme", !coverShot.isError && coverShot.content?.find((c) => c.type === "image")?.data.length > 1000, text(coverShot));
const sheet = await call("render", { sheet: true });
step("render sheet answers with one image and its Sheet line", !sheet.isError && sheet.content?.filter((c) => c.type === "image").length === 1 && /^Sheet: slides 1–\d+ of \d+, [34] columns/.test(text(sheet)), text(sheet));
const sheetApply = await call("apply", { label: "Smoke apply with sheet", sheet: true, ops: [{ op: "updateSlide", slide: 1, props: { notes: "smoke" } }] });
step("apply with sheet: true answers with one image and its Sheet line", !sheetApply.isError && sheetApply.content?.filter((c) => c.type === "image").length === 1 && /\n\nSheet: slides 1–\d+ of \d+, [34] columns/.test(text(sheetApply)), text(sheetApply).split("\n")[0]);
// An insert whose text does not fit is skipped and named; the good ops around it are applied.
const wideCell = "가나다라마바사아자차카타파하 ".repeat(6);
const partial = await call("apply", { label: "Smoke unfit insert", ops: [
  { op: "addSlide" }, { op: "insertComponent", slide: 4, component: "plain-list", text: { title: "맞는 슬라이드", "item-1": "첫째", "item-2": "둘째" } },
  { op: "addSlide" }, { op: "insertComponent", slide: 5, component: "plain-table", text: { title: "표", table: `구분\t${wideCell}\t${wideCell}\n가\t1\t2\n나\t3\t4` } },
] });
step("a batch with one unfit insert applies the rest and names that insert", !partial.isError && /^Not applied, the text does not fit \(send only these ops again, corrected\):\nop\[3\] slide 6: insertComponent "plain-table"/m.test(text(partial))
  && JSON.parse(text(await call("slide_get", { slide: 4 }))).elements.some((e) => e.name === "plain-list") && JSON.parse(text(await call("slide_get", { slide: 5 }))).elements.length === 0, text(partial).split("Not applied")[1]?.split("\n")[1] ?? text(partial).split("\n")[0]);
await call("apply", { label: "Remove smoke unfit slides", ops: [{ op: "deleteSlide", slide: 5 }, { op: "deleteSlide", slide: 4 }] });
// Design system v3: layouts draw only the items given; table-clean takes tab-separated rows as a ruled table that
// exports with its rules per cell edge; the chart part carries the app's plot layout.
const v3 = await call("apply", { label: "Smoke v3 layouts", ops: [
  { op: "addSlide" }, { op: "insertComponent", slide: 4, component: "process", text: { "step-1": "진단", "step-2": "시범", "step-3": "확대" } },
  { op: "addSlide" }, { op: "insertComponent", slide: 5, component: "table-clean", text: { table: "구분\t실적\n매출\t1,284\n합계\t1,284", source: "출처: 스모크" } },
] });
const steps3 = JSON.parse(text(await call("slide_get", { slide: 4 }))).elements[0].children.filter((e) => /^step-\d$/.test(e.name));
step("a process filled with three steps draws three columns across the width", !v3.isError && steps3.length === 3 && steps3[2].x + steps3[2].w === 1200, steps3.map((e) => `${e.name}@${e.x}`).join(" "));
const ruled = JSON.parse(text(await call("slide_get", { slide: 5 }))).elements[0].children.find((e) => e.type === "table");
step("table-clean takes the rows given as a ruled table with a total row", ruled?.rows.length === 3 && ruled.header && ruled.total && ruled.columnAlign?.[1] === "right" && ruled.rules?.header?.width === 2, JSON.stringify({ rows: ruled?.rows, total: ruled?.total, align: ruled?.columnAlign }));
{
  const path = join(tmpdir(), `colabo-smoke-v3-${process.pid}.pptx`);
  temporary.add(path);
  const r = await call("export", { format: "pptx", path });
  const parts = existsSync(path) ? unzipSync(readFileSync(path)) : {};
  rmSync(path, { force: true });
  const table = parts["ppt/slides/slide6.xml"] ? strFromU8(parts["ppt/slides/slide6.xml"]) : "";
  step("PPTX writes the ruled table natively with its rules per cell edge", !r.isError && table.includes("<a:tbl>") && table.includes('<a:lnB w="19050"><a:solidFill><a:schemeClr val="dk1"/>') && table.includes('marL="0"'), text(r));
  const chart = parts["ppt/charts/chart1.xml"] ? strFromU8(parts["ppt/charts/chart1.xml"]) : "";
  step("PPTX chart carries the app's plot area layout", chart.includes('<c:layoutTarget val="inner"/>'));
}
// Design system v3: the talk's length and slide count, a hero number at stage size, a step run, a
// chart with no value axis and its ends labelled, a framed table column; PPTX deletes the axis and frames the column.
{
  const timed = await call("apply", { label: "Smoke minutes", ops: [{ op: "setTheme", minutes: 15 }] });
  step("outline gives the slide count for the talk's length", !timed.isError && text(await call("outline")).includes("≈ 30–60 slides for 15 minutes"));
  const shown = await call("apply", { label: "Smoke shown deck", ops: [
    { op: "addSlide" }, { op: "insertComponent", slide: 6, component: "hero-stat", text: { number: "71%", caption: "반복된 덱", footnote: "출처: 스모크" } },
    { op: "addSlide" }, { op: "insertComponent", slide: 7, component: "focus-list", text: { "item-1": "하나", "item-2": "둘", "item-3": "셋" } },
    { op: "stepRun", slide: 7, steps: [{ focus: ["item-1"] }, { focus: ["item-2"] }, { focus: ["item-3"] }] },
    { op: "addSlide" }, { op: "add", slide: 10, element: { type: "chart", name: "q", kind: "bar", x: 80, y: 200, w: 760, h: 400, categories: ["2Q", "3Q", "4Q", "1Q", "2Q'", "3Q'"], series: [{ name: "s", values: [1, 2, 3, 2, 2, 1] }], highlight: ["4Q"] } },
    { op: "add", slide: 10, element: { type: "table", name: "pl", x: 80, y: 120, columns: [300, 200], rows: [40, 40], cells: [["구분", "3Q"], ["매출", "1"]].map((r) => r.map((t) => ({ paragraphs: [{ runs: [{ text: t }] }] }))), emphasisColumn: { index: 1 } } },
  ] });
  const hero = JSON.parse(text(await call("slide_get", { slide: 6 }))).elements[0].children.find((e) => e.name === "number");
  step("a keynote hero number is set at stage size", !shown.isError && hero.paragraphs[0].runs[0].size >= 200, `${hero?.paragraphs[0].runs[0].size}px`);
  const steps = [7, 8, 9].map(async (i) => JSON.parse(text(await call("slide_get", { slide: i }))));
  const [s7, s8, s9] = await Promise.all(steps);
  const lit = (s) => s.elements[0].children.filter((e) => e.opacity === undefined).map((e) => e.name).join();
  step("stepRun makes a slide per step, each lighting its item", s8.stepOf === s7.id && s9.stepOf === s7.id && lit(s7) === "item-1" && lit(s9) === "item-3", [lit(s7), lit(s8), lit(s9)].join(" / "));
  const qc = JSON.parse(text(await call("slide_get", { slide: 10 }))).elements.find((e) => e.name === "q");
  // Six bars (past chart.labelAll.max, 5): the recipe's focus labels; text at the show reading floor (28px, r3 B13).
  step("a chart added to a keynote deck takes the recipe's axis, labels and text size", qc.axis === "none" && qc.labels === "focus" && qc.fontSize === 28, JSON.stringify({ axis: qc.axis, labels: qc.labels, fontSize: qc.fontSize }));
  const path = join(tmpdir(), `colabo-smoke-dsv3-${process.pid}.pptx`);
  temporary.add(path);
  const r = await call("export", { format: "pptx", path });
  const parts = existsSync(path) ? unzipSync(readFileSync(path)) : {};
  rmSync(path, { force: true });
  const chartPart = Object.keys(parts).filter((k) => /^ppt\/charts\/chart\d+\.xml$/.test(k)).map((k) => strFromU8(parts[k])).find((x) => x.includes("<c:v>4Q</c:v>")) ?? "";
  step("PPTX deletes the value axis and labels the highlighted point alone", !r.isError && /<c:valAx>.*<c:delete val="1"\/>/.test(chartPart) && !/<c:valAx>.*majorGridlines/.test(chartPart) && /<c:dLbl><c:idx val="2"\/>/.test(chartPart));
  const slide11 = parts["ppt/slides/slide11.xml"] ? strFromU8(parts["ppt/slides/slide11.xml"]) : "";
  step("PPTX frames the table column with its own cell lines", (slide11.match(/<a:lnR w="19050"><a:solidFill><a:schemeClr val="dk1"\/>/g) ?? []).length >= 2);
  const lintAll = text(await call("lint", {}));
  step("lint counts the step run as one slide (no layout-repeat on it)", !/\[layout-repeat\] slide (9|10)/.test(lintAll), lintAll.split("\n").slice(0, 3).join(" | "));
}
// Design system v3 depth: theme gradients on a background and a name, an own gradient, a greyscale picture with a
// shadow, quote-on-image's scrim and product-stage's light; the render shows them, PPTX writes them natively, lint
// counts gradients and checks text on the photo.
{
  const red = join(tmpdir(), `colabo-smoke-red-${process.pid}.png`);
  temporary.add(red);
  writeFileSync(red, Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGN4pqEBAAMuATcNPhkWAAAAAElFTkSuQmCC", "base64"));
  const depth = await call("apply", { label: "Smoke depth", ops: [
    { op: "setTheme", preset: "night" },
    { op: "addSlide", background: "gradient.floor" }, { op: "insertComponent", slide: 11, component: "feature-name", text: { kicker: "01", name: "Gradient", gradient: "hero" } },
    { op: "addSlide" }, { op: "add", slide: 12, element: { type: "image", name: "photo", path: red, x: 80, y: 80, w: 400, h: 300, fit: "cover", grayscale: true, shadow: { color: "#00000080", blur: 24, x: 0, y: 12 } } },
    { op: "add", slide: 12, element: { type: "shape", name: "glow", geometry: "ellipse", x: 640, y: 80, w: 500, h: 300, fill: { kind: "radial", stops: [{ color: "accent1", pos: 0, alpha: 0.6 }, { color: "accent1", pos: 0.7, alpha: 0 }] } } },
    { op: "addSlide" }, { op: "insertComponent", slide: 13, component: "quote-on-image", text: { "quote-text": "사진 위의 문장", attribution: "스모크" }, images: { image: red } },
    { op: "addSlide" }, { op: "insertComponent", slide: 14, component: "product-stage", text: { kicker: "NEW", label: "무대 위" }, images: { image: red } },
  ] });
  rmSync(red, { force: true });
  step("a night deck takes gradients on a background, a name, a shape, a scrim and a light", !depth.isError && text(await call("outline")).includes("gradients gradient.hero, gradient.floor, gradient.bloom"), text(depth).split("\n")[0]);
  const px = (png, x, y) => { const i = (y * png.width + x) * 4; return [...png.rgba.subarray(i, i + 3)]; };
  const shot = async (slide) => decodePng(Buffer.from((await call("render", { slide })).content.find((c) => c.type === "image").data, "base64"));
  const name = await shot(11);
  // The name's glyphs run from the hero gradient's cyan (left) to its sand (right); the floor lightens downwards.
  const ink = (x0, x1) => { let best = null; for (let x = x0; x < x1; x++) for (let y = 300; y < 460; y++) { const c = px(name, x, y); if (!best || c[0] + c[1] + c[2] > best[0] + best[1] + best[2]) best = c; } return best; };
  const left = ink(380, 560), right = ink(720, 900), top = px(name, 20, 20), foot = px(name, 20, 700);
  step("render paints the name through its glyphs with the gradient, and the floor background", left[2] > left[0] + 40 && right[0] > right[2] + 40 && foot[2] > top[2] + 20, JSON.stringify({ left, right, top, foot }));
  const pic = await shot(12), at = px(pic, 280, 230);
  step("render draws the greyscale picture in greys", Math.max(...at) - Math.min(...at) <= 3 && at[0] > 40, JSON.stringify(at));
  const lint = text(await call("lint", {}));
  step("lint counts one gradient a slide (the background and the name are two) and checks text on the photo", /\[gradient-use\] slide 12 [^\n]*2 gradients/.test(lint) && !/\[text-on-image\]/.test(lint), lint.split("\n").filter((l) => /gradient|image/.test(l)).join(" | "));
  const path = join(tmpdir(), `colabo-smoke-depth-${process.pid}.pptx`);
  temporary.add(path);
  const r = await call("export", { format: "pptx", path });
  const parts = existsSync(path) ? unzipSync(readFileSync(path)) : {};
  rmSync(path, { force: true });
  const xml = (n) => (parts[`ppt/slides/slide${n}.xml`] ? strFromU8(parts[`ppt/slides/slide${n}.xml`]) : "");
  step("PPTX writes the background, the name run and the light (following its ellipse) as a:gradFill", !r.isError && /<p:bgPr><a:gradFill rotWithShape="1">/.test(xml(12)) && /<a:rPr [^>]*><a:gradFill/.test(xml(12)) && xml(13).includes('<a:path path="shape">'), text(r));
  step("PPTX writes the picture greyscale with its shadow", xml(13).includes("<a:grayscl/>") && /<p:pic>.*<a:outerShdw/.test(xml(13)));
  step("PPTX writes quote-on-image's scrim with alpha stops", /<a:gs pos="0"><a:schemeClr val="lt1"><a:alpha val="92000"\/>/.test(xml(14)));
  const off = await call("apply", { label: "Remove depth slides", ops: [14, 13, 12, 11].map((slide) => ({ op: "deleteSlide", slide })) });
  step("remove the depth slides", !off.isError, text(off).split("\n")[0]);
}
// r1 built-ins: a chart filled from tab-separated rows, the item an author lights, no sample text for a slot left out,
// pricing and team-list, a photo behind a cover; render draws the photo (the whole-drawing check passed).
{
  const photo = join(tmpdir(), `colabo-smoke-photo-${process.pid}.png`);
  temporary.add(photo);
  writeFileSync(photo, Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGN4pqEBAAMuATcNPhkWAAAAAElFTkSuQmCC", "base64"));
  const before = /recipe (\w+)/.exec(text(await call("outline")))?.[1] ?? null;
  const r1 = await call("apply", { label: "Smoke r1 built-ins", ops: [
    { op: "setTheme", preset: "forest", recipe: "pitch" },
    { op: "addSlide" }, { op: "insertComponent", slide: 11, component: "chart-focus", text: { takeaway: "도입 후 지연이 절반으로", chart: "구분\t건수\n현재\t416\n도입 후\t192", focus: "현재" } },
    { op: "addSlide" }, { op: "insertComponent", slide: 12, component: "process", text: { "step-1": "연동", "step-2": "배차", "step-3": "전송", focus: "2" } },
    { op: "addSlide" }, { op: "insertComponent", slide: 13, component: "pricing", text: { "tier-1": "월 이용", "price-1": "39,000원", "tier-2": "파일럿", "price-2": "무료", recommended: "2" } },
    { op: "addSlide" }, { op: "insertComponent", slide: 14, component: "team-list", text: { "name-1": "김도윤 대표", "credential-1": "물류 기획 9년", "name-2": "이서연 CTO", "credential-2": "경로 최적화 박사" } },
    { op: "addSlide" }, { op: "insertComponent", slide: 15, component: "cover", text: { title: "아침 배차를 20분으로" }, images: { image: photo } },
  ] });
  rmSync(photo, { force: true });
  step("r1 built-ins insert (chart rows, focus, pricing, team-list, a photo cover)", !r1.isError, text(r1).split("\n")[0]);
  const kids = async (slide) => JSON.parse(text(await call("slide_get", { slide }))).elements[0].children;
  const chart = (await kids(11)).find((e) => e.name === "chart");
  step("chart-focus takes its data from tab-separated rows and lights the focus", JSON.stringify(chart.categories) === '["현재","도입 후"]' && chart.series[0].values.join() === "416,192" && chart.highlight[0] === "현재", JSON.stringify({ c: chart.categories, h: chart.highlight }));
  const steps = await kids(12);
  step("process draws no step descriptions it was not given and lights the step asked for", !steps.some((e) => /-body$/.test(e.name)) && steps.find((e) => e.name === "track-2").stroke.color === "accent1" && steps.find((e) => e.name === "track-1").stroke.color !== "accent1");
  step("pricing frames the recommended tier", (await kids(13)).some((e) => e.name === "frame-2"));
  step("team-list sets names and credentials without photos", !(await kids(14)).some((e) => e.type === "image"));
  const cover = await kids(15);
  step("a cover takes a photo behind its text under a scrim", cover[0].type === "image" && cover[1].name === "scrim");
  const shot = await call("render", { slide: 15 }), img = shot.content.find((c) => c.type === "image");
  const png = img && decodePng(Buffer.from(img.data, "base64")), i = png ? (10 * png.width + 10) * 4 : 0;
  step("render draws the cover photo under its scrim (opaque, not the bare background)", !shot.isError && !!png && png.rgba[i + 3] === 255, text(shot));
  const off = await call("apply", { label: "Remove r1 slides", ops: [15, 14, 13, 12, 11].map((slide) => ({ op: "deleteSlide", slide })).concat([{ op: "setTheme", preset: "night", recipe: before }]) });
  step("remove the r1 slides", !off.isError, text(off).split("\n")[0]);
}
// Round r1 tool features: update the words or the style alone, scale a group's type with its box, list paragraphs,
// chart label formats and every-series labels, the new slide's index in apply, the file state in outline.
{
  const made = await call("apply", { label: "Smoke r1 tools", ops: [
    { op: "addSlide" },
    { op: "add", slide: 11, element: { type: "text", name: "t", x: 80, y: 80, w: 600, h: 80, paragraphs: [{ runs: [{ text: "처음", size: 40, color: "accent1" }] }] } },
    { op: "add", slide: 11, element: { type: "text", name: "l", x: 80, y: 200, w: 600, h: 120, paragraphs: [{ list: "bullet", runs: [{ text: "하나" }] }, { list: "bullet", runs: [{ text: "둘" }] }] } },
    { op: "add", slide: 11, element: { type: "chart", name: "c", kind: "bar", x: 700, y: 80, w: 500, h: 300, categories: ["A", "B"], series: [{ name: "s", values: [1.5, -2] }, { name: "u", values: [2, 3] }], labels: "all", format: { decimals: 1, suffix: "%", sign: true } } },
  ] });
  step("apply names the new slide with its index", !made.isError && /slide index 11/.test(text(made)), text(made).split("\n").slice(0, 3).join(" | "));
  const words = await call("apply", { label: "Smoke text", ops: [{ op: "update", slide: 11, target: "t", props: { text: "바뀐 말" } }, { op: "update", slide: 11, target: "t", props: { style: { weight: 700 } } },
    { op: "group", slide: 11, targets: ["t", "l"], name: "g" }] });
  const s11 = JSON.parse(text(await call("slide_get", { slide: 11 })));
  const t = s11.elements.find((e) => e.name === "g").children.find((e) => e.name === "t"), run = t.paragraphs[0].runs[0];
  step("update text keeps the style; update style patches it", !words.isError && run.text === "바뀐 말" && run.size === 40 && run.color === "accent1" && run.weight === 700, JSON.stringify(run));
  const g = s11.elements.find((e) => e.name === "g");
  const scaled = await call("apply", { label: "Smoke scale", ops: [{ op: "update", slide: 11, target: "g", props: { w: g.w * 1.5, scaleText: true } }] });
  const t2 = JSON.parse(text(await call("slide_get", { slide: 11 }))).elements.find((e) => e.name === "g").children.find((e) => e.name === "t");
  step("update scaleText scales a group's type with its box", !scaled.isError && t2.paragraphs[0].runs[0].size === 60, String(t2.paragraphs[0].runs[0].size));
  step("list paragraphs and chart formats are kept", s11.elements.find((e) => e.name === "g").children.find((e) => e.name === "l").paragraphs[0].list === "bullet" && s11.elements.find((e) => e.name === "c").format.suffix === "%");
  step("outline ends with the file state", /\nFile: [^\n]*(unsaved changes|not saved yet)[^\n]*$/.test(text(await call("outline"))));
  const off = await call("apply", { label: "Remove r1 tool slide", ops: [{ op: "deleteSlide", slide: 11 }] });
  step("remove the r1 tool slide", !off.isError, text(off).split("\n")[0]);
}
const cleaned = await call("apply", { label: "Remove smoke layouts", ops: [10, 9, 8, 7, 6, 5, 4, 3, 2, 1].map((slide) => ({ op: "deleteSlide", slide })).concat([{ op: "setTheme", preset: "ink", minutes: null }]) });
step("remove the layout slides and restore the theme", !cleaned.isError, text(cleaned).split("\n")[0]);

// Editor UI v3: the components popover and the theme cards, driven by the virtual pointer. Thumbnails take the deck's
// background, so a magenta one (the slide itself on surface) shows where the first tile is.
{
  const shotOf = async () => decodePng(Buffer.from((await call("screenshot")).content.find((c) => c.type === "image").data, "base64"));
  const marked = await call("apply", { label: "Mark thumbnails", ops: [{ op: "setTheme", theme: { colors: { bg: "#ff00ff" } } }, { op: "updateSlide", slide: 0, props: { background: "surface" } }] });
  if (marked.isError) step("mark thumbnails", false, text(marked));
  // app.css/Toolbar.tsx: the components button sits 101 px right of the toolbar's centre.
  await pointerStep("open the components popover", { action: "click", x: slideBox.x + slideBox.w / 2 + 101, y: viewport.height - 34 });
  let tile = null; // thumbnails draw once they scroll into view: allow them a moment
  for (let i = 0; i < 5 && !tile; i++) { if (i) await new Promise((r) => setTimeout(r, 300)); tile = findBox(await shotOf(), [255, 0, 255]); }
  step("the popover draws thumbnails in the deck's theme", !!tile && tile.w > 100 && tile.w < 200 && tile.h > 50 && tile.h < 120, JSON.stringify(tile));
  // The agent opened it: focus stayed put, so its next action is not refused as the user typing.
  const picked = await call("pointer", { action: "click", x: tile.x + tile.w / 2, y: tile.y + tile.h / 2 });
  const placed = text(await call("outline"));
  const group = /group "([^"]+)" \[(e_\w+)\]/.exec(placed.split("\n").filter((l) => l.startsWith("  group ")).at(-1) ?? "");
  step("a tile inserts its component, selected as one group", !picked.isError && !!group && placed.split("\n")[0].includes(`selected: "${group[1]}" [${group[2]}]`), placed.split("\n")[0]);
  const unmark = await call("apply", { label: "Unmark thumbnails", ops: [{ op: "delete", target: group?.[2] ?? "none" }, { op: "setTheme", preset: "ink" }, { op: "updateSlide", slide: 0, props: { background: "bg" } }] });
  step("remove the inserted component and restore the theme", !unmark.isError, text(unmark).split("\n")[0]);
  // With nothing selected the Inspector shows the theme cards: marigold's yellow is the only one of its kind.
  const card = findBox(await shotOf(), [0xf1, 0xc6, 0x4b]);
  step("the Inspector shows a preview card for each theme", !!card && card.w > 60 && card.h > 30, JSON.stringify(card));
  await pointerStep("pick the marigold theme card", { action: "click", x: card.x + card.w / 2, y: card.y + card.h / 2 });
  step("a theme card sets that theme", text(await call("outline")).includes("Style: theme marigold"));
  const ink = await call("apply", { label: "Restore ink", ops: [{ op: "setTheme", preset: "ink" }] });
  step("restore the ink theme", !ink.isError, text(ink).split("\n")[0]);
}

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

const gridBefore = [await slideJSON(0), await slideJSON(1)];
// app.css/Toolbar.tsx: 415px toolbar centred under the slide, last 32px button centred 186.5px right.
await pointerStep("open native Grid view", { action: "click", x: slideBox.x + slideBox.w / 2 + 186, y: viewport.height - 34 });
const [firstSlide, secondSlide] = gridSlidePoints(slideBox);
const gridReorder = await call("pointer", { action: "drag", from: firstSlide, to: secondSlide });
step("native grid slide reorder completes", !gridReorder.isError, text(gridReorder));
step("grid reorder changes only slide order", same([await slideJSON(0), await slideJSON(1)], [...gridBefore].reverse()));
await viewportShot();
await pointerStep("restore native grid slide order", { action: "drag", from: firstSlide, to: secondSlide });
step("grid cleanup restores original slides", same([await slideJSON(0), await slideJSON(1)], gridBefore));
await pointerStep("return to native Single view", { action: "click", clicks: 2, ...firstSlide });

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
    step("PPTX includes the native chart and its workbook", Object.keys(parts).includes("ppt/charts/chart1.xml") && Object.keys(parts).includes("ppt/embeddings/Microsoft_Excel_Worksheet1.xlsx"));
  }
  // The file this export wrote is written again; a file it did not write needs overwrite: true.
  const again = await call("export", { format, path });
  rmSync(path, { force: true });
  const other = join(tmpdir(), `colabo-smoke-${process.pid}-${Date.now()}-other.${format}`);
  temporary.add(other);
  writeFileSync(other, "not an export");
  const refused = await call("export", { format, path: other });
  const kept = readFileSync(other, "utf8") === "not an export";
  rmSync(other, { force: true });
  step(`export ${format}`, !r.isError && sig.every((b, i) => head[i] === b), text(r));
  step(`export ${format} again to its own file`, !again.isError, text(again));
  step(`export ${format} refuses to overwrite another file`, refused.isError && kept && text(refused).includes("pass overwrite: true"), text(refused));
}
// The font hand-off copies the bundled files the deck uses (here at least Pretendard) and their licences.
{
  const base = `colabo-smoke-${process.pid}-fonts`, path = join(tmpdir(), `${base}.pptx`), dir = join(tmpdir(), `${base}-fonts`);
  const r = await call("export", { format: "pptx", path, fonts: true, overwrite: true });
  const ok = existsSync(join(dir, "Pretendard-Regular.otf")) && existsSync(join(dir, "pretendard-OFL.txt"));
  rmSync(path, { force: true }); rmSync(dir, { recursive: true, force: true });
  step("export pptx with fonts saves the font files and licences beside it", !r.isError && ok, text(r));
  const pdf = await call("export", { format: "pdf", path: join(tmpdir(), `${base}.pdf`), fonts: true });
  step("export refuses fonts for pdf", pdf.isError && text(pdf) === "export: fonts (true or false) goes only with format pptx", text(pdf));
}
const relative = await call("export", { format: "pdf", path: "out.pdf" });
step("export rejects a relative path", relative.isError && text(relative) === "export: path must be absolute", text(relative));

done(0);
