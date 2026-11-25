// What a placed group keeps of the insert that made it (its record), and what a replace reads back from the group.
import { slotOf, type ChartEl, type ComponentRecord, type Element, type GroupEl } from "./model";
import { BUILTIN_IDS, inBand, family, type Component } from "./components";
import { mode as kbMode } from "../kb";
import { normalize, walk } from "./tree";

/** A group's body: its parts out of the head and foot bands, as one box. */
export const bodyOf = (g: GroupEl) => normalize([{ ...g, children: g.children.filter((e) => !inBand(e)) }])[0] ?? g;
export const round2 = (v: number) => Math.round(v * 100) / 100;
/** Where a group's body is drawn, with each body part's type, x, y and w: the record's `at`. */
export const atOf = (g: GroupEl): NonNullable<ComponentRecord["at"]> => {
  const b = bodyOf(g), parts = g.children.filter((e) => !inBand(e)).map((e): [string, number, number, number] => [e.type, round2(e.x), round2(e.y), round2(e.w)]);
  return { x: round2(b.x), y: round2(b.y), w: round2(b.w), h: round2(b.h), ...(parts.length && { parts }) };
};
/** How far the group has moved since `at` was written: the offset most of its recorded parts agree on, each matched to a
 * part of the same type and width now. Parts deleted, added or grown by the app's refit do not move it; a tie or no match
 * gives undefined. */
function partsMove(at: NonNullable<ComponentRecord["at"]>, g: GroupEl): { dx: number; dy: number } | undefined {
  const votes = new Map<string, number>(), kids = g.children.filter((e) => !inBand(e));
  for (const [t, px, py, pw] of at.parts ?? [])
    for (const c of kids) if (c.type === t && Math.abs(c.w - pw) <= 1) { const k = `${Math.round(c.x - px)},${Math.round(c.y - py)}`; votes.set(k, (votes.get(k) ?? 0) + 1); }
  const [best, next] = [...votes].sort((a, b) => b[1] - a[1]);
  if (!best || (next && next[1] === best[1])) return undefined;
  // One part alone is no agreement where several were recorded (r8 review: parts all replaced by hand, one of them of an
  // old one's type and width, read as a move by the distance between the two).
  if (best[1] < Math.min(2, Math.ceil(at.parts!.length / 2))) return undefined;
  const [dx, dy] = best[0].split(",").map(Number);
  return { dx, dy };
}
/** Whether two of the recorded parts are still there by type and width. */
const matched = (at: NonNullable<ComponentRecord["at"]>, g: GroupEl) => {
  const kids = g.children.filter((e) => !inBand(e)).map((c) => [c.type, c.w] as const);
  return (at.parts ?? []).filter(([t, , , w]) => { const k = kids.findIndex(([ct, cw]) => ct === t && Math.abs(cw - w) <= 1); if (k >= 0) kids.splice(k, 1); return k >= 0; }).length >= 2;
};
/** The recorded box true to where the group is drawn now (r7 review: a copy pasted 300px lower, its record unchanged,
 * replaced back onto the original): moved by as much as the group's body has moved since the record was written, by any
 * path (update, the editor's copy and paste, a group added by hand). The move is read from the body's top-left corner:
 * the app's own refit after an insert (a table's rows grown to their text in real layout) changes its height, not that
 * corner, and a body whose top dropped while its bottom stayed lost a top part, not moved. A record with no drawn place (an older deck), or a group whose width changed since without update (not a
 * move), keeps only its size: x and y are where the block is drawn now. A record with no box has only the move its
 * parts agree on. */
