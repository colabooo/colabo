// PPTX export check: golden decks (written by src/export/pptx/golden.test.ts) → xmllint every part →
// LibreOffice PDF → page count = slide count → page PNGs. Also screenshots our own SlideView render
// (<name>-ref-N.png) with headless Chrome (or Edge on Windows) when one is installed, for side-by-side review.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { strFromU8, unzipSync } from "fflate";

const OUT = resolve(".superpowers/export-check");
const CHROME = [
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  ...[process.env.PROGRAMFILES, process.env["PROGRAMFILES(X86)"], process.env.LOCALAPPDATA]
    .filter(Boolean)
    .flatMap((root) => [join(root, "Google/Chrome/Application/chrome.exe"), join(root, "Microsoft/Edge/Application/msedge.exe")]),
].find((p) => existsSync(p));
let failed = 0;
const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], ...opts });
function step(label, fn) {
  try {
    const note = fn();
    console.log(`ok   ${label}${note ? ` (${note})` : ""}`);
  } catch (e) {
    failed++;
    console.log(`FAIL ${label}\n     ${String(e.stderr || e.message).trim().split("\n").join("\n     ")}`);
  }
}

// LibreOffice's names for the PowerPoint presets we export (oox/source/ppt/commontimenodecontext.cxx,
// preset_mapping and convert_subtype), and what its importer makes of our transitions
// (oox/source/ppt/slidetransition.cxx). What to expect per slide comes from golden.test.ts (`expect` in
// <name>.json: exported shape names, resolved sides, morph names).
const LO_PRESET = {
  entrance: { appear: "ooo-entrance-appear", fade: "ooo-entrance-fade-in", fly: "ooo-entrance-fly-in", wipe: "ooo-entrance-wipe", zoom: "ooo-entrance-fade-in-and-zoom", float: "ooo-entrance-ascend" },
  exit: { appear: "ooo-exit-disappear", fade: "ooo-exit-fade-out", fly: "ooo-exit-fly-out", wipe: "ooo-exit-wipe", zoom: "ooo-exit-fade-out-and-zoom", float: "ooo-exit-descend" },
  emphasis: { pulse: "ooo-emphasis-flash-bulb", spin: "ooo-emphasis-spin", grow: "ooo-emphasis-grow-and-shrink" },
};
const LO_NODE = { onClick: "on-click", withPrevious: "with-previous", afterPrevious: "after-previous" };
const LO_CHART = { bar: "chart:bar", line: "chart:line", pie: "chart:circle", donut: "chart:ring" };
const LO_TRANSITION = {
  none: () => "",
  fade: () => "fade/crossfade",
  morph: () => "fade/crossfade", // no p159 support: the fade fallback
  // Our dir is the direction of travel ([MS-PWVPDP] CT_Transition); LibreOffice imports horizontal pushes
  // mirrored (l → fromLeft), tdf#83637: https://bugs.documentfoundation.org/show_bug.cgi?id=83637
  push: (f) => `pushWipe/${{ top: "fromTop", bottom: "fromBottom", left: "fromRight", right: "fromLeft" }[f]}`,
  wipe: (f) => ({ top: "barWipe/topToBottom", bottom: "barWipe/topToBottom/reverse", left: "barWipe/leftToRight", right: "barWipe/leftToRight/reverse" })[f],
};
const attr = (tag, name) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];

