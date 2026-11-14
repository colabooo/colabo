// Slide timing tree (ECMA-376 Part 1 §19.5, p:timing) in the shape PowerPoint saves: tmRoot → mainSeq →
// one par per click group → one par per "after" segment → one par per effect. Behaviour nodes per effect
// come from the `pptx` column of src/motion/effects.ts.
import { DEFAULT_FROM, type Animation, type From } from "../../core/model";
import { EFFECTS, playDuration, type PptxNodes } from "../../motion/effects";
import { buildSteps } from "../../motion/timeline";
import { el } from "./xml";

/** Shapes an element exports as (the element itself, plus its "<name> text" box when split). */
export type Targets = Map<string, { spid: number; text: boolean }[]>;

const CLASS = { entrance: "entr", exit: "exit", emphasis: "emph" } as const;
const NODE = { onClick: "clickEffect", withPrevious: "withEffect", afterPrevious: "afterEffect" } as const;
// ST_TLTime is an unsigned int (ms).
const ms = (v: number) => Math.max(0, Math.round(v));
const cond = (delay: number) => el("p:stCondLst", {}, [el("p:cond", { delay: ms(delay) })]);
const fromOf = (a: Animation): From => a.from ?? (DEFAULT_FROM.animation as Partial<Record<string, From>>)[a.effect] ?? "bottom";

