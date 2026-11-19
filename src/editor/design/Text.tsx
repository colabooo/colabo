import { t, type Key } from "../../i18n";
import { SectionHead } from "../SectionHead";
import { textVAlign, type Element, type Paragraph, type Run, type Theme } from "../../core/model";
import { ColorField } from "../ColorField";
import { named, Select } from "../Field";
import { mixed, MIXED } from "../mixed";
import { insertSlideNumber } from "../richtext";
import { getState, useStore, type TableCell } from "../store";
import { currentCell, mapCell } from "./Table";
import { Num, shown } from "../Scrub";
import { updateEach } from "../policy";
import { CELL_RUN_SIZE, LINE_HEIGHT, RUN_SIZE, runWeight } from "../../core/textLayout";
import { FONTS, bundled, isFontToken, matchWeight, runType, weightsOf } from "../../fonts/registry";

/** A font's name for people: a bundled one in the UI language ("프리텐다드"), any other as it is written. */
export const faceName = (font: string) => { const f = bundled(font); return f ? t(`font.${f.id}` as Key) : font; };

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

const hasNumber = (el: Element, c: At) => paras(el, c).some((p) => p.runs.some((r) => r.field === "slideNumber"));
/** Whether the selected texts hold a slide-number field: all, some ("mixed") or none. */
export function slideNumberState(els: readonly Element[], c: At = null): boolean | "mixed" {
  const on = els.map((el) => hasNumber(el, c));
  return on.every(Boolean) ? on.length > 0 : on.some(Boolean) ? "mixed" : false;
}
/** The slide-number button on selected texts: when all hold one, takes the fields out (the text around stays); else
 * adds one at the end of each text's last paragraph, in its last run's style (an empty text becomes the number).
 * The number itself is filled in by core. One commit. */
export function toggleSlideNumber(els: readonly Element[], c: At = null) {
  const off = slideNumberState(els, c) === true;
  return updateEach(els, (el) => mapParas(el, c, (ps) => {
    if (off) return ps.map((p) => {
      const runs = p.runs.filter((r) => r.field !== "slideNumber");
      if (runs.length) return { ...p, runs };
      const { field: _f, ...style } = p.runs[0] ?? { text: "" };
      return { ...p, runs: [{ ...style, text: "" }] }; // an empty text keeps the number's style for what is typed next
    });
    const last = ps.at(-1)!, { field: _f, text: _t, ...style } = last.runs.at(-1) ?? { text: "" };
    const runs = last.runs.filter((r) => r.text);
    return [...ps.slice(0, -1), { ...last, runs: [...runs, { ...style, text: "", field: "slideNumber" }] }];
  }));
}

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
  // The weights every selected run's font has (one font: its own), and the one shown when it is not among them (bold
  // on a font without a bold face, or set by the agent).
  const families = [...new Set(all.map((r) => runType(r, theme).font))].map((f) => weightsOf(bundled(f)));
  const weights = [...new Set([...families[0].filter((w) => families.every((ws) => ws.includes(w))), ...(weight === MIXED || weight === undefined ? [] : [weight])])].sort((a, b) => a - b);
  // A new font keeps a run's weight when it has it, else takes its nearest face (CSS matching), as the picker offers.
  const setFont = (v: string) => setRuns((r) => {
    const next = v === THEME_FONT ? without(r, "font") : { ...r, font: v };
    if (r.weight === undefined) return next;
    const ws = weightsOf(bundled(runType(next, theme).font));
    return ws.includes(r.weight) ? next : withWeight(next, matchWeight(r.weight, ws));
  });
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
        groups={[
          // The theme's roles first (a theme change restyles them), then the fonts Colabo ships and any other this text names.
          [t("fontThemeRoles"), {
            [THEME_FONT]: t("fontTheme", { font: faceName(theme.fonts.body) }),
            heading: t("fontHeading", { font: faceName(theme.fonts.heading) }),
            mono: t("fontMono", { font: faceName(theme.fonts.mono ?? theme.fonts.body) }),
          }],
          [t("fontBundled"), {
            ...Object.fromEntries(FONTS.map((f) => [f.family, t(`font.${f.id}` as Key)])),
            ...Object.fromEntries(all.flatMap((r) => (r.font && !isFontToken(r.font) && !bundled(r.font) ? [[r.font, r.font]] : []))),
          }],
        ]}
        placeholder={t("mixed")}
        onChange={setFont}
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
        <div className="flags">
          {/* While typing, the field goes in at the caret: the press must not take focus from the text. */}
          <button className="flag flag-number" aria-pressed={slideNumberState(els, c)} aria-label={t("slideNumber")} title={t("slideNumberTitle")}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => insertSlideNumber(getState().slide + 1) || toggleSlideNumber(els, c)}>#</button>
        </div>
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