export function liveBox(rec: ComponentRecord, g: GroupEl): { box?: NonNullable<ComponentRecord["box"]>; moved?: { dx: number; dy: number }; lost?: boolean } {
  const b = rec.box, at = rec.at, near = (p: number, q: number) => Math.abs(p - q) <= 1;
  const pm = at?.parts?.length ? partsMove(at, g) : undefined;
  if (pm) {
    const dx = Math.abs(pm.dx) <= 1 ? 0 : pm.dx, dy = Math.abs(pm.dy) <= 1 ? 0 : pm.dy;
    if (!dx && !dy) return { box: b };
    return { box: b && { ...b, ...(b.x !== undefined && { x: round2(b.x + dx) }), ...(b.y !== undefined && { y: round2(b.y + dy) }) }, moved: { dx, dy } };
  }
  if (!b) return {};
  const body = bodyOf(g);
  // Several parts recorded and not two of them left where they can be matched: the group was rebuilt by hand, and its
  // corner says nothing of a move (r8 review): its box is where it is drawn now.
  if ((at?.parts?.length ?? 0) > 2 && !matched(at!, g)) { const { x: _x, y: _y, ...size } = b; return { box: size, lost: b.x !== undefined || b.y !== undefined }; }
  // A top part removed by hand (its title deleted) lowers the body's top but leaves its bottom: not a move (r8 review).
  if (at && near(body.x, at.x) && (near(body.y, at.y) || (body.y > at.y && near(body.y + body.h, at.y + at.h)))) return { box: b };
  if (at && near(body.w, at.w)) {
    const dx = near(body.x, at.x) ? 0 : body.x - at.x, dy = near(body.y, at.y) ? 0 : body.y - at.y;
    return { box: { ...b, ...(b.x !== undefined && { x: round2(b.x + dx) }), ...(b.y !== undefined && { y: round2(b.y + dy) }) }, moved: { dx, dy } };
  }
  const { x, y, ...size } = b;
  return { box: size, lost: x !== undefined || y !== undefined };
}
/** What a chart's hand edits may have changed (update): its axis, labels, text size and scale, direction, label room and
 * opacity, and its series' colours. */
const CHART_KEPT = ["axis", "labels", "fontSize", "format", "legend", "min", "max", "horizontal", "labelWidth", "opacity"] as const;
/** Those a chart keeps under new rows: the rest is the data's. */
const CHART_LOOK: readonly string[] = ["axis", "fontSize", "horizontal", "opacity"];
/** What an unset one draws as (a "full" axis is stored unset). */
const UNSET: Partial<Record<(typeof CHART_KEPT)[number], unknown>> = { axis: "full", labels: false, fontSize: 16, horizontal: false, opacity: 1 };
/** The record of a chart as drawn (look): those, its colours, and its kind and width, which are the layout's to set. */
export const chartKept = (e: ChartEl): Record<string, unknown> => ({ ...Object.fromEntries(CHART_KEPT.map((k) => [k, e[k] ?? UNSET[k]])), colors: e.series.map((s) => s.color ?? null), kind: e.kind, w: round2(e.w) });
/** `next`, a replaced group's chart drawn anew, with what was set by hand on the chart it replaces (round r7 A6): what that
 * one has otherwise than the app drew it (`look`), or with no record (an older deck) on a page's own re-lay all that is
 * neither what the app draws now nor what it drew then (a recipe's "minimal" axis, W6 review m1). New rows take its look
 * only (CHART_LOOK), a new focus no colours. `reset`: what was set by hand and is not kept. */
export function keepChart(next: ChartEl, was: ChartEl, look: string | undefined, relay: boolean, rows: boolean, focus: boolean, recipe: string | undefined): { el: ChartEl; kept: string[]; reset: string[] } {
  let drawn: Record<string, unknown> | undefined;
  try { drawn = look === undefined ? undefined : JSON.parse(look); } catch { drawn = undefined; }
  if (!drawn && !relay) return { el: next, kept: [], reset: [] };
  const now = chartKept(was), then = drawn ?? chartKept(next), since = ["horizontal", "labelWidth", "opacity", "kind", "w"], differs = (k: string) => (!drawn || "kind" in drawn || !since.includes(k)) && (k !== "w" || "w" in then) && JSON.stringify(now[k]) !== JSON.stringify(then[k]);
  const edited = CHART_KEPT.filter((k) => differs(k) && !(!drawn && k === "axis" && recipe && now.axis === kbMode("chart.axis", recipe)));
  const keys = edited.filter((k) => (!rows || CHART_LOOK.includes(k)) && !(k === "horizontal" && next.kind !== "bar"));
  const el = { ...next } as ChartEl;
  // An unset one is its drawn value: left unset it would take the recipe's again (build).
  for (const k of keys) { const v = was[k] ?? UNSET[k]; if (v === undefined) delete el[k]; else Object.assign(el, { [k]: v }); }
  const coloured = differs("colors"), colours = coloured && !rows && !focus && was.series.length === next.series.length;
  if (colours) el.series = next.series.map((s, i) => { const { color: _c, ...rest } = s, c = was.series[i].color; return c ? { ...rest, color: c } : rest; });
  const reset = [...edited.filter((k) => !keys.includes(k)), ...(coloured && !colours && !focus ? ["colours"] : []), ...(drawn && differs("kind") ? ["kind"] : []), ...(drawn && differs("w") && Math.abs(was.w - Number(drawn.w)) > 1 ? ["width"] : [])];
  return { el, kept: [...keys, ...(colours ? ["colours"] : [])], reset };
}
/** The user locked `e` or something in it: what no write of the app's own (a page's re-lay, a scrim set again, a step run's
 * dimming, holdSizes) may change (W6 review P1). */
