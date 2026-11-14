// PPTX export check: golden decks (written by src/export/pptx/golden.test.ts) → xmllint every part →
// LibreOffice PDF → page count = slide count → page PNGs. Also screenshots our own SlideView render
// (<name>-ref-N.png) with headless Chrome when it is installed, for side-by-side review.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { strFromU8, unzipSync } from "fflate";

const OUT = resolve(".superpowers/export-check");
const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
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
// (oox/source/ppt/slidetransition.cxx). Note its push import maps dir l/r to fromLeft/fromRight while u/d
// map to fromBottom/fromTop; dir is the direction of travel ([MS-PWVPDP] CT_Transition), so it reads our
// horizontal pushes mirrored. We assert what it reports.
const LO_PRESET = {
  entrance: { appear: "ooo-entrance-appear", fade: "ooo-entrance-fade-in", fly: "ooo-entrance-fly-in", wipe: "ooo-entrance-wipe", zoom: "ooo-entrance-fade-in-and-zoom", float: "ooo-entrance-ascend" },
  exit: { appear: "ooo-exit-disappear", fade: "ooo-exit-fade-out", fly: "ooo-exit-fly-out", wipe: "ooo-exit-wipe", zoom: "ooo-exit-fade-out-and-zoom", float: "ooo-exit-descend" },
  emphasis: { pulse: "ooo-emphasis-flash-bulb", spin: "ooo-emphasis-spin", grow: "ooo-emphasis-grow-and-shrink" },
};
const LO_NODE = { onClick: "on-click", withPrevious: "with-previous", afterPrevious: "after-previous" };
const LO_TRANSITION = {
  none: "",
  fade: () => "fade/crossfade",
  morph: () => "fade/crossfade", // no p159 support: the fade fallback
  push: (f) => `pushWipe/${{ top: "fromTop", bottom: "fromBottom", left: "fromRight", right: "fromLeft" }[f]}`,
  wipe: (f) => ({ top: "barWipe/topToBottom", bottom: "barWipe/topToBottom/reverse", left: "barWipe/leftToRight", right: "barWipe/leftToRight/reverse" })[f],
};
const DEFAULT_FROM = { fly: "bottom", wipe: "bottom", push: "bottom", transitionWipe: "right" };
const attr = (tag, name) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];
const hasText = (e) => (e.paragraphs ?? []).some((p) => p.runs.some((r) => r.text));
const split = (e) => e.type === "shape" && ["ellipse", "triangle", "line"].includes(e.geometry) && hasText(e);

function morphNames(deck) {
  const names = deck.slides.map(() => new Set());
  deck.slides.forEach((s, i) => {
    if (!i || s.transition.effect !== "morph") return;
    const prev = new Set(deck.slides[i - 1].elements.map((e) => e.name));
    for (const e of s.elements) if (prev.has(e.name)) [i - 1, i].forEach((k) => names[k].add(e.name));
  });
  return names;
}

