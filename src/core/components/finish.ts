// What an insert does to a layout once it is filled: centred or placed in its box, its photo, scrim and credit.
import { getAsset } from "../assets";
import { parsed, slotOf, type Element, type ImageEl, type ShapeEl, type TextEl, type Theme } from "../model";
import { walk } from "../tree";
import { num as kbNum, type ScaleId } from "../../kb";
import { roleStyle, faceOf, numberWidth, hangulIn, inkOf, unmono, holdLine, evenFamilies } from "./type";
import { tableOptions } from "./tableLook";
import { chartDefaults } from "./chartLook";
import { rect, image, filled, snap, rhythmTop, FOOT_LINE, footLine, slotsOf, reachOf, type Component, type Fill } from "./parts";
import { scrimFor, withScrim, wordColours, scrimOf, sameGradient, busyShare, calmAdvice, calmCrop, scrimAlpha, type WordColours } from "./photo";
import { getComponent } from "./library";
import { isLead } from "./roles";

/** A row of steps or dates whose boxes end well short of their text's room reads as a band floating high; short ones
 * sit lower, ending at 78% of the height. */
const LOW_ROW = 560;
/** The single-row layouts that sit low (LOW_ROW) in shown and talk decks. */
const ROW_LOW = new Set(["process", "timeline-years", "metric-grid", "metric-grid-2"]);
/** `accent` on a statement (r3 B14): which line of the claim is the payoff in the accent ("1", "2"), or "0" / "none" for
 * none (a set-up line, a lead-in); left out, a two-line claim's second line. The other lines take the text colour. */
function accentLine(els: Element[], given: Fill, name = "claim"): Element[] {
  const v = given.accent?.trim();
  if (v === undefined || v === "") return els;
  const k = /^(0|none)$/i.test(v) ? 0 : Math.round(Number(v));
  if (!Number.isFinite(k)) return els;
  return els.map((e) => (e.name === name && e.type === "text" ? { ...e, paragraphs: e.paragraphs.map((p, i) => ({ ...p, runs: p.runs.map((r) => ({ ...r, color: i + 1 === k ? "accent1" : r.color === "accent1" ? "text" : r.color })) })) } : e));
}

// ---- finishing a built-in insert that has text (r1): what an agent inserts looks finished without hand repair ----
/** The full-bleed photo and its scrim a photo layout draws behind its text: the scrim in the background colour, dense
 * where the text sits (`at`: centred text, or a title low on the left), clear toward the edges. */
const photoBehind = (at: "centre" | "low"): Element[] => [
  image("image", 0, 0, 1280, 720),
  { ...((): ShapeEl => ({ ...rect("scrim", 0, 0, 1280, 720, "bg"), fill: at === "centre"
    // Dense at the top and foot bands (a kicker, a source: small text, 4.5:1), lighter through the middle where the
    // large title needs only 3:1 and the photo shows (three stops: the model's most).
    ? { kind: "linear", angle: 90, stops: [{ color: "bg", pos: 0, alpha: 0.84 }, { color: "bg", pos: 0.5, alpha: 0.42 }, { color: "bg", pos: 1, alpha: 0.84 }] }
    : { kind: "linear", angle: 90, stops: [{ color: "bg", pos: 0, alpha: 0.86 }, { color: "bg", pos: 0.6, alpha: 0.62 }, { color: "bg", pos: 1, alpha: 0.8 }] } }))() },
];
/** A photo layout's group with its scrim set again for its photo as it now is (r6 A12: a crop changed with update left the
 * scrim set for the old one, and a better crop read as a contrast failure), the words where they are. Only the app's own
 * scrim: the one its record holds (W5 review: one darkened by hand, three stops as the app's are, was set back); in a deck
 * from before that, the one the app would set for the photo as it was (`was`). Undefined otherwise. `colours`: the words'
 * colours it swapped, when it turned them. */
