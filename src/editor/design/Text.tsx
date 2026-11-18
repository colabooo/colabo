import { t, type Key } from "../../i18n";
import { SectionHead } from "../SectionHead";
import { textVAlign, type Element, type Paragraph, type Run, type Theme } from "../../core/model";
import { ColorField } from "../ColorField";
import { named, Select } from "../Field";
import { mixed, MIXED } from "../mixed";
import { useStore, type TableCell } from "../store";
import { currentCell, mapCell } from "./Table";
import { Num, shown } from "../Scrub";
import { updateEach } from "../policy";
import { CELL_RUN_SIZE, LINE_HEIGHT, RUN_SIZE, runWeight } from "../../core/textLayout";
import { FONTS, bundled, runType, weightsOf } from "../../fonts/registry";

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

// Bold is weight 700 and up, whether it came from bold or weight.
const isOn = (r: Run, k: Flag) => (k === "bold" ? runWeight(r) >= 700 : !!r[k]);

/** Bold / italic / underline over every run of the selection. */
export function flagState(els: readonly Element[], k: Flag, c: At = null): boolean | "mixed" {
  const on = els.flatMap((el) => runs(el, c)).map((r) => isOn(r, k));
  return on.every(Boolean) ? on.length > 0 : on.some(Boolean) ? "mixed" : false;
}

/** On for all runs unless all are on already (then off); one commit. */
export const toggleFlag = (els: readonly Element[], k: Flag, c: At = null) => {
  const off = flagState(els, k, c) === true;
  const set = (r: Run) => (k === "bold" ? without(r, "weight") : r);
  return updateEach(els, (el) => mapRuns(el, c, (r) => (off ? without(set(r), k) : { ...set(r), [k]: true })));
};

/** Weight 400 and 700 stay the plain and bold of every deck; other weights are exact. */
export const withWeight = (r: Run, w: number): Run => {
  const plain = without(without(r, "weight"), "bold");
  return w === 400 ? plain : w === 700 ? { ...plain, bold: true } : { ...plain, weight: w };
};
// The Select value for "no run font"; printable, as a NUL in the DOM makes a viewport capture invalid XML.
const THEME_FONT = "@theme";
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Text formatting for every run of the selected elements (ranges while editing are Cmd+B/I/U). */
export function Text({ els, theme }: { els: Element[]; theme: Theme }) {
  const c = useStore((s)=>s.tableCell);
  if (!els.every((el) => paras(el, c).length)) return null;
  const all = els.flatMap((el) => runs(el, c));
  const font = shown(all.map((r) => r.font));
  const weight = mixed(all.map((r) => runType(r, theme).weight));
  // The weights each run's font has, and the one shown when it is not among them (set by the agent).
  const weights = [...new Set([...all.flatMap((r) => weightsOf(bundled(runType(r, theme).font))), ...(weight === MIXED || weight === undefined ? [] : [weight])])].sort((a, b) => a - b);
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
      {/* The theme body font, the bundled ones, and a font this text already names that Colabo does not ship. */}
      <Select
        label="Aa"
        name={t("font")}
        value={font.placeholder ? "" : font.value || THEME_FONT}
        options={{
          [THEME_FONT]: t("fontTheme", { font: theme.fonts.body }),
          heading: t("fontHeading", { font: theme.fonts.heading }),
          ...(theme.fonts.mono && { mono: t("fontMono", { font: theme.fonts.mono }) }),
          ...Object.fromEntries(FONTS.map((f) => [f.family, t(`font.${f.id}` as Key)])),
          ...Object.fromEntries(all.flatMap((r) => (r.font && !bundled(r.font) ? [[r.font, r.font]] : []))),
        }}
        placeholder={t("mixed")}
        onChange={(v) => setRuns((r) => (v === THEME_FONT ? without(r, "font") : { ...r, font: v }))}
      />
      <div className="grid2">
        <Select
          label={t("weightShort")}
          name={t("fontWeight")}
          value={weight === MIXED || weight === undefined ? "" : String(weight)}
          options={named(weights.map(String), (w) => t(`weight.${w}` as Key))}
          placeholder={t("mixed")}
          onChange={(w) => setRuns((r) => withWeight(r, Number(w)))}
        />
        <Num
          label="Sz"
          name={t("fontSize")}
          els={els}
          get={(el) => mixed(runs(el, c).map((r) => r.size ?? defaultSize(el)))}
          set={(el, f) => mapRuns(el, c, (r) => ({ ...r, size: Math.max(1, Math.round(f(r.size ?? defaultSize(el)) * 10) / 10) }))}
        />
      </div>
      <div className="grid2">
        {/* Shown in % of the font size, as Figma does: line height 120 = 1.2, letter spacing −2 = −20/1000 em. */}
        <Num
          label={t("lineHeightShort")}
          name={t("lineHeight")}
          els={els}
          get={(el) => mixed(paras(el, c).map((p) => Math.round((p.lineHeight ?? LINE_HEIGHT) * 100)))}
          set={(el, f) => mapParas(el, c, (ps) => ps.map((p) => ({ ...p, lineHeight: clamp(Math.round(f(Math.round((p.lineHeight ?? LINE_HEIGHT) * 100))), 80, 250) / 100 })))}
        />
        <Num
          label={t("trackingShort")}
          name={t("letterSpacing")}
          els={els}
          get={(el) => mixed(runs(el, c).map((r) => (r.tracking ?? 0) / 10))}
          set={(el, f) => mapRuns(el, c, (r) => {
            const v = clamp(Math.round(f((r.tracking ?? 0) / 10) * 10), -100, 300);
            return v ? { ...r, tracking: v } : without(r, "tracking");
          })}
        />
      </div>
      <div className="grid2">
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
