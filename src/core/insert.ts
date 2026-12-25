// insertComponent: a layout filled, set and placed on a slide, or run again in place of a group (replace).
import { newId, parsed, slotOf, type Deck, type Element, type ImageEl, type TextEl, type TableEl, type ChartEl, type GroupEl, type Paragraph, type Slide } from "./model";
import { fillTable } from "./table";
import { getAsset } from "./assets";
import { headerUnit } from "./units";
import { uniqueName } from "./names";
import { flatLine, paragraphsToText } from "./text";
import { BUILTIN_COMPONENTS, BUILTIN_IDS, drawnData, unorphan, bulleted, FILLABLE, FILL_SHARE, fullBleed, inBand, reachOf, family, componentIds, clearOfImages, designOf, finishInsert, fitSlot, isFigure, getComponent, imageSlotsOf, mapColors, scaleType, setRole, slotsOf, withText, anchorCrop, cropNote, inkOf, BULLET_LH_MAX, ownTitle, takesTitle, TITLED, growTable, tightTable, roleSizes, mainRoleSize, scrimOf, type WordColours, VARIANTS, arrangementOf, layoutIdOf, roleFamily, longClaim, familyOf, isLead, litRowNow, litRowOf, litTable, rowStyle, rowWords, unlitRow, sizeRemedy, rhythmTop, BODY_END, type Component, type Role, unitRuns } from "./components";
import { face, num as kbNum, readingFloor, readingOfRole, roleLadder, scaleOf } from "../kb";
import { normalize, scale, translate, walk } from "./tree";
import { fail, slideName, slideIndex, checkIndex, locate, namesOn, build, own, type Draft } from "./draft";
import { bodyOf, round2, atOf, liveBox, chartKept, keepChart, lockIn, keepIds, layoutOfGroup, inferSlots, componentIdOf } from "./record";
import type { Op } from "./ops";

type InsertOp = Extract<Op, { op: "insertComponent" }>;

/** A slot's words, given as a string or as paragraphs: its lines. */
const asText = (v: string | Paragraph[]) => (typeof v === "string" ? v : paragraphsToText(v));
/** The same on one line; "" for anything else. */
const asLine = (v: unknown) => (typeof v === "string" ? v : Array.isArray(v) ? flatLine(v as Paragraph[]) : "");

const NONE_TEXT = /^\s*none\s*$/i;
/** Where a report page's body area starts: 36px under its head message (y 244 under a one-line head), never above 244. */
export const pageBodyTop = (page: GroupEl) => {
  const head = walk([page]).map((n) => n.el).filter((e) => e.name === "headline" || e.name === "title");
  return Math.max(244, ...head.map((e) => Math.ceil(e.y + e.h) + 36));
};
/** A slide-title clamp that left the block no room (r7 review: a table pushed under a tall title ran off the slide):
 * the insert runs again at the y given, and the message says why. */
class ClampMiss extends Error {}

/** The size a role already has in the deck (its smallest, lint role-size's), for an insert or replace that names none
 * (r4 C5, A6: holding one role at one size took "size" on every later insert): the cap and the slide it comes from. */
function deckSizeOf(deck: Deck, slide: Slide, id: string, items?: number, long = false, leads = false): { size: number; slide: number } | undefined {
  let best: { size: number; slide: number } | undefined;
  deck.slides.forEach((s, i) => {
    if (s === slide || s.stepOf) return;
    for (const e of s.elements) {
      const eid = layoutIdOf(e);
      if (!eid || familyOf(e, eid) !== roleFamily(id, items, long, leads)) continue;
      const z = mainRoleSize(e);
      if (z && (!best || z < best.size)) best = { size: z, slide: i + 1 };
    }
  });
  return best;
}
/** Words of the recipe's budget (words.max) a slide has left once `el` is on it, its words outside the head and foot bands. */
function spare(slide: Slide, el: Element, recipe: string | undefined): number {
  const texts = walk([...slide.elements, el]).map((n) => n.el).filter((e) => e.type !== "table" && e.type !== "group" && e.y + e.h > 64 && e.y < 620);
  return kbNum("words.max", recipe) - texts.reduce((n, e) => n + (e.paragraphs ?? []).flatMap((p) => p.runs.map((r) => r.text).join("").split(/\s+/)).filter((w) => /[\p{L}\p{N}]/u.test(w) && !/^0?\d$/.test(w)).length, 0);
}
/** The insert result's line on its display sizes (r3 C2: the size a component chose was known only from deck lint):
 * the size each took and, where the same role stands at another size elsewhere in the deck, the size to pass. */
function roleSizeNote(deck: Deck, slide: Slide, g: Element, asked?: number): string | undefined {
  const mine = roleSizes(g);
  if (!mine.size) return undefined;
  const parts = [...mine].map(([key, size]) => {
    const other = new Map<number, number[]>();
    deck.slides.forEach((s, i) => { if (s === slide || s.stepOf) return; for (const e of s.elements) { const z = roleSizes(e).get(key); if (z !== undefined && z !== size) other.set(z, [...(other.get(z) ?? []), i + 1]); } });
    const slot = key.slice(key.indexOf(" ") + 1);
    // Said only when it is not the size asked for: the ordinary size a slot was drawn at tells the agent nothing.
    if (!other.size) return asked !== undefined && size !== asked ? `${slot} ${size}px` : undefined;
    const least = Math.min(size, ...other.keys());
    return `${slot} ${size}px, but ${[...other].map(([z, ss]) => `${z}px on slide${ss.length > 1 ? "s" : ""} ${ss.join(", ")}`).join(" and ")}: one role, one size — ${sizeRemedy(key, size, least < size ? least : Math.max(...other.keys()), true)} (lint role-size; {"op":"holdSizes"} holds every role at its smallest in one op)`;
  });
  const told = parts.filter(Boolean);
  return told.length ? `insertComponent "${layoutIdOf(g)}": ${told.join("; ")}` : undefined;
}
/** The row layouts that may go over their area instead of side by side (components stacks). */
const STACKS = new Set(["process", "timeline-years", "metric-grid", "metric-grid-2"]);
/** The type role whose largest size bounds a layout's `size` (its main text). */
export const SIZE_ROLE: Record<string, Role> = { "hero-stat": "hero", "metric-grid": "hero", "metric-grid-2": "hero", "metric-grid-4": "hero", statement: "statement", "statement-center": "statement", "before-after": "display", pricing: "display" };
/** A report page's bullets (its body) and a figures block (a body layout, or a chart) on one page share the body area
 * (r3 B1, B14, B17: tester B's summary, a head message, three figures and three bullets, took four tries by hand): the
 * block on top, re-laid into the share the bullets leave, the bullets under it with their spacing opened to fill the
 * rest. Either insert order; nothing to set by hand. One block only (two charts lay themselves out). `want`: the height the
 * block asks for (an h given without a y, in this call or recorded; r6 B6, B9: a chart given more height ran over the
 * bullets, and the split had no knob): it takes it as far as the bullets leave room at their own line height. */
