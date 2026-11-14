import { describe, expect, it } from "vitest";
import { EFFECTS_BY_KIND, type Animation } from "../../core/model";
import { buildSteps } from "../../motion/timeline";
import { timingXml, type Targets } from "./timing";

// Minimal parser for the XML `el` writes (no text nodes with markup, attributes always quoted).
type Node = { tag: string; attrs: Record<string, string>; kids: Node[] };
function parse(xml: string): Node {
  const root: Node = { tag: "#root", attrs: {}, kids: [] };
  const stack = [root];
  for (const m of xml.matchAll(/<(\/?)([\w:]+)((?:\s+[\w:]+="[^"]*")*)\s*(\/?)>/g)) {
    if (m[1]) {
      stack.pop();
      continue;
    }
    const node: Node = { tag: m[2], attrs: Object.fromEntries([...m[3].matchAll(/([\w:]+)="([^"]*)"/g)].map((a) => [a[1], a[2]])), kids: [] };
    stack.at(-1)!.kids.push(node);
    if (!m[4]) stack.push(node);
  }
  return root;
}
const all = (n: Node, tag: string): Node[] => n.kids.flatMap((k) => [...(k.tag === tag ? [k] : []), ...all(k, tag)]);
const kid = (n: Node, tag: string) => n.kids.find((k) => k.tag === tag)!;
const pars = (n: Node) => kid(n, "p:childTnLst").kids.filter((k) => k.tag === "p:par");
const ctn = (par: Node) => kid(par, "p:cTn");
const delay = (c: Node) => Number(kid(c, "p:stCondLst").kids[0].attrs.delay);

let n = 0;
const a = (target: string, p: Partial<Animation> = {}): Animation => ({
  id: `a${n++}`, target, kind: "entrance", effect: "fade", trigger: "onClick", delay: 0, duration: 500, ...p,
});
const T: Targets = new Map([
  ["x", [{ spid: 2, text: true }]],
  ["y", [{ spid: 3, text: false }]],
  ["z", [{ spid: 4, text: false }, { spid: 5, text: true }]],
]);

/** Effect cTns grouped as [group][segment][effect], with the tree's own timing. */
function tree(xml: string) {
  const mainSeq = all(parse(xml), "p:cTn").find((c) => c.attrs.nodeType === "mainSeq")!;
  const groups = kid(mainSeq, "p:childTnLst").kids.map((g) => ({
    conds: kid(ctn(g), "p:stCondLst").kids,
    segs: pars(ctn(g)).map((s) => ({ start: delay(ctn(s)), effects: pars(ctn(s)).map(ctn) })),
  }));
  return groups;
}

describe("timingXml", () => {
  it("writes nothing for no animations", () => {
    expect(timingXml([], T)).toBe("");
  });

  it("builds PowerPoint's root / main sequence shape", () => {
    const x = timingXml([a("x")], T);
    expect(x).toMatch(/^<p:timing><p:tnLst><p:par><p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot"><p:childTnLst><p:seq concurrent="1" nextAc="seek"><p:cTn id="2" dur="indefinite" nodeType="mainSeq">/);
    expect(x).toContain(
      '<p:prevCondLst><p:cond evt="onPrev" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:prevCondLst><p:nextCondLst><p:cond evt="onNext" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:nextCondLst></p:seq>',
    );
    expect(x).toContain('<p:bldLst><p:bldP spid="2" grpId="0" animBg="1"/></p:bldLst></p:timing>');
  });

  it("matches PowerPoint's Fade entrance byte for byte", () => {
    // office-kit/pptx test/fixtures/native/animations/entrance/15-fade.xml (PowerPoint-saved).
    expect(timingXml([a("x")], T)).toContain(
      '<p:par><p:cTn id="3" fill="hold"><p:stCondLst><p:cond delay="indefinite"/></p:stCondLst><p:childTnLst><p:par><p:cTn id="4" fill="hold"><p:stCondLst><p:cond delay="0"/></p:stCondLst><p:childTnLst><p:par><p:cTn id="5" presetID="10" presetClass="entr" presetSubtype="0" fill="hold" grpId="0" nodeType="clickEffect"><p:stCondLst><p:cond delay="0"/></p:stCondLst><p:childTnLst><p:set><p:cBhvr><p:cTn id="6" dur="1" fill="hold"><p:stCondLst><p:cond delay="0"/></p:stCondLst></p:cTn><p:tgtEl><p:spTgt spid="2"/></p:tgtEl><p:attrNameLst><p:attrName>style.visibility</p:attrName></p:attrNameLst></p:cBhvr><p:to><p:strVal val="visible"/></p:to></p:set><p:animEffect transition="in" filter="fade"><p:cBhvr><p:cTn id="7" dur="500"/><p:tgtEl><p:spTgt spid="2"/></p:tgtEl></p:cBhvr></p:animEffect></p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn></p:par>',
    );
  });

  it("matches PowerPoint's Fly Out exit: reversed formulas, hidden at the end", () => {
    // office-kit/pptx …/exit/40-fly-out.xml
    expect(timingXml([a("y", { kind: "exit", effect: "fly" })], T)).toContain(
      '<p:cTn id="5" presetID="2" presetClass="exit" presetSubtype="4" fill="hold" grpId="0" nodeType="clickEffect"><p:stCondLst><p:cond delay="0"/></p:stCondLst><p:childTnLst><p:anim calcmode="lin" valueType="num"><p:cBhvr additive="base"><p:cTn id="6" dur="500"/><p:tgtEl><p:spTgt spid="3"/></p:tgtEl><p:attrNameLst><p:attrName>ppt_x</p:attrName></p:attrNameLst></p:cBhvr><p:tavLst><p:tav tm="0"><p:val><p:strVal val="ppt_x"/></p:val></p:tav><p:tav tm="100000"><p:val><p:strVal val="ppt_x"/></p:val></p:tav></p:tavLst></p:anim><p:anim calcmode="lin" valueType="num"><p:cBhvr additive="base"><p:cTn id="7" dur="500"/><p:tgtEl><p:spTgt spid="3"/></p:tgtEl><p:attrNameLst><p:attrName>ppt_y</p:attrName></p:attrNameLst></p:cBhvr><p:tavLst><p:tav tm="0"><p:val><p:strVal val="ppt_y"/></p:val></p:tav><p:tav tm="100000"><p:val><p:strVal val="1+ppt_h/2"/></p:val></p:tav></p:tavLst></p:anim><p:set><p:cBhvr><p:cTn id="8" dur="1" fill="hold"><p:stCondLst><p:cond delay="499"/></p:stCondLst></p:cTn><p:tgtEl><p:spTgt spid="3"/></p:tgtEl><p:attrNameLst><p:attrName>style.visibility</p:attrName></p:attrNameLst></p:cBhvr><p:to><p:strVal val="hidden"/></p:to></p:set></p:childTnLst></p:cTn>',
    );
  });

  it("matches PowerPoint's Zoom, Float In, Pulse, Spin and Grow/Shrink nodes", () => {
    const zoom = timingXml([a("y", { effect: "zoom" })], T);
    expect(zoom).toContain('<p:anim calcmode="lin" valueType="num"><p:cBhvr><p:cTn id="7" dur="500" fill="hold"/><p:tgtEl><p:spTgt spid="3"/></p:tgtEl><p:attrNameLst><p:attrName>ppt_w</p:attrName></p:attrNameLst></p:cBhvr><p:tavLst><p:tav tm="0"><p:val><p:fltVal val="0"/></p:val></p:tav><p:tav tm="100000"><p:val><p:strVal val="#ppt_w"/></p:val></p:tav></p:tavLst></p:anim>');
    const float = timingXml([a("y", { kind: "exit", effect: "float", duration: 1000 })], T);
    expect(float).toContain('<p:tav tm="0"><p:val><p:strVal val="ppt_y"/></p:val></p:tav><p:tav tm="100000"><p:val><p:strVal val="ppt_y+.1"/></p:val></p:tav>');
    expect(float).toContain('<p:cond delay="999"/>');
    expect(timingXml([a("y", { kind: "emphasis", effect: "pulse" })], T)).toContain(
      '<p:animEffect transition="out" filter="fade"><p:cBhvr><p:cTn id="6" dur="500" tmFilter="0, 0; .2, .5; .8, .5; 1, 0"/><p:tgtEl><p:spTgt spid="3"/></p:tgtEl></p:cBhvr></p:animEffect><p:animScale><p:cBhvr><p:cTn id="7" dur="250" autoRev="1" fill="hold"/><p:tgtEl><p:spTgt spid="3"/></p:tgtEl></p:cBhvr><p:by x="106000" y="106000"/></p:animScale>',
    );
    expect(timingXml([a("y", { kind: "emphasis", effect: "spin", duration: 2000 })], T)).toContain(
      '<p:animRot by="21600000"><p:cBhvr><p:cTn id="6" dur="2000" fill="hold"/><p:tgtEl><p:spTgt spid="3"/></p:tgtEl><p:attrNameLst><p:attrName>r</p:attrName></p:attrNameLst></p:cBhvr></p:animRot>',
    );
    expect(timingXml([a("y", { kind: "emphasis", effect: "grow" })], T)).toContain('<p:animScale><p:cBhvr><p:cTn id="6" dur="500" fill="hold"/><p:tgtEl><p:spTgt spid="3"/></p:tgtEl></p:cBhvr><p:by x="115000" y="115000"/></p:animScale>');
  });

  it("maps every effect × kind to PowerPoint's preset id, class and subtype", () => {
    const ID = { appear: 1, fade: 10, fly: 2, wipe: 22, zoom: 53, float: 42, pulse: 26, spin: 8, grow: 6 } as const;
    const CLASS = { entrance: "entr", exit: "exit", emphasis: "emph" } as const;
    for (const kind of ["entrance", "exit", "emphasis"] as const)
      for (const effect of EFFECTS_BY_KIND[kind]) {
        const froms = effect === "fly" || effect === "wipe" ? (["top", "right", "bottom", "left", undefined] as const) : [undefined];
        for (const from of froms) {
          const c = all(parse(timingXml([a("y", { kind, effect, ...(from && { from }) })], T)), "p:cTn").find((c) => c.attrs.presetID)!;
          const sub = from ? { top: 1, right: 2, bottom: 4, left: 8 }[from] : effect === "fly" || effect === "wipe" ? 4 : effect === "zoom" ? (kind === "exit" ? 32 : 16) : 0;
          expect([c.attrs.presetID, c.attrs.presetClass, c.attrs.presetSubtype], `${kind} ${effect} ${from}`).toEqual([String(ID[effect]), CLASS[kind], String(sub)]);
          const sets = all(c, "p:strVal").map((v) => v.attrs.val).filter((v) => v === "visible" || v === "hidden");
          expect(sets).toEqual(kind === "entrance" ? ["visible"] : kind === "exit" ? ["hidden"] : []);
        }
      }
  });

  it("wipes from the named edge with PowerPoint's filter words", () => {
    const filter = (from: "top" | "right" | "bottom" | "left", kind: "entrance" | "exit") =>
      all(parse(timingXml([a("y", { effect: "wipe", from, kind })], T)), "p:animEffect")[0].attrs;
    expect(filter("bottom", "entrance")).toEqual({ transition: "in", filter: "wipe(down)" });
    expect(filter("top", "entrance").filter).toBe("wipe(up)");
    expect(filter("left", "entrance").filter).toBe("wipe(left)");
    expect(filter("right", "exit")).toEqual({ transition: "out", filter: "wipe(right)" });
  });

  it("flies in from each edge", () => {
    const tavs = (from: "top" | "right" | "bottom" | "left") =>
      all(parse(timingXml([a("y", { effect: "fly", from })], T)), "p:anim").map((n) => all(n, "p:strVal").map((v) => v.attrs.val));
    expect(tavs("left")).toEqual([["0-#ppt_w/2", "#ppt_x"], ["#ppt_y", "#ppt_y"]]);
    expect(tavs("right")).toEqual([["1+#ppt_w/2", "#ppt_x"], ["#ppt_y", "#ppt_y"]]);
    expect(tavs("top")).toEqual([["#ppt_x", "#ppt_x"], ["0-#ppt_h/2", "#ppt_y"]]);
  });

  it("maps triggers to node types; the on-entry group starts on slide begin", () => {
    const g = tree(timingXml([a("x", { trigger: "afterPrevious" }), a("y", { trigger: "withPrevious" }), a("x"), a("y", { trigger: "withPrevious" }), a("x", { trigger: "afterPrevious" })], T));
    expect(g.map((x) => x.conds.map((c) => c.attrs))).toEqual([[{ delay: "indefinite" }, { evt: "onBegin", delay: "0" }], [{ delay: "indefinite" }]]);
    expect(g.map((x) => x.segs.map((s) => s.effects.map((e) => e.attrs.nodeType)))).toEqual([
      [["afterEffect", "withEffect"]],
      [["clickEffect", "withEffect"], ["afterEffect"]],
    ]);
    expect(tree(timingXml([a("x", { trigger: "withPrevious" })], T))[0].segs[0].effects[0].attrs.nodeType).toBe("withEffect");
  });

  it("omits the on-entry group when it is empty", () => {
    const g = tree(timingXml([a("x")], T));
    expect(g).toHaveLength(1);
    expect(g[0].conds).toHaveLength(1);
  });

  it("reproduces buildSteps' absolute start times from segment and effect delays", () => {
    const anims = [
      a("x", { trigger: "withPrevious", delay: 100 }),
      a("y", { trigger: "afterPrevious", delay: 50, duration: 300 }),
      a("x", { delay: 20, duration: 2000 }),
      a("y", { trigger: "withPrevious", delay: 30 }),
      a("x", { trigger: "withPrevious", delay: 40, kind: "emphasis", effect: "spin" }),
      a("y", { trigger: "afterPrevious", delay: 10, kind: "exit" }),
      a("x", { trigger: "withPrevious", delay: 5, kind: "exit", effect: "appear", duration: 0 }),
      a("y", { trigger: "afterPrevious" }),
      a("x", { kind: "entrance", effect: "appear", duration: 0 }),
      a("y", { trigger: "afterPrevious", delay: 0 }),
    ];
    const steps = buildSteps(anims);
    const g = tree(timingXml(anims, T));
    const expected = steps.filter((s, i) => i > 0 || s.items.length).map((s) => s.items.map((it) => it.start));
    expect(g.map((x) => x.segs.flatMap((s) => s.effects.map((e) => s.start + delay(e))))).toEqual(expected);
    for (const x of g) for (const s of x.segs) for (const e of s.effects) expect(delay(e)).toBeGreaterThanOrEqual(0);
    // The afterPrevious after the 2000 ms item starts at the step's max end so far, not the last item's end.
    expect(g[1].segs.map((s) => s.start)).toEqual([0, 2020, 2530]);
  });

  it("gives every cTn a unique, increasing id", () => {
    const ids = all(parse(timingXml([a("x"), a("z", { trigger: "afterPrevious" }), a("y", { kind: "emphasis", effect: "pulse" })], T)), "p:cTn").map((c) => Number(c.attrs.id));
    expect(ids).toEqual(ids.map((_, i) => i + 1));
  });

  it("animates a split text box with its shape: same timing, withEffect, own build", () => {
    const g = tree(timingXml([a("z", { delay: 70 })], T));
    const [shape, box] = g[0].segs[0].effects;
    expect([shape.attrs.nodeType, box.attrs.nodeType]).toEqual(["clickEffect", "withEffect"]);
    expect([delay(shape), delay(box)]).toEqual([70, 70]);
    expect(all(shape, "p:spTgt").every((t) => t.attrs.spid === "4")).toBe(true);
    expect(all(box, "p:spTgt").every((t) => t.attrs.spid === "5")).toBe(true);
    expect(timingXml([a("z")], T)).toContain('<p:bldLst><p:bldP spid="5" grpId="0" animBg="1"/></p:bldLst>');
  });

  it("numbers grpId per animation on the same element, with a build per text grpId", () => {
    const x = timingXml([a("x"), a("y"), a("x", { kind: "emphasis", effect: "spin" }), a("x", { kind: "exit" })], T);
    expect(all(parse(x), "p:cTn").filter((c) => c.attrs.presetID).map((c) => c.attrs.grpId)).toEqual(["0", "0", "1", "2"]);
    expect(x).toContain('<p:bldLst><p:bldP spid="2" grpId="0" animBg="1"/><p:bldP spid="2" grpId="1" animBg="1"/><p:bldP spid="2" grpId="2" animBg="1"/></p:bldLst>');
    expect(timingXml([a("y")], T)).not.toContain("bldLst");
  });
});
