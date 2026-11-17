import { t } from "../../i18n";
import { SectionHead } from "../SectionHead";
import type { Element, Paragraph, Run, Theme } from "../../core/model";
import { ColorField } from "../ColorField";
import { Field, named, Select } from "../Field";
import { mixed, MIXED } from "../mixed";
import { useStore } from "../store";
import { currentCell, mapCell } from "./Table";
import { Num, shown } from "../Scrub";
import { updateEach } from "../policy";

export type Flag = "bold" | "italic" | "underline";
const ALIGN = ["left", "center", "right"] as const;
const VALIGN = ["top", "middle", "bottom"] as const;

const paras = (el: Element): Paragraph[] => el.type === "table" ? (currentCell(el)?.paragraphs.length ? currentCell(el)!.paragraphs : currentCell(el) ? [{runs:[{text:""}]}] : []) : el.paragraphs ?? [];
const mapParas = (el: Element, f: (ps:Paragraph[])=>Paragraph[]) => el.type === "table" ? (mapCell(el,(c)=>({...c,paragraphs:f(paras(el))})) ?? {}) : {paragraphs:f(paras(el))};
const defaultSize = (el:Element) => el.type === "table" ? 18 : 24;
const runs = (el: Element) => paras(el).flatMap((p) => p.runs);
const mapRuns = (el: Element, f: (r: Run) => Run) => mapParas(el,(ps)=>ps.map((p)=>({...p,runs:p.runs.map(f)})));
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
  useStore((s)=>s.tableCell);
  if (!els.every((el) => paras(el).length)) return null;
  const all = els.flatMap(runs);
  const font = shown(all.map((r) => r.font));
  const setRuns = (f: (r: Run) => Run) => updateEach(els, (el) => mapRuns(el, f));
  const flag = (k: Flag, label: string) => {
    return (
      <button key={k} className={`flag flag-${k}`} aria-pressed={flagState(els, k)} aria-label={t(k)} onClick={() => toggleFlag(els, k)}>
        {label}
      </button>
    );
  };
  const align = mixed(els.flatMap((el) => paras(el).map((p) => p.align ?? (el.type === "text" || el.type === "table" ? "left" : "center"))));
  const valign = els.every((el) => el.type === "text" || el.type === "table") ? mixed(els.map((el) => el.type === "table" ? currentCell(el)?.verticalAlign??"top" : el.type === "text" ? el.verticalAlign??"top" : "top")) : null;
  return (
    <>
      <SectionHead title={t("toolText")} />
      {/* Empty follows the theme body font, shown as the placeholder. */}
      <Field
        label="Aa"
        aria={t("font")}
        value={font.value}
        placeholder={font.placeholder ?? theme.fonts.body}
        apply={(v) => setRuns((r) => (v ? { ...r, font: v } : without(r, "font")))}
      />
      <div className="grid2">
        <Num
          label="Sz"
          name={t("fontSize")}
          els={els}
          get={(el) => mixed(runs(el).map((r) => r.size ?? defaultSize(el)))}
          set={(el, f) => mapRuns(el, (r) => ({ ...r, size: Math.max(1, Math.round(f(r.size ?? defaultSize(el)) * 10) / 10) }))}
        />
        <div className="flags">{[flag("bold", "B"), flag("italic", "I"), flag("underline", "U")]}</div>
      </div>
      <div className="grid2">
        <Select
          label="≡"
          name={t("align")}
          value={align === MIXED || align === undefined ? "" : align}
          options={named(ALIGN, (v) => t(`align.${v}`))}
          placeholder={t("mixed")}
          onChange={(a) => updateEach(els, (el) => mapParas(el,(ps)=>ps.map((p)=>({...p,align:a}))))}
        />
        {valign !== null && (
          <Select
            label="↕"
            name={t("verticalAlign")}
            value={valign === MIXED || valign === undefined ? "" : valign}
            options={named(VALIGN, (v) => t(`valign.${v}`))}
            placeholder={t("mixed")}
            onChange={(verticalAlign) => updateEach(els, (el) => el.type === "table" ? mapCell(el,(c)=>({...c,verticalAlign})) : {verticalAlign})}
          />
        )}
      </div>
      <ColorField
        name={t("textColor")}
        theme={theme}
        values={all.map((r) => r.color ?? "text")}
        apply={(v) => setRuns((r) => (v ? { ...r, color: v } : without(r, "color")))}
      />
    </>
  );
}
