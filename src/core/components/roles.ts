// A layout's main slots, the role each is in, and the sizes a placed one stands at.
import { slotOf, type Element } from "../model";
import { RUN_SIZE } from "../textLayout";
import { paragraphsToText } from "../text";
import { walk } from "../tree";
import { centres, isFigure } from "./type";
import { slotsOf } from "./parts";
import { BUILTIN_COMPONENTS } from "./builtins";
import { RENAMED, LAYOUT_IDS, getComponent } from "./library";

// ---- one role, one size: what lint role-size compares and what a later insert is held at ----
/** A layout's display slots, set at one size across the deck: its claim, number, name, title…; a row of numbers is
 * one ("metric-#"). */
const ROLE_SLOT = /^(claim|line|name|number|title|message|quote-text|takeaway|verdict|headline|metric-\d+|price-\d+|before|after)$/;
/** A section or step counter ("01", "2.", "③"), not a figure: "3" or "14" in a number slot is a figure. */
const COUNTER = /^\s*(0\d|\d{1,2}[.)]|[①-⑳])\s*$/;
const LAYOUT_ROLES = new Set([...LAYOUT_IDS].filter((id) => BUILTIN_COMPONENTS.find((c) => c.id === (RENAMED[id] ?? id))?.kind !== "furniture"));
/** The layout a top-level group is (its insert record, else its name: "metric-grid-2" is itself, "process-2" process). */
export const layoutIdOf = (g: Element) => g.type !== "group" ? undefined
  : g.component ? (LAYOUT_ROLES.has(g.component.id) ? g.component.id : undefined)
  : [g.name, g.name.replace(/-\d+$/, "")].find((n) => LAYOUT_ROLES.has(n));
/** Whether a layout's figures are drawn with one leading (metric-grid's variant "lead"): its sizes are a role of their own. */
export const isLead = (id: string | undefined, variant: string | undefined) => !!id?.startsWith("metric-grid") && variant?.trim().toLowerCase() === "lead";
/** One role's family: two or three numbers in a row are one role (metric-grid, -2); four (metric-grid-4) are another,
 * a denser row whose figures are set by its narrow columns (r5 B4: a summary's three figures held at 80 → 64px by a
 * four-figure page read weaker than the page they summarise, while 96 over 64 read as two kinds of row, not a slip).
 * A claim is one role in both statement layouts (r6 C13: 88px in one beside 72px in the other, on screen the same
 * thing), apart from a long one set left over more lines (`long`), a page of its own kind. */
export const roleFamily = (id: string, items?: number, long = false, leads = false) => (leads ? "metric-grid-lead" : id === "metric-grid-4" && items !== undefined && items <= 3 ? "metric-grid"
  // The house style sets one number at 200, two or three at 96, four at 72: three roles by design.
  : id === "plain-numbers" && (items === 1 || items === 4) ? `plain-numbers-${items}`
  : /^statement(-center)?$/.test(id) ? (long ? "statement-left" : "statement") : id.replace(/^metric-grid(-2)?$/, "metric-grid"));
/** Whether an insert's claim is set left over several lines rather than centred (statement only). */
export const longClaim = (id: string, claim: string | undefined) => id === "statement" && !!claim?.trim() && !centres(claim);
/** The family a placed layout's numbers are in, by the count it draws (r6 review: a metric-grid-4 given three numbers
 * draws the three-across row metric-grid does, at its x places, and is that row's role). */
export const familyOf = (g: Element, id: string) => roleFamily(id, g.type === "group" && /^(metric|plain-numbers)/.test(id) ? walk(g.children).filter(({ el }) => /^metric-\d+$/.test(slotOf(el)) && (el.paragraphs ?? []).some((p) => p.runs.some((r) => r.text.trim()))).length : undefined,
  g.type === "group" && id === "statement" && walk(g.children).some(({ el }) => slotOf(el) === "claim" && (el.paragraphs ?? []).some((p) => p.align !== "center")), g.type === "group" && isLead(id, g.component?.options.variant));
