import type { Element, Paragraph, Run, Theme } from "../../core/model";
import { ColorField } from "../ColorField";
import { Field, Select } from "../Field";
import { mixed, MIXED } from "../mixed";
import { Num, shown, updateEach } from "../Scrub";

export type Flag = "bold" | "italic" | "underline";
const ALIGN = ["left", "center", "right"] as const;
const VALIGN = ["top", "middle", "bottom"] as const;

const paras = (el: Element) => el.paragraphs ?? [];
const runs = (el: Element) => paras(el).flatMap((p) => p.runs);
const mapRuns = (el: Element, f: (r: Run) => Run): { paragraphs: Paragraph[] } => ({
  paragraphs: paras(el).map((p) => ({ ...p, runs: p.runs.map(f) })),
});
const without = (r: Run, k: Exclude<keyof Run, "text">): Run => {
  const c = { ...r };
  delete c[k];
  return c;
};

/** Bold / italic / underline over every run of the selection. */
export function flagState(els: readonly Element[], k: Flag): boolean | "mixed" {
  const on = els.flatMap(runs).map((r) => !!r[k]);
  return on.every(Boolean) ? on.length > 0 : on.some(Boolean) ? "mixed" : false;
}

/** On for all runs unless all are on already (then off); one commit. */
export const toggleFlag = (els: readonly Element[], k: Flag) => {
  const off = flagState(els, k) === true;
  return updateEach(els, (el) => mapRuns(el, (r) => (off ? without(r, k) : { ...r, [k]: true })));
};

/** Text formatting for every run of the selected elements (ranges while editing are Cmd+B/I/U). */
export function Text({ els, theme }: { els: Element[]; theme: Theme }) {
  if (!els.every((el) => paras(el).length)) return null;
  const all = els.flatMap(runs);
  const font = shown(all.map((r) => r.font));
  const setRuns = (f: (r: Run) => Run) => updateEach(els, (el) => mapRuns(el, f));
  const flag = (k: Flag, label: string) => {
    return (
      <button key={k} className={`flag flag-${k}`} aria-pressed={flagState(els, k)} aria-label={k} onClick={() => toggleFlag(els, k)}>
        {label}
      </button>
    );
  };
  const align = mixed(els.flatMap((el) => paras(el).map((p) => p.align ?? (el.type === "text" ? "left" : "center"))));
  const valign = els.every((el) => el.type === "text") ? mixed(els.map((el) => (el.type === "text" ? (el.verticalAlign ?? "top") : "top"))) : null;
  return (
    <>
      <h3>Text</h3>
      {/* Empty follows the theme body font. */}
      <Field
        label="Aa"
        aria="Font"
        value={font.value}
        placeholder={font.placeholder}
        apply={(v) => setRuns((r) => (v ? { ...r, font: v } : without(r, "font")))}
      />
      <div className="grid2">
        <Num
          label="Sz"
          name="Font size"
          els={els}
          get={(el) => mixed(runs(el).map((r) => r.size ?? 24))}
          set={(el, f) => mapRuns(el, (r) => ({ ...r, size: Math.max(1, Math.round(f(r.size ?? 24) * 10) / 10) }))}
        />
        <div className="flags">{[flag("bold", "B"), flag("italic", "I"), flag("underline", "U")]}</div>
      </div>
      <div className="grid2">
        <Select
          label="≡"
          name="Align"
          value={align === MIXED || align === undefined ? "" : align}
          options={ALIGN}
          placeholder="Mixed"
          onChange={(a) => updateEach(els, (el) => ({ paragraphs: paras(el).map((p) => ({ ...p, align: a })) }))}
        />
        {valign !== null && (
          <Select
            label="↕"
            name="Vertical align"
            value={valign === MIXED || valign === undefined ? "" : valign}
            options={VALIGN}
            placeholder="Mixed"
            onChange={(verticalAlign) => updateEach(els, () => ({ verticalAlign }))}
          />
        )}
      </div>
      <ColorField
        name="Text color"
        theme={theme}
        values={all.map((r) => r.color ?? "text")}
        apply={(v) => setRuns((r) => (v ? { ...r, color: v } : without(r, "color")))}
      />
    </>
  );
}
