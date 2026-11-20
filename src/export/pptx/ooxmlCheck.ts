// Test-only: an independent check of exported PPTX packages against the OOXML rules PowerPoint enforces (ECMA-376
// Part 1 complex-type sequences, simple-type ranges; Part 2 relationships and content types). It reads the XML the
// exporter wrote back as a tree, so it does not share code with the writer. Used by ooxml.test.ts and props.test.ts.
import { strFromU8, unzipSync } from "fflate";

export type Node = { tag: string; attrs: Record<string, string>; kids: Node[]; text: string };

const ENT: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const unesc = (s: string) => s.replace(/&(amp|lt|gt|quot|apos);/g, (_, e: string) => ENT[e]);

/** A strict little parser for the XML the exporter writes (no CDATA, comments or DTDs): throws on anything not well formed. */
export function parseXml(xml: string): Node {
  const src = xml.replace(/^<\?xml[^?]*\?>\s*/, "");
  const root: Node = { tag: "#root", attrs: {}, kids: [], text: "" };
  const stack = [root];
  const re = /<(\/?)([A-Za-z_][\w.:-]*)((?:\s+[\w.:-]+="[^"<]*")*)\s*(\/?)>|([^<]+)/gy;
  let at = 0;
  for (let m = re.exec(src); m; m = re.exec(src)) {
    at = re.lastIndex;
    const [, close, tag, attrText, self, text] = m;
    const top = stack[stack.length - 1];
    if (text !== undefined) { if (/[<>]/.test(text)) throw new Error(`bad text ${text.slice(0, 40)}`); top.text += unesc(text); continue; }
    if (close) {
      if (top.tag !== tag) throw new Error(`</${tag}> closes <${top.tag}>`);
      stack.pop();
      continue;
    }
    const attrs: Record<string, string> = {};
    for (const [, k, v] of attrText.matchAll(/([\w.:-]+)="([^"]*)"/g)) {
      if (k in attrs) throw new Error(`<${tag}> repeats ${k}`);
      attrs[k] = unesc(v);
    }
    const node: Node = { tag, attrs, kids: [], text: "" };
    top.kids.push(node);
    if (!self) stack.push(node);
  }
  if (at !== src.length) throw new Error(`unparsed XML at ${at}: ${src.slice(at, at + 60)}`);
  if (stack.length !== 1 || root.kids.length !== 1) throw new Error("unbalanced XML");
  return root.kids[0];
}

export function* nodes(n: Node, path = ""): Generator<[Node, string]> {
  const here = `${path}/${n.tag}`;
  yield [n, here];
  for (const k of n.kids) yield* nodes(k, here);
}

