import { t } from "../../i18n";
import { SectionHead } from "../SectionHead";
import { textVAlign, type Element, type Paragraph, type Run, type Theme } from "../../core/model";
import { ColorField } from "../ColorField";
import { Field, named, Select } from "../Field";
import { mixed, MIXED } from "../mixed";
import { useStore, type TableCell } from "../store";
import { currentCell, mapCell } from "./Table";
import { Num, shown } from "../Scrub";
import { updateEach } from "../policy";
import { CELL_RUN_SIZE, RUN_SIZE } from "../../core/textLayout";

export type Flag = "bold" | "italic" | "underline";
const ALIGN = ["left", "center", "right"] as const;
const VALIGN = ["top", "middle", "bottom"] as const;

// A table's text is that of the selected cell `c`: formatting targets the element, or the table cell in `c`.
type At = TableCell | null;
const paras = (el: Element, c: At): Paragraph[] => {
  if (el.type !== "table") return el.paragraphs ?? [];
  const cell = currentCell(el, c);
  return cell?.paragraphs.length ? cell.paragraphs : cell ? [{runs:[{text:""}]}] : [];
};
const mapParas = (el: Element, c: At, f: (ps:Paragraph[])=>Paragraph[]) => el.type === "table" ? (mapCell(el,c,(cell)=>({...cell,paragraphs:f(paras(el,c))})) ?? {}) : {paragraphs:f(paras(el,c))};
const defaultSize = (el:Element) => el.type === "table" ? CELL_RUN_SIZE : RUN_SIZE;
const runs = (el: Element, c: At) => paras(el, c).flatMap((p) => p.runs);
const mapRuns = (el: Element, c: At, f: (r: Run) => Run) => mapParas(el,c,(ps)=>ps.map((p)=>({...p,runs:p.runs.map(f)})));
const without = (r: Run, k: Exclude<keyof Run, "text">): Run => {
  const c = { ...r };
  delete c[k];
  return c;
};

/** Bold / italic / underline over every run of the selection. */
export function flagState(els: readonly Element[], k: Flag, c: At = null): boolean | "mixed" {
  const on = els.flatMap((el) => runs(el, c)).map((r) => !!r[k]);
  return on.every(Boolean) ? on.length > 0 : on.some(Boolean) ? "mixed" : false;
}

/** On for all runs unless all are on already (then off); one commit. */
export const toggleFlag = (els: readonly Element[], k: Flag, c: At = null) => {
  const off = flagState(els, k, c) === true;
  return updateEach(els, (el) => mapRuns(el, c, (r) => (off ? without(r, k) : { ...r, [k]: true })));
};

/** Text formatting for every run of the selected elements (ranges while editing are Cmd+B/I/U). */
export function Text({ els, theme }: { els: Element[]; theme: Theme }) {
  const c = useStore((s)=>s.tableCell);
  if (!els.every((el) => paras(el, c).length)) return null;
  const all = els.flatMap((el) => runs(el, c));
  const font = shown(all.map((r) => r.font));
  const setRuns = (f: (r: Run) => Run) => updateEach(els, (el) => mapRuns(el, c, f));
  const flag = (k: Flag, label: string) => {
    return (
      <button key={k} className={`flag flag-${k}`} aria-pressed={flagState(els, k, c)} aria-label={t(k)} onClick={() => toggleFlag(els, k, c)}>
        {label}
      </button>
    );
  };
  const align = mixed(els.flatMap((el) => paras(el, c).map((p) => p.align ?? (el.type === "text" || el.type === "table" ? "left" : "center"))));
  const vOf = (el: Element) => el.type === "table" ? currentCell(el, c)?.verticalAlign ?? "top" : el.type === "text" || (el.type === "shape" && el.geometry !== "line") ? textVAlign(el) : null;
  const valign = els.every((el) => vOf(el) !== null) ? mixed(els.map(vOf)) : null;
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
          get={(el) => mixed(runs(el, c).map((r) => r.size ?? defaultSize(el)))}
          set={(el, f) => mapRuns(el, c, (r) => ({ ...r, size: Math.max(1, Math.round(f(r.size ?? defaultSize(el)) * 10) / 10) }))}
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
          onChange={(a) => updateEach(els, (el) => mapParas(el,c,(ps)=>ps.map((p)=>({...p,align:a}))))}
        />
        {valign !== null && (
          <Select
            label="↕"
            name={t("verticalAlign")}
            value={valign === MIXED || valign === undefined ? "" : valign}
            options={named(VALIGN, (v) => t(`valign.${v}`))}
            placeholder={t("mixed")}
            onChange={(verticalAlign) => updateEach(els, (el) => el.type === "table" ? mapCell(el,c,(cell)=>({...cell,verticalAlign})) : {verticalAlign})}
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