export function rescrim(g: Element, theme: Theme, was: ImageEl): { children: Element[]; colours?: Record<string, string> } | undefined {
  if (g.type !== "group") return undefined;
  const c = getComponent(g.component?.id ?? g.name.replace(/-\d+$/, "")), img = g.children.find((e): e is ImageEl => e.type === "image" && slotOf(e) === "image"), f = scrimOf(g);
  if (!c?.imageSlots?.includes("image") || !img?.assetId || !f) return undefined;
  const set = (photo: ImageEl) => scrimFor(theme, g.children.filter((e): e is TextEl => e.type === "text"), photo, photo.assetId, f.stops[0].color === "text" ? "text" : undefined);
  const own = g.component?.scrim ?? set(was)?.fill;
  if (typeof own !== "object" || !sameGradient(own, f)) return undefined;
  const next = set(img);
  if (!next) return undefined;
  // Muted words the photo set as text are muted still for the day it goes.
  const past = parsed<WordColours>(parsed<Record<string, string> | null>(g.component?.look?.words, null)?.was, {}), now = wordColours(g.children);
  for (const [slot, ps] of Object.entries(now)) ps.forEach((p, i) => p.forEach((r, k) => { const o = past[slot]?.[i]?.[k]; if (r[1] === "text" && o?.[0] === r[0] && o[1] === "muted") r[1] = "muted"; }));
  return { children: withScrim(g.children, next), colours: next.colours && { ...next.colours, was: JSON.stringify(now) } };
}
const FOOT = /^(source|footnote|contact|page-number|section-label|deck-name|credit|scrim|image|panel|stage|band|bloom)$/;
/** A part that fills the slide: a photo, or a layout's panel. */
export const fullBleed = (e: Element) => e.w >= 1200 && e.h >= 600;
/** Page furniture a built-in draws in the head or foot band (a source, a footnote, the slide number, the section label):
 * it stays in its band when the body is placed, moved or resized (r3 C8: a moved metric-grid took its source off the
 * slide). */
export const inBand = (e: Element) => /^(source|footnote|contact|page-number|section-label|deck-name|credit)$/.test(slotOf(e)) && e.type === "text" && (e.y >= 620 || e.y + e.h <= 64);
/** The children moved so their content block (everything but `heads`, the foot band and full-bleed panels and photos)
 * is centred in the content area below the heads, on the 8px grid. */
function centreBlock(children: Element[], area: "slide" | "body", heads: string[], theme?: Theme, below = 0, reachY = 504): Element[] {
  const head = children.filter((e) => heads.includes(e.name) && e.type === "text");
  const parts = children.filter((e) => !heads.includes(e.name) && !FOOT.test(e.name) && !fullBleed(e));
  if (!parts.length) return children;
  // Ink inside its box: a built-in's box holds the lines its text lays out in (the measuring pass steps type that
  // overflows down and loosens a box laid out for more lines than real layout takes), where the estimate inkOf counts
  // at 94% of the width can run a line or two longer and centre the block that much high (split-image, 40px).
  const boxes = parts.map((e) => { if (e.type !== "text") return e; const k = inkOf(e, theme), y = Math.max(k.y, e.y); return { y, h: Math.min(k.y + k.h, e.y + e.h) - y }; });
  const top = Math.min(...boxes.map((b) => b.y)), bottom = Math.max(...boxes.map((b) => b.y + b.h)), boxBottom = Math.max(...parts.map((e) => e.y + e.h));
  const [a0, a1] = area === "slide" ? [64, 656] : [176, 624];
  const from = Math.max(below, head.length ? Math.max(...head.map((e) => { const k = inkOf(e as TextEl, theme); return k.y + k.h + 32; })) : a0);
  // A short block still reaches 70% of the height (y 504, lint vertical-balance); with no title, as a low-centred row.
  // Boxes, not ink, for the bounds: lint measures the reach and the foot band by them.
  const want = (from + a1) / 2 - (top + bottom) / 2, reach = area === "body" ? reachY - boxBottom : -Infinity;
  // Never above the room's top, never within 8px of the foot band (y 656); with no room for both, the gap under the title
  // narrows from 32 to 8 before the block reaches the foot band.
  const lo = Math.ceil((from - top) / 8) * 8, hi = Math.floor((648 - boxBottom) / 8) * 8;
  // Under a title (its own, or the slide's: `below`) the block hangs from the rhythm under it (r5 C1, C8: centred low it
  // left an empty band under the title on every titled slide), and drops only as far as reaching the balance line needs.
  const titled = area === "body" && (head.length > 0 || below > 0);
  const dy = titled ? Math.min(Math.max(rhythmTop(from) - Math.round(top), Math.ceil(reach / 8) * 8), Math.max(hi, lo - 24))
    : Math.min(Math.max(Math.min(Math.max(snap(want), Math.ceil(Math.min(reach, a1 - boxBottom) / 8) * 8), hi), lo), Math.max(hi, lo - 24));
  if (!dy) return children;
  return children.map((e) => (parts.includes(e) ? { ...e, y: e.y + dy } : e));
}
/** Built-ins whose rows an insert's h lays out over that height (r2): row pitch and air grow within ROW_AIR, a short row
 * steps its type up inside the deck's scale, the block hangs from the box's top when it still falls short (dropping only
 * to reach the balance line). */
