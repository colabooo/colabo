// PPTX export check: golden decks (written by src/export/pptx/golden.test.ts) → xmllint every part →
// LibreOffice PDF → page count = slide count → page PNGs. Also screenshots our own SlideView render
// (<name>-ref-N.png) with headless Chrome when it is installed, for side-by-side review.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { unzipSync } from "fflate";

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