export function timingXml(anims: Animation[], targets: Targets): string {
  if (!anims.length) return "";
  let id = 0;
  // cTn ids are handed out in document order: callers take the id before building children.
  const next = () => ++id;
  const builds: string[] = [];
  const grp = new Map<string, number>();

  function behaviours(a: Animation, spid: number): string[] {
    const dur = ms(playDuration(a));
    const tgt = el("p:tgtEl", {}, [el("p:spTgt", { spid })]);
    const exit = a.kind === "exit";
    const hold = exit ? undefined : "hold";
    const attrs = (...names: string[]) => el("p:attrNameLst", {}, names.map((n) => el("p:attrName", {}, [n])));
    const visibility = (val: string, delay: number) =>
      el("p:set", {}, [
        el("p:cBhvr", {}, [el("p:cTn", { id: next(), dur: 1, fill: "hold" }, [cond(delay)]), tgt, attrs("style.visibility")]),
        el("p:to", {}, [el("p:strVal", { val })]),
      ]);
    const val = (v: string | number) => el("p:val", {}, [typeof v === "number" ? el("p:fltVal", { val: v }) : el("p:strVal", { val: v })]);
    const b: PptxNodes = {
      filter: (filter, o = {}) =>
        el("p:animEffect", { transition: o.transition ?? (exit ? "out" : "in"), filter }, [
          el("p:cBhvr", {}, [el("p:cTn", { id: next(), dur, tmFilter: o.tmFilter }), tgt]),
        ]),
      anim: (attr, away, additive) => {
        const [from, to] = exit ? [attr, typeof away === "string" ? away.replaceAll("#", "") : away] : [away, `#${attr}`];
        return el("p:anim", { calcmode: "lin", valueType: "num" }, [
          el("p:cBhvr", { additive: additive ? "base" : undefined }, [el("p:cTn", { id: next(), dur, fill: hold }), tgt, attrs(attr)]),
          el("p:tavLst", {}, [el("p:tav", { tm: 0 }, [val(from)]), el("p:tav", { tm: 100000 }, [val(to)])]),
        ]);
      },
      scale: (by, o = {}) =>
        el("p:animScale", {}, [
          el("p:cBhvr", {}, [el("p:cTn", { id: next(), dur: o.autoRev ? ms(dur / 2) : dur, autoRev: o.autoRev ? 1 : undefined, fill: "hold" }), tgt]),
          el("p:by", { x: by, y: by }),
        ]),
      rot: (by) => el("p:animRot", { by }, [el("p:cBhvr", {}, [el("p:cTn", { id: next(), dur, fill: "hold" }), tgt, attrs("r")])]),
    };
    // Order matters for ids: visible first for entrances, hidden last (at the end) for exits.
    const first = a.kind === "entrance" ? [visibility("visible", 0)] : [];
    const nodes = EFFECTS[a.effect].pptx.nodes(b, fromOf(a));
    return [...first, ...nodes, ...(exit ? [visibility("hidden", Math.max(0, dur - 1))] : [])];
  }

  function effects(a: Animation, nodeType: string, delay: number): string[] {
    const g = grp.get(a.target) ?? 0;
    grp.set(a.target, g + 1);
    const p = EFFECTS[a.effect].pptx as { id: number; subtype?: (f: From, k: Animation["kind"]) => number };
    return (targets.get(a.target) ?? []).map((t, i) => {
      if (t.text) builds.push(el("p:bldP", { spid: t.spid, grpId: g, animBg: 1 }));
      const ctnId = next();
      return el("p:par", {}, [
        el(
          "p:cTn",
          { id: ctnId, presetID: p.id, presetClass: CLASS[a.kind], presetSubtype: p.subtype?.(fromOf(a), a.kind) ?? 0, fill: "hold", grpId: g, nodeType: i ? "withEffect" : nodeType },
          [cond(delay), el("p:childTnLst", {}, behaviours(a, t.spid))],
        ),
      ]);
    });
  }

  const group = (items: { anim: Animation; start: number }[], onEntry: boolean) => {
    const gid = next();
    // Segments: a new one at every afterPrevious, starting where everything so far has ended.
    const segs: { start: number; items: typeof items }[] = [];
    let end = 0;
    for (const [i, it] of items.entries()) {
      if (i === 0 || it.anim.trigger === "afterPrevious") segs.push({ start: i === 0 ? 0 : end, items: [] });
      segs.at(-1)!.items.push(it);
      end = Math.max(end, it.start + playDuration(it.anim));
    }
    const segXml = segs.map((s) => {
      const sid = next();
      // The on-entry group's first item has no click to wait for: it runs after (or with) the slide's start.
      const kids = s.items.flatMap((it) =>
        effects(it.anim, onEntry && it === items[0] && it.anim.trigger !== "withPrevious" ? "afterEffect" : NODE[it.anim.trigger], it.start - s.start),
      );
      return el("p:par", {}, [el("p:cTn", { id: sid, fill: "hold" }, [cond(s.start), el("p:childTnLst", {}, kids)])]);
    });
    const conds = el("p:stCondLst", {}, [
      el("p:cond", { delay: "indefinite" }),
      onEntry && el("p:cond", { evt: "onBegin", delay: 0 }, [el("p:tn", { val: 2 })]),
    ]);
    return el("p:par", {}, [el("p:cTn", { id: gid, fill: "hold" }, [conds, el("p:childTnLst", {}, segXml)])]);
  };

  const root = next();
  const main = next();
  const steps = buildSteps(anims);
  const groups = steps.flatMap((s, i) => (s.items.length ? [group(s.items, i === 0)] : []));
  const slideTgt = el("p:tgtEl", {}, [el("p:sldTgt")]);
  return el("p:timing", {}, [
    el("p:tnLst", {}, [
      el("p:par", {}, [
        el("p:cTn", { id: root, dur: "indefinite", restart: "never", nodeType: "tmRoot" }, [
          el("p:childTnLst", {}, [
            el("p:seq", { concurrent: 1, nextAc: "seek" }, [
              el("p:cTn", { id: main, dur: "indefinite", nodeType: "mainSeq" }, [el("p:childTnLst", {}, groups)]),
              el("p:prevCondLst", {}, [el("p:cond", { evt: "onPrev", delay: 0 }, [slideTgt])]),
              el("p:nextCondLst", {}, [el("p:cond", { evt: "onNext", delay: 0 }, [slideTgt])]),
            ]),
          ]),
        ]),
      ]),
    ]),
    builds.length ? el("p:bldLst", {}, builds) : undefined,
  ]);
}
