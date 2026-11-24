// The built-in sweep (r1): every built-in × every recipe (with one of its themes) × short, typical and long Korean
// content (and Latin), filled as an agent fills it (every slot, or only the core ones), checked from the elements the
// insert produces. Expected values come from the kb's recipe numbers (rules.json via kb/index.ts) and from the numbers
// worked out by hand in the comments, never from a component's own output.
// SWEEP_OUT=<file> writes every violation as a JSON line (the before/after lists of the r1 fix).
import { appendFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { KB_RECIPES, num as kbNum, scaleOf, type ScaleId } from "../kb";
import { putAsset } from "./assets";
import { BUILTIN_COMPONENTS, FILLABLE, TITLED, family, slotsOf, imageSlotsOf, designOf, takesTitle, textLines, rhythmTop, type Component } from "./components";
/** A body layout that draws its own content title when given `title` (r3 B11 the row layouts, r4 C3 every other one). */
const ownsTitle = (c: Component, scale?: ScaleId) => TITLED.has(c.id) || takesTitle(c, scale);
import { newDeck, type Deck, type Element, type GroupEl, type TextEl } from "./model";
import { applyOps } from "./ops";
import { type ThemeId } from "./themes";
import { walk } from "./tree";
import { lintDeck } from "../lint/rules";
import { runAdvances, textAdvance } from "../fonts/registry";
import { fitInsert, lineTaller, type Measure } from "../ai/fit";

const HANGUL = /[가-힯]/;
type Len = "short" | "typical" | "long" | "latin";
const LENS: Len[] = ["short", "typical", "long", "latin"];

// ---- realistic content, by the kind of slot (testers' decks: a B2B logistics proposal, a quarterly review, a talk) ----
const HEAD_ALL: Record<Len, string> = {
  short: "배차를 20분으로",
  typical: "아침 배차 2시간을 20분으로 줄입니다",
  long: "주문에서 기사 앱까지 자동으로 이어져 아침 배차가 20분이면 끝납니다",
  latin: "Dispatch in twenty minutes",
};
const ITEMS: Record<Len, string[]> = {
  short: ["진단", "시범", "확대", "정착", "평가", "공유"],
  typical: ["주문 데이터 연동", "자동 배차·경로", "기사 앱 전송", "실시간 관제", "결과 공동 평가", "전체 확대"],
  long: ["기존 WMS에서 주문 데이터 연동", "3분 안에 배차와 경로 생성", "기사 앱으로 배송 순서 전송", "위치와 지연을 실시간 관제", "파일럿 결과를 함께 평가", "64대 전체로 단계적 확대"],
  latin: ["Connect orders", "Plan routes", "Send to drivers", "Track live", "Review results", "Roll out"],
};
const BODY_ALL: Record<Len, string> = {
  short: "팀장 두 분의 시간",
  typical: "팀장 두 분이 매일 아침 엑셀로 배차를 짜는 시간",
  long: "팀장 두 분이 매일 아침 엑셀로 64대의 배차와 경로를 손으로 짜고, 늦어진 배송은 전화로 따로 알립니다",
  latin: "Two team leads build the plan by hand every morning",
};
// A shown deck's long is shorter: its recipe keeps a slide to about 12 words (rules.json words.max.keynote / launch).
const SHOW_LONG = { body: "팀장 두 분이 매일 아침 엑셀로 64대의 배차를 짜는 시간", itemBody: "WMS에서 API로 2주 안에 연동", head: "아침 배차 두 시간이 이제 20분이면 끝납니다" };
const ITEM_BODY_ALL: Record<Len, string> = {
  short: "WMS 연동",
  typical: "기존 WMS에서 API로 연결",
  long: "기존 WMS에서 API로 주문을 받아 2주 안에 연동을 마칩니다",
  latin: "Orders flow in through the API",
};
const LABEL: Record<Len, string> = { short: "현황", typical: "한결리빙 배송의 오늘", long: "한결리빙 배송 경로 최적화 제안", latin: "Field report" };
const SOURCE: Record<Len, string> = {
  short: "자료: 루트온",
  typical: "자료: 한결리빙 물류팀 현황(2026년 10월)",
  long: "자료: 루트온 고객 3곳 평균, 도입 6개월 시점 · 한결리빙 2026년 10월 운행 기록 기준 추정",
  latin: "Source: fleet records, October 2026",
};
// A photo credit (r3 A3): who took it and its licence.
const CREDIT: Record<Len, string> = { short: "사진: NASA", typical: "사진: 미국 국립공원관리청, 퍼블릭 도메인", long: "사진: 미국 국립공원관리청(조슈아트리 국립공원), 퍼블릭 도메인", latin: "Photo: NASA, public domain" };
const NUMS: Record<Len, string[]> = {
  short: ["2곳", "87%", "31곳", "12명"],
  typical: ["1,500만 원", "+7%p", "33%대", "142km"],
  long: ["3,200건", "249.6만 원", "−14%", "1.1억 원"],
  latin: ["38%", "$4.2M", "12×", "+7pp"],
};
const DATES: Record<Len, string[]> = {
  short: ["1주", "3주", "7주", "9주", "12주"],
  typical: ["1–2주", "3–6주", "7–8주", "9–12주", "13주~"],
  long: ["2026년 3분기", "2026년 4분기", "2027년 1분기", "2027년 2분기", "2027년 3분기"],
  latin: ["Q3 26", "Q4 26", "Q1 27", "Q2 27", "Q3 27"],
};
const TABLE = "항목\t기준\t금액\n이용료\t차량당 월 39,000원 × 64대\t월 249.6만 원\n연 계약 시\t이용료 10% 할인\t월 224.6만 원\n초기 구축비\t1회\t500만 원";
const CHART = "구분\t건수\n현재\t416\n도입 후\t192";

// Slots an agent sets as parameters, not words.
const CONTROL = /^(focus|size|current|now-at|gradient|bar-\d+|spec-\d+-at|recommend|recommended|table(-emphasis|-columns|-align)?|chart|image|accent|page-number|form|variant|anchor|focus-\d)$/;
const n = (slot: string) => Number(/(\d+)/.exec(slot)?.[1] ?? 1) - 1;
/** What an agent puts in `slot` of component `c`. */
function contentFor(c: string, slot: string, len: Len, show = false): string | undefined {
  const f = family(slot), items = ITEMS[len], at = (a: string[]) => a[n(slot) % a.length];
  const HEAD = show && len === "long" ? { ...HEAD_ALL, long: SHOW_LONG.head } : HEAD_ALL;
  const BODY = show && len === "long" ? { ...BODY_ALL, long: SHOW_LONG.body } : BODY_ALL, ITEM_BODY = show && len === "long" ? { ...ITEM_BODY_ALL, long: SHOW_LONG.itemBody } : ITEM_BODY_ALL;
  if (slot === "table") return TABLE;
  if (/^chart(-\d)?$/.test(slot)) return slot === "chart-2" ? "구분\t비중\n빵\t46%\n음료\t34%\n케이크\t15%" : CHART;
  if (/^chart-\d-title$/.test(slot)) return len === "latin" ? "By channel" : ["채널별 매출 비중", "카테고리별 매출 비중"][n(slot) % 2];
  if (CONTROL.test(slot)) return undefined;
  if (slot === "credit") return CREDIT[len];
  if (/^(source|footnote|notes|contact)$/.test(slot)) return SOURCE[len];
  if (c === "timeline-years" && f === "year-#") return at(DATES[len]);
  if (/^(metric-#|value-#|price-#|figure)$/.test(f) || (slot === "number" && c !== "section" && c !== "section-panel")) return at(NUMS[len]);
  if (c === "availability" && slot === "when") return len === "latin" ? "Today" : "오늘부터";
  if (c === "before-after" && (slot === "before" || slot === "after")) return slot === "before" ? "2시간\n팀장 두 분이 엑셀로 직접 작성" : "20분\n자동으로 만든 배차를 검토·확정";
  if (/^(number|num-#|number-#)$/.test(f)) return String(n(slot) + 1).padStart(2, "0");
  if (/^(page-#)$/.test(f)) return String(4 + n(slot) * 3);
  if (/^(mark-#-#)$/.test(f)) return n(slot) % 2 ? "–" : "●";
  if (c === "quote" && slot === "mark") return undefined;
  if (slot === "meta-left") return len === "latin" ? "Routeon · Kim" : "루트온 · 김도윤 대표";
  if (slot === "meta-right") return len === "latin" ? "24 Nov 2026" : "2026년 11월 24일";
  if (/^(label|kicker|section-label|exhibit-label|who-#|head-#|head-feature|x-label|y-label|spec-#-label|sub-#|unit|url|deck-name|mark|now|plan-#-label)$/.test(f))
    return f === "who-#" ? ["한결리빙", "루트온", "김포센터"][n(slot) % 3] : f === "head-#" ? ["루트온", "A사 TMS", "B사 SaaS"][n(slot) % 3] : f === "url" ? "routeon.kr/pilot" : f === "now" ? "지금" : LABEL[len];
  if (/^(title|claim|message|line|heading|quote-text|takeaway|verdict|headline|name|hero-title|chart-title|metric-label|left-title|right-title)$/.test(slot)) {
    if (slot === "metric-label") return len === "latin" ? "Revenue" : "매출";
    if (slot === "left-title" || slot === "right-title") return len === "latin" ? (slot === "left-title" ? "Build it" : "Buy it") : slot === "left-title" ? "자체 구축" : "루트온 도입";
    if (slot === "name" && c === "feature-name") return len === "latin" ? "Live routes" : ["밤", "해마다 더 밝게", "빛이 바꾸는 것들", "Live"][LENS.indexOf(len)];
    return HEAD[len];
  }
  if (/^(item-#|step-#|name-#|key-#|left-#|right-#|feature-#|q#|tile-#-title|spec-#|caption-#|event-#|next-#|item-#-label|us-label|before-label|after-label|plan-#|member-#)$/.test(f)) return c === "closing" && f === "step-#" ? ["파일럿 시작 승인", "WMS API 연동", "20대 운행·공동 평가"][n(slot) % 3] : at(items);
  if (/^(when-#)$/.test(f)) return ["오늘", "1–2주 차", "3–8주 차"][n(slot) % 3];
  if (/^(step-#-body|item-#-body|tile-#-body|role-#|plan-#-body|member-#-body|value-#-body|credential-#)$/.test(f)) return ITEM_BODY[len];
  return BODY[len]; // body, support, subtitle, caption, note, hero-body, attribution, availability, meta-left/right, label (product)
}

// ---- what a recipe asks (rules.json) ----
const bodyMin = (recipe: string) => kbNum("type.body.min", recipe);
const focalMin = (recipe: string) => kbNum("type.focal.min", recipe);
const CAPTION_MIN = kbNum("type.caption.min");
/** Small text by design: sources, notes, furniture, kickers over headings, column heads, units. Everything else is
 * body or larger and must reach the recipe's body minimum. (An image's only caption is body text: not in this list.) */
const SMALL = /^(source|footnote|notes|page-number|section-label|deck-name|mark|exhibit-label|unit|credit|contact|x-label|y-label|head-#|head-feature|num-#|page-#|meta-left|meta-right|plan-#-label)$/;
/** Read at the kicker floor in shown and talk decks (rules.json type.kicker.min): a label over a heading, a kicker, a
 * URL, a marker's label, a sub-name, a spec over its name. Small in read decks. */
const KICKER = /^(label|kicker|url|now|sub-#|spec-#-label)$/;
/** The supporting line of a statement or a number, a cover's subtitle: type.support.min in shown and talk decks. */
const SUPPORT: Record<string, string> = { statement: "support", "statement-center": "support", "closing-line": "availability", "hero-stat": "caption", cover: "subtitle", "cover-image": "subtitle" };

/** Small labels by a component's design: a recap's or agenda's title is a label over the names. */
const SMALL_IN: Record<string, string[]> = { "recap-grid": ["title"], "agenda-progress": ["title"] };

// ---- geometry ----
type Box = { x: number; y: number; w: number; h: number };
const texts = (els: Element[]) => walk(els).map((x) => x.el).filter((e): e is TextEl => e.type === "text" && e.paragraphs.some((p) => p.runs.some((r) => r.text.trim())));
const sizeOf = (e: TextEl) => Math.max(...e.paragraphs.flatMap((p) => p.runs.filter((r) => r.text.trim()).map((r) => r.size ?? 18)));
const textOf = (e: TextEl) => e.paragraphs.map((p) => p.runs.map((r) => r.text).join("")).join("\n");
/** Where a text's ink is, estimated from the theme's advances: its lines at their size and line height, as wide as the
 * widest line, placed by alignment and vertical alignment in its box. */
function ink(e: TextEl, deck: Deck): Box {
  let h = 0, w = 0;
  for (const p of e.paragraphs) {
    const r = p.runs.find((x) => x.text.trim()) ?? p.runs[0], size = Math.max(...p.runs.map((x) => x.size ?? 18));
    const a = r ? runAdvances({ ...r, size }, deck.theme) : undefined;
    const t = p.runs.map((x) => x.text).join("");
    // Runs at their own sizes (a number's unit is half): one line when the whole fits, else wrapped at the largest size.
    const total = p.runs.reduce((s, x) => s + textAdvance(x.text, runAdvances({ ...x, size: x.size ?? size }, deck.theme)) * (x.size ?? size), 0);
    const lines = total <= e.w * 0.94 ? 1 : textLines(t, size, e.w, a && (() => a)), lw = Math.min(e.w, total);
    w = Math.max(w, lines > 1 ? e.w : lw);
    h += lines * size * (p.lineHeight ?? 1.2);
  }

  const al = e.paragraphs[0]?.align ?? "left", va = e.verticalAlign ?? "top";
  const x = al === "center" ? e.x + (e.w - w) / 2 : al === "right" ? e.x + e.w - w : e.x;
  const y = va === "middle" ? e.y + (e.h - h) / 2 : va === "bottom" ? e.y + e.h - h : e.y;
  return { x, y, w, h };
}
const union = (bs: Box[]) => {
  const x = Math.min(...bs.map((b) => b.x)), y = Math.min(...bs.map((b) => b.y));
  return { x, y, w: Math.max(...bs.map((b) => b.x + b.w)) - x, h: Math.max(...bs.map((b) => b.y + b.h)) - y };
};
const overlap = (a: Box, b: Box, m = 2) => a.x + m < b.x + b.w && b.x + m < a.x + a.w && a.y + m < b.y + b.h && b.y + m < a.y + a.h;

// ---- per component: what heads the slide (anchored at the top, left out of the centred block) and why a block may
// sit off centre. Reasons are design rules, not the component's output. ----
/** Slots that head the page (a title, a page head): the block below them is centred in the room they leave. */
const HEADS: Record<string, string[]> = {
  "bar-compare": ["title"], "kpi-verdict": ["metric-label", "verdict", "unit", "section-label"], exhibit: ["exhibit-label", "title", "chart-title", "unit"],
  "report-page": ["section-label", "title", "headline"], "screen-zoom": ["title"],
};
/** Rows that grow to carry the slide when their content is short (r1b), and the share of the room they fill. */
// Half the room in ink, about 0.6 of it in boxes (a number's box is 1.12× its size, a line's its line height).
const FILLS = new Set(["metric-grid", "metric-grid-2", "metric-grid-4", "process", "timeline-years"]), FILL_MIN = 0.6;
/** Components whose block is placed by design, not centred (the reason). */
const OFF_CENTRE: Record<string, string> = {
  "report-page": "a read page runs top-down from its head", "kpi-verdict": "a read page runs top-down from its head", exhibit: "a read page runs top-down from its head",
  "table-clean": "a table hangs from the page head", cover: "a talk cover sets its title low, over the meta row", "cover-image": "a talk cover sets its title low, over the meta row",
  "quote-on-image": "the quote sits on the scrim at the foot of the photo", "image-full": "the caption band sits under the picture",
  "page-furniture": "furniture", "deck-mark": "furniture", "agenda-tracker": "furniture", screenshot: "the screen is cropped at the foot", "quote-portrait": "the quote ends over its attribution",
  availability: "the date heads the line-up under it", "screen-zoom": "the screen fills the stage", "spec-callout": "the picture fills the right", "product-stage": "the product fills the left",
};
// Content area: a whole-slide layout between the head and foot bands (y 64–656, centre 360); a body layout under a
// slide title (title at y 64 + about 72 tall + 40 gap = 176, to the foot band at 624: centre 400).
const AREA = { slide: [64, 656], body: [176, 624] } as const;
/** How far a block's centre may sit from the area's: 10% of the area's height (59px on a slide, 45 under a title). */
const BAND = 0.1;

let asset = "";
beforeAll(async () => {
  asset = await putAsset(Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0)));
});

type Mode = "all" | "core";
const COUNT: Record<Len, number> = { short: 3, typical: 4, long: 5, latin: 4 };
/** The core of a component: the slots without which it says nothing (first heading-like slot, numbered items). */
// A row layout's own title (r3 B11) is not core: core fills test it under the slide's title, full fills with its own.
const isCore = (c: Component, slot: string) => !(slot === "title" && ownsTitle(c)) && ((c.required ?? []).includes(slot) || /-\d+$/.test(slot) && !/^(sub|page|who|when|head|plan-\d+-label)/.test(slot) || /^(title|claim|message|line|name|number|quote-text|takeaway|verdict|when|table|chart|caption|headline|before|after)$/.test(slot));

/** The slide title set over a body layout: one size inside the title role of every scale but read (type-scale.json
 * title, Hangul: show 44–52, talk 44–56 both hold 48; read 32–40 holds 40). Layouts are built for the room under one
 * line of it. */
const TITLE_SIZE = (recipe: string) => (scaleOf(recipe) === "read" ? 40 : 48);
function insert(c: Component, recipe: string, theme: string, len: Len, mode: Mode) {
  const scale = scaleOf(recipe);
  const d0 = newDeck();
  const setup = applyOps(d0, [{ op: "setTheme", preset: theme, recipe }]);
  if (!setup.ok) throw new Error(setup.message);
  const slots = slotsOf(c, scale);
  const text: Record<string, string> = {};
  for (const s of slots) {
    if (mode === "core" && !isCore(c, s)) continue;
    // As many items as an agent gives: 3 short, 4 typical, 5 (to the layout's most) long.
    if (/-\d+/.test(s) && n(s) >= COUNT[len] + (c.id === "recap-grid" ? 5 : 0) + (c.id === "agenda-progress" && len === "long" ? 2 : 0)) continue;
    const v = contentFor(c.id, s, len, scale === "show");
    if (v !== undefined) text[s] = v;
  }
  // An agent always gives some words: with no core slot, the first text slot.
  if (!Object.keys(text).length) { const first = slots.find((s) => contentFor(c.id, s, len, scale === "show") !== undefined); if (first) text[first] = contentFor(c.id, first, len, scale === "show")!; }
  const images = Object.fromEntries(imageSlotsOf(c, scale).filter((s) => s !== "image" || !(c.imageSlots ?? []).includes(s) || mode === "all").map((s) => [s, asset]));
  const title = { op: "add", slide: 0, element: { type: "text", name: "slide-title", x: 80, y: 64, w: 1120, h: 72, paragraphs: [{ lineHeight: 1.3, runs: [{ text: HEAD_ALL[len], size: TITLE_SIZE(recipe), font: "heading" }] }] } };
  // A shown deck's chart-focus carries its takeaway as the slide's title.
  const own = c.kind || (c.id === "chart-focus" && scale === "show") || (ownsTitle(c, scale) && text.title !== undefined);
  const r = applyOps(setup.deck, [...(own ? [] : [title]), { op: "insertComponent", slide: 0, component: c.id, text, images }]);
  return { r, text, slots };
}

/** Every violation of the r1 standard by one insert. */
function check(c: Component, recipe: string, len: Len, mode: Mode, theme: string): string[] {
  const out: string[] = [];
  const { r, text } = insert(c, recipe, theme, len, mode);
  if (!r.ok) return [`insert failed: ${r.message}`];
  const deck = r.deck, slide = deck.slides[0];
  const group = slide.elements.find((e) => e.type === "group" && e.name === c.id);
  if (!group || group.type !== "group") return ["no group"];
  const els = group.children, all = walk(els).map((x) => x.el), ts = texts(els);
  const scale = scaleOf(recipe), given = new Set(Object.values(text));
  // 1. No placeholder text: nothing the empty insert draws (the preview) unless it was given; no placeholder chart.
  const preview = new Set(texts(designOf(c, scale).elements).concat(texts(c.elements)).map(textOf).filter((t) => !/^(\d{1,2}|[●–“])$/.test(t) && t.trim()));
  for (const t of ts) if (preview.has(textOf(t)) && !given.has(textOf(t))) out.push(`placeholder "${textOf(t).slice(0, 30)}" in ${t.name}`);
  for (const e of all) if (e.type === "chart" && e.series.some((s) => s.name === "Placeholder")) out.push(`placeholder chart ${e.name}`);
  // 2. Sizes: body text at least the recipe's body minimum, a kicker the kicker minimum and a supporting line the support
  // minimum (shown and talk decks, r1b), small text at least the caption minimum.
  for (const t of ts) {
    const s = Math.min(...t.paragraphs.flatMap((p) => p.runs.filter((x) => x.text.trim()).map((x) => x.size ?? 18)));
    // Small by design: furniture, the head band (y + h ≤ 64), sources, units, axes, credits (image-full's label).
    const shown = scaleOf(recipe) !== "read", fam = family(t.name), named = t.name === "label" && (c.id === "product-stage" || c.id === "screen-zoom");
    const small = c.kind === "furniture" || t.y + t.h <= 64 || SMALL.test(fam) || (SMALL_IN[c.id] ?? []).includes(t.name) || (c.id === "image-full" && t.name === "label") || (!shown && KICKER.test(fam) && !named);
    const kicker = shown && KICKER.test(fam) && !named && !small, support = shown && SUPPORT[c.id] === t.name;
    // A unit run is half its number by design (ko.unitScale): judge a number slot by its number.
    const judged = /^(metric-#|number|value-#|figure|price-#)$/.test(family(t.name)) ? sizeOf(t) : s;
    const [floor, what] = small ? [CAPTION_MIN, "caption"] : kicker ? [kbNum("type.kicker.min", recipe), "kicker"] : support ? [kbNum("type.support.min", recipe), "support"] : [bodyMin(recipe), "body"];
    if (judged < floor) out.push(`${t.name} ${judged}px under ${what} min ${floor}`);
  }
  // Focal size on a whole-slide layout with nothing but text (the recipe's focal minimum).
  // (Seven rows cannot all be focal: 7 × (64 × 1.25 + 8) = 616px, past the 592px content area.)
  const rows = new Set(ts.filter((t) => /^item-\d+$/.test(t.name)).map((t) => t.name)).size;
  if (c.kind === "slide" && rows < 7 && !all.some((e) => e.type === "image" || e.type === "chart" || e.type === "table")) {
    const big = Math.max(...ts.map(sizeOf));
    if (big < focalMin(recipe)) out.push(`focal ${big}px under ${focalMin(recipe)}`);
  }
  // 4. The key value is the focal point: bar-compare's values at least its title; before-after's two numbers at the
  // recipe's focal size (the first line of before / after).
  const named = (nm: string) => ts.find((t) => t.name === nm);
  if (c.id === "bar-compare") {
    const tt = named("title"), vs = ts.filter((t) => family(t.name) === "value-#");
    if (tt && vs.length && Math.max(...vs.map(sizeOf)) < sizeOf(tt)) out.push(`values ${Math.max(...vs.map(sizeOf))}px under the title's ${sizeOf(tt)}px`);
  }
  if (c.id === "before-after") for (const nm of ["before", "after"]) {
    const t = named(nm), first = t && Math.max(...t.paragraphs[0].runs.map((x) => x.size ?? 18));
    if (first !== undefined && first < focalMin(recipe)) out.push(`${nm}'s number ${first}px under focal ${focalMin(recipe)}`);
  }
  // 3. One row family, one size.
  const fams = new Map<string, number[]>();
  for (const t of ts) if (family(t.name) !== t.name) fams.set(family(t.name), [...(fams.get(family(t.name)) ?? []), sizeOf(t)]);
  for (const [f, sizes] of fams) if (new Set(sizes).size > 1) out.push(`family ${f} sizes ${[...new Set(sizes)].join("/")}`);
  // No text past its box (by the estimate: its lines at their size and line height; 4px of slack).
  for (const t of ts) { const k = ink(t, deck); if (k.h > t.h + 4 && !/^(page-number)$/.test(t.name)) out.push(`${t.name} overflows its box (${Math.round(k.h)} > ${t.h})`); }
  // r3 A1: one line of a slot's own type taller than its box overflows in the app's measure (1px slack) whatever the
  // text — the fit pass then says "shorten its text" and lint text-overflow fires. The estimate above allowed 4px and
  // let every 24px foot line with an 18px Hangul source (26.1px) through. A one-line height is exact, not estimated.
  const boxShort = new Set<string>();
  for (const e of all) { const need = lineTaller(e); if (need) { boxShort.add(e.id); out.push(`${e.name}: its box (${e.h}px) is shorter than one line of its type (${need}px)`); } }
  // 4. Inside the slide, no text over text.
  for (const e of all) if (e.type !== "group" && !e.rotation && (e.x < -1 || e.y < -1 || e.x + e.w > 1281 || e.y + e.h > 721)) out.push(`${e.name} outside the slide`);
  for (let i = 0; i < ts.length; i++) for (let j = i + 1; j < ts.length; j++) if (overlap(ink(ts[i], deck), ink(ts[j], deck))) out.push(`${ts[i].name} overlaps ${ts[j].name}`);
  // Lint (src/lint) finds nothing on the slide (an empty image slot aside: the sweep's picture is a 1px PNG).
  // Rules about fitting the recipe (word budget, furniture, focal size, hierarchy) count for the layouts the recipe's
  // beats name; any layout is checked against the rest. Left out everywhere: the sweep's 1 × 1 test picture
  // (image-slot, image-upscale), and accent-hues, which counts a theme's tinted surface (paper's #e9e1d2) as a second hue.
  const rec = KB_RECIPES.find((r) => r.id === recipe)!;
  const inBeat = c.id === "page-furniture" ? rec.furniture.pageNumber : c.id === "agenda-tracker" ? rec.furniture.sectionLabel : c.id === "deck-mark" ? rec.furniture.deckMark : rec.beats.some((b) => b.layouts.includes(c.id));
  const FIT = /^(furniture-mismatch|focal-size|weak-hierarchy|small-text)$/;
  // Left out as the content's, not the layout's: text-density (the word budget is the agent's to keep) and kpi-line (an
  // action title is the agent's sentence). A body layout's hierarchy and focal size depend on the slide title the agent
  // sets over it; they count for whole-slide layouts.
  for (const w of lintDeck(deck, { overflow: () => [...boxShort] })) {
    if (/^(image-slot|image-upscale|accent-hues|text-density|kpi-line)$/.test(w.rule) || (!inBeat && FIT.test(w.rule))) continue;
    if (!c.kind && w.rule === "focal-size") continue;
    // A section tracker's labels sit in the head band: lint's reading-size count takes them as reading text (reported).
    if (c.id === "agenda-tracker" && w.rule === "small-text") continue;
    // A source the agent left out (core fills) is the agent's to add.
    if (w.rule === "missing-source" && mode === "core") continue;
    out.push(`lint ${w.rule}: ${w.message.slice(0, 90)}`);
  }
  // 10. A chart a built-in draws follows the recipe as an added one does (r2 B6): its axis (rules.json chart.axis), its
  // value labels (chart.valueLabels; "all" is labels true) and its text at the scale's chart size (talk keeps 16px; show
  // 24 and read 18, the data role's largest in type-scale.json: a read chart's text as large as a table's 18px body).
  // r3 B13: shown and talk charts set their text at the reading floor (type.body.min: show 28, talk 22), and a chart of
  // five categories or fewer (CHART has two) labels every value and draws no grid (minimal becomes none).
  const DATA_SIZE = { show: 28, talk: 22, read: 18 };
  for (const e of all) if (e.type === "chart") {
    const l = kbModeOf("chart.valueLabels", recipe), few = scale !== "read" && e.categories.length <= 5 && e.series.length === 1;
    const axis0 = kbModeOf("chart.axis", recipe), want = { axis: few && axis0 === "minimal" ? "none" : axis0, labels: few || l === "all" ? true : l, size: DATA_SIZE[scale] };
    const got = { axis: e.axis ?? "full", labels: e.labels, size: e.fontSize ?? 16 };
    if (JSON.stringify(got) !== JSON.stringify(want)) out.push(`chart ${e.name} ${JSON.stringify(got)}, the recipe's ${JSON.stringify(want)}`);
  }
  // 8. Hangul is never set in the mono face.
  for (const t of ts) if (t.paragraphs.some((p) => p.runs.some((x) => x.font === "mono" && HANGUL.test(x.text)))) out.push(`${t.name} sets Hangul in mono`);
  // 6. Composition: the block centred in its area (unless placed by design) and reaching across the slide.
  if (!OFF_CENTRE[c.id] && c.kind !== "furniture") {
    // A shown deck's chart-focus heads the page with its takeaway (the talk design sets it beside the chart).
    const heads = new Set(HEADS[c.id] ?? (c.id === "chart-focus" && scale === "show" ? ["takeaway", "unit"] : ownsTitle(c, scale) ? ["title"] : []));
    // Furniture: the foot band's source lines and anything in the head band (y + h ≤ 64, as lint takes it).
    const foot = (e: Element) => /^(source|footnote|contact|page-number|section-label|deck-name|credit)$/.test(e.name) || e.y + e.h <= 64;
    const parts = all.filter((e) => e.type !== "group" && !foot(e) && !heads.has(e.name) && !(e.w >= 1200 && e.h >= 600));
    const boxes = parts.map((e) => (e.type === "text" ? ink(e, deck) : e));
    const headEls = ts.filter((t) => heads.has(t.name));
    // A body layout's room starts under the slide title as set (its ink, a 32px gap), not lower than y 176.
    const slideTitle = slide.elements.find((e): e is TextEl => e.type === "text" && e.name === "slide-title");
    // An own title (r3) is a slide title: the room starts 32px under its ink, as under the slide's.
    const top = headEls.length ? (ownsTitle(c, scale) ? Math.ceil(Math.max(...headEls.map((t) => ink(t, deck).y + ink(t, deck).h))) + 32 : Math.max(...headEls.map((t) => t.y + t.h)) + 24) : c.kind ? AREA.slide[0] : Math.max(AREA.body[0], slideTitle ? Math.ceil(ink(slideTitle, deck).y + ink(slideTitle, deck).h) + 32 : 0);
    const [, bottom] = c.kind ? AREA.slide : AREA.body;
    // 9. Short content carries the slide (r1b): a row of numbers, steps or dates fills at least half the room under the
    // title in ink (FILL_MIN of it in boxes) in shown and talk decks; a read deck keeps its dense scale.
    if (FILLS.has(c.id) && len === "short" && scale !== "read") {
      const b = union(parts), room = bottom - top;
      if (b.h < FILL_MIN * room) out.push(`fills ${Math.round(b.h)}px of the ${Math.round(room)}px room (under ${FILL_MIN})`);
    }
    if (boxes.length) {
      const b = union(boxes), mid = b.y + b.h / 2, want = (top + bottom) / 2;
      // A short block may sit lower, as a low-centred row reaching 70% of the height (y 504, lint vertical-balance); in a
      // read deck 77% (rules.json layout.balance.min: 0.77 × 720 = 554.4, so a block reaches y 555).
      // r3 B11: a single row of steps, dates or numbers in a shown or talk deck sits lower still, reaching 78% (y 560).
      const lowRow = ["process", "timeline-years", "metric-grid", "metric-grid-2"].includes(c.id) && scale !== "read";
      const reach = scale === "read" ? 555 : lowRow ? 560 : 504, low = c.kind ? want : Math.max(want, reach - b.h / 2);
      // r5 (W4) C1, C8: under a title (its own or the slide's) the block hangs from the rhythm under it (RHYTHM below the
      // room's top, on the 8px grid), dropping only as far as the balance line (y 504, a read deck's 555) needs.
      // Boxes, as the layout places them; a block too tall for the room may close the gap under the title (it ends at
      // the foot band).
      const titled = !c.kind && ((c.centre === "body" && (headEls.length > 0 || !!slideTitle)) || (FILLABLE.has(c.id) && ownsTitle(c, scale) && headEls.length > 0)), bx = union(parts);
      if (titled) {
        // Hung at the rhythm, or lowered no further than ending on the balance line (a block that runs to the foot band
        // has no room to choose).
        // The rhythm from the title's box (its lines as laid out), as the layouts take it.
        const rh = rhythmTop(headEls.length ? Math.max(...headEls.map((t) => t.y + t.h)) - 4 + 32 : top), line = scale === "read" ? 555 : 504, end = bx.y + bx.h;
        if ((bx.y < rh - 16 && end < 632) || (bx.y > rh + 16 && end > line + 16 && end < 600)) out.push(`block y ${Math.round(bx.y)}–${Math.round(end)}, not hung from the rhythm under the title (y ${rh}) nor ending on the balance line (y ${line})`);
      } else if (mid < want - BAND * (bottom - top) || mid > low + BAND * (bottom - top)) out.push(`block centre y ${Math.round(mid)} vs ${Math.round(want)} (±${Math.round(BAND * (bottom - top))})`);
      if (b.x + b.w < 0.4 * 1280) out.push(`block ends at x ${Math.round(b.x + b.w)}: the right 60% is empty`);
    }
  }
  return out;
}

/** Known limits, each with its reason (checked to still be needed: an entry that no longer fails fails the test). In a
 * shown deck a slide holds about 12 words (rules.json words.max.keynote); these fills go past that and the show scale's
 * smallest sizes then cannot hold them. */
const EXPECTED: [RegExp, string][] = [
  [/^bento \((keynote|launch)\/(typical|long|latin)\/all\): (tile-\d(-body)? outside the slide|block centre)/, "five described tiles (~25 words) at the show minimum (28px body) need ~560px of 472"],
  [/^section-panel \(\w+\/long\/all\): lint accent-area/, "the long fill puts 30+ words on a section opener: lint then takes it for a content slide (a section opener says a few words)"],
  [/^bento \((keynote|launch)\/(typical|long|latin)\/all\): lint off-canvas/, "as above: five described tiles at the show minimum"],
  [/^bento \(\w+\/long\/all\): (tile-\d(-\w+)? outside the slide|block centre|lint off-canvas)/, "a 1 × 1 tile holds about two lines of nine syllables; the long fill gives each tile ~30"],
  [/^pricing \(\w+\/long\/(all|core)\): tier-\d (overflows|overlaps)/, "a tier name holds 10 syllables (limits: tier-1..3); the long fill gives 17, which wraps past its box"],
  [/^label-list \((keynote|launch)\/(typical|long|latin)\/all\): (item-\d-body overflows|item-\d-body: its box \(\d+px\) is shorter than one line|lint text-overflow: "item-\d-body")/, "four points with descriptions (~20 words) at the show minimum exceed the 448px list room: the rows close up and each description's box ends under its line (the text is too long for the layout)"],
  [/^bento \((keynote|launch)\/long\/all\): tile-2-title (overflows|overlaps tile-2-body)/, "a 1 × 1 tile's title holds 12 syllables (limits: tile-n-title); the long fill's 17 wrap three lines at the show lead role's smallest (36px, type.support.min)"],
  [/^bar-compare \((keynote|launch)\/long\/all\): (sub-\d overflows|title overlaps sub-1|sub-\d overlaps sub-\d)/, "a sub-name holds 12 syllables (limits: sub-1..4); the long fill's 17 wrap at the reading floor (28px, type.kicker.min) where 18px captions once fitted"],
  [/^bento \((keynote|launch)\/\w+\/all\): lint weak-hierarchy/, "a bento under a slide title has four levels (slide title, hero title, tile titles, bodies): in a shown deck they cannot each step 2.5× apart; keynote and launch name bento for the recap, where it is the slide (put no title over it) or recap-grid serves"],
  [/^timeline-years \((keynote|launch|pitch|editorial|lesson)\/short\/core\): fills (252|246)px of the 448px room/, "two-character dates and events at their roles' largest still fill under 0.6: talk dates 112 (display, Hangul) → 140 + 20 + 32 + events 32 (lead) × 1.55 + 4 = 54 → 246px; show 104 → 130 + 52 + 44 × 1.5 + 4 = 70 → 252px. Larger would leave the scale"],
  [/^cover-image \(\w+\/long\/all\): credit overflows/, "a half-width cover's text column (x 80–696) shares its foot line with the presenter line: a credit there holds about 24 syllables; the long fill's 37 wrap (the photo half and the head band's label leave no other place)"],
  [/^pricing \((pitch|lesson)\/(typical|long)\/all\): lint weak-hierarchy: the figure "price-\d" is 56px, no larger than the title/, "three tiers' prices with a unit (\"39,000원\") fill a 293px column at 56px, the size the deck's own title takes in a talk deck (r4: titles share one size): lint calls them competing — two tiers, or a shorter price (\"3.9만 원\"), clear it"],
  [/^product-stage \((keynote|launch)\/long\/(all|core)\): kicker (overflows|overlaps label)/, "a kicker holds 12 syllables (limits: kicker); the long fill's 17 wrap at the show lead role's smallest (36px)"],
];
const RECIPES = KB_RECIPES.map((r) => ({ id: r.id, theme: r.themes[0] }));
const LAYOUTS = BUILTIN_COMPONENTS;
const record = (lines: object[]) => { if (process.env.SWEEP_OUT) appendFileSync(process.env.SWEEP_OUT, lines.map((l) => JSON.stringify(l) + "\n").join("")); };

const used = new Set<RegExp>();
describe("built-in sweep: every layout × recipe × content looks finished out of the box", () => {
  for (const c of LAYOUTS) {
    it(c.id, () => {
      const bad: string[] = [];
      for (const { id: recipe, theme } of RECIPES) for (const len of LENS) for (const mode of ["all", "core"] as Mode[]) {
        if (len === "latin" && mode === "core") continue;
        for (const v of check(c, recipe, len, mode, theme as ThemeId)) bad.push(`${recipe}/${len}/${mode}: ${v}`);
      }
      record(bad.map((b) => ({ component: c.id, violation: b })));
      const unexplained = bad.filter((b) => { const hit = EXPECTED.find(([re]) => re.test(`${c.id} (${b.replace(/: /, "): ")}`)); if (hit) used.add(hit[0]); return !hit; });
      expect(unexplained).toEqual([]);
    }, 20_000); // every recipe × length × mode in one test: ~5 s under a full parallel run on the Windows PC
  }
  it("every known limit is still met (an entry no violation needs any more is removed)", () => {
    expect(EXPECTED.filter(([re]) => !used.has(re)).map(([, why]) => why)).toEqual([]);
  });
});

// 7. Components compose: a body layout placed in report-page's body area (y 244) fits it and draws no second rule;
// kpi-verdict and report-page share one page head; every source sits in the foot band clear of the page number.
const RULE_NEAR = 40; // two horizontal rules closer than this read as one doubled rule (B8: 24px apart did)
describe("built-in sweep: composition with report-page and the foot band", () => {
  // The body layouts a report page takes (its use: "a chart or metric-grid at y 244"; tester B's spec-list, comparison).
  const BODY_IN_PAGE = ["metric-grid", "metric-grid-2", "metric-grid-4", "spec-list", "table-clean", "comparison", "process", "label-list", "timeline-years"];
  for (const recipe of ["report", "ir", "review"]) {
    it(`body layouts in report-page's body area (${recipe})`, () => {
      const bad: string[] = [];
      const theme = KB_RECIPES.find((r) => r.id === recipe)!.themes[0];
      for (const id of BODY_IN_PAGE) {
        const d0 = applyOps(newDeck(), [{ op: "setTheme", preset: theme, recipe }]);
        if (!d0.ok) throw new Error(d0.message);
        const page = applyOps(d0.deck, [{ op: "insertComponent", slide: 0, component: "report-page", text: { "section-label": "1. 3분기 실적", title: "핵심 실적", headline: "매출과 영업이익이 모두 두 자릿수로 늘었습니다", source: SOURCE.typical } }]);
        if (!page.ok) { bad.push(`${id}: report-page ${page.message}`); continue; }
        const c = BUILTIN_COMPONENTS.find((x) => x.id === id)!;
        const text: Record<string, string> = {};
        for (const s of slotsOf(c, "read")) if (isCore(c, s) && s !== "source") { const v = contentFor(id, s, "typical"); if (v !== undefined) text[s] = v; }
        const r = applyOps(page.deck, [{ op: "insertComponent", slide: 0, component: id, y: 244, text }]);
        if (!r.ok) { bad.push(`${id}: ${r.message}`); continue; }
        const all = walk(r.deck.slides[0].elements).map((x) => x.el);
        const rules = all.filter((e) => (e.type === "shape" && e.geometry === "line" && e.h === 0 && e.w > 200));
        for (const t of all) if (t.type === "table" && t.rules?.header) rules.push({ ...t, y: t.y + t.rows[0], h: 0 } as Element);
        for (let i = 0; i < rules.length; i++) for (let j = i + 1; j < rules.length; j++)
          if (Math.abs(rules[i].y - rules[j].y) < RULE_NEAR && overlap({ ...rules[i], h: 1 }, { ...rules[j], y: rules[i].y, h: 1 }, 0)) bad.push(`${id}: rules ${rules[i].name} y ${rules[i].y} and ${rules[j].name} y ${rules[j].y}`);
        const body = r.deck.slides[0].elements.at(-1)!;
        if (body.y + body.h > 656) bad.push(`${id}: runs to y ${Math.round(body.y + body.h)}, into the foot band (656)`);
        // r2: a row layout fills the page's body area (y 244–632) by itself: never above it or past it; rows that can open
        // (a spec list's four, a table's three body rows at up to 88px: 48 + 3 × 88 = 312 → y 556) reach its lower part.
        const parts = walk([body]).map((x) => x.el).filter((e) => e.type !== "group" && !/^(source|page-number)$/.test(e.name)), end = Math.max(...parts.map((e) => e.y + e.h));
        if (FILLABLE.has(id) && (Math.min(...parts.map((e) => e.y)) < 244 || end > 632)) bad.push(`${id}: block ${Math.min(...parts.map((e) => e.y))}–${end} outside the body area 244–632`);
        if ((id === "spec-list" || id === "table-clean") && end < 554) bad.push(`${id}: ends at y ${end}, short of 554`);
      }
      record(bad.map((b) => ({ component: "report-page+", violation: `${recipe}: ${b}` })));
      expect(bad).toEqual([]);
    });
  }
  // r4 (B9): lint vertical-balance's advice for a page that stops high is to give its body layout the body area (y 244,
  // h 388); a block laid out that way passes the rule it was given by, in every recipe, for every layout the advice names.
  it("a body layout given the body area (y 244, h 388) passes lint vertical-balance, in every recipe", () => {
    const bad: string[] = [];
    for (const { id: recipe, theme } of RECIPES) for (const id of FILLABLE) for (const len of ["short", "typical"] as Len[]) {
      const c = BUILTIN_COMPONENTS.find((x) => x.id === id)!;
      if (c.kind) continue;
      const read = scaleOf(recipe) === "read", d0 = applyOps(newDeck(), [{ op: "setTheme", preset: theme, recipe }]);
      if (!d0.ok) throw new Error(d0.message);
      const head = read ? { op: "insertComponent", slide: 0, component: "report-page", text: { "section-label": "1. 3분기 실적", title: "핵심 실적", headline: "매출과 영업이익이 모두 두 자릿수로 늘었습니다", source: SOURCE.typical } }
        : { op: "add", slide: 0, element: { type: "text", name: "slide-title", x: 80, y: 64, w: 1120, h: 72, paragraphs: [{ lineHeight: 1.3, runs: [{ text: HEAD_ALL.short, size: TITLE_SIZE(recipe), font: "heading" }] }] } };
      const text: Record<string, string> = {};
      for (const s of slotsOf(c, scaleOf(recipe))) if (isCore(c, s) && s !== "source") { const v = contentFor(id, s, len); if (v !== undefined) text[s] = v; }
      const r = applyOps(d0.deck, [head, { op: "insertComponent", slide: 0, component: id, y: 244, h: 388, text }]);
      if (!r.ok) { bad.push(`${recipe} ${id}: ${r.message}`); continue; }
      for (const w of lintDeck(r.deck).filter((x) => x.rule === "vertical-balance")) bad.push(`${recipe} ${id}/${len}: ${w.message.slice(0, 90)}`);
    }
    record(bad.map((b) => ({ component: "body-area", violation: b })));
    expect(bad).toEqual([]);
  });
  it("kpi-verdict and report-page share one page head (same sizes, same y)", () => {
    const bad: string[] = [];
    for (const recipe of ["report", "ir", "review"]) {
      const theme = KB_RECIPES.find((r) => r.id === recipe)!.themes[0];
      const d0 = applyOps(newDeck(), [{ op: "setTheme", preset: theme, recipe }]);
      if (!d0.ok) throw new Error(d0.message);
      const head = (id: string, text: Record<string, string>) => {
        const r = applyOps(d0.deck, [{ op: "insertComponent", slide: 0, component: id, text }]);
        if (!r.ok) { bad.push(`${recipe}: ${id} ${r.message}`); return []; }
        return texts(r.deck.slides[0].elements);
      };
      const page = head("report-page", { "section-label": "1. 3분기 실적", title: "매출", headline: "전년 대비 +12.7%, 5개 분기 중 가장 높음", source: SOURCE.typical });
      const kpi = head("kpi-verdict", { "section-label": "1. 3분기 실적", "metric-label": "매출", verdict: "전년 대비 +12.7%, 5개 분기 중 가장 높음", source: SOURCE.typical, chart: CHART });
      const pick = (ts: TextEl[], n: string) => ts.find((t) => t.name === n);
      for (const [a, b] of [["section-label", "section-label"], ["title", "metric-label"], ["headline", "verdict"], ["source", "source"]]) {
        const p = pick(page, a), k = pick(kpi, b);
        if (!p || !k) { bad.push(`${recipe}: ${a}/${b} missing`); continue; }
        if (p.y !== k.y || sizeOf(p) !== sizeOf(k)) bad.push(`${recipe}: report-page ${a} y ${p.y} ${sizeOf(p)}px vs kpi-verdict ${b} y ${k.y} ${sizeOf(k)}px`);
      }
    }
    record(bad.map((b) => ({ component: "page-head", violation: b })));
    expect(bad).toEqual([]);
  });
  it("every source or footnote sits in the foot band (y 656–700) clear of the page number, on the page number's baseline", () => {
    const bad: string[] = [];
    for (const c of BUILTIN_COMPONENTS) for (const recipe of KB_RECIPES.map((r) => r.id)) {
      const theme = KB_RECIPES.find((r) => r.id === recipe)!.themes[0];
      const { r } = insert(c, recipe, theme, "typical", "all");
      if (!r.ok) continue;
      const f = applyOps(r.deck, [{ op: "insertComponent", slide: 0, component: "page-furniture", text: { "section-label": "현황", "deck-name": "제안서" } }]);
      if (!f.ok) continue;
      const all = texts(f.deck.slides[0].elements);
      const pn = all.find((t) => t.name === "page-number")!;
      for (const s of all.filter((t) => /^(source|footnote)$/.test(t.name))) {
        if (s.y < 656 || s.y + s.h > 700) bad.push(`${c.id}/${recipe}: ${s.name} at y ${s.y}–${s.y + s.h}`);
        if (overlap(ink(s, f.deck), pn, 0)) bad.push(`${c.id}/${recipe}: ${s.name} runs into the page number`);
      }
      // r3 A1: one baseline. A one-line text's baseline sits at its top + (line height − ascent − descent) / 2 + ascent:
      // the same top, size, line height and face put every foot line on it (r2: the 14px mono number sat 6px above an
      // 18px source at the same top).
      const foot = all.filter((t) => /^(source|footnote|contact|page-number)$/.test(t.name));
      const key = (t: TextEl) => { const r = t.paragraphs[0].runs[0]; return `top ${t.y} size ${r.size} lh ${t.paragraphs[0].lineHeight} font ${r.font ?? "body"}`; };
      if (new Set(foot.map(key)).size > 1) bad.push(`${c.id}/${recipe}: foot lines on different baselines: ${foot.map((t) => `${t.name} ${key(t)}`).join("; ")}`);
    }
    record(bad.map((b) => ({ component: "foot", violation: b })));
    expect(bad).toEqual([]);
  });
});

// r3 A3: insertComponent y and h are honoured for every built-in, in every recipe (C7: a metric-grid's y 200, h 420 came
// back at its default place and height, and a later move took its source off the slide). With y alone the body's top is
// at y; with h the block lies inside y..y+h and fills FILL_MIN of it, or sits centred in it (±8) and the result says it
// falls short (or that it runs past, when its text needs more). Either way head- and foot-band furniture stays in its band.
describe("built-in sweep: insertComponent y and h", () => {
  const inBandBox = (e: Element) => e.y >= 620 ? e.y >= 656 && e.y + e.h <= 720 : e.y + e.h <= 64;
  const band = (e: Element) => /^(source|footnote|contact|page-number|section-label|deck-name|credit)$/.test(e.name) && e.type === "text" && (e.y >= 620 || e.y + e.h <= 64);
  for (const { id: recipe, theme } of RECIPES) it(recipe, () => {
    const bad: string[] = [];
    for (const c of LAYOUTS) for (const len of ["short", "typical"] as Len[]) {
      const { text } = insert(c, recipe, theme as ThemeId, len, "all");
      const d0 = applyOps(newDeck(), [{ op: "setTheme", preset: theme, recipe }]);
      if (!d0.ok) throw new Error(d0.message);
      const boxes: { y: number; h?: number }[] = FILLABLE.has(c.id) ? [{ y: 200, h: 420 }, { y: 300, h: 300 }, { y: 176, h: 448 }] : c.kind === "furniture" ? [] : [{ y: 240 }];
      for (const b0 of boxes) {
        const r = applyOps(d0.deck, [{ op: "insertComponent", slide: 0, component: c.id, ...b0, text }]), b = { ...b0 };
        if (!r.ok) { bad.push(`${c.id}/${len} ${JSON.stringify(b)}: ${r.message}`); continue; }
        const all = walk(r.deck.slides[0].elements).map((x) => x.el).filter((e) => e.type !== "group");
        // r5 C6: a body layout's own title stays on the title line; y and h are the box of the block under it (one that
        // starts above the title's end starts under it, keeping its bottom, and the result says so).
        const ownTitle = FILLABLE.has(c.id) && (TITLED.has(c.id) || takesTitle(c, scaleOf(recipe)));
        const parts = all.filter((e) => !band(e) && !(e.w >= 1200 && e.h >= 600) && !(ownTitle && e.name === "title")), bands = all.filter(band);
        const moved = (r.notes ?? []).find((n) => n.includes("above the end of its title"));
        if (moved && b.h !== undefined) { const at = Number(/starts at y (\d+)/.exec(moved)![1]); b.h -= at - b.y; b.y = at; }
        for (const e of bands) if (!inBandBox(e)) bad.push(`${c.id}/${len} ${JSON.stringify(b)}: ${e.name} left its band (y ${e.y})`);
        if (!parts.length) continue;
        const top = Math.min(...parts.map((e) => e.y)), bottom = Math.max(...parts.map((e) => e.y + e.h)), notes = r.notes ?? [];
        // A layout that fills the slide (a full-bleed photo or panel) stays in place, and the result says so.
        if (b.h === undefined) { if (Math.abs(top - b.y) > 0.5 && !notes.some((n) => n.includes("fills the slide"))) bad.push(`${c.id}/${len} y ${b.y}: body top at ${top}`); continue; }
        const over = bottom > b.y + b.h + 1 || top < b.y - 1;
        if (over && !notes.some((n) => n.includes("runs past"))) bad.push(`${c.id}/${len} ${JSON.stringify(b)}: block ${top}–${bottom} outside the box, unsaid`);
        if (!over && bottom - top < FILL_MIN * b.h) {
          // Hung from the box's top (r5 W4: centred, a short block floated between two empty bands), or lowered inside it
          // just enough to reach the balance line lint holds a page to (r4 B9).
          const reach = Math.ceil((kbNum("layout.balance.min", recipe) / 100) * 720);
          const lowered = top > b.y && bottom >= reach && bottom - reach < 8 && bottom <= b.y + b.h;
          if (Math.abs(top - b.y) > 8 && !lowered) bad.push(`${c.id}/${len} ${JSON.stringify(b)}: short block ${top}–${bottom} not hung from the box's top`);
          if (!notes.some((n) => n.includes("of the") && n.includes("box"))) bad.push(`${c.id}/${len} ${JSON.stringify(b)}: short block ${top}–${bottom} (${Math.round((bottom - top) / b.h * 100)}%), unsaid`);
        }
      }
    }
    record(bad.map((b) => ({ component: "y-h", violation: `${recipe}: ${b}` })));
    expect(bad).toEqual([]);
  });
});

// r4 (B8, B11, C1): a replace re-runs a placed component with the words it carries; with "size" too (lint role-size's
// advice). Every text keeps the run sizes a fresh insert gives it, as ratios of its largest run: a number's unit and a
// leading qualifier stay at half size, whatever the component.
describe("built-in sweep: insertComponent replace and size keep each text's run proportions", () => {
  const ratios = (els: Element[]) => Object.fromEntries(texts(els).map((t) => {
    const rs = t.paragraphs.flatMap((p) => p.runs).filter((r) => r.text.trim()), top = Math.max(...rs.map((r) => r.size ?? 18));
    return [t.name, rs.map((r) => `${r.text.trim()}:${Math.round(((r.size ?? 18) / top) * 100) / 100}`).join(" ")];
  }));
  for (const { id: recipe, theme } of RECIPES) it(recipe, () => {
    const bad: string[] = [];
    for (const c of LAYOUTS) {
      if (c.kind === "furniture") continue;
      const { r, text } = insert(c, recipe, theme as ThemeId, "typical", "all");
      if (!r.ok) continue;
      const g = r.deck.slides[0].elements.find((e) => e.type === "group" && e.name === c.id);
      if (!g || g.type !== "group") continue;
      const fresh = ratios(g.children);
      const again = applyOps(r.deck, [{ op: "insertComponent", slide: 0, component: c.id, replace: c.id, text: {} }]);
      if (!again.ok) { bad.push(`${c.id}: replace ${again.message}`); continue; }
      const kept = ratios((again.deck.slides[0].elements.find((e) => e.id === g.id) as GroupEl).children);
      for (const [k, v] of Object.entries(fresh)) if (kept[k] !== v) bad.push(`${c.id}: replace {} ${k} ${kept[k]} vs fresh ${v}`);
      if (!slotsOf(c, scaleOf(recipe)).includes("size")) continue;
      // The size a role is held at across slides: a step under the size the fresh insert chose for its main text.
      const top = Math.max(...texts(g.children).filter((t) => /^(metric-\d+|number|claim|line|name)$/.test(t.name)).map(sizeOf));
      const size = String(Math.max(24, top - 16));
      const capped = applyOps(r.deck, [{ op: "insertComponent", slide: 0, component: c.id, replace: c.id, text: { size } }]);
      const direct = applyOps(deckFor(recipe), [{ op: "insertComponent", slide: 0, component: c.id, text: { ...text, size } }]);
      if (!capped.ok || !direct.ok) { bad.push(`${c.id}: size ${capped.ok ? "" : capped.message} ${direct.ok ? "" : direct.message}`); continue; }
      const a = ratios((capped.deck.slides[0].elements.find((e) => e.id === g.id) as GroupEl).children), b = ratios((direct.deck.slides[0].elements.find((e) => e.type === "group") as GroupEl).children);
      for (const [k, v] of Object.entries(b)) if (a[k] !== v) bad.push(`${c.id}: replace size ${size} ${k} ${a[k]} vs fresh ${v}`);
    }
    record(bad.map((b) => ({ component: "replace", violation: `${recipe}: ${b}` })));
    expect(bad).toEqual([]);
  });
});

// r4 (C13): a title is laid out for the lines it draws on. The app's measuring pass (ai/fit.ts) checks an insert in real
// layout; here a stand-in for the renderer measures each text by the width estimate at its box's full width (no 6%
// margin) with its theme's advances, and the fitted insert is checked: a heading-face text (a title, a claim, a name, a
// number) whose box holds more lines than it draws on was laid out unlike its twin with the same line count (C13: one
// section slide of three).
describe("built-in sweep: titles are laid out for the lines they draw on", () => {
  const lineOf = (e: TextEl) => Math.max(...e.paragraphs.map((p) => Math.max(...p.runs.map((r) => r.size ?? 18)) * (p.lineHeight ?? 1.2)));
  const drawn = (e: TextEl, deck: Deck) => e.paragraphs.reduce((n, p) => {
    const r0 = p.runs.find((r) => r.text.trim()) ?? p.runs[0], size = Math.max(...p.runs.map((r) => r.size ?? 18));
    return n + textLines(p.runs.map((r) => r.text).join(""), size, e.w, () => runAdvances({ ...r0, size }, deck.theme));
  }, 0);
  const renderer: Measure = async (slide, theme, ids) => {
    const els = walk(slide.elements).map((n) => n.el).filter((e): e is TextEl => e.type === "text" && ids.includes(e.id));
    const deck = { theme } as Deck;
    return { overflow: new Set(els.filter((e) => drawn(e, deck) * lineOf(e) > e.h + 1).map((e) => e.id)), lines: new Map(els.map((e) => [e.id, drawn(e, deck)])) };
  };
  for (const { id: recipe, theme } of RECIPES) it(recipe, async () => {
    const bad: string[] = [];
    for (const c of LAYOUTS) for (const len of ["typical", "long"] as Len[]) {
      if (!c.build || c.kind === "furniture") continue;
      const { text } = insert(c, recipe, theme as ThemeId, len, "all");
      const op = { op: "insertComponent", slide: 0, component: c.id, text, images: Object.fromEntries(imageSlotsOf(c, scaleOf(recipe)).map((k) => [k, asset])) };
      const fitted = await fitInsert(deckFor(recipe), op, renderer);
      const r = applyOps(deckFor(recipe), [fitted.op]);
      if (!r.ok) continue;
      for (const e of texts(r.deck.slides[0].elements)) {
        if (!e.paragraphs.some((p) => p.runs.some((x) => x.font === "heading")) || e.paragraphs.length !== 1) continue;
        const n = drawn(e, r.deck), box = Math.floor((e.h - 4 + 2) / lineOf(e));
        if (box > n && box <= 4) bad.push(`${c.id}/${len}: ${e.name} draws on ${n} line${n > 1 ? "s" : ""} in a box laid out for ${box}`);
      }
    }
    record(bad.map((b) => ({ component: "lines", violation: `${recipe}: ${b}` })));
    expect(bad).toEqual([]);
  });
});

// r4 (C3): every body layout takes a title; within one recipe every one of them (and a read deck's report page) sets it
// at the same x, y, size, line height and face.
describe("built-in sweep: a recipe's titles share one place and style", () => {
  for (const { id: recipe } of RECIPES) it(recipe, () => {
    const scale = scaleOf(recipe), seen = new Map<string, string[]>();
    const key = (t: TextEl) => { const r = t.paragraphs[0].runs[0]; return `x ${t.x} y ${t.y} size ${r.size} lh ${t.paragraphs[0].lineHeight} font ${r.font ?? "body"}`; };
    for (const c of LAYOUTS.filter((x) => ownsTitle(x, scale))) {
      const text: Record<string, string> = { title: HEAD_ALL.typical };
      for (const s of slotsOf(c, scale)) if (isCore(c, s) && s !== "title") { const v = contentFor(c.id, s, "typical", scale === "show"); if (v !== undefined) text[s] = v; }
      const r = applyOps(deckFor(recipe), [{ op: "insertComponent", slide: 0, component: c.id, text, images: Object.fromEntries(imageSlotsOf(c, scale).map((k) => [k, asset])) }]);
      if (!r.ok) { seen.set(`fails: ${r.message}`, [c.id]); continue; }
      const t = texts(r.deck.slides[0].elements).find((e) => e.name === "title");
      const k = t ? key(t) : "no title";
      seen.set(k, [...(seen.get(k) ?? []), c.id]);
    }
    if (scale === "read") {
      const r = applyOps(deckFor(recipe), [{ op: "insertComponent", slide: 0, component: "report-page", text: { title: HEAD_ALL.typical, headline: "매출과 영업이익이 모두 늘었습니다" } }]);
      if (r.ok) { const t = texts(r.deck.slides[0].elements).find((e) => e.name === "title")!; seen.set(key(t), [...(seen.get(key(t)) ?? []), "report-page"]); }
    }
    expect([...seen].map(([k, ids]) => `${k}: ${ids.join(", ")}`).slice(1)).toEqual([]);
  });
});

// ---- named features of the r1 fix ----
const deckFor = (recipe: string) => {
  const r = applyOps(newDeck(), [{ op: "setTheme", preset: KB_RECIPES.find((x) => x.id === recipe)!.themes[0], recipe }]);
  if (!r.ok) throw new Error(r.message);
  return r.deck;
};
const insertOne = (recipe: string, op: object) => {
  const r = applyOps(deckFor(recipe), [{ op: "insertComponent", slide: 0, ...op }]);
  if (!r.ok) throw new Error(r.message);
  return walk(r.deck.slides[0].elements).map((x) => x.el);
};
/** Element names painted in the accent (a run, a fill or a stroke). */
const accented = (els: Element[]) => els.filter((e) => (e.type === "text" && e.paragraphs.some((p) => p.runs.some((r) => r.color === "accent1"))) || (e.type === "shape" && (e.fill === "accent1" || e.stroke?.color === "accent1"))).map((e) => e.name);

describe("r1: the author chooses the highlight (5)", () => {
  const cases: [string, Record<string, string>, string][] = [
    ["metric-grid", { "metric-1": "2곳", "label-1": "센터", "metric-2": "64대", "label-2": "차량", "metric-3": "3,200건", "label-3": "하루 배송" }, "focus"],
    ["metric-grid-4", { "metric-1": "2곳", "label-1": "센터", "metric-2": "64대", "label-2": "차량", "metric-3": "3,200건", "label-3": "배송", "metric-4": "87%", "label-4": "정시율" }, "focus"],
    ["agenda", { "item-1": "오늘", "item-2": "하는 일", "item-3": "효과", "item-4": "일정" }, "focus"],
    ["process", { "step-1": "연동", "step-2": "배차", "step-3": "전송" }, "focus"],
    ["timeline-years", { "year-1": "1–2주", "event-1": "연동", "year-2": "3–6주", "event-2": "파일럿", "year-3": "7–8주", "event-3": "평가" }, "current"],
  ];
  for (const [id, text, param] of cases) it(`${id}: ${param} picks the lit item, 0 lights none`, () => {
    const lit = accented(insertOne("pitch", { component: id, text: { ...text, [param]: "2" } }));
    expect(lit.length, `${id} lit ${lit}`).toBeGreaterThan(0);
    for (const nm of lit) expect(nm, id).toMatch(/-2$|^current-span$/);
    if (id === "timeline-years") expect(walk(applyOk(id, text, param, "2")).find((x) => x.el.name === "current-span")!.el.x).toBeGreaterThan(80);
    expect(accented(insertOne("pitch", { component: id, text: { ...text, [param]: "0" } })), id).toEqual([]);
  });
  const applyOk = (id: string, text: Record<string, string>, param: string, v: string) => {
    const r = applyOps(deckFor("pitch"), [{ op: "insertComponent", slide: 0, component: id, text: { ...text, [param]: v } }]);
    if (!r.ok) throw new Error(r.message);
    return r.deck.slides[0].elements;
  };
});

describe("r1: accent discipline in defaults (9)", () => {
  it("report-page's headline is in the text colour", () => {
    const els = insertOne("report", { component: "report-page", text: { title: "핵심 실적", headline: "매출이 12.7% 늘었습니다" } });
    expect(accented(els)).not.toContain("headline");
  });
  it("a metric label's first line (the name) is in the text colour, the rest muted", () => {
    const els = insertOne("report", { component: "metric-grid", text: { "metric-1": "148.2억", "label-1": "매출\n전년 131.5억 원 대비 +12.7%", "metric-2": "11.9억", "label-2": "영업이익\n+29.3%" } });
    const l = els.find((e) => e.name === "label-1") as TextEl;
    expect(l.paragraphs.map((p) => p.runs[0].color ?? "text")).toEqual(["text", "muted"]);
  });
  it("comparison of two equal options has no panel; recommend puts one option on a panel", () => {
    const text = { "left-title": "자체 구축", "left-1": "6개월", "left-2": "수억 원", "right-title": "루트온", "right-1": "2주", "right-2": "500만 원" };
    expect(insertOne("report", { component: "comparison", text }).some((e) => e.name === "right-panel")).toBe(false);
    expect(insertOne("report", { component: "comparison", text: { ...text, recommend: "2" } }).some((e) => e.name === "right-panel")).toBe(true);
  });
  it("section-panel follows the recipe's background rule: accent panel in a pitch deck, inverted elsewhere", () => {
    const panel = (recipe: string) => (insertOne(recipe, { component: "section-panel", text: { number: "01", title: "한결리빙 배송의 오늘" } }).find((e) => e.name === "panel") as { fill: string }).fill;
    expect(panel("pitch")).toBe("accent1");
    expect(panel("report")).toBe("text");
  });
  it("kpi-verdict's chart axis is the recipe's", () => {
    for (const recipe of ["report", "ir"]) {
      const chart = insertOne(recipe, { component: "kpi-verdict", text: { "metric-label": "매출", verdict: "+12.7%", chart: CHART } }).find((e) => e.type === "chart") as { axis?: string };
      expect(chart.axis, recipe).toBe(kbModeOf("chart.axis", recipe));
    }
  });
});
import { mode as kbModeOf } from "../kb";

describe("r1: photos and the statement payoff (10)", () => {
  for (const [id, recipe, text] of [["cover", "keynote", { title: "사라지는 밤", subtitle: "빛공해 이야기" }], ["cover", "pitch", { title: "아침 배차를 20분으로" }],
    ["statement-center", "keynote", { claim: "불을 끄면\n그날 밤 하늘이 돌아옵니다" }], ["closing-line", "keynote", { line: "오늘 밤, 불 하나 끄고\n하늘을 올려다보세요" }]] as [string, string, Record<string, string>][])
    it(`${id} (${recipe}) takes a photo behind the text with a scrim between`, () => {
      const els = insertOne(recipe, { component: id, text, images: { image: asset } });
      const img = els.findIndex((e) => e.type === "image"), scrim = els.findIndex((e) => e.name === "scrim"), txt = els.findIndex((e) => e.type === "text");
      expect(img, id).toBeGreaterThanOrEqual(0);
      expect(els[img]).toMatchObject({ x: 0, y: 0, w: 1280, h: 720 });
      expect(scrim).toBeGreaterThan(img);
      expect(txt).toBeGreaterThan(scrim);
    });
  it("statement-center draws the second paragraph of the claim in the accent", () => {
    const claim = insertOne("keynote", { component: "statement-center", text: { claim: "유럽·북미, 열에 여섯 이상\n은하수를 맨눈으로 못 봅니다" } }).find((e) => e.name === "claim") as TextEl;
    expect(claim.paragraphs.map((p) => p.runs[0].color ?? "text")).toEqual(["text", "accent1"]);
  });
  it("split-image inset stays inside the margins; the bleed variant keeps page furniture off the photo", () => {
    const inset = insertOne("pitch", { component: "split-image", text: { title: "아파트 단지 안 동선까지", body: "한국 주소 체계를 반영합니다", variant: "inset" }, images: { image: asset } }).find((e) => e.type === "image")!;
    expect(inset.x >= 640 && inset.x + inset.w <= 1200 && inset.y >= 72 && inset.y + inset.h <= 648, JSON.stringify(inset)).toBe(true);
    const r = applyOps(deckFor("pitch"), [{ op: "insertComponent", slide: 0, component: "split-image", text: { title: "아파트 단지 안 동선까지" }, images: { image: asset } },
      { op: "insertComponent", slide: 0, component: "page-furniture", text: { "section-label": "02 루트온이 하는 일", "deck-name": "한결리빙 제안" } }]);
    if (!r.ok) throw new Error(r.message);
    const all = walk(r.deck.slides[0].elements).map((x) => x.el), photo = all.find((e) => e.type === "image")!;
    for (const t of all.filter((e) => ["section-label", "deck-name", "page-number"].includes(e.name))) expect(overlap(t, photo, 0), t.name).toBe(false);
  });
});

describe("r1: layouts the recipes name (11)", () => {
  it("pricing: two or three tiers, the price the figure, the recommended one framed (no accent fill)", () => {
    const els = insertOne("pitch", { component: "pricing", text: { "tier-1": "월 이용", "price-1": "39,000원", "includes-1": "차량당 · 매월", "tier-2": "연 계약", "price-2": "35,100원", "includes-2": "10% 할인", "tier-3": "파일럿", "price-3": "무료", "includes-3": "첫 6주", recommended: "3" } });
    expect(els.filter((e) => /^price-\d$/.test(e.name))).toHaveLength(3);
    expect(els.find((e) => e.name === "frame-3")).toMatchObject({ stroke: { color: "text" } });
    expect(els.some((e) => e.type === "shape" && e.fill === "accent1")).toBe(false);
  });
  it("team-list: names and credentials without photos", () => {
    const els = insertOne("pitch", { component: "team-list", text: { "name-1": "김도윤 대표", "credential-1": "전 물류 대기업 배송 기획 9년", "name-2": "이서연 CTO", "credential-2": "경로 최적화 박사 · 논문 12편" } });
    expect(els.some((e) => e.type === "image")).toBe(false);
    expect(els.filter((e) => /^name-\d$/.test(e.name))).toHaveLength(2);
  });
});

describe("r1: number slots (12) and tables (13)", () => {
  it("Korean money and compound units keep their spacing and fit a hero number", () => {
    for (const [v, num, unit] of [["1,500만 원", "1,500", "만 원"], ["+7%p", "+7", "%p"], ["33%대", "33", "%대"]]) {
      const n = insertOne("pitch", { component: "hero-stat", text: { number: v, caption: "예상 유류비 절감, 매달" } }).find((e) => e.name === "number") as TextEl;
      expect(n.paragraphs[0].runs.map((r) => r.text), v).toEqual([num, unit]);
      expect(ink(n, deckFor("pitch")).w, v).toBeLessThanOrEqual(1120);
    }
    expect(getComponentLimit("hero-stat", "number")![0]).toBeGreaterThanOrEqual(8); // "1,500만 원" is 8
  });
  it("a text-heavy table gets column widths by its text", () => {
    const t = insertOne("pitch", { component: "table-clean", text: { table: TABLE } }).find((e) => e.type === "table") as { columns: number[] };
    // 기준 holds the longest text ("차량당 월 39,000원 × 64대"), 금액 the shortest figures: 기준 wider than 금액.
    expect(t.columns[1]).toBeGreaterThan(t.columns[2]);
    expect(t.columns.reduce((a, b) => a + b, 0)).toBe(1120);
  });
});
const getComponentLimit = (id: string, slot: string) => BUILTIN_COMPONENTS.find((c) => c.id === id)?.limits?.[slot];

// For the real-app render of the sweep (scratch tooling builds its decks from the same content).
export { contentFor, COUNT, HEAD_ALL, type Len };