export const lockIn = (e: Element) => walk([e]).some((n) => n.el.locked);
/** A replaced group's parts keep their ids by slot and type, so what names them (a client's last read, the selection) still
 * does, and their locks. */
export function keepIds(g: GroupEl, old: GroupEl): GroupEl {
  const was = new Map<string, Element[]>(), key = (e: Element) => `${e.type} ${slotOf(e)}`;
  for (const { el } of walk(old.children)) was.set(key(el), [...(was.get(key(el)) ?? []), el]);
  const take = (e: Element): Element => { const o = was.get(key(e))?.shift(), out = o ? { ...e, id: o.id, ...(o.locked && { locked: true }) } : e; return out.type === "group" ? { ...out, children: out.children.map(take) } : out; };
  return { ...g, children: g.children.map(take) };
}
/** The built-in a top-level group was inserted as, from its name ("metric-grid-2": itself, "process-2": process). */
export const componentIdOf = (name: string) => [name, name.replace(/-\d+$/, "")].find((n) => BUILTIN_IDS.has(n));
/** The built-in a group was inserted as: the one its insert record names (r6 review: a statement's group re-run as a closing
 * keeps the name "statement"), else the one its name is. */
export const layoutOfGroup = (e: Element) => e.type !== "group" ? undefined : e.component && BUILTIN_IDS.has(e.component.id) ? e.component.id : componentIdOf(e.name);
/** Recorded slots that cannot be (W5 re-review n2: a file edited by hand, its group's replace failed): one the layout has not,
 * or one two parts claim. Such a part is read by its name's number, off by as much as the group's other parts are (of two
 * that claim one slot and no name says which, the first has it); where nothing says by how much its slot is dropped and the
 * group is read by rank. Any other recorded slot is the app's and wins over the name, which is the user's (W6 review M3: a
 * part renamed in Layers lost its words). Returns how they were read. */
function cleanSlots(parts: Element[], slots: string[]): string | undefined {
  const known = new Set(slots), fams = new Set(slots.map(family)), count = new Map<string, number>();
  for (const e of parts) count.set(slotOf(e), (count.get(slotOf(e)) ?? 0) + 1);
  const bad = parts.filter((e) => e.slot !== undefined && (!known.has(e.slot) ? fams.has(family(e.slot)) || fams.has(family(e.name)) || known.has(e.name.replace(/-\d+$/, "")) : count.get(e.slot)! > 1));
  if (!bad.length) return undefined;
  const num = (t: string) => Number(/\d+/.exec(t)?.[0] ?? NaN), off = new Map<number, number>();
  for (const e of parts) if (e.slot !== undefined && !bad.includes(e) && /\d/.test(e.slot) && family(e.name) === family(e.slot)) { const d = num(e.name) - num(e.slot); off.set(d, (off.get(d) ?? 0) + 1); }
  const by = [...off].sort((a, b) => b[1] - a[1])[0]?.[0];
  const said: string[] = [], claims = bad.map((e) => [e, e.slot!] as const);
  for (const e of bad) delete e.slot;
  const used = new Set(parts.filter((e) => e.slot !== undefined).map(slotOf));
  if (by !== undefined) for (const e of bad) {
    const bare = e.name.replace(/-\d+$/, ""), s = fams.has(family(e.name)) && /\d/.test(e.name) ? e.name.replace(/\d+/, (n) => String(Number(n) - by)) : known.has(bare) ? bare : undefined;
    if (!s || !known.has(s) || used.has(s)) continue;
    e.slot = s;
    used.add(s);
    said.push(`"${e.name}" is "${s}"`);
  }
  for (const [e, s] of claims) if (e.slot === undefined && known.has(s) && !used.has(s)) { e.slot = s; used.add(s); }
  return said.length ? `a recorded slot of its parts was none the layout could have; they are read as ${said.slice(0, 4).join(", ")}` : undefined;
}
/** The slots of a component group's parts renamed by a build that did not record them (a second group or a pasted copy in an
 * older deck), where a slot the layout needs is missing by name: a name that is a slot and a number ("title-2") is that slot;
 * a numbered family (its figures, "metric-4" to "metric-6") is counted from one by its main part, and every other numbered
 * part takes the number of the main part it lies beside or under. Only where the rename shows (the missing name is taken on
 * the slide, or the group is numbered itself), and only where every part has one clear place: one deleted by hand leaves the
 * rest out of step (W5 review: "metric-1" deleted, the other figures slipped one label along), so nothing is read and the
 * replace says what it needs. Returns how the parts were read. */