function recognition(deck, content) {
  const problems = [];
  const styles = Object.fromEntries([...content.matchAll(/<style:style style:name="([^"]+)"[^>]*>([\s\S]*?)<\/style:style>/g)].map((m) => [m[1], m[2]]));
  const pages = [...content.matchAll(/(<draw:page [^>]*>)([\s\S]*?)<\/draw:page>/g)];
  if (pages.length !== deck.slides.length) return [`${pages.length} pages for ${deck.slides.length} slides`];
  const morph = morphNames(deck);
  deck.slides.forEach((slide, i) => {
    const [, pageTag, body] = pages[i];
    const where = `slide ${i + 1}`;
    // Transition
    const t = slide.transition;
    const style = styles[attr(pageTag, "draw:style-name")] ?? "";
    const got = [attr(style, "smil:type"), attr(style, "smil:subtype"), attr(style, "smil:direction")].filter(Boolean).join("/");
    const want = t.effect === "none" ? "" : LO_TRANSITION[t.effect](t.from ?? (t.effect === "push" ? DEFAULT_FROM.push : DEFAULT_FROM.transitionWipe));
    if (got !== want) problems.push(`${where}: transition ${t.effect} read as '${got}', want '${want}'`);
    // Shape names (morph pairs carry !!)
    const shapes = [...body.matchAll(/<draw:[\w-]+ [^>]*draw:name="([^"]*)"[^>]*>/g)].map((m) => [attr(m[0], "draw:id"), m[1]]);
    const ids = Object.fromEntries(shapes);
    const bang = shapes.map(([, n]) => n).filter((n) => n.startsWith("!!")).sort();
    const wantBang = slide.elements.filter((e) => morph[i].has(e.name)).flatMap((e) => [`!!${e.name}`, ...(split(e) ? [`!!${e.name} text`] : [])]).sort();
    if (bang.join() !== wantBang.join()) problems.push(`${where}: morph names [${bang}] want [${wantBang}]`);
    // Animations, in document order: one effect par per exported shape.
    const actual = [...body.matchAll(/<anim:par [^>]*presentation:preset-id[^>]*>[\s\S]*?smil:targetElement="([^"]+)"/g)].map((m) =>
      [ids[m[1]], attr(m[0], "presentation:preset-id"), attr(m[0], "presentation:preset-sub-type") ?? "", attr(m[0], "presentation:node-type")].join(" | "),
    );
    const expected = slide.animations.flatMap((a) => {
      const e = slide.elements.find((x) => x.id === a.target);
      const name = morph[i].has(e.name) ? `!!${e.name}` : e.name;
      const from = a.from ?? DEFAULT_FROM[a.effect];
      const sub = a.effect === "fly" || a.effect === "wipe" ? `from-${from}` : a.effect === "zoom" ? (a.kind === "exit" ? "out" : "in") : "";
      // The on-entry group's first item exports as afterEffect/withEffect, i.e. its own trigger.
      const rows = [[name, LO_PRESET[a.kind][a.effect], sub, LO_NODE[a.trigger]]];
      if (split(e)) rows.push([`${name} text`, LO_PRESET[a.kind][a.effect], sub, "with-previous"]);
      return rows.map((r) => r.join(" | "));
    });
    if (actual.join("\n") !== expected.join("\n"))
      problems.push(`${where}: animations differ\n  got:\n    ${actual.join("\n    ")}\n  want:\n    ${expected.join("\n    ")}`);
  });
  return problems;
}

rmSync(OUT, { recursive: true, force: true });
step("generate golden decks", () => {
  run("npx", ["vitest", "run", "src/export/pptx/golden.test.ts"], { env: { ...process.env, COLABO_EXPORT_CHECK: "1" } });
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
    const content = strFromU8(unzipSync(readFileSync(join(OUT, `${name}.odp`)))["content.xml"]);
    const problems = recognition(deck, content);
    if (problems.length) throw new Error(problems.join("\n"));
    return `${deck.slides.reduce((n, s) => n + s.animations.length, 0)} animations, ${deck.slides.filter((s) => s.transition.effect !== "none").length} transitions`;
  });

  step(`${name}: page PNGs`, () => {
    run("pdftoppm", ["-png", "-r", "48", join(OUT, `${name}.pdf`), join(OUT, `${name}-lo`)]);
  });

  if (existsSync(CHROME))
    step(`${name}: our render PNGs (Chrome)`, () => {
      for (let i = 1; i <= slides; i++)
        run(CHROME, ["--headless", "--hide-scrollbars", "--window-size=1280,720", "--force-device-scale-factor=0.5", `--screenshot=${join(OUT, `${name}-ref-${i}.png`)}`, pathToFileURL(join(OUT, `${name}-ref-${i}.html`)).href], { timeout: 60000 });
    });
}

console.log(failed ? `\n${failed} check(s) failed` : `\nall checks passed — images in ${OUT}`);
process.exit(failed ? 1 : 0);