function recognition(expect, content, odp) {
  const problems = [];
  const styles = Object.fromEntries([...content.matchAll(/<style:style style:name="([^"]+)"[^>]*>([\s\S]*?)<\/style:style>/g)].map((m) => [m[1], m[2]]));
  const pages = [...content.matchAll(/(<draw:page [^>]*>)([\s\S]*?)<\/draw:page>/g)];
  if (pages.length !== expect.length) return [`${pages.length} pages for ${expect.length} slides`];
  expect.forEach((want, i) => {
    const [, pageTag, body] = pages[i];
    const where = `slide ${i + 1}`;
    const style = styles[attr(pageTag, "draw:style-name")] ?? "";
    const got = [attr(style, "smil:type"), attr(style, "smil:subtype"), attr(style, "smil:direction")].filter(Boolean).join("/");
    const wantT = LO_TRANSITION[want.transition.effect](want.transition.from);
    if (got !== wantT) problems.push(`${where}: transition ${want.transition.effect} read as '${got}', want '${wantT}'`);
    const shapes = [...body.matchAll(/<draw:[\w-]+ [^>]*draw:name="([^"]*)"[^>]*>/g)].map((m) => [attr(m[0], "draw:id"), m[1]]);
    const ids = Object.fromEntries(shapes);
    // Groups (p:grpSp) come back as draw:g with their names.
    const groups = [...body.matchAll(/<draw:g [^>]*draw:name="([^"]*)"/g)].map((m) => m[1]);
    if (groups.join() !== want.groups.join()) problems.push(`${where}: groups [${groups}] want [${want.groups}]`);
    const tables=[...body.matchAll(/<table:table(?:\s[^>]*)?>([\s\S]*?)<\/table:table>/g)];
    if(tables.length!==(want.tables??[]).length) problems.push(`${where}: ${tables.length} native tables, want ${(want.tables??[]).length}`);
    (want.tables??[]).forEach((t,j)=>{
      const xml=tables[j]?.[1]??"";
      const rows=[...xml.matchAll(/<table:table-row(?:\s[^>]*)?>/g)].length;
      const cols=[...xml.matchAll(/<table:table-column(?:\s[^>]*)?\/>/g)].length;
      if(cols!==t.cols) problems.push(`${where}: table ${t.name} has ${cols} columns, want ${t.cols}`);
      const merges=[...xml.matchAll(/<table:table-cell [^>]*(?:table:number-columns-spanned|table:number-rows-spanned)[^>]*>/g)].map((m)=>({rows:Number(attr(m[0],"table:number-rows-spanned")??1),cols:Number(attr(m[0],"table:number-columns-spanned")??1)}));
      if(JSON.stringify(merges)!==JSON.stringify(t.merges)) problems.push(`${where}: table ${t.name} merged cells differ`);
      if(rows!==t.rows) problems.push(`${where}: table ${t.name} has ${rows} rows, want ${t.rows}`);
    });
    // Chart sub-documents keep chart:class on the chart:chart element of "<Object N>/content.xml".
    const frames = [...body.matchAll(/<draw:frame [^>]*draw:name="([^"]*)"[^>]*>\s*<draw:object [^>]*xlink:href="\.\/([^"]+)"/g)];
    const gotCharts = frames.map(([, name, href]) => `${name}:${attr(strFromU8(odp[`${href}/content.xml`] ?? new Uint8Array()), "chart:class")}`);
    const wantCharts = (want.charts ?? []).map((c) => `${c.name}:${LO_CHART[c.kind]}`);
    if (gotCharts.join() !== wantCharts.join()) problems.push(`${where}: charts [${gotCharts}] want [${wantCharts}]`);
    const bang = shapes.map(([, n]) => n).filter((n) => n.startsWith("!!")).sort();
    if (bang.join() !== [...want.morphNames].sort().join()) problems.push(`${where}: morph names [${bang}] want [${want.morphNames}]`);
    // Animations, in document order: one effect par per exported shape.
    const actual = [...body.matchAll(/<anim:par [^>]*presentation:preset-id[^>]*>[\s\S]*?smil:targetElement="([^"]+)"/g)].map((m) =>
      [ids[m[1]], attr(m[0], "presentation:preset-id"), attr(m[0], "presentation:preset-sub-type") ?? "", attr(m[0], "presentation:node-type")].join(" | "),
    );
    const expected = want.shapes.map((s) => {
      const sub = s.effect === "fly" || s.effect === "wipe" ? `from-${s.from}` : s.effect === "zoom" ? (s.kind === "exit" ? "out" : "in") : "";
      // The on-entry group's first item exports as afterEffect/withEffect, i.e. its own trigger.
      return [s.name, LO_PRESET[s.kind][s.effect], sub, LO_NODE[s.trigger]].join(" | ");
    });
    if (actual.join("\n") !== expected.join("\n"))
      problems.push(`${where}: animations differ\n  got:\n    ${actual.join("\n    ")}\n  want:\n    ${expected.join("\n    ")}`);
  });
  return problems;
}