export function inferSlots(g: GroupEl, c: Component, slots: string[], taken: Set<string>): string | undefined {
  const parts = walk(g.children).map((n) => n.el).filter((e) => e.type !== "group"), wrong = cleanSlots(parts, slots), names = new Set(parts.map(slotOf));
  const missing = (c.required ?? []).filter((s) => !names.has(s));
  if (wrong) return wrong;
  // A build that records slots recorded them all: what is missing was deleted.
  if (!missing.length || parts.some((e) => e.slot !== undefined)) return undefined;
  if (!missing.some((s) => taken.has(s)) && !(g.name.startsWith(`${c.id}-`) && /^\d+$/.test(g.name.slice(c.id.length + 1)))) return undefined;
  const known = new Set(slots), families = new Map<string, Element[]>(), as = new Map<Element, string>();
  for (const e of parts) {
    const bare = e.name.replace(/-\d+$/, ""), fam = family(e.name);
    if (!known.has(e.name) && known.has(bare)) { if (names.has(bare)) return undefined; as.set(e, bare); }
    else if (/\d/.test(e.name) && slots.some((s) => family(s) === fam)) families.set(fam, [...(families.get(fam) ?? []), e]);
  }
  // A numbered slot with a number after it ("step-2-body-2") says its item itself: it must lie by that item too.
  const fixed = new Map<string, Element[]>();
  for (const [e, s] of as) if (/\d/.test(s)) fixed.set(family(s), [...(fixed.get(family(s)) ?? []), e]);
  const at = (e: Element) => Number(/\d+/.exec(e.name)![0]), lead = families.get((c.required ?? []).map(family).find((f) => families.has(f)) ?? "") ?? [...families.values()].sort((a, b) => b.length - a.length)[0] ?? [];
  lead.sort((a, b) => at(a) - at(b));
  const mid = (e: Element) => [e.x + e.w / 2, e.y + e.h / 2], far = (a: Element, b: Element) => Math.hypot(mid(a)[0] - mid(b)[0], mid(a)[1] - mid(b)[1]);
  const beside = (a: Element, b: Element) => (a.x < b.x + b.w && b.x < a.x + a.w) || (a.y < b.y + b.h && b.y < a.y + a.h);
  for (const row of [...families.values(), ...fixed.values()]) {
    const given = fixed.get(family(as.get(row[0]) ?? "")) === row ? row.map((e) => Number(/\d+/.exec(as.get(e)!)![0]) - 1) : undefined;
    // A grid's marks ("mark-2-3") have two numbers.
    if (/\d\D+\d/.test(as.get(row[0]) ?? row[0].name)) return undefined;
    if (!given) row.sort((a, b) => at(a) - at(b));
    const of = row.map((e) => (row === lead ? lead.indexOf(e) : lead.reduce((best, l, i) => (far(l, e) < far(lead[best], e) ? i : best), 0)));
    const off = row.map((e, k) => [e.x - lead[of[k]].x, e.y - lead[of[k]].y]);
    if (given?.some((i, k) => i !== of[k])) return undefined;
    if (of.some((i, k) => (k > 0 && i <= of[k - 1]) || !beside(row[k], lead[i]) || Math.abs(off[k][0] - off[0][0]) > 4 || Math.abs(off[k][1] - off[0][1]) > 4)) return undefined;
    if (!given) row.forEach((e, k) => as.set(e, e.name.replace(/\d+/, String(of[k] + 1))));
  }
  // The item its record lights is the one drawn lit (two items gone with their words leave the numbers out of step).
  const lit = lead.find((e) => (e.paragraphs ?? []).some((p) => p.runs.some((r) => r.color === "accent1"))), rec = g.component?.options;
  const focus = rec?.focus ?? rec?.current ?? rec?.recommended;
  if (lit && focus && /^[1-9]\d*$/.test(focus.trim()) && Number(focus) !== lead.indexOf(lit) + 1) return undefined;
  if ([...as.values()].some((s) => !known.has(s)) || new Set(as.values()).size !== as.size || missing.some((s) => ![...as.values()].includes(s))) return undefined;
  const read = [...as].filter(([e, s]) => e.name !== s);
  for (const [e, s] of read) e.slot = s;
  return `"${g.name}" was placed by an older build that renamed its parts; they are read as ${read.slice(0, 4).map(([e, s]) => `"${e.name}" is "${s}"`).join(", ")}${read.length > 4 ? `, and ${read.length - 4} more` : ""}`;
}
