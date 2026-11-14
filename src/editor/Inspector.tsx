import { Fragment, useState } from "react";
import { resolveColor, type Element, type Paragraph } from "../core/model";
import { AnimatePanel } from "./AnimatePanel";
import { Field } from "./Field";
import { commit, useStore } from "./store";

const update = (target: string, props: Record<string, unknown>) => commit([{ op: "update", target, props }]).ok;
type Run = Paragraph["runs"][number];
const mapRuns = (ps: Paragraph[], f: (r: Run) => Run) => ps.map((p) => ({ ...p, runs: p.runs.map(f) }));

function ElementPanel({ el, colors }: { el: Element; colors: (c: string) => string }) {
  const num = (k: "x" | "y" | "w" | "h") => (v: string) => v !== "" && Number.isFinite(+v) && update(el.id, { [k]: k === "w" || k === "h" ? Math.max(1, Math.round(+v)) : Math.round(+v) });
  const r0 = el.paragraphs?.[0]?.runs[0];
  return (
    <>
      <h3>{el.name}</h3>
      <div className="grid2">
        {(["x", "y", "w", "h"] as const).map((k) => (
          <Field key={k} label={k.toUpperCase()} value={String(Math.round(el[k]))} apply={num(k)} />
        ))}
      </div>
      {el.type === "shape" && (
        <Field label="Fill" value={el.fill ?? ""} swatch={el.fill && colors(el.fill)} apply={(v) => update(el.id, { fill: v || null })} />
      )}
      {el.type === "text" && (
        <>
          <Field
            label="Size"
            value={String(r0?.size ?? 24)}
            apply={(v) => +v > 0 && update(el.id, { paragraphs: mapRuns(el.paragraphs, (r) => ({ ...r, size: +v })) })}
          />
          <Field
            label="Color"
            value={r0?.color ?? ""}
            swatch={r0?.color && colors(r0.color)}
            apply={(v) => update(el.id, { paragraphs: mapRuns(el.paragraphs, ({ color: _c, ...r }) => (v ? { ...r, color: v } : r)) })}
          />
        </>
      )}
    </>
  );
}

type Tab = "design" | "animate";
const TAB_KEY = "colabo.inspectorTab";
const loadTab = (): Tab => {
  try {
    return localStorage.getItem(TAB_KEY) === "animate" ? "animate" : "design";
  } catch {
    return "design";
  }
};

function DesignPanel() {
  const deck = useStore((s) => s.deck);
  const slide = deck.slides[useStore((s) => s.slide)];
  const selection = useStore((s) => s.selection);
  const colors = (c: string) => resolveColor(deck.theme, c);
  const el = selection.length === 1 ? slide.elements.find((e) => e.id === selection[0]) : undefined;
  return el ? (
    <ElementPanel key={el.id} el={el} colors={colors} />
  ) : selection.length > 1 ? (
    <h3>{selection.length} selected</h3>
  ) : (
    <Fragment key={slide.id}>
      <h3>Slide</h3>
      <Field
        label="Background"
        value={slide.background}
        swatch={colors(slide.background)}
        apply={(v) => !!v && commit([{ op: "updateSlide", slide: slide.id, props: { background: v } }]).ok}
      />
    </Fragment>
  );
}

export function Inspector() {
  const [tab, setTab] = useState(loadTab);
  const pick = (t: Tab) => {
    setTab(t);
    try {
      localStorage.setItem(TAB_KEY, t);
    } catch {}
  };
  return (
    <div className="inspector">
      <div className="tabs" role="tablist">
        {(["design", "animate"] as const).map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? "active" : ""} onClick={() => pick(t)}>
            {t === "design" ? "Design" : "Animate"}
          </button>
        ))}
      </div>
      {tab === "design" ? <DesignPanel /> : <AnimatePanel />}
    </div>
  );
}