rmSync(OUT, { recursive: true, force: true });
step("generate golden decks", () => {
  // node + vitest's own entry, not npx: execFile cannot start npx.cmd on Windows.
  run(process.execPath, [resolve("node_modules/vitest/vitest.mjs"), "run", "src/export/pptx/golden.test.ts"], { env: { ...process.env, COLABO_EXPORT_CHECK: "1", COLABO_EXPORT_CHECK_DIR: OUT } });
  const decks = readdirSync(OUT).filter((f) => f.endsWith(".pptx"));
  if (!decks.length) throw new Error("no .pptx written");
  return decks.join(", ");
});

for (const file of existsSync(OUT) ? readdirSync(OUT).filter((f) => f.endsWith(".pptx")) : []) {
  const name = file.replace(/\.pptx$/, "");
  const slides = JSON.parse(readFileSync(join(OUT, `${name}.json`), "utf8")).slides.length;

  step(`${name}: xmllint every part`, () => {
    const parts = Object.entries(unzipSync(readFileSync(join(OUT, file))));
    for (const [path, bytes] of parts) {
      const dest = join(OUT, `${name}-parts`, path);
      mkdirSync(dirname(dest), { recursive: true });
      writeFileSync(dest, bytes);
      if (/\.(xml|rels)$/.test(path)) run("xmllint", ["--noout", dest]);
    }
    return `${parts.length} parts`;
  });

  step(`${name}: LibreOffice → PDF`, () => {
    run("soffice", [`-env:UserInstallation=${pathToFileURL(join(OUT, "lo-profile")).href}`, "--headless", "--convert-to", "pdf", "--outdir", OUT, join(OUT, file)], { timeout: 120000 });
    if (!existsSync(join(OUT, `${name}.pdf`))) throw new Error("no PDF produced");
  });

  step(`${name}: page count = ${slides} slides`, () => {
    const pages = Number(/Pages:\s+(\d+)/.exec(run("pdfinfo", [join(OUT, `${name}.pdf`)]))?.[1]);
    if (pages !== slides) throw new Error(`PDF has ${pages} pages`);
  });

  step(`${name}: LibreOffice recognises animations, transitions and morph names`, () => {
    const deck = JSON.parse(readFileSync(join(OUT, `${name}.json`), "utf8"));
    run("soffice", [`-env:UserInstallation=${pathToFileURL(join(OUT, "lo-profile")).href}`, "--headless", "--convert-to", "odp", "--outdir", OUT, join(OUT, file)], { timeout: 120000 });
    const odp = unzipSync(readFileSync(join(OUT, `${name}.odp`)));
    const content = strFromU8(odp["content.xml"]);
    const problems = recognition(deck.expect, content, odp);
    if (problems.length) throw new Error(problems.join("\n"));
    return `${deck.expect.reduce((n, s) => n + s.shapes.length, 0)} animated shapes, ${deck.expect.filter((s) => s.transition.effect !== "none").length} transitions`;
  });

  step(`${name}: page PNGs`, () => {
    run("pdftoppm", ["-png", "-r", "48", join(OUT, `${name}.pdf`), join(OUT, `${name}-lo`)]);
  });

  if (CHROME)
    step(`${name}: our render PNGs (Chrome)`, () => {
      for (let i = 1; i <= slides; i++)
        run(CHROME, ["--headless", "--hide-scrollbars", "--window-size=1280,720", "--force-device-scale-factor=0.5", `--screenshot=${join(OUT, `${name}-ref-${i}.png`)}`, pathToFileURL(join(OUT, `${name}-ref-${i}.html`)).href], { timeout: 60000 });
    });
}

step("writePdf: pdfinfo reads 2 pages of 960x540 pt", () => {
  const info = run("pdfinfo", [join(OUT, "writepdf.pdf")]);
  if (!/^Pages:\s+2$/m.test(info) || !/^Page size:\s+960 x 540 pts/m.test(info)) throw new Error(info);
});

console.log(failed ? `\n${failed} check(s) failed` : `\nall checks passed — images in ${OUT}`);
process.exit(failed ? 1 : 0);