export const FILLABLE = new Set(["spec-list", "comparison", "metric-grid", "metric-grid-2", "metric-grid-4", "table-clean", "closing", "process", "timeline-years", "chart-pair", "pricing", "before-after"]);
/** The children moved so their block (furniture and full-bleed parts aside) starts at `top`, centred in `h` when shorter
 * (h 0: at the top), and low enough to reach `reach` (lint vertical-balance) when the box reaches it (r3 B9: a metric
 * row centred in the body area the balance advice names, y 244 h 388, ended 2px short of a read page's 77%). */
function placeBlock(children: Element[], top: number, h: number, reach = 0, fixed: string[] = []): Element[] {
  const parts = children.filter((e) => !FOOT.test(e.name) && !fullBleed(e) && !fixed.includes(e.name));
  if (!parts.length) return children;
  const y0 = Math.min(...parts.map((e) => e.y)), bh = Math.max(...parts.map((e) => e.y + e.h)) - y0;
  const low = h && top + h >= reach ? Math.min(top + h - bh, Math.ceil((reach - bh) / 8) * 8) : -Infinity;
  // Hung from the box's top (r5 A6, B14: centred in it, a block that could not fill it floated between two empty bands),
  // dropping only as far as reaching the balance line needs.
  const dy = Math.max(top, low) - y0;
  return dy ? children.map((e) => (parts.includes(e) ? { ...e, y: e.y + dy } : e)) : children;
}
/** Slots a built-in sets as bullets when given several lines (finishInsert), after their type is fitted. */
export const bulleted = (id: string, slot: string) => (id === "report-page" || id === "kpi-verdict") && (slot === "body" || slot === "note");
/** A built-in insert with text, finished: required slots checked (an error message when one is missing), unfilled
 * text slots not drawn, a photo given to a photo layout put behind its text, Hangul labels out of the mono face (its
 * Latin space reads as a double gap), each row family at one size (the smallest any member took), the block centred.
 * With no text at all (the editor's insert) it is the design's preview, unchanged. */