/** The sizes one placed layout sets its display slots at, by role (`metric-grid "metric-#"`: 80): each slot's largest
 * run. The one definition of "the role's size on that slide" that lint role-size compares and a later insert is held
 * at. A group placed at another width than its design (insertComponent w) has none: its sizes are its box's, and a
 * narrow box must not set the size of wider ones. */
export function roleSizes(g: Element): Map<string, number> {
  const out = new Map<string, number>(), id = layoutIdOf(g);
  if (!id || g.type !== "group" || (g.component?.scale !== undefined && Math.abs(g.component.scale - 1) > 0.01)) return out;
  const fam = familyOf(g, id);
  // A before-after's heads are figures only when both are (r6 review: "3일" beside "실시간" is lead text, as the layout
  // draws it, and was recorded at 32px as the figures' size).
  const head = (n: string) => { const e = walk(g.children).find((x) => slotOf(x.el) === n)?.el; return paragraphsToText(e?.paragraphs ?? []).split("\n")[0]; };
  const figures = isFigure(head("before")) && isFigure(head("after"));
  for (const { el } of walk(g.children)) {
    const slot = slotOf(el);
    // plain-statement sets its claim by its length (96, else 72 down to 48), and has no size to hold it at.
    if (!ROLE_SLOT.test(slot) || (el.type !== "text" && el.type !== "shape") || (id === "plain-statement" && slot === "claim")) continue;
    const runs = (el.paragraphs ?? []).flatMap((p) => p.runs).filter((r) => r.text.trim()), t = paragraphsToText(el.paragraphs ?? []);
    if (!runs.length || COUNTER.test(t)) continue;
    // A before-after's two figures are one role (a sentence there is lead text, not a display size).
    const pair = /^(before|after)$/.test(slot);
    if (pair && !figures) continue;
    const key = `${fam} "${pair ? "before/after" : slot.replace(/\d+/, "#")}"`;
    out.set(key, Math.max(out.get(key) ?? 0, Math.round(Math.max(...runs.map((r) => r.size ?? RUN_SIZE)))));
  }
  return out;
}
/** How a role is set to another size (r5 C5: the advice to hold a grid's titles named "size", which sets its numbers):
 * a layout's own title steps down to fit its words and has no size option; a main slot whose layout takes `size`
 * (numbers, a claim) by that; another (a quote, a message) only by its length. */
export function sizeRemedy(key: string, size: number, at: number, here = false): string {
  const id = key.slice(0, key.indexOf(" ")).replace(/-(left|lead|1|4)$/, ""), slot = key.slice(key.indexOf(" ") + 1), c = getComponent(id);
  if (slot === '"title"') return size < at
    ? `the title steps down to fit its words (it has no size option): shorten it until it fits at ${at}px`
    : `the titles set smaller are longer and stepped down to fit (a title has no size option): shorten them, or step this one down with "fit":{"title":1} (insertComponent with replace)`;
  if (c && slotsOf(c).includes("size")) return size > at ? here ? `pass "size":"${at}" here` : `re-run it with "size":"${at}" in text (insertComponent with replace, or {"op":"holdSizes"} for every role at once; it caps the ${/metric|price|number|before/.test(slot) ? "numbers" : "text"})` : `re-run the others with "size":"${size}" in text (insertComponent with replace)`;
  return size > at ? `shorten the longest so all can be set at one size (this layout has no size option)` : `shorten this one so it can be set larger (this layout has no size option)`;
}
/** The size of a placed layout's main display slot (its numbers, its claim: what its `size` option caps), its own
 * title aside. */
export function mainRoleSize(g: Element): number | undefined {
  const sizes = [...roleSizes(g)].filter(([k]) => !/ "title"$/.test(k)).map(([, z]) => z);
  return sizes.length ? Math.max(...sizes) : undefined;
}