// ---- CT_* sequences: each entry is one position; names in an entry are a choice. "*" after a name: repeatable. ----
const FILL = ["a:noFill", "a:solidFill", "a:gradFill", "a:blipFill", "a:pattFill", "a:grpFill"];
const EFFECT = ["a:effectLst", "a:effectDag"];
const COLOR = ["a:scrgbClr", "a:srgbClr", "a:hslClr", "a:sysClr", "a:schemeClr", "a:prstClr"];
const SHAPE_PROPS = [["a:xfrm"], ["a:custGeom", "a:prstGeom"], FILL, ["a:ln"], EFFECT, ["a:scene3d"], ["a:sp3d"], ["a:extLst"]];
const RUN_PROPS = [["a:ln"], FILL, EFFECT, ["a:highlight"], ["a:uLnTx", "a:uLn"], ["a:uFillTx", "a:uFill"], ["a:latin"], ["a:ea"], ["a:cs"], ["a:sym"], ["a:hlinkClick"], ["a:hlinkMouseOver"], ["a:rtl"], ["a:extLst"]];
const GROUP = [["p:nvGrpSpPr"], ["p:grpSpPr"], ["p:sp*", "p:grpSp*", "p:graphicFrame*", "p:cxnSp*", "p:pic*", "p:contentPart*"], ["p:extLst"]];
const BLIP_EFFECTS = ["a:alphaBiLevel", "a:alphaCeiling", "a:alphaFloor", "a:alphaInv", "a:alphaMod", "a:alphaModFix", "a:alphaRepl", "a:biLevel", "a:blur", "a:clrChange", "a:clrRepl", "a:duotone", "a:fillOverlay", "a:grayscl", "a:hsl", "a:lum", "a:tint"].map((t) => `${t}*`);
const CLR_MODS = ["a:tint", "a:shade", "a:comp", "a:inv", "a:gray", "a:alpha", "a:alphaOff", "a:alphaMod", "a:hue", "a:hueOff", "a:hueMod", "a:sat", "a:satOff", "a:satMod", "a:lum", "a:lumOff", "a:lumMod", "a:red", "a:redOff", "a:redMod", "a:green", "a:greenOff", "a:greenMod", "a:blue", "a:blueOff", "a:blueMod", "a:gamma", "a:invGamma"].map((t) => `${t}*`);
export const SEQUENCES: Record<string, string[][]> = {
  "p:sld": [["p:cSld"], ["p:clrMapOvr"], ["p:transition", "mc:AlternateContent"], ["p:timing"], ["p:extLst"]],
  "p:cSld": [["p:bg"], ["p:spTree"], ["p:custDataLst"], ["p:controls"], ["p:extLst"]],
  "p:bg": [["p:bgPr", "p:bgRef"]],
  "p:bgPr": [FILL, EFFECT, ["p:extLst"]],
  "p:spTree": GROUP,
  "p:grpSp": GROUP,
  "p:grpSpPr": [["a:xfrm"], FILL, EFFECT, ["a:scene3d"], ["a:extLst"]],
  "p:sp": [["p:nvSpPr"], ["p:spPr"], ["p:style"], ["p:txBody"], ["p:extLst"]],
  "p:nvSpPr": [["p:cNvPr"], ["p:cNvSpPr"], ["p:nvPr"]],
  "p:pic": [["p:nvPicPr"], ["p:blipFill"], ["p:spPr"], ["p:style"], ["p:extLst"]],
  "p:nvPicPr": [["p:cNvPr"], ["p:cNvPicPr"], ["p:nvPr"]],
  "p:blipFill": [["a:blip"], ["a:srcRect"], ["a:tile", "a:stretch"]],
  "a:blip": [BLIP_EFFECTS, ["a:extLst"]],
  "a:stretch": [["a:fillRect"]],
  "p:cxnSp": [["p:nvCxnSpPr"], ["p:spPr"], ["p:style"], ["p:extLst"]],
  "p:graphicFrame": [["p:nvGraphicFramePr"], ["p:xfrm"], ["a:graphic"], ["p:extLst"]],
  "p:spPr": SHAPE_PROPS,
  "a:xfrm": [["a:off"], ["a:ext"], ["a:chOff"], ["a:chExt"]],
  "p:xfrm": [["a:off"], ["a:ext"]],
  "a:prstGeom": [["a:avLst"]],
  "a:avLst": [["a:gd*"]],
  "a:ln": [["a:noFill", "a:solidFill", "a:gradFill", "a:pattFill"], ["a:prstDash", "a:custDash"], ["a:round", "a:bevel", "a:miter"], ["a:headEnd"], ["a:tailEnd"], ["a:extLst"]],
  "a:solidFill": [COLOR],
  "a:gradFill": [["a:gsLst"], ["a:lin", "a:path"], ["a:tileRect"]],
  "a:gsLst": [["a:gs*"]],
  "a:gs": [COLOR],
  "a:path": [["a:fillToRect"]],
  "a:srgbClr": [CLR_MODS],
  "a:schemeClr": [CLR_MODS],
  "a:effectLst": [["a:blur"], ["a:fillOverlay"], ["a:glow"], ["a:innerShdw"], ["a:outerShdw"], ["a:prstShdw"], ["a:reflection"], ["a:softEdge"]],
  "a:outerShdw": [COLOR],
  "p:txBody": [["a:bodyPr"], ["a:lstStyle"], ["a:p*"]],
  "a:txBody": [["a:bodyPr"], ["a:lstStyle"], ["a:p*"]],
  "a:bodyPr": [["a:prstTxWarp"], ["a:noAutofit", "a:normAutofit", "a:spAutoFit"], ["a:scene3d"], ["a:sp3d"], ["a:flatTx"], ["a:extLst"]],
  "a:p": [["a:pPr"], ["a:r*", "a:br*", "a:fld*"], ["a:endParaRPr"]],
  "a:pPr": [["a:lnSpc"], ["a:spcBef"], ["a:spcAft"], ["a:buClrTx", "a:buClr"], ["a:buSzTx", "a:buSzPct", "a:buSzPts"], ["a:buFontTx", "a:buFont"], ["a:buNone", "a:buAutoNum", "a:buChar", "a:buBlip"], ["a:tabLst"], ["a:defRPr"], ["a:extLst"]],
  "a:lnSpc": [["a:spcPct", "a:spcPts"]],
  "a:r": [["a:rPr"], ["a:t"]],
  "a:fld": [["a:rPr"], ["a:pPr"], ["a:t"]],
  "a:br": [["a:rPr"]],
  "a:rPr": RUN_PROPS,
  "a:endParaRPr": RUN_PROPS,
  "a:defRPr": RUN_PROPS,
  "a:tbl": [["a:tblPr"], ["a:tblGrid"], ["a:tr*"]],
  "a:tr": [["a:tc*"], ["a:extLst"]],
  "a:tc": [["a:txBody"], ["a:tcPr"], ["a:extLst"]],
  "a:tcPr": [["a:lnL"], ["a:lnR"], ["a:lnT"], ["a:lnB"], ["a:lnTlToBr"], ["a:lnBlToTr"], ["a:cell3D"], FILL, ["a:headers"], ["a:extLst"]],
  // ECMA-376 Part 1 §21.2.2.195 CT_Scaling (a chart axis's range).
  "c:scaling": [["c:logBase"], ["c:orientation"], ["c:max"], ["c:min"], ["c:extLst"]],
};
for (const t of ["a:lnL", "a:lnR", "a:lnT", "a:lnB"]) SEQUENCES[t] = SEQUENCES["a:ln"];