export function finishInsert(c: Component, children: Element[], given: Fill, images: Record<string, string>, scale: ScaleId, theme?: Theme, recipe?: string, slide: Element[] = [], box?: { top?: number; h: number }, notes?: string[], crops: Record<string, ImageEl["crop"]> = {}, swapped: Record<string, string> = {}): Element[] | string {
  if (!filled(given)) return children;
  const missing = (c.required ?? []).filter((s) => !given[s]?.trim());
  if (missing.length) return `insertComponent: component '${c.id}' needs ${missing.map((s) => `'${s}'`).join(", ")} filled`;
  const slots = new Set(slotsOf(c, scale));
  const drop = (els: Element[]): Element[] => els.flatMap((e): Element[] => {
    if (e.type === "group") return [{ ...e, children: drop(e.children) }];
    const text = e.type === "text" || e.type === "table" || (e.type === "shape" && e.paragraphs?.length);
    return text && slots.has(e.name) && !given[e.name]?.trim() && !c.keep?.test(e.name) && !(e.type === "text" && e.paragraphs.some((p) => p.runs.some((r) => r.field))) ? [] : [e];
  });
  let out = drop(children);
  const names = new Set(walk(out).map((n) => n.el.name));
  if (c.ties) out = out.filter((e) => !c.ties![e.name] || c.ties![e.name].some((t) => names.has(t)));
  if (c.foot && given.source?.trim() && !names.has("source")) out.push(footLine("source", 80, 960, given.source, scale, given.source));
  const photo = c.imageSlots?.includes("image") && images.image !== undefined && !out.some((e) => e.type === "image" && e.name === "image");
  const own = wordColours(out);
  if (photo)
    // On a photo muted text loses its contrast: every text there takes the text colour. A crop the call keeps (a
    // replace's, an anchor) is the photo's: the calm-crop search below leaves it.
    out = [...photoBehind(scale === "show" || c.id !== "cover" ? "centre" : "low").map((e) => (e.type === "image" && crops.image ? { ...e, crop: crops.image } : e)), ...out.map((e) => (e.type === "text" ? { ...e, paragraphs: e.paragraphs.map((p) => ({ ...p, runs: p.runs.map((r) => (r.color === "muted" ? { ...r, color: "text" } : r)) })) } : e))];
  if (c.id !== "plain-code") out = out.map((e) => unmono(e)); // code stays in the mono face, Hangul comments too
  // A number's label is named alike with one line or several (r6 C9, C10: one line was grey, the first of two dark bold, and
  // one deck showed both); a quotation's one-line attribution stays muted.
  if (c.twoTone) out = out.map((e) => (e.type === "text" && c.twoTone!.test(e.name) && (e.paragraphs.length > 1 || e.name !== "attribution")
    ? { ...e, paragraphs: e.paragraphs.map((p, i) => ({ ...p, runs: p.runs.map((r) => ({ ...r, color: i ? "muted" : "text", ...(i ? {} : { weight: Math.max(600, r.weight ?? 400) }) })) })) } : e));
  // A chart takes the recipe's axis and value labels and its scale's data size, as one the agent adds does (rules.json
  // chart.axis / valueLabels, type-scale.json data; r2 B6: kpi-verdict labelled only its ends in a report deck).
  if (recipe) out = out.map((e) => (e.type === "chart" ? chartDefaults(e, recipe, scale) : e));
  // Two or three bars are the slide: their labels read as its figures, a step over the chart text of a fuller one.
  if (recipe && c.id === "chart-focus") out = out.map((e) => (e.type === "chart" && e.categories.length <= 3 && e.series.length === 1 ? { ...e, fontSize: { show: 36, talk: 28, read: 20 }[scale] } : e));
  // A section panel in the recipe's section colour (recipes.json background: a pitch deck opens sections on an accent
  // panel; the others invert to the text colour).
  if (c.id === "section-panel" && recipe === "pitch") out = out.map((e) => (e.name === "panel" && e.type === "shape" ? { ...e, fill: "accent1" } : e));
  // A report page's body of several lines is 개조식: bullets (a marker typed at a line's start goes); one stays prose. So
  // is a kpi-verdict's note (r3 B7).
  out = out.map((e) => (bulleted(c.id, e.name) && e.type === "text" && e.paragraphs.length > 1
    ? { ...e, paragraphs: e.paragraphs.map((p) => ({ ...p, list: "bullet" as const, runs: p.runs.map((r, i) => (i ? r : { ...r, text: r.text.replace(/^\s*[·•\-–*]\s*/, "") })) })) } : e));
  out = out.map((e) => (e.type === "table" && e.name === "table" ? tableOptions(e, given) : e));
  // A leading figure is larger than the others, its label too, on purpose.
  out = evenFamilies(out, isLead(c.id, given.variant) ? /^(metric|label)-\d+$/ : undefined).map(holdLine);
  if (c.slots?.includes("accent")) out = accentLine(out, given, c.id === "closing-line" ? "line" : c.id === "hero-stat" ? "number" : "claim");
  // A body layout starts under the slide's title as it is set (a two-line title ends lower than the usual y 176).
  const titleEnd = c.centre === "body" ? Math.max(0, ...slide.filter((e): e is TextEl => e.type === "text" && e.y >= 40 && e.y < 176).map((e) => { const k = inkOf(e, theme); return Math.ceil(k.y + k.h) + 32; })) : 0;
  // Given a box (insertComponent h), the block was laid out for its height: it goes there, centred when it is shorter.
  // A table hangs from the top of its box, as from a page's head.
  // A body layout's own title stays on the title line: the box is the block's under it (r4 C6).
  if (box) out = placeBlock(out, box.top ?? (c.kind === "slide" ? 72 : Math.max(176, titleEnd)), c.id === "table-clean" ? 0 : box.h, c.kind ? 0 : reachOf(recipe), ["title"]);
  // A single row of steps, dates or numbers with no title, in a shown or talk deck, sits low, reaching 78% of the height
  // (LOW_ROW; r3 B11, A26–28, C5, C8, C14, C19).
  // Under a title it hangs from the rhythm under it instead (centreBlock), reaching the deck's balance line at least.
  else if (c.centre) out = centreBlock(out, c.centre, c.heads ?? [], theme, titleEnd, ROW_LOW.has(c.id) && scale !== "read" && !titleEnd && !out.some((e) => (c.heads ?? []).includes(e.name)) ? LOW_ROW : reachOf(recipe));
  // A title set low on a photo takes its label along: over the words, not alone in the far corner of the photo (r2).
  const [title, label] = ["title", "label"].map((n) => out.find((e): e is TextEl => e.type === "text" && e.name === n));
  if (photo && c.id === "cover" && scale !== "show" && title && label) {
    // The title's box (set to the bottom) then starts under the label, so the two boxes do not overlap.
    const top = Math.max(16, Math.floor((inkOf(title, theme).y - label.h - 8) / 8) * 8), below = top + label.h;
    out = out.map((e) => (e === label ? { ...label, y: top } : e === title && title.y < below ? { ...title, y: below, h: title.y + title.h - below } : e));
  }
  // The photo's credit once the words are where they stay: on the foot line clear of them, else in the head band.
  if (given.credit?.trim() && !names.has("credit")) out = withCredit(out, scale, given.credit, theme);
  // The scrim over a photo, once the words are where they will stay: as light as they allow. First the photo's crop slides
  // along its slack to put its calmest part under the words (r3 B17: a tree's crown ran through a centred statement).
  if (photo) {
    // The words by their ink, not their boxes (a short support line in a full-width box covers a third of it).
    const asset = getAsset(images.image), words = out.filter((e): e is TextEl => e.type === "text" && !inBand(e)).map((e) => ({ ...e, ...inkOf(e, theme) }));
    const calm = asset && calmCrop(words, out.find((e): e is ImageEl => e.type === "image" && e.name === "image")!, asset);
    if (calm) out = out.map((e) => (e.type === "image" && e.name === "image" ? { ...e, crop: calm } : e));
  }
  if (photo) {
    const img = out.find((e): e is ImageEl => e.type === "image" && e.name === "image")!, scrim = scrimFor(theme, out.filter((e): e is TextEl => e.type === "text"), img, images.image);
    const asset = getAsset(images.image), words = out.filter((e): e is TextEl => e.type === "text" && !inBand(e)).map((e) => ({ ...e, ...inkOf(e, theme) }));
    const share = asset && busyShare(words, img, asset, (_x, y) => scrimAlpha(scrim?.fill, img, y));
    if (share !== undefined && share >= kbNum("photo.busy.share")) {
      notes?.push(`insertComponent "${c.id}": the words still sit on a busy part of the photo (edges as large as their strokes under ${Math.round(share * 100)}% of them${img.crop ? ", after moving the crop to its calmest offset" : ""}); ${calmAdvice(asset!, img)}`);
    }
    const lost = scrim?.colours && out.some((e) => e.type === "text" && e.paragraphs.some((p) => p.runs.some((r) => typeof r.color === "string" && /^accent/.test(r.color) && scrim.colours![r.color] === "bg")));
    if (lost) notes?.push(`insertComponent "${c.id}": the accent line takes the words' own colour: on this photo no shade of the theme's accent reads as strongly as the words beside it and still looks like it`);
    const shaded = Object.entries(scrim?.colours ?? {}).filter(([a, v]) => /^accent/.test(a) && v.startsWith("#"));
    if (shaded.length) notes?.push(`insertComponent "${c.id}": on this photo the accent line is ${shaded.map(([a, v]) => `${v}, the theme's ${a} in a shade that reads there`).join(" and ")}`);
    Object.assign(swapped, scrim?.colours, { was: JSON.stringify(own) });
    if (scrim) out = withScrim(out, scrim);
  }
  return out;
}
const overlap = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
/** A photo credit (r3 A3, C8) on the foot line at caption size, in the widest stretch of it no photo covers (a full-bleed
 * photo lies under a scrim and counts as free): beside a half-slide photo, never on it. Beside a source line it takes the
 * right half, right-aligned. */
function withCredit(els: Element[], scale: ScaleId, value: string, theme?: Theme): Element[] {
  const foot = (e: Element) => e.y < FOOT_LINE.y + FOOT_LINE.h && e.y + e.h > FOOT_LINE.y;
  const photos = els.filter((e) => e.type === "image" && !fullBleed(e));
  // The foot line's widest stretch no photo covers (a full-bleed photo lies under a scrim and counts as free).
  let spans: [number, number][] = [[80, 1040]];
  for (const p of photos.filter(foot)) spans = spans.flatMap(([a, b]) => [[a, Math.min(b, p.x - 24)], [Math.max(a, p.x + p.w + 24), b]] as [number, number][]).filter(([a, b]) => b - a >= 160);
  const [a, b0] = spans.sort((p, q) => (q[1] - q[0]) - (p[1] - p[0]))[0] ?? [80, 1040];
  // Text that sits on the foot line (a source, a presenter); a body text running into the band is the layout's own.
  const taken = els.filter((e) => e.type === "text" && foot(e) && e.y >= 620 && e.name !== "page-number" && e.x < b0 && e.x + e.w > a);
  // Beside the foot line's words, right-aligned, as wide as it needs (at least half the line when there is room).
  const inkEnd = taken.length ? Math.max(...taken.map((e) => { const k = inkOf(e as TextEl); return k.x + k.w; })) : -Infinity;
  // Beside them the credit ends where their column does (a half-width cover's rule, not the photo's edge) and shares
  // their line: its top, height, size and line height (a cover's presenter line sits at y 652, not the foot band's 664).
  // With no room left in that column, as before: to the stretch's end on the foot band.
  const colEnd = Math.min(b0, Math.max(...taken.map((e) => e.x + e.w))), col = taken.length > 0 && colEnd > snap(inkEnd + 24), b = col ? colEnd : b0;
  const p0 = (taken[0] as TextEl | undefined)?.paragraphs[0], own: { lh?: number; size?: number } = col && p0 ? { lh: p0.lineHeight ?? FOOT_LINE.lh, ...(p0.runs[0]?.size && { size: p0.runs[0].size }) } : {};
  const line = (x: number, w: number, right: boolean) => footLine("credit", x, w, value, scale, value, right ? { align: "right" } : {});
  const st = roleStyle("caption", scale, hangulIn(value)), need = Math.ceil(numberWidth(value, own.size ?? st.size!, faceOf(undefined, st)) / 0.94) + 16;
  const x = taken.length ? Math.max(snap(inkEnd + 24), Math.min(snap((a + b) / 2), snap(b - need - 4))) : a;
  const onFoot = col ? { ...footLine("credit", x, b - x, value, scale, value, { align: "right", ...own }), y: taken[0].y, h: taken[0].h } : line(x, b - x, taken.length > 0), shrunk = els.map((e) => (taken.includes(e) ? { ...e, w: Math.min(e.w, x - 24 - e.x) } : e));
  // Clear of photos and of other text by its ink (a long role or caption runs past its box into the foot band).
  const clear = (c: TextEl, all: Element[]) => !all.some((e) => e !== c && !taken.includes(e) && (e.type === "text" || e.type === "image") && !fullBleed(e) && (overlap(e, c) || (e.type === "text" && overlap({ ...e, ...inkOf(e, theme) }, c))));
  const footOk = taken.every((e) => e.x < x - 24 && (e.paragraphs?.[0]?.align ?? "left") === "left") && clear(onFoot, els);
  if (footOk && b - x >= need) return [...shrunk, onFoot];
  // No room there (a cover's presenter and date, a portrait's attribution, a long source): the head band, right, beside
  // a label cut to the left half, when no photo or other text is there.
  const label = els.map((e) => (e.type === "text" && e.y < 64 && e.x < 640 && e.x + e.w > 616 ? { ...e, w: 536 } : e)), onHead = { ...line(640, 560, true), y: 26 };
  if (clear(onHead, label)) return [...label, onHead];
  return footOk ? [...shrunk, onFoot] : [...els, line(a, b - a, false)];
}
/** Furniture inserted on a slide with a photo keeps off it (r1 C19: the slide number on a white façade): text that would
 * sit on a picture ends 24px short of its left edge, right-aligned text (the deck name, the slide number) moved there. */
export function clearOfImages(children: Element[], slide: Element[]): Element[] {
  const photos = walk(slide).map((n) => n.el).filter((e) => e.type === "image" && e.w * e.h > 40000);
  const moved = new Set<Element>();
  const out = children.map((e) => {
    const p = photos.find((q) => overlap(e, q));
    if (!p || e.type !== "text") return e;
    const edge = p.x - 24, right = e.paragraphs[0]?.align === "right";
    // With no room beside the photo (it starts where the text does: a portrait on the left, a full-bleed photo) the text
    // stays as it is, in its place on every slide, for lint to say a photo slide carries no furniture (r3: squeezed to
    // 80px it wrapped, and the fit note told the agent to shorten it).
    if (right ? edge - 80 < 160 : edge - e.x < 160) return e;
    const m = right ? (() => { const w = Math.min(e.w, Math.max(80, Math.floor((edge - 80) / 2))); return { ...e, x: edge - w, w }; })() : { ...e, w: Math.max(80, edge - e.x) };
    moved.add(m);
    return m;
  });
  // A text left of one moved there now ends 16px before it (the section label beside the deck name).
  return out.map((e) => { const m = [...moved].find((o) => o !== e && overlap(o, e) && e.x < o.x); return m ? { ...e, w: Math.max(40, m.x - 16 - e.x) } : e; });
}