export function shareBody(d: Draft, si: number, saved: Component[], fresh?: string, want?: number): boolean {
  const slide = d.deck.slides[si];
  const page = slide.elements.find((e): e is GroupEl => e.type === "group" && /^report-page(-\d+)?$/.test(e.name));
  const body = page?.children.find((e): e is TextEl => e.type === "text" && e.name === "body" && e.paragraphs.some((p) => p.runs.some((r) => r.text.trim())));
  if (!page || !body) return false;
  const top = pageBodyTop(page), area = BODY_END - top;
  // A page whose head was moved or stretched down to the foot has no body area to share.
  if (area < 100) return false;
  // A block in the body area, or the one just inserted wherever its own layout put it.
  const blocks = slide.elements.filter((e) => e !== page && (e.id === fresh || e.y >= top - 24) && e.y < BODY_END && (e.type === "chart" || (e.type === "group" && FILLABLE.has(componentIdOf(e.name) ?? "") && componentIdOf(e.name) !== "closing")));
  if (blocks.length !== 1) return false;
  // Something else put on the page is no reason to lay the two out again (round r7 A6, B18: a hero-stat put on the page made
  // every part of its chart-pair anew, its hand-set axis gone).
  if (fresh !== undefined && fresh !== page.id && fresh !== blocks[0].id) return false;
  const block = blocks[0], was = Math.max(...body.paragraphs.flatMap((p) => p.runs.map((r) => r.size ?? 20)));
  // Bullets scaled down to no size (a page given w 1) have no lines to lay out.
  if (!(was > 0)) return false;
  const linesAt = (z: number) => Math.max(1, Math.round(inkOf({ ...body, paragraphs: body.paragraphs.map((p) => ({ ...p, lineHeight: 1, runs: p.runs.map((r) => ({ ...r, size: z })) })) }, d.deck.theme).h / z));
  // Their own line height, not what an earlier share opened it to (round r7 B10: the most an h may take was figured at 1.6
  // and the bullets drawn at the 1.8 of before, over their box).
  const lh0 = Math.min(1.6, body.paragraphs[0]?.lineHeight ?? 1.6), needAt = (z: number) => Math.ceil(linesAt(z) * z * lh0) + 4;
  // The figures take what the bullets leave, between 40% and 62% of the area.
  const rec = block.type === "group" ? block.component?.box : undefined;
  want ??= rec?.y === undefined ? rec?.h : undefined;
  // What the user locked stays as it is: the bullets go under a locked block, a block over locked bullets (W6 review P1).
  const fixed = lockIn(block), still = !!page.locked || !!body.locked;
  // The most a block may take over bullets of size z: they start on the 8px grid, 24px under it.
  const mostAt = (z: number) => Math.floor((BODY_END - needAt(z)) / 8) * 8 - 24 - top;
  // Bullets an earlier, taller block pressed under the body role's size take it back with the room (round r7 B11: the page's
  // bullets were fitted to the old h, and the smaller h of the next op in the batch left them at 16px).
  const even = new Set(body.paragraphs.flatMap((p) => p.runs.map((r) => r.size))).size === 1;
  const ups = even && fresh !== page.id ? roleLadder("body", scaleOf(d.deck.recipe), /[가-힯]/.test(body.paragraphs.flatMap((p) => p.runs.map((r) => r.text)).join(""))).filter((z) => z > was) : [];
  const aim = ups.find((z) => mostAt(z) >= (want !== undefined ? Math.max(0.3 * area, want) : 0.4 * area)) ?? was;
  const need = needAt(aim), most = mostAt(aim);
  const h = still ? Math.round(Math.min(want ?? Infinity, body.y - 24 - top)) : Math.round(want !== undefined ? Math.max(0.3 * area, Math.min(want, most)) : Math.min(0.62 * area, Math.max(0.4 * area, area - 24 - need)));
  const relay = (h: number) => {
    const before = d.notes.length;
    // Re-laid as it is lit: the numbered item drawn in the accent (a number, a step) stays the lit one.
    const id = componentIdOf(block.name)!, lit = walk([block]).map((n) => n.el).find((e) => /^(metric|step|num|year|value|price)-\d+$/.test(slotOf(e)) && (e.type === "text" || e.type === "shape") && (e.paragraphs ?? []).some((p) => p.runs.some((r) => r.color === "accent1")));
    // A group that records its options carries its focus itself (given or the default); one from an older deck is read.
    const focus = !(block.type === "group" && block.component?.id === id) && getComponent(id) && slotsOf(getComponent(id)!, scaleOf(d.deck.recipe)).includes("focus") && !walk([block]).some((n) => n.el.type === "chart") ? { focus: lit ? /(\d+)$/.exec(slotOf(lit))![1] : "0" } : {};
    insertComponent(d, { op: "insertComponent", slide: si, component: id, replace: block.id, y: top, h, text: focus } as InsertOp, [], saved, true);
    // Its own notes on the box and the replace are the share's (below); anything else it says is kept.
    d.notes.push(...d.notes.splice(before).filter((n) => !/^insertComponent "[^"]+"(?: replaced |: (?:the block |the box |left off ))/.test(n)));
  };
  if (still && (fixed || h < 0.3 * area)) {
    // Just put on the page, it goes to the body area, not to its own layout's place, over the head message (W6 re-review n2).
    const over = !fixed && fresh === block.id && block.type === "group";
    if (over) relay(area);
    d.notes.push(`report page: ${fixed ? `"${block.name}" and the bullets of "${page.name}" are` : `the bullets of "${page.name}" are`} locked by the user and stay where they are${fixed ? "" : `, so "${block.name}" does not share the body area with them`}; where the two are drawn over each other lint text-overlap says so: put the block on another slide, or ask the user to unlock the bullets`);
    return over;
  }
  if (fixed) d.notes.push(`report page: "${block.name}" is locked by the user (or a part of it is) and stays as it is; the bullets go under it`);
  else if (block.type === "chart") Object.assign(block, { y: top, h });
  else relay(h);
  const s2 = d.deck.slides[si];
  // A block shorter than its share was centred in it: it goes to the top, the bullets follow it.
  const g0 = s2.elements.find((e) => e.id === block.id) ?? block, lift = g0.type === "group" && !fixed ? top - Math.min(...walk(g0.children).map((n) => n.el).filter((e) => e.type !== "group" && !inBand(e)).map((e) => e.y)) : 0;
  const g = lift < 0 && g0.type === "group" ? { ...g0, y: g0.y + lift, children: g0.children.map((e) => (inBand(e) ? e : { ...e, y: e.y + lift })) } : g0;
  if (g !== g0) s2.elements = s2.elements.map((e) => {
    if (e.id !== g.id) return e;
    const n = normalize([g])[0] as GroupEl;
    return n.component?.at ? { ...n, component: { ...n.component, at: atOf(n) } } : n;
  });
  const parts = g.type === "group" ? walk(g.children).map((n) => n.el).filter((e) => e.type !== "group" && !inBand(e)) : [g];
  const end = Math.max(...parts.map((e) => e.y + e.h)), y0 = Math.ceil((end + 24) / 8) * 8;
  if (still) {
    d.notes.push(`report page: the bullets of "${page.name}" are locked by the user and stay at y ${Math.round(body.y)}; "${block.name}" takes the room over them (y ${Math.round(top)}–${Math.round(end)})`);
    return true;
  }
  // By the block as drawn: one that stays over its h leaves the bullets less.
  const size = ups.find((z) => z <= aim && needAt(z) <= BODY_END - y0) ?? was, lines = linesAt(size), line = Math.ceil(size * lh0);
  // Not one line of them fits under the block (W6 re-review C1: a box of a negative height, in a file nothing opened): over
  // a block the user fixed lower down they take the room above it; else they stay where they are, and that is said.
  if (BODY_END - y0 < line) {
    const above = fixed ? Math.floor(Math.min(...parts.map((e) => e.y)) - 24 - top) : 0, up = above >= needAt(was);
    const at = up ? { y: top, h: above } : body.h >= line && body.y >= top - 24 && body.y + body.h <= BODY_END ? { y: body.y, h: body.h } : { y: top, h: area };
    const pg = s2.elements.find((e) => e.id === page.id) as GroupEl;
    pg.children = pg.children.filter((e) => !(e.name === "rule" && g.type === "group" && !e.locked && !up)).map((e) => (e.id === body.id ? { ...e, ...at } : e));
    s2.elements = s2.elements.map((e) => (e.id === pg.id ? normalize([{ ...pg }])[0] : e));
    d.notes = d.notes.map((n) => n.replace(/(stays as it is); the bullets go under it$/, "$1"));
    d.notes.push(`report page: "${block.name}" ends at y ${Math.round(end)} and leaves the bullets no room under it: ${up ? `they go above it (y ${Math.round(at.y)}–${Math.round(at.y + at.h)})`
      : `they stay at y ${Math.round(at.y)}–${Math.round(at.y + at.h)} and the two are drawn over each other (lint text-overlap). The page cannot hold both: move the block or the bullets to another slide, or ${fixed ? "ask the user to unlock it" : "put less in the block (fewer rows or lines)"}`}`);
    return true;
  }
  const room0 = Math.max(size * 2, BODY_END - y0);
  const lh = Math.min(BULLET_LH_MAX, Math.max(lh0, Math.floor(((room0 - 4) / (lines * size)) * 100) / 100));
  // Bullets that stay short of the area at their widest spacing (r5 B5: they ended 76px over its end and lint asked for
  // the bullets already there) sit lower: half what is left goes between the figures and them, half under them.
  const spare = Math.max(0, room0 - Math.ceil(lines * size * lh) - 4), y = y0 + Math.floor(spare / 2 / 8) * 8, room = BODY_END - y;
  const pg = s2.elements.find((e) => e.id === page.id) as GroupEl;
  // The page's rule under its head goes when a body layout brings its own top rule (r1 B8: two rules read as one doubled).
  pg.children = pg.children.filter((e) => !(e.name === "rule" && g.type === "group" && !e.locked)).map((e) => (e.id === body.id ? { ...e, y, h: room, paragraphs: (e as TextEl).paragraphs.map((p) => ({ ...p, lineHeight: lh, ...(size !== was && { runs: p.runs.map((r) => ({ ...r, size })) }) })) } as TextEl : e));
  s2.elements = s2.elements.map((e) => (e.id === pg.id ? normalize([{ ...pg }])[0] : e));
  // An h it was given that it is not drawn at is said (W5 review: an h of 150 drew 242px and said nothing), and so is a block
  // that needs more than its share.
  const got = Math.round(end - Math.min(...parts.map((e) => e.y))), over = got > h + 1;
  const asked = fixed ? (needAt(size) > BODY_END - y0 ? `; they need ${needAt(size)}px and it leaves ${BODY_END - y0}px: fewer bullets, or ask the user to unlock it` : "") : want === undefined ? (over && needAt(size) > BODY_END - y0 ? `; the block needs ${got}px, more than the ${h}px the bullets leave: fewer bullets, or a block with less in it` : "")
    : `${want > h + 1 ? `; h ${Math.round(want)} leaves the bullets no room at line height 1.6, so it may take ${h}px at most` : ""}${got > want + 1 ? over ? `; h ${Math.round(want)} is not reached: at its smallest the block is ${got}px` : `; h ${Math.round(want)} is under the least the block takes on a shared page (30% of the area): it is ${got}px`
      : over ? `; the block needs ${got}px` : got < 0.9 * Math.min(want, h) ? `; ${want > h + 1 ? `the ${h}px` : `h ${Math.round(want)}`} is not filled: with its type as large as the deck's scale and its widest item allow the block is ${got}px` : ""}`;
  d.notes.push(`report page: the bullets and "${block.name}" share the body area (y ${top}–632): ${block.name} y ${Math.round(Math.min(...parts.map((e) => e.y)))}–${Math.round(end)}, the bullets from y ${y} at line height ${lh}${asked || (walk([g]).some((n) => n.el.type === "chart") && want === undefined && block.type === "group" ? `; "h" on "${block.name}" (with replace, no y) gives it more or less of the area, the bullets the rest` : "")}`);
  return true;
}

/** The call's text read once, an older slot name (an alias) as the slots it stands for, before anything reads it (r6
 * review: "source":"none" was recorded as "source" while the hero's footnote stayed drawn, and "source" words after
 * "footnote":"none" were eaten by the recorded none). "none" leaves every slot it stands for off; words spread their
 * lines over them, the last taking the rest (a slot that is its own first alias, before-after's "before", fills its
 * note from a second line only). A key that is no slot and no alias fails here, "none" or not. */
function readText(c: Component, slots: string[], given: InsertOp["text"]) {
  const text: Record<string, string | Paragraph[]> = {};
  // A slot given by its own name wins over an alias that would fill it too, in any key order, and the result says so
  // (r7 review: "footnote" words with "source":"none" went by the keys' order, silently): the alias fills only the
  // slots the call does not name ("source" none beside "footnote" words is not used; a second line in before-after's
  // "before" beside "before-note" is not drawn).
  const named = new Set(Object.keys(given ?? {}).filter((k) => !c.aliases?.[k] || c.aliases[k][0] === k));
  const aliasNotes: string[] = [];
  for (const [slot, value] of Object.entries(given ?? {})) {
    const to = c.aliases?.[slot];
    if (!to) { if (!slots.includes(slot)) fail(`insertComponent: component '${c.id}' has no text slot '${slot}'; slots: ${slots.join(", ")}`); text[slot] = value; continue; }
    const self = to[0] === slot, mine = (s: string) => (self && s === slot) || !named.has(s);
    const overruled = to.filter((s) => !mine(s) && (typeof value !== "string" ? s === to[0] : NONE_TEXT.test(value) || !self || to.indexOf(s) < value.split("\n").length));
    if (overruled.length) aliasNotes.push(`insertComponent "${c.id}": ${overruled.map((s) => `"${s}"`).join(", ")} ${overruled.length > 1 ? "are" : "is"} given by ${overruled.length > 1 ? "their own names" : "its own name"}, which ${overruled.length > 1 ? "win" : "wins"} over ${self ? `the further lines of "${slot}"` : `"${slot}" (an older name for ${to.map((x) => `"${x}"`).join(", ")})`}: ${self ? `"${slot}"'s line${overruled.length > 1 ? "s" : ""} for ${overruled.map((s) => `"${s}"`).join(", ")} ${overruled.length > 1 ? "are" : "is"} not drawn` : `${NONE_TEXT.test(typeof value === "string" ? value : "") ? `"${slot}":"none" ${overruled.length < to.length ? `leaves off only ${to.filter(mine).map((x) => `"${x}"`).join(", ")}` : "is not used"}` : `the words given as "${slot}" ${overruled.length < to.length ? `fill only ${to.filter(mine).map((x) => `"${x}"`).join(", ")}` : "are not used"}`}`}`);
    if (typeof value !== "string") { if (mine(to[0])) text[to[0]] = value; continue; }
    if (NONE_TEXT.test(value)) { for (const s of to) if (mine(s)) text[s] = value; continue; }
    const lines = value.split("\n");
    to.forEach((s, i) => { if (mine(s) && (!self || i === 0 || i < lines.length)) text[s] = (i < to.length - 1 ? lines.slice(i, i + 1) : lines.slice(i)).join("\n"); });
  }
  // An item's number written another way ("02", "2.0") is that number: some layouts read it, others silently did not (a table
  // or a chart names its rows by their words, "02" too).
  if (!slots.some((s) => /^(table|chart(-\d)?)$/.test(s))) for (const k of ["focus", "current", "recommend", "recommended"]) {
    const v = text[k], n = typeof v === "string" && /^\d+(\.0*)?$/.test(v.trim()) ? String(Number(v)) : undefined;
    if (n !== undefined && n !== (v as string).trim()) { text[k] = n; aliasNotes.push(`insertComponent "${c.id}": "${k}":"${v}" is read as ${n}`); }
  }
  return { text, aliasNotes };
}
/** The colours the replaced group's photo's scrim swapped are the theme's again (W6 review: the photo removed, they were
 * the background's on the background): the record's accents, and the template's for the rest. With the photo gone, the
 * text colour a photo sets on muted words is the template's too. */
function unswapper(old: GroupEl | undefined, images: InsertOp["images"]) {
  const oldScrim = old && scrimOf(old)?.stops[0].color, photoNow = images && "image" in images ? !NONE_TEXT.test(images.image) : !!oldScrim;
  const turned: Record<string, string> = (() => { try { return Object.fromEntries(Object.entries(JSON.parse(old?.component?.look?.words ?? "{}") as Record<string, string>).filter(([a, v]) => /^accent/.test(a) && v !== "bg").map(([a, v]) => [v, a])); } catch { return {}; } })();
  // As the words were before the photo set them (the record's `was`), where the paragraph is as long as it was: a run in
  // the colour it was set to has its own back; one in another was set by hand, and stays (the background's colour only
  // while its photo does, W6 re-review n9). An older record has none: by the colours alone.
  const words = parsed<Record<string, string> | null>(old?.component?.look?.words, {});
  const before = parsed<WordColours>(words?.was, {}), samePhoto = photoNow && !(images && "image" in images);
  return (r: Paragraph["runs"][number], slot: string, p: Paragraph, pi: number, at: number): Paragraph["runs"][number] => {
    if (!oldScrim || typeof r.color !== "string") return r;
    const { color, ...x } = r;
    const row = before[slot]?.[pi], total = p.runs.reduce((n, q) => n + q.text.length, 0);
    if (row && row.reduce((n, [len]) => n + len, 0) === total) {
      let end = 0;
      const own = row.find(([len]) => (end += len) > at)?.[1] ?? null;
      const shown = own === "muted" ? "text" : own ?? "text";
      if (color === (oldScrim === "text" ? words?.[shown] ?? shown : shown)) return own === null || (!photoNow && own === "text") ? x : { ...x, color: own };
      if (oldScrim === "text" && color === "bg" && samePhoto) return r;
    }
    if (oldScrim === "text" && turned[color]) return { ...x, color: turned[color] };
    return (oldScrim === "text" && color === "bg") || (!photoNow && color === "text") ? x : r;
  };
}
/** A chart's lit category, when the call names none: as drawn (the truth, however it was set); recorded when an earlier
 * call gave it, so it is still there when the data changes (r6 B7: a re-lay of the page carried it as drawn and dropped
 * it from the record, and the next data replace lit the last bar). New rows take it by its name, else by its place
 * when they are as many, and the result says which; else the layout's default, said. */
function carryLit(c: Component, slots: string[], old: GroupEl | undefined, text: Record<string, string | Paragraph[]>, kept: Record<string, string>, carried: Record<string, string | Paragraph[]>) {
  const lit: Record<string, string> = {}, litNotes: string[] = [];
  if (old) for (const { el } of walk(old.children)) {
    const slot = slotOf(el), fslot = slot.replace(/^chart/, "focus");
    if (el.type !== "chart" || !slots.includes(slot) || !slots.includes(fslot) || fslot in text) continue;
    const names = el.series.map((x) => x.name), h = el.highlight?.[0];
    const drawn = h !== undefined && (el.categories.includes(h) || names.includes(h)) ? h : "none", rec = kept[fslot];
    const hit = (f: string | undefined) => f === undefined ? undefined : NONE_TEXT.test(f) || f.trim() === "0" ? "none" : /^\d+$/.test(f.trim()) ? el.categories[Number(f) - 1] : f.trim();
    const asRecorded = hit(rec) === drawn, fallback = slot === "chart-2" ? "none" : names.length > 1 ? names.at(-1)! : el.categories.at(-1);
    delete kept[fslot];
    const rows = text[slot];
    if (rows === undefined) { carried[fslot] = drawn; if (rec !== undefined || drawn !== fallback) lit[fslot] = asRecorded ? rec! : drawn; continue; }
    if (rec === undefined && drawn === fallback) continue;
    // New rows: the header's series names and the rows' first cells.
    const cells = asText(rows).split("\n").map((r) => r.split("\t").map((x) => x.trim())).filter((r) => r.some(Boolean));
    const cats = cells.slice(1).map((r) => r[0] ?? ""), series = (cells[0] ?? []).slice(1), place = el.categories.indexOf(drawn);
    const now = asRecorded && /^\d+$/.test(rec!.trim()) && Number(rec) <= cats.length ? rec!
      : drawn === "none" || cats.includes(drawn) || (series.length > 1 && series.includes(drawn)) ? drawn
      : place >= 0 && cats.length === el.categories.length ? String(place + 1) : undefined;
    if (now === undefined) { litNotes.push(`insertComponent "${c.id}": ${fslot} "${drawn}" is not in the new rows, so the layout's default is lit; give "${fslot}" to light another`); continue; }
    carried[fslot] = lit[fslot] = now;
    if (/^\d+$/.test(now) && now !== drawn) litNotes.push(`insertComponent "${c.id}": ${fslot} stays on row ${now} ("${cats[Number(now) - 1]}"), as "${drawn}" was before`);
  }
  return { lit, litNotes };
}
/** `clamp`: "retry" runs an insert with the slide-title clamp and, when the clamp leaves the block no room, again without
 * it; "on" is that first run (it throws ClampMiss), "off" the second. */
export function insertComponent(d: Draft, op: InsertOp, created: string[], saved: Component[], nested = false, clamp: "retry" | "on" | "off" = "retry") {
  const deck = d.deck;
  if (op.slides) {
    const kind = getComponent(op.component)?.kind;
    if (kind !== "furniture" || op.replace !== undefined) fail(`insertComponent: slides is for page furniture (${BUILTIN_COMPONENTS.filter((c) => c.kind === "furniture").map((c) => c.id).join(", ")}), not ${kind === "furniture" ? "a replace" : `'${op.component}'`}`);
    // Resolved before the first insert; each slide once, and one that has the furniture already is left as it is.
    for (const si of [...new Set([op.slide, ...op.slides].map((s) => slideIndex(deck, s)))]) {
      if (deck.slides[si].elements.some((e) => layoutOfGroup(e) === op.component)) { d.notes.push(`insertComponent "${op.component}": slide ${si + 1} (index ${si}) has one already, left as it is (replace re-runs it)`); continue; }
      insertComponent(d, { ...op, slide: si, slides: undefined }, created, saved, nested, clamp);
    }
    return;
  }
  if (clamp === "retry" && !nested) {
    const si = slideIndex(deck, op.slide), s0 = deck.slides[si], owned = d.owned.has(s0), snap = owned ? structuredClone(s0) : s0;
    const counts = [d.notes.length, created.length, saved.length] as const;
    try {
      insertComponent(d, op, created, saved, false, "on");
    } catch (e) {
      if (!(e instanceof ClampMiss)) throw e;
      d.deck.slides[si] = snap;
      if (owned) d.owned.add(snap);
      d.notes.length = counts[0]; created.length = counts[1]; saved.length = counts[2];
      insertComponent(d, op, created, saved, false, "off");
      d.notes.push(e.message);
    }
    return;
  }
  const c = getComponent(op.component) ?? fail(`insertComponent: unknown component '${op.component}'; use one of ${componentIds().join(", ")}`);
  const slide = own(d, slideIndex(deck, op.slide));
  // replace: the group comes off the slide first (its names are free again), its words carry into the slots not given.
  let old: { at: number; el: GroupEl; body: { x: number; y: number; w: number }; top: number } | undefined;
  if (op.replace !== undefined) {
    const hit = locate(deck, op.replace, op.slide);
    if (hit.slideIndex !== deck.slides.indexOf(slide) || hit.path.length !== 1) fail(`insertComponent: replace '${op.replace}' must be a group at the top level of ${slideName(deck, deck.slides.indexOf(slide))}`);
    const g = slide.elements[hit.path[0]];
    if (g.type !== "group") return fail(`insertComponent: replace '${op.replace}' is a ${g.type}, not a component's group`);
    const body = bodyOf(g);
    // The block's own top: under its title (a body layout's own title stays on the title line, y 60/64).
    const block = g.children.filter((e) => !inBand(e) && !(slotOf(e) === "title" && (TITLED.has(c.id) || takesTitle(c, scaleOf(deck.recipe)))));
    old = { at: hit.path[0], el: g as GroupEl, body: { x: body.x, y: body.y, w: body.w }, top: block.length ? Math.min(...block.map((e) => e.y)) : body.y };
    slide.elements.splice(hit.path[0], 1);
  }
  // The replaced group's record, when it was inserted as this component.
  const sameRec = old?.el.component?.id === c.id ? old.el.component : undefined;
  // The deck's recipe picks the type scale, and with it the component's show or read design where it has one.
  const ts = scaleOf(deck.recipe), design = designOf(c, ts);
  // The box a row layout fills (r2): the h given, or on a report page whose body was left out the body area (from
  // under the head message to y 632, the content's end over the source line).
  const page = c.kind === undefined ? slide.elements.find((e): e is GroupEl => e.type === "group" && /^report-page(-\d+)?$/.test(e.name) && !walk([e]).some((n) => n.el.name === "body" || n.el.name === "table")) : undefined;
  if (op.h !== undefined && !FILLABLE.has(c.id)) fail(`insertComponent: h lays out the rows of ${[...FILLABLE].join(", ")}; '${c.id}' takes w`);
  // The box its earlier calls gave (r5 B11, C10: a replace with no h laid a table given the body area out at its own
  // height again), recorded with its options, into the same component only: what this call leaves out of x, y, w, h.
  // The record's box where the group is now (moved with it since; r7 review).
  const live = sameRec ? liveBox(sameRec, old!.el) : {}, was = live.box;
  const geo = { x: op.x ?? was?.x, y: op.y ?? was?.y, w: op.w ?? was?.w, h: op.h ?? (FILLABLE.has(c.id) ? was?.h : undefined) };
  // y and h are the block's box, under the layout's own title (r4 C6, A11: they moved the title off the title line and
  // ran the block past the slide): the title stays at y 60/64 and a box that starts above its end starts under it,
  // keeping its bottom. A replace that gives h without y keeps the block's top (r4 C7: it moved down 112px).
  const titledBlock = FILLABLE.has(c.id) && (TITLED.has(c.id) || takesTitle(c, ts));
  const newTitle = typeof op.text?.title === "string" && op.text.title.trim() && !NONE_TEXT.test(op.text.title) ? op.text.title : undefined;
  const ownHead = !titledBlock ? undefined : newTitle !== undefined ? ownTitle({ title: newTitle }, ts, deck.theme, op.fit)[0]
    : old && !(op.text && "title" in op.text) ? old.el.children.find((e): e is TextEl => e.type === "text" && slotOf(e) === "title") : undefined;
  const headEnd = ownHead ? Math.ceil(ownHead.y + ownHead.h - 4 + 32) : undefined;
  // A block with no title of its own placed over the slide's title (a text named "title") starts under that one: a
  // title that starts at or above the block's top and shares columns with it (r7 review: a title beside a table, or low on
  // the slide, pushed the table down to 392 or off the slide). The block spans x to x + w, the design's 1120 if none.
  const blockX = geo.x ?? 80, blockR = blockX + (geo.w ?? 1120);
  const slideHeadOver = (top: number) => ownHead || !FILLABLE.has(c.id) || clamp === "off" ? undefined
    : slide.elements.find((e): e is TextEl => e.type === "text" && e.name === "title" && e.y <= top && e.x < blockR - 1 && e.x + e.w > blockX + 1);
  const endOf = (t: TextEl) => Math.ceil(t.y + t.h - 4 + 32);
  // The slide-title clamp this call made: the y given, the title's end it moved to, and the end the block must keep to
  // there (its box's, or the body area's for a y alone). A block that runs past it is laid out at the y given (ClampMiss).
  let slideClamp: { y: number; to: number; limit: number; h?: number } | undefined;
  const noRoom = (y: number, end: number, h?: number) => `insertComponent "${c.id}": y ${Math.round(y)} is above the end of the slide's title (y ${end - 32}), and the block does not fit under it ${h !== undefined ? `in its box (to y ${Math.round(y + h)})` : `above the body area's end (y ${BODY_END})`}: it stays at y ${Math.round(y)}, over the title; shorten or move the title, or give the block another place`;
  // y without h under a title is the block's top (r6 review: y 120 ran a table over its own title, y 170 a spec list
  // over a two-line one): one above the title's end starts under it, as a box does.
  if (geo.y !== undefined && geo.h === undefined && !page && !nested) {
    const head = headEnd === undefined ? slideHeadOver(geo.y) : undefined, clampEnd = headEnd ?? (head && endOf(head));
    if (clampEnd !== undefined && geo.y < clampEnd) {
      if (head && clampEnd >= BODY_END) d.notes.push(noRoom(geo.y, clampEnd));
      else {
        d.notes.push(`insertComponent "${c.id}": y ${Math.round(geo.y)} is above the end of ${headEnd !== undefined ? "its" : "the slide's"} title (y ${clampEnd - 32}); y is the top of the block under the title, so it starts at y ${clampEnd}`);
        if (head) slideClamp = { y: geo.y, to: clampEnd, limit: BODY_END };
        geo.y = clampEnd;
      }
    }
  }
  const box = FILLABLE.has(c.id) && (geo.h !== undefined || page) ? (() => {
    // The box's top: the y given or recorded (the record holds the box as drawn, r6 review: a table given y 100 under
    // its title drew from 169, and a replace laid the recorded h from there into the foot band), else for a new h the
    // block's own top (r4 C7: a replace giving h without y moved it down 112px).
    const top = geo.y ?? (old && geo.h !== undefined ? old.top : undefined) ?? (page ? pageBodyTop(page) : undefined) ?? headEnd;
    const h = geo.h ?? BODY_END - (top ?? 0);
    const head = top !== undefined && headEnd === undefined ? slideHeadOver(top) : undefined, clampEnd = headEnd ?? (head && endOf(head));
    if (top === undefined || clampEnd === undefined || top >= clampEnd) return { top, h };
    // Under the slide's title, a box with no room left under it keeps its place (said).
    if (head && clampEnd >= Math.min(top + h, BODY_END)) { d.notes.push(noRoom(top, clampEnd, h)); return { top, h }; }
    d.notes.push(`insertComponent "${c.id}": y ${Math.round(top)} is above the end of ${headEnd !== undefined ? "its" : "the slide's"} title (y ${clampEnd - 32}); y and h are the box of the block under the title, so it starts at y ${clampEnd} and keeps the box's bottom (y ${Math.round(top + h)})`);
    if (head) slideClamp = { y: top, to: clampEnd, limit: top + h, h };
    return { top: clampEnd, h: Math.max(0, top + h - clampEnd) };
  })()
    // A titled block given no box lies in the body area under its title (r5 C1, C8, A6, B14): from the rhythm under the
    // title to the area's end, growing into it, hung from its top (no note when it stops short: nothing was asked).
    : titledBlock && headEnd !== undefined && !nested ? (() => { const top = geo.y ?? rhythmTop(headEnd); return BODY_END - top > 0 ? { top, h: BODY_END - top, implicit: true } : undefined; })()
    : undefined;
  // Notes on the box as given or recorded, said unless a report page shares its body area again and lays the block out
  // anew (r7 review: "the block is 185px of the 388px box" after the share laid it at 244–429).
  const boxNotes: string[] = [];
  // A box past the body area's end runs into the foot band (the source line, the page number): said, as asked.
  if (box && !("implicit" in box) && !nested && box.top !== undefined && box.top + box.h > BODY_END + 1)
    boxNotes.push(`insertComponent "${c.id}": the box ends at y ${Math.round(box.top + box.h)}, past the body area's end (y ${BODY_END}): the block may run into the foot band (source, page number); y ${Math.round(box.top)}, h ${Math.max(0, BODY_END - Math.round(box.top))} keeps it over it`);
  // ponytail: the room is the box over the design's 1120px width when w scales it too; a narrower design would need its own width.
  const room = box ? box.h / (geo.w ? geo.w / 1120 : 1) : undefined;
  const slots = slotsOf(c, ts);
  const readAs = sameRec ? inferSlots(old!.el, c, [...slots, ...imageSlotsOf(c, ts)], namesOn(slide)) : undefined;
  const swapped: Record<string, string> = {}, look: Record<string, string> = {}, drawnCharts = new Map<string, Record<string, unknown>>();
  const { text, aliasNotes } = readText(c, slots, op.text);
  const variantOf = (v: unknown) => asLine(v).trim().toLowerCase();
  const variants = VARIANTS[c.id], hasVariant = (v: string) => !v || v === "none" || !!variants?.includes(v);
  if (variants && text.variant !== undefined && !hasVariant(variantOf(text.variant))) fail(`insertComponent: component '${c.id}' has no variant '${variantOf(text.variant)}'; variants: ${variants?.join(", ") ?? "none"}`);
  const hasSize = (v: unknown) => { const t = variantOf(v); return t === "none" || (t !== "" && Number.isFinite(Number(t)) && Number(t) >= 12); };
  if (BUILTIN_IDS.has(c.id) && text.size !== undefined && !hasSize(text.size)) fail(`insertComponent: component '${c.id}': "size" is a number of px, 12 or more ("96"; "none": the layout's own), not '${variantOf(text.size)}'`);
  // "none" leaves a drawn slot off (r3 A9: removing a placed slot took a delete per child and a re-fit); a value slot
  // (focus, accent…) reads "none" itself, and a field slot (page-number) keeps its own handling below.
  const VALUE =/^(focus(-\d)?|current|accent|recommend|recommended|size|gradient|variant|now-at|anchor|chart(-\d)?|bar-\d+|spec-\d+-at|table-(emphasis|columns|align))$/;
  // The value slots that are options a group records (a chart's data and a photo's anchor live in what is drawn).
  const OPTION = /^(focus(-\d)?|current|accent|recommend|recommended|size|gradient|variant|now-at|bar-\d+|spec-\d+-at|table-(emphasis|columns|align))$/;
  // Options the call leaves out (r4 A9, C7): a replace into the same component keeps the ones its earlier calls gave,
  // as recorded on the group (never a size it only drew: a long number set small, r5 review); into another component
  // none (a grid's numbers size or a process's lit step mean something else there). A chart's lit category is its
  // data's (carried below, as drawn). A slot an earlier call left off ("none") is recorded too and stays off (r5 B8:
  // exhibit's label, a slot the layout always draws, came back as its sample "그림 1").
  const kept: Record<string, string> = sameRec ? Object.fromEntries(Object.entries(sameRec.options).filter(([k]) => slots.includes(k) && !(k in text))) : {};
  // The row lit stays the row lit, where its name was edited or a row put over it by hand.
  const litTab = kept.focus !== undefined && !("table" in text) && old ? walk(old.el.children).map((n) => n.el).find((e): e is TableEl => e.type === "table" && slotOf(e) === "table") : undefined;
  const litAt = litTab && litRowNow(litTab, kept.focus, old!.el.component!.look);
  if (litAt !== undefined && litAt !== litRowOf(litTab!, kept.focus)) {
    const name = flatLine(litTab!.cells[litAt][0].paragraphs).trim();
    kept.focus = litRowOf(litTab!, name) === litAt ? name : String(litAt + 1 - (litTab!.header ? 1 : 0));
  }
  // A unit line the app drew from the series' header (chart-focus; its record says which) and the user took off stays off.
  const autoUnit = sameRec && slots.includes("unit") && !("unit" in text) && !("unit" in kept) ? sameRec.look?.unit : undefined;
  if (autoUnit !== undefined && !walk(old!.el.children).some((n) => slotOf(n.el) === "unit" && (n.el.paragraphs ?? []).some((p) => p.runs.some((r) => r.text.trim())))) kept.unit = "none";
  const offSlot = (slot: string, v: unknown) => typeof v === "string" && NONE_TEXT.test(v) && !VALUE.test(slot);
  const left = new Set(Object.entries({ ...kept, ...text }).filter(([slot, v]) => offSlot(slot, v) && slot !== "page-number").map(([slot]) => slot));
  // An option that re-lights or re-paints the layout (focus, current, a gradient, a now marker…) sets the colours
  // itself: carried words drop theirs (r5 A10: "gradient":"none" kept the name's gradient through its carried runs).
  const relit = Object.keys(text).some((k) => /^(focus|current|recommend|recommended|accent|gradient|now|now-at)$/.test(k));
  const unswap = unswapper(old?.el, op.images);
  // Words of the replaced group in slots this call leaves out, in their colours and weights (sizes are set again).
  const carried: Record<string, string | Paragraph[]> = {};
  // Cells drawn from a data slot (plain-bars' bars) come from the rows given: the old cells are not carried.
  // A replace that leaves the data out keeps it: its rows read back from the drawn cells (and plain-bars' lit bars).
  if (old && c.data && !(c.data in text)) Object.assign(carried, drawnData(old.el, c.data, "highlight" in text));
  // New nodes keep the diagram's edges, by name, unless the call gives them too.
  else if (old && c.id === "plain-diagram" && !("edges" in text)) carried.edges = drawnData(old.el, "nodes").edges ?? "";
  const { lit, litNotes } = carryLit(c, slots, old?.el, text, kept, carried);
  if (old) for (const { el } of walk(old.el.children)) {
    const slot = slotOf(el);
    if (!slots.includes(slot) || slot in text || (c.data && c.keep?.test(slot))) continue;
    // A table or a chart carries its data as the tab-separated rows the slot takes (r4: a replace of a table or a
    // chart layout failed for its data); a chart its lit category as the focus, when the call names none.
    if (el.type === "table") carried[slot] = el.cells.map((row) => row.map((c) => flatLine(c.paragraphs)).join("\t")).join("\n");
    else if (el.type === "chart") {
      const v = (n: number) => `${el.format?.decimals !== undefined ? n.toFixed(el.format.decimals) : n}${el.format?.suffix ?? ""}`;
      carried[slot] = [["", ...el.series.map((x) => x.name)], ...el.categories.map((c, i) => [c, ...el.series.map((x) => v(x.values[i] ?? 0))])].map((r) => r.join("\t")).join("\n");
    } else if ((el.type === "text" || el.type === "shape") && !el.paragraphs?.some((p) => p.runs.some((r) => r.field))) {
      const ps = (el.paragraphs ?? []).map((p, pi) => ({ ...(p.align && { align: p.align }), runs: p.runs.map((r, ri) => unswap(r, slot, p, pi, p.runs.slice(0, ri).reduce((n, q) => n + q.text.length, 0))).map(({ size: _s, font: _f, tracking: _t, ...r }) => (relit ? (({ color: _c, ...x }) => x)(r) : r)) })) as Paragraph[];
      if (ps.some((p) => p.runs.some((r) => r.text.trim()))) carried[slot] = ps;
    }
  }
  // The app's own unit line goes with its header: new rows with another unit draw theirs, rows with none draw none.
  const flat = (v: string | Paragraph[] | undefined) => v && asText(v);
  if (autoUnit !== undefined && flat(carried.unit) === autoUnit && headerUnit(flat(text.chart ?? carried.chart)) !== autoUnit) delete carried.unit;
  // A before-after side whose head changes between a figure and a sentence leaves its old note off (r7 review: two
  // sentences drew the old figures' notes under them): under a figure the note says what it counts, under a sentence it
  // is a line on it, so a note written for the other form is not carried. A note given in the call is drawn.
  const formNotes: string[] = [];
  if (old && c.id === "before-after") for (const side of ["before", "after"]) {
    const note = `${side}-note`, now = text[side], headEl = walk(old.el.children).map((n) => n.el).find((e) => slotOf(e) === side);
    const head = (v: string | Paragraph[]) => asText(v).split("\n")[0].trim();
    const prev = headEl?.paragraphs ? head(headEl.paragraphs) : "";
    if (now === undefined || note in text || !(note in carried) || !prev || isFigure(prev) === isFigure(head(now))) continue;
    const words = head(carried[note]);
    delete carried[note];
    formNotes.push(`insertComponent "before-after": "${note}" ("${words}") was written under ${isFigure(prev) ? `the figure "${prev}"` : `the sentence "${prev}"`} and is left off now "${side}" is ${isFigure(head(now)) ? "a figure" : "a sentence"}; give "${note}" (or a second line in "${side}") to set one`);
  }
  // The replaced group's photos (r3 A13: a replace without images dropped the photo and its scrim): each image slot the
  // call leaves out keeps its picture and crop; "none" removes it.
  const imagesIn: Record<string, string> = { ...(op.images ?? {}) }, crops: Record<string, ImageEl["crop"]> = {};
  if (old) for (const { el } of walk(old.el.children)) if (el.type === "image" && el.assetId && imageSlotsOf(c, ts).includes(slotOf(el)) && imagesIn[slotOf(el)] === undefined && getAsset(el.assetId)) {
    imagesIn[slotOf(el)] = el.assetId;
    if (el.crop) crops[slotOf(el)] = el.crop;
  }
  for (const [slot, v] of Object.entries(imagesIn)) if (NONE_TEXT.test(v)) delete imagesIn[slot];
  // "anchor" keeps one side of the main photo when the cover fit crops it (r3 A5).
  const anchor = typeof text.anchor === "string" ? text.anchor : undefined;
  const anchored = (el: ImageEl, assetId: string) => { const a = getAsset(assetId); return anchor && a ? anchorCrop(el, a, anchor) : undefined; };
  for (const k of Object.keys(kept)) if (k in carried) delete kept[k];
  const asked = Object.fromEntries(Object.entries(text).filter(([k, v]) => typeof v === "string" && (OPTION.test(k) || offSlot(k, v)))) as Record<string, string>;
  const same = (v: unknown) => asLine(v).replace(/\s+/g, " ").trim();
  // With no size given or kept, the main display slot is held at the size the role already has in the deck (r4 C5);
  // a block placed at a width of its own (w) is its own size.
  const hasWords = Object.entries({ ...carried, ...text }).some(([k, v]) => !VALUE.test(k) && (typeof v !== "string" || (v.trim() && !NONE_TEXT.test(v))));
  // A re-run that carries none of the group's words would draw the layout's samples over them (W5 review: the parts of a
  // renamed copy, some deleted, read as no slot).
  const lost = sameRec && walk(old!.el.children).some(({ el }) => !left.has(slotOf(el)) && (el.paragraphs ?? []).some((p) => p.runs.some((r) => r.text.trim() && !r.field)));
  if (lost && !hasWords) fail(`insertComponent: component '${c.id}' needs ${c.required?.length ? `${c.required.map((s) => `'${s}'`).join(", ")} filled` : "words"}: none of the parts left in "${old!.el.name}" is one of its slots (${walk(old!.el.children).map((n) => n.el).filter((e) => e.paragraphs).map((e) => `"${slotOf(e)}"`).slice(0, 8).join(", ")}); give its words in text`);
  const held = slots.includes("size") && !("size" in asked) && !("size" in kept) && geo.w === undefined && hasWords ? deckSizeOf(deck, slide, c.id, Object.entries({ ...carried, ...text }).filter(([k, v]) => /^metric-[0-9]+$/.test(k) && !left.has(k) && (typeof v !== "string" || (v.trim() && !NONE_TEXT.test(v)))).length, longClaim(c.id, same(text.claim ?? carried.claim)), isLead(c.id, variantOf(text.variant ?? kept.variant))) : undefined;
  // A cover whose label says what its meta row says draws it once (r6 B4: the organisation in both corners).
  // The label's words stay in the record while they are left off, so they are drawn again once the two differ (W5 review: a
  // new meta row lost the organisation for good).
  const isCover = (id: string | undefined) => /^cover(-image)?$/.test(id ?? ""), hidden = isCover(c.id) && isCover(old?.el.component?.id) ? old!.el.component!.options.label : undefined;
  if (hidden && !NONE_TEXT.test(hidden)) { delete kept.label; if (!("label" in text) && !("label" in carried)) carried.label = hidden; }
  const twice = isCover(c.id) && slots.includes("meta-left") && !left.has("label") && !left.has("meta-left") && !!same(text.label ?? carried.label) && same(text.label ?? carried.label) === same(text["meta-left"] ?? carried["meta-left"]);
  if (twice) { aliasNotes.push(`insertComponent "${c.id}": "label" and "meta-left" are the same words ("${same(text.label ?? carried.label)}"), drawn once, in the meta row: the label names the event, the series or the kind of document, meta-left who presents it; "meta-left":"none" with a label draws it at the top instead`); left.add("label"); }
  const textIn = Object.fromEntries(Object.entries({ ...kept, ...(held && { size: String(held.size) }), ...carried, ...text }).filter(([slot]) => !left.has(slot)));
  const fills = Object.entries(textIn) as [string, string | Paragraph[]][];
  // A built-in that adapts draws itself for what is filled in: items left out go, short text sets larger.
  const given = Object.fromEntries(fills.map(([slot, v]) => [slot, asText(v)]));
  if (left.has("unit")) given.unit = ""; // no line, and no room kept for one
  // plain-list's logo-N and plain-image's image reach the build as their picture's width / height, which sizes the box;
  // an insert without words stays the preview.
  const logos = !Object.values(given).some((v) => v.trim()) ? {} : Object.fromEntries(Object.entries(imagesIn).flatMap(([k, id]) => { const a = (/^logo-\d+$/.test(k) || (c.id === "plain-image" && k === "image")) && getAsset(id); return a ? [[k, String(a.width / a.height)]] : []; }));
  let children = structuredClone(design.build ? design.build({ ...given, ...logos }, deck.theme, op.fit, ts, deck.recipe, room) : design.elements);
  // A body layout given a title draws the recipe's content title over itself (r3 C3), its block laid out under it.
  const titled = takesTitle(c, ts) && !!given.title?.trim();
  if (titled) children = [...ownTitle(given, ts, deck.theme, op.fit), ...children];
  const fillIn = (slot: string, f: (el: Element) => Element | null) => {
    const fill = (el: Element): Element => (el.name === slot && f(el)) || (el.type === "group" ? { ...el, children: el.children.map(fill) } : el);
    children = children.map(fill);
  };
  // A live field slot (page-number) is always the field, whatever text it is given (r3: "#" drew a literal "#");
  // "none" leaves it off.
  const fieldSlots = new Set(walk(children).flatMap(({ el }) => (el.type === "text" && el.paragraphs.some((p) => p.runs.some((r) => r.field)) ? [el.name] : [])));
  // Every slot left off ("none", this call's or recorded) is not drawn, whatever the layout draws by itself (a field, a
  // numeral, a figure label: finishInsert keeps those unfilled), so the result's "left off" is true.
  const off = new Set([...left, ...fills.filter(([slot, v]) => fieldSlots.has(slot) && typeof v === "string" && NONE_TEXT.test(v)).map(([slot]) => slot)]);
  for (const [slot, value] of fills) {
    if (!slots.includes(slot)) fail(`insertComponent: component '${c.id}' has no text slot '${slot}'; slots: ${slots.join(", ")}`);
    if (fieldSlots.has(slot)) continue;
    // A number slot (metric-N, number) sets a unit after its digits at half size: "38%", "1.2억".
    const unit = (/^(metric-\d+|price-\d+|number|figure)$/.test(slot) || (c.id === "bar-compare" && /^value-\d+$/.test(slot)) || (c.id === "before-after" && /^(before|after)$/.test(slot) && isFigure(given[slot] ?? ""))) && design.roles?.[slot] !== "label" && !c.id.startsWith("plain-"); // a small kicker keeps its unit whole; the house style writes it at the number's size
    fillIn(slot, (el) => (el.type === "text" || el.type === "shape" ? { ...el, paragraphs: withText(el.paragraphs ?? [], unit && typeof value !== "string" ? unitRuns(value, el.paragraphs?.[0]?.runs[0]?.size) : value, { unit }).map((p) => (c.leading?.test(slot) && el.paragraphs?.[0]?.lineHeight !== undefined ? { ...p, lineHeight: el.paragraphs[0].lineHeight } : p)) }
      // A table slot takes tab-separated rows, staying above the foot band (y 624).
      // A built-in's ruled table with few rows opens them up to reach 70% of the height (y 504); in a box its height,
      // on a report page the body area's end (y 632, r2).
      : el.type === "table" && typeof value === "string" ? (room ? growTable(tightTable(fillTable(el, value, room, el.rules ? room : 0), room, ts), room, ts, deck.theme)
        : c.id === "report-page" ? tightTable(fillTable(el, value, BODY_END - el.y, el.rules ? BODY_END - el.y : 0), BODY_END - el.y, ts) : tightTable(fillTable(el, value, 624 - el.y, el.rules ? reachOf(deck.recipe) - el.y : 0), 624 - el.y, ts)) : null));
    // A slot with a type role takes the role's type for its text (given run sizes stay as given).
    const role = design.roles?.[slot], sized = typeof value !== "string" && value.some((p) => p.runs.some((r) => r.size !== undefined));
    if (role && given[slot]?.trim() && !sized) fillIn(slot, (el) => setRole(el, role, ts, !design.build));
    // Long text steps down the slot's size ladder until it fits its box; a squeezed slot at least its squeeze further.
    const squeeze = Math.max(0, op.fit?.[family(slot)] ?? 0);
    // A role's ladder steps a fixed design's slot; a build already chose the size (the measuring pass squeezes it).
    // A design's own sizes under the role's smallest are where a long text steps on (a half-width cover's title).
    const roleSteps = role && !sized && !design.build ? roleLadder(role, ts, /[가-힯]/.test(given[slot] ?? "")) : undefined;
    const ladder = roleSteps ? [...roleSteps, ...(design.fit?.[slot] ?? []).filter((x) => x < roleSteps.at(-1)!)] : design.fit?.[slot];
    // A build's slot keeps its box to the lines its fitted type takes (fitSlot follow), unless it is set as bullets
    // after (their hanging indent narrows its lines).
    if ((ladder || squeeze) && given[slot]?.trim())
      fillIn(slot, (el) => fitSlot(el, ladder ?? [], deck.theme, squeeze, !!deck.recipe, readingFloor(deck.recipe, role ? readingOfRole(role) : "read"), !!design.build && !bulleted(c.id, slot)));
  }
  // A built-in with text is finished as a whole: unfilled slots go, a photo goes behind, rows even out, the block centres.
  if (BUILTIN_IDS.has(c.id)) {
    const photo = imagesIn.image && anchor ? anchored({ ...walk(children).map((n) => n.el).find((e): e is ImageEl => e.type === "image" && e.name === "image") ?? { id: "", name: "image", type: "image", x: 0, y: 0, w: 1280, h: 720, fit: "cover" } }, imagesIn.image) : undefined;
    const done = finishInsert(titled ? { ...c, heads: [...(c.heads ?? []), "title"] } : c, children, given, imagesIn, ts, deck.theme, deck.recipe, slide.elements, box, d.notes, { ...crops, ...(photo && { image: photo }) }, swapped);
    if (Object.keys(swapped).length) look.words = JSON.stringify(swapped);
    // A slot the layout needs whose part was deleted by hand: the words left are other items', so nothing is moved along.
    const gone = sameRec ? (c.required ?? []).filter((r) => !given[r]?.trim() && !left.has(r)) : [];
    children = typeof done === "string" ? fail(`${done}${gone.length ? ` ("${old!.el.name}" has no ${gone.map((r) => `"${r}"`).join(", ")} left, deleted by hand or renamed past reading; give its words in text to set it again beside the ones there)` : ""}`) : done;
    // The house style breaks its own lines so that no last line is one short word alone (lint ko-orphan).
    if (c.id.startsWith("plain-")) children = children.map((e) => unorphan(e, deck.theme));
    // A carried table keeps its cells' fills and run styles (a row set apart with updateCell, bold words).
    const was = old && "table" in carried ? walk(old.el.children).map((n) => n.el).find((e): e is TableEl => e.type === "table" && slotOf(e) === "table") : undefined;
    // The row an earlier focus lit is set as it was before (the record's), what was set on it by hand since kept; the one
    // lit now is lit last.
    const unlit = was && sameRec ? litRowNow(was, sameRec.options.focus, sameRec.look) : undefined;
    const plain = unlit === undefined ? undefined : unlitRow(was!.cells[unlit], parsed(sameRec!.look?.lit, null));
    if (was) fillIn("table", (el) => el.type === "table" && el.rows.length === was.rows.length && el.columns.length === was.columns.length ? { ...el, cells: el.cells.map((row, r) => row.map((cell, k) => {
      const from = r === unlit ? plain![k] : was.cells[r][k], size = cell.paragraphs[0]?.runs[0]?.size;
      return { ...cell, ...(from.fill && { fill: from.fill }), paragraphs: from.paragraphs.map((p) => ({ ...p, runs: p.runs.map(({ size: _s, ...run }) => ({ ...run, ...(size !== undefined && { size }) })) })) };
    })) } : null);
    if (slots.includes("table") && given.focus) fillIn("table", (el) => {
      const at = el.type === "table" ? litRowOf(el, given.focus) : undefined;
      if (el.type !== "table" || at === undefined) return null;
      look.lit = JSON.stringify(rowStyle(el.cells[at]));
      look.row = JSON.stringify([at, rowWords(el.cells[at])]);
      return litTable(el, given.focus);
    });
    // A chart keeps what was set on it by hand (and the record what the app drew, to tell the two apart next time).
    const rowsGiven = Object.keys(text).some((k) => /^chart(-\d)?$/.test(k)), focusGiven = Object.keys(text).some((k) => /^focus(-\d)?$/.test(k));
    for (const { el: chart } of walk(children)) {
      if (chart.type !== "chart") continue;
      drawnCharts.set(chart.name, chartKept(chart));
      const wasChart = sameRec ? walk(old!.el.children).map((n) => n.el).find((e): e is ChartEl => e.type === "chart" && slotOf(e) === chart.name) : undefined;
      if (!wasChart) continue;
      const k = keepChart(chart, wasChart, sameRec!.look?.[chart.name], nested, rowsGiven, focusGiven, deck.recipe);
      fillIn(chart.name, (el) => (el === chart ? k.el : null));
      if (k.reset.length) litNotes.push(`insertComponent "${c.id}": the ${k.reset.join(", ")} set on "${chart.name}" by hand ${k.reset.length > 1 ? "are" : "is"} laid out again, not kept ("update" sets ${k.reset.length > 1 ? "them" : "it"} anew)`);
      if (k.kept.length && !nested) litNotes.push(`insertComponent "${c.id}": "${chart.name}" keeps the ${k.kept.join(", ")} set on it by hand ("update" changes ${k.kept.length > 1 ? "them" : "it"})`);
    }
    // A layout that places its block itself (not centred under its heads) moves it down clear of its own title.
    if (titled && !c.centre && !box) {
      const head = children.find((e): e is TextEl => e.type === "text" && e.name === "title")!, end = Math.ceil(inkOf(head, deck.theme).y + inkOf(head, deck.theme).h) + 32;
      const parts = children.filter((e) => e !== head && !inBand(e)), top = Math.min(...parts.map((e) => e.y));
      // Down by as much as the room above the foot band allows.
      const bottom = Math.max(...parts.map((e) => e.y + e.h)), dy = Math.min(Math.ceil((end - top) / 8) * 8, Math.max(0, Math.floor((648 - bottom) / 8) * 8));
      if (parts.length && top < end && dy > 0) children = children.map((e) => (parts.includes(e) ? { ...e, y: e.y + dy } : e));
    }
    if (c.kind === "furniture") children = clearOfImages(children, slide.elements);
  }
  // plain-diagram's nodes and edges as drawn: what a replace or an edit of one node lays out again (drawnData).
  if (c.id === "plain-diagram" && given.nodes?.trim()) look.diagram = JSON.stringify({ nodes: given.nodes, edges: given.edges ?? "" });
  const unitLine = flat(children.find((e) => e.name === "unit")?.paragraphs);
  if (c.id === "chart-focus" && unitLine && unitLine === headerUnit(given.chart)) {
    look.unit = unitLine;
    if (!nested && !("unit" in text) && unitLine !== autoUnit) litNotes.push(`insertComponent "${c.id}": the unit line ("${unitLine}") is the series header's; "unit" sets other words, "unit":"none" leaves it off`);
  }
  const dropOff = (els: Element[]): Element[] => els.flatMap((e): Element[] => (off.has(e.name) ? [] : e.type === "group" ? [{ ...e, children: dropOff(e.children) }] : [e]));
  if (off.size) children = dropOff(children);
  const imageSlots = imageSlotsOf(c, ts);
  for (const slot of Object.keys(op.images ?? {})) if (!imageSlots.includes(slot)) fail(`insertComponent: component '${c.id}' has no image slot '${slot}'; image slots: ${imageSlots.join(", ") || "none"}`);
  for (const [slot, assetId] of Object.entries(imagesIn)) {
    if (!getAsset(assetId)) fail(`no image asset '${assetId}'`);
    fillIn(slot, (el) => {
      if (el.type !== "image") return null;
      // A crop kept or anchored; the photo behind the words already has its own (finishInsert).
      const crop = el.crop && slot === "image" && c.imageSlots?.includes("image") ? el.crop : crops[slot] ?? (slot === "image" ? anchored(el, assetId) : undefined) ?? el.crop;
      const out: ImageEl = { ...el, assetId, ...(crop && { crop }) };
      const note = !anchor && !out.crop && cropNote(out, getAsset(assetId)!, `insertComponent "${c.id}" image "${slot}"`);
      if (note && (slot === "image" || c.id === "image-full")) d.notes.push(note);
      return out;
    });
  }
  // Tokens this deck lacks take the colour they had where the component was saved.
  const lacking = (t: string) => !Object.hasOwn(deck.theme.colors, t) && c.colors && Object.hasOwn(c.colors, t) ? c.colors[t] : t;
  children = children.map((el) => mapColors(el, lacking));
  const names = namesOn(slide);
  // A built-in's group is named by its id, one of yours by the name you gave it.
  const name = op.name ?? uniqueName({ elements: [...names].map((name) => ({ name })) }, c.id.startsWith("my-") ? c.name : c.id);
  const fresh = normalize([build(deck, { type: "group", name, children }, names, true, true)])[0] as GroupEl;
  const built = sameRec ? keepIds(fresh, old!.el) : fresh;
  // x, y and w place the body; furniture in the head and foot bands (a source, the slide number) stays in its band (r3).
  const bands = new Map(built.children.filter(inBand).map((e) => [e.id, e]));
  const bodyBox = bands.size && bands.size < built.children.length ? normalize([{ ...built, children: built.children.filter((e) => !bands.has(e.id)) }])[0] : built;
  // A layout that fills the slide (a full-bleed photo or panel) stays where it is: x, y and w do not apply to it.
  const bleed = built.children.some(fullBleed);
  if (bleed && (op.x ?? bodyBox.x) !== bodyBox.x || bleed && (op.y ?? bodyBox.y) !== bodyBox.y || bleed && op.w !== undefined && op.w !== bodyBox.w)
    d.notes.push(`insertComponent "${c.id}": it fills the slide (a full-bleed ${built.children.find(fullBleed)!.type === "image" ? "photo" : "panel"}), so x, y and w do not apply; it stays at its place`);
  // Replacing, a component with a fixed place keeps the old body's (where it was put or moved); one that places itself
  // from its content (centred, a whole-slide layout) lays itself out again, unless x, y are given.
  // A y given in this call is the one the clamps above left (under a title).
  const keep = old && !c.kind && !c.centre ? { x: op.x ?? old.body.x, y: op.y !== undefined ? geo.y! : old.body.y, w: geo.w } : undefined;
  // A layout that places itself, moved with its group since (a copy put beside the original): what its record's box does
  // not say is moved as the group was (r8 review: a centred grid copied sideways went back to x 80).
  const shift = live.moved && !nested && !keep ? live.moved : { dx: 0, dy: 0 };
  const at: { x?: number; y?: number; w?: number } = bleed ? {} : keep ?? { ...geo,
    ...(geo.x === undefined && shift.dx && { x: bodyBox.x + shift.dx }), ...(geo.y === undefined && !box && shift.dy && { y: bodyBox.y + shift.dy }) };
  const w = at.w ?? bodyBox.w, k = bodyBox.w ? w / bodyBox.w : 1;
  // A component at another width is the same design at another size, type included (resizing a group keeps it).
  // A block laid out in a box is in place already (its top at y).
  const to = { x: at.x ?? bodyBox.x, y: box ? bodyBox.y : at.y ?? bodyBox.y, w: bodyBox.w * k, h: bodyBox.h * k };
  let placed = scaleType(scale(built, bodyBox, to), k) as GroupEl;
  // A titled block in a box at another width (w with y and h) keeps its box (r6 review: scaled about the group's top,
  // title included, a table given y 244 rose to 154): it moves back down to the box's top, its title staying on top.
  if (box?.top !== undefined && titledBlock && Math.abs(k - 1) > 0.01) {
    const dy = (box.top - bodyBox.y) * (1 - k);
    placed = normalize([{ ...placed, children: placed.children.map((e) => (slotOf(e) === "title" || bands.has(e.id) ? e : translate(e, 0, dy))) }])[0] as GroupEl;
  }
  const el = bands.size < built.children.length ? normalize([{ ...placed, children: placed.children.map((e) => bands.get(e.id) ?? e) }])[0] : placed;
  // A block moved under the slide's title that runs past its box there, or past the body area's end, or off the slide,
  // is laid out at the y given instead (r7 review): the clamp never pushes a block off or squashes it past fitting.
  if (slideClamp && clamp === "on" && el.type === "group") {
    const parts = walk(el.children).map((n) => n.el).filter((e) => e.type !== "group" && !inBand(e) && !fullBleed(e));
    const bottom = parts.length ? Math.max(...parts.map((e) => e.y + e.h)) : 0;
    if (bottom > slideClamp.limit + 1 || bottom > 720) throw new ClampMiss(noRoom(slideClamp.y, slideClamp.to, slideClamp.h));
  }
  // A box the block cannot fill (its type already as large as the deck's scale and the widest item allow) is said, with
  // what fills it: the block stays centred in it (r3 C7: y 200, h 420 read as ignored).
  if (box && !("implicit" in box) && el.type === "group") {
    const parts = walk(el.children).map((n) => n.el).filter((e) => e.type !== "group" && !inBand(e) && !fullBleed(e) && !(titledBlock && slotOf(e) === "title"));
    const top = Math.min(...parts.map((e) => e.y)), bottom = Math.max(...parts.map((e) => e.y + e.h)), y0 = box.top ?? top, h = box.h;
    const lowered = top > y0 + 8, items = new Set(parts.map((e) => /^(?:metric|step|year|left|key)-(\d+)$/.exec(slotOf(e))?.[1]).filter(Boolean)).size;
    if (parts.length && bottom - top < FILL_SHARE * h)
      boxNotes.push(`insertComponent "${c.id}": the block is ${Math.round(bottom - top)}px of the ${Math.round(h)}px box (y ${Math.round(y0)}–${Math.round(y0 + h)}), ${lowered ? `set low in it to end at y ${Math.round(bottom)} (the page's balance line, lint vertical-balance)` : "hung from its top"}: its type is already as large as the deck's scale and its widest item allow. A smaller h sets it tighter; ${spare(slide, el, deck.recipe) >= 2 * items ? `${spare(slide, el, deck.recipe)} of the recipe's words for a slide are left: a second line for each item (a label's context, a step's description) fills it` : `the slide's words are at the recipe's budget, so fill the room with fewer or shorter items (they set larger) or another layout, not more words`}`);
    // An h given in this call that the block stops short of by a tenth or more is said too (r6 B8: a comparison given the
    // body area stopped 72px short of it and said nothing).
    else if (parts.length && op.h !== undefined && bottom - y0 < 0.9 * h)
      boxNotes.push(`insertComponent "${c.id}": the block ends at y ${Math.round(bottom)}, ${Math.round(y0 + h - bottom)}px short of the h given (y ${Math.round(y0 + h)}): its rows are as open and its type as large as its longest line lets them be; shorten that line for larger type, or give a smaller h`);
    if (parts.length && bottom > y0 + h + 1)
      boxNotes.push(`insertComponent "${c.id}": the block needs ${Math.round(bottom - top)}px and runs past the ${Math.round(h)}px box to y ${Math.round(bottom)}; give it a larger h or shorten its text`);
  }
  const index = op.index ?? old?.at ?? slide.elements.length;
  checkIndex(index, slide.elements.length);
  // A kept option the new content cannot take (r5 review: "options kept: table-emphasis 4" over a two-column table) is
  // not drawn: it leaves the note and the record, and the note says so.
  const drawn = walk((el as GroupEl).children).map((n) => n.el), tab = drawn.find((e): e is TableEl => e.type === "table" && slotOf(e) === "table");
  const list = (v: string) => v.split(/[,\s]+/).filter(Boolean).length;
  // The item an index option lights is its layout's main slot of that number (a grid's metric-3, a process's step-3):
  // with that slot left off, the option names nothing (r5 review: "metric-3":"none" kept "focus 3").
  const lights = c.required?.find((r) => /-1$/.test(r))?.replace(/-1$/, "");
  // A chart's focus is what its highlight came out as (a category, a series, a row's number: chartData).
  const chartOf = (k: string) => /^focus(-\d)?$/.test(k) ? drawn.find((e): e is ChartEl => e.type === "chart" && slotOf(e) === k.replace("focus", "chart")) : undefined;
  const applies = (k: string, v: string) => chartOf(k) ? !v.trim() || /^(0|none)$/i.test(v.trim()) || !!chartOf(k)!.highlight?.length : k === "variant" ? !variants || hasVariant(variantOf(v)) : k === "size" ? !BUILTIN_IDS.has(c.id) || hasSize(v) : /^table-/.test(k) ? !!tab && (k === "table-emphasis" ? tab.emphasisColumn?.index === Number(v) - 1 : list(v) === tab.columns.length) : k === "focus" && tab ? !v.trim() || /^(0|none)$/i.test(v.trim()) || litRowOf(tab, v) !== undefined
    : /^(focus|current|recommend|recommended)$/.test(k) && /^[1-9]\d*$/.test(v.trim()) && c.id !== "comparison" ? drawn.some((e) => slotOf(e) === `${lights}-${v.trim()}` || (!lights && new RegExp(`^[a-z]+(-[a-z]+)?-${v.trim()}$`).test(slotOf(e)))) : true;
  // One this call gives that names nothing is said (W6 review m4: "focus":"9" on a table of three rows lit none, silently).
  // What is lit instead is the layout's (the last item, its default, none), so it is not told.
  for (const [k, v] of Object.entries(asked)) {
    if (!/^(focus(-\d)?|current|recommend|recommended)$/.test(k) || !v.trim() || /^(0|none)$/i.test(v.trim())) continue;
    const chart = chartOf(k), say = (t: string) => litNotes.push(`insertComponent "${c.id}": "${k}":"${v}" ${t}`);
    if (chart || tab) { if (!applies(k, v)) say(`names nothing here, so nothing is lit by it (a row's number, 1–${chart ? chart.categories.length : tab!.rows.length - (tab!.header ? 1 : 0)}, or ${chart ? `a category's${chart.series.length > 1 ? " or a series'" : ""} name: ${[...chart.categories, ...(chart.series.length > 1 ? chart.series.map((x) => x.name) : [])].slice(0, 8).join(", ")}` : "its first cell's words"})`); continue; }
    const nums = c.id === "comparison" ? [1, 2] : [...new Set(drawn.flatMap((e) => { const m = /^([a-z]+(?:-[a-z]+)*)-(\d+)$/.exec(slotOf(e)); return m && (!lights || m[1] === lights) ? [Number(m[2])] : []; }))].sort((a, b) => a - b);
    if (nums.length && !nums.includes(Number(v.trim()))) say(`names no item here (it takes an item's number: ${nums.length > 2 && nums.at(-1)! - nums[0] === nums.length - 1 ? `${nums[0]}–${nums.at(-1)}` : nums.join(", ")}); what is lit, if anything, is the layout's choice`);
  }
  const dropped = Object.entries(kept).filter(([k, v]) => !applies(k, v));
  for (const [k] of dropped) delete kept[k];
  // The group records what it is and the options its calls gave (kept ones and this call's; a report page's re-lay
  // adds none of its own), saved with the deck for the next replace; a block at another width notes its scale.
  // The box the calls gave goes with it (a report page's re-lay sets its own, not recorded).
  // The box as drawn (r6 review: a y given above the title's end recorded the raw y): a box moved under its title is
  // recorded where it was laid out.
  const drawnBox = box && !("implicit" in box) ? { ...geo, ...(geo.y !== undefined && box.top !== undefined && { y: box.top }), ...(geo.h !== undefined && { h: box.h }) } : geo;
  // A place it was moved to (shift) is its box's from here on.
  const moved = { ...(shift.dx && geo.x === undefined && { x: at.x }), ...(shift.dy && geo.y === undefined && !box && { y: at.y }) };
  const boxRec = Object.fromEntries(Object.entries(nested ? was ?? {} : { ...drawnBox, ...moved }).filter(([, v]) => v !== undefined).map(([key, v]) => [key, round2(v!)])) as NonNullable<GroupEl["component"]>["box"];
  // With it, where the body is drawn, so a later move of the group (by any path) moves the box with it.
  for (const { el: e } of walk((el as GroupEl).children)) if (e.type === "chart" && drawnCharts.has(slotOf(e))) look[slotOf(e)] = JSON.stringify({ ...drawnCharts.get(slotOf(e)), w: round2(e.w) });
  (el as GroupEl).component = { id: c.id, options: { ...kept, ...lit, ...(twice && { label: asText(text.label ?? carried.label) }), ...(nested ? {} : Object.fromEntries(Object.entries(asked).filter(([k, v]) => applies(k, v)))) }, ...(Math.abs(k - 1) > 0.01 && { scale: Math.round(k * 1000) / 1000 }), ...(boxRec && Object.keys(boxRec).length && { box: boxRec }), at: atOf(el as GroupEl), ...(c.imageSlots?.includes("image") && scrimOf(el) && { scrim: scrimOf(el) }), ...(Object.keys(look).length && { look }) };
  // A replaced group keeps its id (animations and references stay) and its name.
  if (old) { el.id = old.el.id; if (op.name === undefined) el.name = old.el.name; if (old.el.locked) el.locked = true; }
  slide.elements.splice(index, 0, el);
  created.push(el.id);
  // A row layout set over its area rather than side by side is said, with how to keep the row (a replace of an older
  // deck's row re-flows it).
  const firsts = [1, 2].map((i) => drawn.find((e) => slotOf(e) === `${lights}-${i}`));
  if (!nested && STACKS.has(c.id) && !("variant" in text) && !("variant" in kept) && firsts[0] && firsts[1] && Math.abs(firsts[0].y - firsts[1].y) > 8 && Math.abs(firsts[0].x - firsts[1].x) < (c.id === "timeline-years" ? Infinity : 8))
    d.notes.push(`insertComponent "${c.id}": its items ${c.id === "timeline-years" ? "go over and under the axis" : "go down the body area, one a row"}: side by side they would leave a quarter of it empty, or not fit ("variant":"columns" keeps them side by side)`);
  const keptPhotos = Object.keys(imagesIn).filter((k) => !(op.images && k in op.images));
  // A block placed by hand (y given in this call) stays where it was put; one whose box is its record's shares a report
  // page's body area again (r6 review: a grid re-laid into its recorded 244–632 box ran over the bullets), and one given
  // an h alone shares it at that height.
  const shared = !nested && op.y === undefined && shareBody(d, deck.slides.indexOf(slide), saved, el.id, op.h);
  if (!shared) d.notes.push(...boxNotes);
  // The sizes as drawn, after a report page shared its body area with the block (r4 B13: the note said the 64px asked
  // for while the re-laid grid drew 80px).
  if (!nested) {
    const s2 = deck.slides[deck.slides.indexOf(slide)] ?? slide, fin = s2.elements.find((e) => e.id === el.id) ?? el;
    // Every hold that set the size is said (r5 review: a grid of "14" and "38" held at 80px said nothing).
    const n = roleSizeNote(deck, s2, fin, asked.size === undefined ? undefined : Number(asked.size)), main = mainRoleSize(fin), holds = held && main !== undefined && main >= held.size - 1;
    const hold = holds ? `held at ${held.size}px, its size on slide ${held.slide}: one role, one size; "size" sets another` : undefined;
    if (n || hold) d.notes.push(n ? `${n}${hold ? ` (${hold})` : ""}` : `insertComponent "${c.id}": ${hold}`);
    // So is a variant (W5 review: "rows" recorded and columns drawn).
    const variant = variantOf(asked.variant ?? kept.variant), drawnAs = variants?.includes("rows") ? arrangementOf(fin) : undefined;
    if (/^(rows|columns)$/.test(variant) && drawnAs !== variant) {
      const items = walk([fin]).filter((x) => /^(metric|step|year)-\d+$/.test(slotOf(x.el))).length;
      d.notes.push(`insertComponent "${c.id}": "variant":"${variant}" is not drawn: ${drawnAs === undefined ? "it has one item" : variant === "columns" ? `${items} figures with labels this long go two by two; shorter labels (one or two short lines) keep them in one row`
        : walk([fin]).some((x) => slotOf(x.el) === "now") ? "a now marker sits between two columns; leave \"now\" out for rows"
        : shared ? `its share of the page's body area, beside the bullets, has no room for ${items} rows at the deck's smallest type; a larger h gives it more of the area`
        : box ? `its ${Math.round(box.h)}px box has no room for ${items} rows at the deck's smallest type; give it a larger h, or shorter or fewer items`
        : `it has no area to go down; give it a "title" (the body area under it) or y and h`}`);
    }
    // Prices that do not out-size the title over them compete with it (W5 review: lint weak-hierarchy on a fresh insert,
    // which said nothing).
    if (c.id === "pricing" && main !== undefined && Math.abs(k - 1) <= 0.01) {
      const over = [...walk([fin]), ...s2.elements.map((el) => ({ el }))].map((x) => x.el).filter((e) => e.type === "text" && slotOf(e) === "title"), head = Math.max(0, ...over.flatMap((e) => (e.paragraphs ?? []).flatMap((p) => p.runs.map((r) => r.size ?? 0))));
      const longest = walk([fin]).map((x) => x.el).filter((e) => /^price-\d+$/.test(slotOf(e))).map((e) => flatLine(e.paragraphs ?? []).trim()).sort((a, b) => b.length - a.length)[0];
      const size = asked.size ?? kept.size, capped = size !== undefined && Number(size) <= main + 1, holds = !capped && size === undefined && !!held && held.size <= main + 1;
      if (head && main <= head) d.notes.push(`insertComponent "pricing": the prices ${capped ? `are at ${main}px, as "size" caps them` : holds ? `are at ${main}px, held at their size on slide ${held.slide}` : `stop at ${main}px, as large as "${longest}" fits its column`}, ${main < head ? "under" : "no larger than"} the title's ${Math.round(head)}px, so the two compete (lint weak-hierarchy): ${capped ? `give a larger "size"` : holds ? `shorten the longest price there, so both can be set larger` : `write the longest price shorter (thousands or ten-thousands as its unit), say a word the prices share ("${/^\D{1,4}?(?=[ \d])/.exec(longest ?? "")?.[0].trim() || "from"}", the period) once in the title or the source line, or show two tiers`}`);
    }
    // A size asked for that is not the size drawn is said, with why (r6 A11: "size":"280" drew 240 and said only 240).
    const want = Number(asked.size), role = SIZE_ROLE[c.id], caption = c.id === "image-full" ? walk([fin]).map((x) => x.el).find((e) => slotOf(e) === "caption") : undefined;
    const sized = caption ? Math.round(Math.max(...caption.paragraphs!.flatMap((p) => p.runs.map((r) => r.size ?? 0)))) : main;
    if (want > 0 && sized !== undefined && want > sized + 1 && Math.abs(k - 1) <= 0.01) {
      const main = sized, words = walk((fin as GroupEl).children).map((x) => x.el).filter((e) => (e.paragraphs ?? []).some((p) => p.runs.some((r) => Math.round(r.size ?? 0) === main))).map((e) => flatLine(e.paragraphs!));
      const top = role && face(role, ts, words.some((w) => /[가-힯]/.test(w))).size[1];
      const longest = words.sort((a, b) => b.length - a.length)[0];
      d.notes.push(`insertComponent "${c.id}": "size":"${asked.size}" is the most it may take and is not reached: drawn at ${main}px, ${top && main >= top - 1 ? `the ${role} role's largest in this deck's scale` : `as large as ${longest ? `"${longest}" fits` : "its words fit"} in the layout's width and room`}; ${top && main >= top - 1 ? `${top}px is the size to hold the deck's at` : `shorten it, or hold the others at ${main}px with "size":"${main}"`}`);
    }
  }
  // The box kept as drawn: x and y where they were placed (r7 review: "x 80 kept" for a copy at x 680).
  const usedAt = { x: at.x ?? geo.x, y: at.y ?? geo.y };
  const keptBox = (["x", "y", "w", "h"] as const).filter((k) => op[k] === undefined && geo[k] !== undefined && (k !== "y" || !box) && !(shared && (k === "y" || k === "h"))).map((k) => k === "h" && box ? `h ${Math.round(box.h)} (y ${Math.round(box.top ?? 0)}–${Math.round((box.top ?? 0) + box.h)})` : `${k} ${Math.round((k === "x" || k === "y" ? usedAt[k] : geo[k])!)}`);
  const boxWhere = live.moved ? " (moved with the group since: where it is now)" : live.lost ? " (x and y where the block is drawn now: the group is no longer the shape it was drawn)" : "";
  const keptOpts = Object.entries(kept).filter(([k, v]) => !(k in carried) && !offSlot(k, v));
  if (old) d.notes.push(`insertComponent "${c.id}" replaced "${old.el.name}" in place${Object.keys(carried).length ? `, keeping ${Object.keys(carried).filter((k) => !left.has(k)).map((k) => `"${k}"`).join(", ")}` : ""}${keptOpts.length ? `; options kept from its earlier calls: ${keptOpts.map(([k, v]) => `${k} ${v}`).join(", ")}` : ""}${dropped.length ? `; dropped: ${dropped.map(([k, v]) => `${k} ${v} (${/^table-/.test(k) ? `the new table has ${tab ? tab.columns.length : "no"} columns` : k === "variant" ? "it has no such variant" : k === "size" ? "it is no size" : k === "focus" && tab ? "the new rows have none of that name or number" : `there is no item ${v.trim()} now`})`).join(", ")}` : ""}${old.el.component && old.el.component.id !== c.id && Object.keys(old.el.component.options).some((k) => k !== "label" || !hidden) ? `; its options (${Object.entries(old.el.component.options).filter(([k]) => k !== "label" || !hidden).map(([k, v]) => `${k} ${v}`).join(", ")}) were "${old.el.component.id}"'s and do not carry into "${c.id}"` : ""}${box && op.y === undefined && op.h !== undefined ? `; its top stays at y ${Math.round(box.top ?? 0)}` : ""}${keptBox.length ? `; its box kept from its earlier calls: ${keptBox.join(", ")}${boxWhere}` : shift.dx || shift.dy ? `; placed where its group was moved to (by ${Math.round(shift.dx)}, ${Math.round(shift.dy)})` : ""}${keptPhotos.length ? `; its photo${keptPhotos.length > 1 ? "s" : ""} ${keptPhotos.map((k) => `"${k}"`).join(", ")} kept with ${keptPhotos.length > 1 ? "their" : "its"} crop (images {"${keptPhotos[0]}":"none"} removes it)` : ""}${left.size ? `; left off ${[...left].map((k) => `"${k}"`).join(", ")}` : ""}`);
  else if (left.size) d.notes.push(`insertComponent "${c.id}": left off ${[...left].map((k) => `"${k}"`).join(", ")}`);
  if (readAs) d.notes.push(`insertComponent "${c.id}": ${readAs}`);
  d.notes.push(...aliasNotes, ...formNotes, ...litNotes);
  if (op.over === "previous") {
    const si = deck.slides.indexOf(slide);
    if (si === 0) fail("insertComponent: over previous needs a slide before this one");
    if (!deck.slides[si - 1].elements.length) fail("insertComponent: over previous: the slide before this one has nothing on it");
    // The previous slide's elements, dimmed into one locked-free group at the back, fresh ids, names kept unique.
    const taken = namesOn(slide), copies = structuredClone(deck.slides[si - 1].elements);
    for (const { el: c } of walk(copies)) { c.id = newId("e"); if (taken.has(c.name)) c.name = uniqueName({ elements: [...taken].map((name) => ({ name })) }, c.name); taken.add(c.name); delete c.locked; }
    const behind = normalize([{ id: newId("e"), name: uniqueName({ elements: [...taken].map((name) => ({ name })) }, "previous"), type: "group", x: 0, y: 0, w: 0, h: 0, children: copies, opacity: kbNum("emphasis.dimOpacity", "min") }])[0];
    slide.elements.unshift(behind);
  }
}