/** Problems with one part's element order: a child the type does not allow, a child out of sequence or repeated. */
export function orderProblems(root: Node, part: string): string[] {
  const out: string[] = [];
  for (const [n, path] of nodes(root)) {
    const seq = SEQUENCES[n.tag];
    if (!seq) continue;
    let pos = -1, last = "";
    for (const k of n.kids) {
      const i = seq.findIndex((names) => names.some((x) => x.replace(/\*$/, "") === k.tag));
      if (i < 0) { out.push(`${part} ${path}: <${k.tag}> is not allowed in <${n.tag}>`); continue; }
      // Same position again: only for a repeatable member (a choice of repeatable members may interleave).
      if (i < pos || (i === pos && !seq[i].includes(`${k.tag}*`)))
        out.push(`${part} ${path}: <${k.tag}> after <${last}> breaks the sequence of <${n.tag}>`);
      pos = i; last = k.tag;
    }
  }
  return out;
}

const INT = /^-?\d+$/;
const int = (v: string | undefined) => (v !== undefined && INT.test(v) ? Number(v) : NaN);
/** Simple-type ranges (ECMA-376 Part 1 §20.1.10, §21.1.10) on the attributes the exporter writes. */
export function valueProblems(root: Node, part: string): string[] {
  const out: string[] = [];
  const bad = (path: string, what: string) => out.push(`${part} ${path}: ${what}`);
  const range = (path: string, n: Node, attr: string, lo: number, hi: number) => {
    const v = n.attrs[attr];
    if (v === undefined) return;
    const x = int(v);
    if (!(x >= lo && x <= hi)) bad(path, `${n.tag} ${attr}="${v}" is not an integer in ${lo}..${hi}`);
  };
  const COORD = 27273042316900;
  for (const [n, path] of nodes(root)) {
    for (const [k, v] of Object.entries(n.attrs)) if (/NaN|undefined|Infinity|null|\[object/.test(v)) bad(path, `${n.tag} ${k}="${v}"`);
    switch (n.tag) {
      case "a:off": case "a:chOff": range(path, n, "x", -COORD, COORD); range(path, n, "y", -COORD, COORD); break;
      case "a:ext": case "a:chExt": range(path, n, "cx", 0, COORD); range(path, n, "cy", 0, COORD); break;
      case "a:xfrm": case "p:xfrm": range(path, n, "rot", -2147483648, 2147483647); break;
      case "a:gs": range(path, n, "pos", 0, 100000); break;
      case "a:alpha": case "a:alphaModFix": range(path, n, n.tag === "a:alpha" ? "val" : "amt", 0, 100000); break;
      case "a:lumMod": case "a:lumOff": range(path, n, "val", -2147483648, 2147483647); break;
      case "a:lin": range(path, n, "ang", 0, 21599999); break;
      case "a:outerShdw": range(path, n, "blurRad", 0, COORD); range(path, n, "dist", 0, COORD); range(path, n, "dir", 0, 21599999); break;
      case "a:ln": case "a:lnL": case "a:lnR": case "a:lnT": case "a:lnB": range(path, n, "w", 0, 20116800); break;
      case "a:rPr": case "a:endParaRPr": case "a:defRPr": range(path, n, "sz", 100, 400000); range(path, n, "spc", -400000, 400000); break;
      case "a:spcPts": range(path, n, "val", 0, 158400); break;
      case "a:bodyPr": for (const k of ["lIns", "tIns", "rIns", "bIns"]) range(path, n, k, -COORD, COORD); break;
      case "a:fillToRect": case "a:srcRect": for (const k of ["l", "t", "r", "b"]) range(path, n, k, -2147483648, 2147483647); break;
      case "a:tr": range(path, n, "h", 0, COORD); break;
      case "a:gridCol": range(path, n, "w", 0, COORD); break;
      case "a:tcPr": for (const k of ["marL", "marR", "marT", "marB"]) range(path, n, k, -COORD, COORD); break;
    }
    if (n.tag === "c:scaling") {
      // PowerPoint repairs (and drops) an axis whose max is not above its min.
      const at = (t: string) => { const k = n.kids.find((x) => x.tag === t)?.attrs.val; return k === undefined ? undefined : Number(k); };
      const lo = at("c:min"), hi = at("c:max");
      if ([lo, hi].some((v) => v !== undefined && !Number.isFinite(v))) bad(path, `c:scaling min "${lo}" / max "${hi}" is not a number`);
      else if (lo !== undefined && hi !== undefined && !(hi > lo)) bad(path, `c:scaling max ${hi} is not above min ${lo}`);
    }
    if (n.tag === "a:gsLst") {
      const pos = n.kids.map((g) => int(g.attrs.pos));
      if (pos.length < 2) bad(path, `${pos.length} gradient stop(s); a:gsLst needs 2 or more`);
      if (pos.some((p, i) => i > 0 && p < pos[i - 1])) bad(path, `gradient stops out of order: ${pos.join(", ")}`);
    }
  }
  return out;
}

/** Shape ids on a slide (p:cNvPr id) are unique. */
export function idProblems(root: Node, part: string): string[] {
  const seen = new Map<string, number>();
  for (const [n] of nodes(root)) if (n.tag === "p:cNvPr") seen.set(n.attrs.id, (seen.get(n.attrs.id) ?? 0) + 1);
  return [...seen].filter(([, k]) => k > 1).map(([id, k]) => `${part}: shape id ${id} used ${k} times`);
}

const relsOf = (path: string) => { const i = path.lastIndexOf("/"); return `${path.slice(0, i + 1)}_rels/${path.slice(i + 1)}.rels`; };
const resolve = (from: string, target: string) => {
  const out = from.split("/").slice(0, -1);
  for (const seg of target.split("/")) seg === ".." ? out.pop() : seg !== "." && out.push(seg);
  return out.join("/");
};

/** Every problem in a PPTX package: XML that does not parse, order and value violations, duplicate shape ids,
 * r:id / r:embed that resolve to no relationship, relationship targets missing from the zip, parts without a content type. */
export function pptxProblems(bytes: Uint8Array): string[] {
  const files = unzipSync(bytes), out: string[] = [];
  const names = Object.keys(files);
  if (names[0] !== "[Content_Types].xml") out.push("[Content_Types].xml is not the first entry");
  const xml = Object.fromEntries(names.filter((n) => /\.(xml|rels)$/.test(n)).map((n) => [n, strFromU8(files[n])]));
  const trees: Record<string, Node> = {};
  for (const [name, text] of Object.entries(xml)) {
    if (/NaN|undefined|Infinity|\[object/.test(text.replace(/<a:t>[^<]*<\/a:t>|<c:v>[^<]*<\/c:v>/g, ""))) out.push(`${name}: NaN/undefined/Infinity in markup`);
    try { trees[name] = parseXml(text); } catch (e) { out.push(`${name}: ${(e as Error).message}`); }
  }
  const ct = trees["[Content_Types].xml"];
  const defaults = new Set(ct?.kids.filter((k) => k.tag === "Default").map((k) => k.attrs.Extension.toLowerCase()));
  const overrides = new Set(ct?.kids.filter((k) => k.tag === "Override").map((k) => k.attrs.PartName.slice(1)));
  for (const o of overrides) if (!files[o]) out.push(`[Content_Types].xml overrides missing part ${o}`);
  for (const name of names) {
    if (name === "[Content_Types].xml") continue;
    if (!overrides.has(name) && !defaults.has(name.slice(name.lastIndexOf(".") + 1).toLowerCase())) out.push(`${name} has no content type`);
  }
  for (const [name, root] of Object.entries(trees)) {
    if (name.endsWith(".rels")) continue;
    if (!name.endsWith("[Content_Types].xml")) out.push(...orderProblems(root, name), ...valueProblems(root, name));
    if (/^ppt\/slides\/slide\d+\.xml$/.test(name)) out.push(...idProblems(root, name));
    const rels = trees[relsOf(name)];
    const ids = new Map(rels?.kids.map((r) => [r.attrs.Id, r]) ?? []);
    for (const [n, path] of nodes(root)) for (const k of ["r:id", "r:embed", "r:link"]) {
      const v = n.attrs[k];
      if (v !== undefined && !ids.has(v)) out.push(`${name} ${path}: ${k}="${v}" has no relationship`);
    }
  }
  for (const [name, root] of Object.entries(trees)) {
    if (!name.endsWith(".rels")) continue;
    const owner = name === "_rels/.rels" ? "" : name.replace(/_rels\/([^/]+)\.rels$/, "$1");
    const seen = new Set<string>();
    for (const r of root.kids) {
      if (seen.has(r.attrs.Id)) out.push(`${name}: duplicate relationship ${r.attrs.Id}`);
      seen.add(r.attrs.Id);
      if (r.attrs.TargetMode === "External") continue;
      const target = owner === "" ? r.attrs.Target.replace(/^\//, "") : resolve(owner, r.attrs.Target);
      if (!files[target]) out.push(`${name}: ${r.attrs.Id} → ${r.attrs.Target} is not in the package`);
    }
  }
  return out;
}
