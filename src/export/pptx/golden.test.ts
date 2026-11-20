// Golden decks for `npm run check:pptx`. Writes only when COLABO_EXPORT_CHECK=1 so `npm test` stays pure.
// Per deck: <name>.pptx, <name>.json, and <name>-ref-N.html (our SlideView render, for side-by-side).
import { describe, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { mkdirSync, writeFileSync } from "node:fs";
import { DEFAULT_FROM, DeckSchema, EFFECTS_BY_KIND, newDeck, newSlide, type Animation, type Deck, type Element, type From, type Slide, type Transition } from "../../core/model";
import { anchors, merge, newTable } from "../../core/table";
import { newChart } from "../../core/chart";
import { SlideView } from "../../render/SlideView";
import { exportPptx, morphIds } from "./package";
import { splitsText } from "./slide";
import { normalize, walk } from "../../core/tree";
import { assetUrl, getAsset, putAsset } from "../../core/assets";
import { WIDE_PNG, TALL_PNG } from "../../core/fixtures/images";
import { writePdf } from "../pdf";
import { applyOps } from "../../core/ops";

declare const process: { env: Record<string, string | undefined> };
// pptx-check.mjs passes its output folder; run directly, the test writes where it expects by default.
const OUT = process.env.COLABO_EXPORT_CHECK_DIR ?? ".superpowers/export-check";

let n = 0;
const at = (x: number, y: number, w: number, h: number) => ({ id: `e${++n}`, name: `el ${n}`, x, y, w, h });
const text = (x: number, y: number, w: number, h: number, t: string, extra: Partial<Element & { type: "text" }> = {}): Element => ({
  ...at(x, y, w, h),
  type: "text",
  paragraphs: t.split("\n").map((line) => ({ runs: [{ text: line }] })),
  ...extra,
});

function textDeck(): Deck {
  const deck = newDeck();
  deck.theme.colors.accent2 = "#db2777";
  deck.slides = [
    {
      ...deck.slides[0],
      elements: [
        text(80, 60, 1120, 80, "", { paragraphs: [{ runs: [{ text: "Quarterly review", bold: true, size: 56 }] }] }),
        text(80, 170, 540, 200, "", {
          paragraphs: [
            { runs: [{ text: "Plain, " }, { text: "bold", bold: true }, { text: ", " }, { text: "italic", italic: true }, { text: ", " }, { text: "underline", underline: true }] },
            { runs: [{ text: "accent1 ", color: "accent1" }, { text: "accent2 ", color: "accent2" }, { text: "#16a34a", color: "#16a34a" }] },
            { runs: [{ text: "" }] },
            { runs: [{ text: "Tom & Jerry <tag> \"quoted\" it's 🎉🚀", size: 20 }] },
          ],
        }),
        text(660, 170, 540, 200, "", {
          paragraphs: [
            { runs: [{ text: "한글 문단입니다. 줄바꿈이 상자 너비에서 자연스럽게 일어나는지 확인합니다.", size: 28 }] },
            { align: "right", runs: [{ text: "오른쪽 정렬", color: "muted" }] },
          ],
        }),
        text(80, 420, 340, 220, "", { verticalAlign: "middle", paragraphs: [{ align: "center", runs: [{ text: "middle / centre" }] }] }),
        text(470, 420, 340, 220, "", { verticalAlign: "bottom", paragraphs: [{ align: "right", runs: [{ text: "bottom / right", size: 32 }] }] }),
        text(860, 420, 340, 220, "Rotated 15°\nopacity 0.5", { rotation: 15, opacity: 0.5 }),
      ],
      notes: "Speaker notes: mention Q3 & Q4 <growth>.\n한글 노트 줄.",
    },
  ];
  return DeckSchema.parse(deck);
}

// Design system v2 text: line height, weights other than 400/700 (static family names) and letter spacing.
function typeDeck(): Deck {
  const deck = newDeck();
  const lines = (lineHeight: number, t: string, run: object) => ({ lineHeight, runs: [{ text: t, ...run }] });
  deck.slides = [{
    ...deck.slides[0],
    elements: [
      text(80, 40, 1120, 220, "", { paragraphs: [lines(0.9, "Display 0.9 SemiBold", { size: 88, weight: 600, tracking: -20 }), lines(0.9, "tight lines −2%", { size: 88, weight: 600, tracking: -20 })] }),
      text(80, 280, 540, 400, "", { paragraphs: [
        lines(1.3, "여러 줄 한글 제목은 행간 1.3으로 넓게 둡니다", { size: 44, weight: 800 }),
        lines(1.5, "본문은 1.5. 굵기 500, 자간 0으로 씁니다. 줄이 넘어가면 간격이 보입니다.", { size: 24, weight: 500 }),
      ] }),
      text(660, 280, 540, 400, "", { paragraphs: [
        lines(1.0, "LABEL +8%", { size: 18, weight: 600, tracking: 80 }),
        lines(1.2, "Paperlogy 7 Bold 제목", { size: 40, font: "Paperlogy", bold: true }),
        lines(1.4, "Light 300 at 1.4, a long enough line to wrap once here", { size: 28, weight: 300 }),
      ] }),
    ],
  }];
  return DeckSchema.parse(deck);
}

// Design system v2: built-in layouts in two themes (heading fonts with their own Hangul weight, mono labels, units at
// half size, image layouts with empty slots, a highlighted chart), as an agent builds them.
function designDeck(preset: "noir" | "paper"): Deck {
  const ops: unknown[] = [{ op: "setTheme", preset }];
  const add = (component: string, text: Record<string, unknown>, title?: string) => {
    const i = ops.filter((o) => (o as { op: string }).op === "addSlide").length + 1;
    ops.push({ op: "addSlide" });
    if (title) ops.push({ op: "add", slide: i, element: { type: "text", name: "title", x: 80, y: 64, w: 1120, h: 80, paragraphs: [{ lineHeight: 1.3, runs: [{ text: title, size: 56, font: "heading", tracking: -10 }] }] } });
    ops.push({ op: "insertComponent", slide: i, component, text });
    if (title) ops.push({ op: "insertComponent", slide: i, component: "page-furniture", text: { "section-label": "Section", "deck-name": "Golden" } });
  };
  add("cover", { label: "2026 Conference", title: "Design system\n두 번째 판", subtitle: "Themes, layouts and type roles", "meta-left": "Colabo", "meta-right": "2026. 11" });
  add("statement", { claim: [{ runs: [{ text: "규칙은 한 장이 아니라 ", color: "muted" }, { text: "덱 전체를 봅니다" }] }], support: "Two-tone statement" });
  add("metric-grid", { "metric-1": "38%", "metric-2": "1.2억", "metric-3": "4.6×" }, "Numbers with half-size units");
  add("chart-focus", { takeaway: "D is the one that matters", chart: "Category\tValue\nA\t1\nB\t2\nC\t3\nD\t4" }, "A chart with one category highlighted");
  add("split-image", { title: "An empty image slot exports as its placeholder" });
  add("bento", {}, "Bento tiles, one in the accent");
  const r = applyOps(newDeck(), ops);
  if (!r.ok) throw new Error(`design deck op ${r.index}: ${r.message}`);
  r.deck.slides.shift();
  return DeckSchema.parse(r.deck);
}

function shapeDeck(): Deck {
  const deck = newDeck();
  const shape = (x: number, y: number, w: number, h: number, extra: Partial<Element & { type: "shape" }>): Element => ({
    ...at(x, y, w, h),
    type: "shape",
    geometry: "rect",
    ...extra,
  });
  const base = deck.slides[0];
  deck.slides = [
    {
      ...base,
      id: "s1",
      background: "surface",
      elements: [
        shape(60, 60, 260, 160, { fill: "accent1", paragraphs: [{ runs: [{ text: "rect", color: "bg" }] }] }),
        shape(360, 60, 260, 160, { geometry: "roundRect", fill: "#f59e0b", stroke: { color: "text", width: 4 }, paragraphs: [{ runs: [{ text: "roundRect r16" }] }] }),
        shape(660, 60, 260, 160, { geometry: "roundRect", radius: 60, fill: "bg", stroke: { color: "accent1", width: 8 } }),
        shape(960, 60, 260, 160, { geometry: "ellipse", fill: "#10b981", paragraphs: [{ runs: [{ text: "ellipse", bold: true }] }] }),
        shape(60, 280, 260, 200, { geometry: "triangle", fill: "#ef4444", stroke: { color: "text", width: 3 } }),
        shape(360, 280, 260, 200, { geometry: "line" }),
        shape(660, 280, 260, 200, { geometry: "line", stroke: { color: "accent1", width: 8 } }),
        shape(960, 300, 260, 160, { fill: "accent1", rotation: 30, opacity: 0.4, paragraphs: [{ runs: [{ text: "30° 40%" }] }] }),
        shape(60, 540, 1160, 4, { geometry: "line", stroke: { color: "muted", width: 2 } }),
        shape(60, 580, 400, 100, { stroke: { color: "#7c3aed", width: 2 }, paragraphs: [{ align: "left", runs: [{ text: "outline only, left text" }] }] }),
        shape(520, 580, 200, 100, { geometry: "roundRect", fill: "bg", shadow: { color: "#00000040", blur: 12, x: 0, y: 6 }, paragraphs: [{ runs: [{ text: "shadow" }] }] }),
        shape(760, 580, 120, 100, { geometry: "triangle", fill: "accent1", shadow: { color: "accent1", blur: 4, x: 6, y: -6 } }),
      ],
      notes: "",
    },
    {
      ...base,
      id: "s3",
      elements: [
        shape(60, 60, 360, 240, { geometry: "ellipse", fill: "accent1", paragraphs: [{ runs: [{ text: "ellipse with a longer label that wraps", color: "bg" }] }] }),
        shape(460, 60, 360, 240, { geometry: "triangle", fill: "#f59e0b", rotation: 10, paragraphs: [{ runs: [{ text: "triangle text", bold: true }] }] }),
        shape(860, 60, 360, 240, { geometry: "line", stroke: { color: "muted", width: 3 }, paragraphs: [{ runs: [{ text: "labelled line" }] }] }),
        shape(60, 400, 1160, 0, { geometry: "line", stroke: { color: "accent1", width: 0 } }),
        shape(60, 500, 1160, 0, { geometry: "line", stroke: { color: "muted", width: 2 }, paragraphs: [{ runs: [{ text: "flat labelled line" }] }] }),
        shape(1240, 360, 0, 300, { geometry: "line", stroke: { color: "accent1", width: 4 } }),
      ],
      notes: "",
    },
    { ...base, id: "s2", background: "#0f172a", elements: [text(80, 300, 1120, 120, "", { paragraphs: [{ align: "center", runs: [{ text: "Dark hex background", size: 64, color: "#f8fafc" }] }] })], notes: "" },
  ];
  return DeckSchema.parse(deck);
}

// Every effect × kind (every side for fly/wipe), all triggers with delays, an on-entry step, several
// animations on one element, split text boxes, every transition and side, and a morph pair.
function motionDeck(): Deck {
  const deck = newDeck();
  deck.theme.colors.accent2 = "#db2777"; // the morph hero's fill; without it the app draws the hero transparent
  const base = deck.slides[0];
  let k = 0;
  const anim = (target: string, p: Partial<Animation>): Animation => ({
    id: `a${++k}`, target, kind: "entrance", effect: "fade", trigger: "onClick", delay: 0, duration: 500, ...p,
  });
  const box = (i: number, label: string, geometry: "rect" | "ellipse" = "rect"): Element => ({
    ...at(40 + (i % 4) * 300, 40 + Math.floor(i / 4) * 220, 260, 160),
    type: "shape",
    geometry,
    fill: "accent1",
    paragraphs: [{ runs: [{ text: label, color: "bg" }] }],
  });
  const variants = (kind: "entrance" | "exit"): { effect: Animation["effect"]; from?: From }[] =>
    EFFECTS_BY_KIND[kind].flatMap((effect): { effect: Animation["effect"]; from?: From }[] =>
      effect === "fly" || effect === "wipe" ? (["top", "right", "bottom", "left"] as From[]).map((from) => ({ effect, from })) : [{ effect, from: undefined }],
    );
  const effectSlide = (id: string, kind: "entrance" | "exit"): Slide => {
    const elements = variants(kind).map((v, i) => box(i, `${v.effect}${v.from ? ` ${v.from}` : ""}`, i === 1 ? "ellipse" : "rect"));
    return {
      ...base,
      id,
      elements,
      animations: variants(kind).map((v, i) => anim(elements[i].id, { kind, effect: v.effect, ...(v.from && { from: v.from }), trigger: i % 3 === 2 ? "withPrevious" : "onClick" })),
    };
  };
  const emph = [box(0, "pulse"), box(1, "spin"), box(2, "grow"), box(3, "multi", "ellipse"), box(4, "long"), box(5, "after long"), box(6, "with chain")];
  const id = (i: number) => emph[i].id;
  const plain = (sid: string, label: string, transition: Transition, extra: Element[] = []): Slide => ({
    ...base,
    id: sid,
    elements: [text(80, 300, 1120, 120, "", { paragraphs: [{ align: "center", runs: [{ text: label, size: 48 }] }] }), ...extra],
    animations: [],
    transition,
  });
  const hero = (x: number, y: number, rotation: number): Element => ({
    id: `hero${x}`,
    name: "hero",
    type: "shape",
    geometry: "ellipse",
    x, y, w: 300, h: 200, rotation,
    fill: "accent2",
    paragraphs: [{ runs: [{ text: "morph me", color: "bg" }] }],
  });
  deck.slides = [
    effectSlide("entr", "entrance"),
    effectSlide("exit", "exit"),
    {
      ...base,
      id: "emph",
      elements: emph,
      animations: [
        // on-entry step: runs on slide start
        anim(id(0), { kind: "emphasis", effect: "pulse", trigger: "afterPrevious", delay: 200 }),
        anim(id(1), { kind: "emphasis", effect: "spin", trigger: "withPrevious", delay: 100, duration: 1000 }),
        anim(id(2), { kind: "emphasis", effect: "grow", trigger: "onClick" }),
        // several animations on one split element
        anim(id(3), { kind: "entrance", effect: "zoom" }),
        anim(id(3), { kind: "emphasis", effect: "pulse", trigger: "afterPrevious" }),
        anim(id(3), { kind: "exit", effect: "fade", trigger: "afterPrevious", delay: 300 }),
        // afterPrevious after a long item, with a withPrevious chain
        anim(id(4), { kind: "emphasis", effect: "spin", duration: 3000 }),
        anim(id(6), { kind: "emphasis", effect: "grow", trigger: "withPrevious", delay: 100 }),
        anim(id(6), { kind: "emphasis", effect: "pulse", trigger: "withPrevious", delay: 200 }),
        anim(id(5), { kind: "emphasis", effect: "pulse", trigger: "afterPrevious", delay: 250 }),
      ],
    },
    {
      // A nested group animated as one: its shapes come in together.
      ...base,
      id: "grp",
      elements: [
        {
          ...at(80, 80, 0, 0),
          name: "cards",
          type: "group",
          children: [
            box(0, "card 1"),
            { ...at(0, 0, 0, 0), name: "inner", type: "group", children: [box(1, "card 2", "ellipse"), box(2, "card 3")] },
          ],
        },
      ],
      animations: [anim("e-cards", { kind: "entrance", effect: "fly", from: "left" }), anim("e-cards", { kind: "emphasis", effect: "pulse", trigger: "afterPrevious" })],
    },
    plain("t-fade", "fade", { effect: "fade", duration: 700 }),
    ...(["top", "right", "bottom", "left"] as From[]).map((from) => plain(`t-push-${from}`, `push from ${from}`, { effect: "push", duration: 400, from })),
    ...(["top", "right", "bottom", "left"] as From[]).map((from) => plain(`t-wipe-${from}`, `wipe from ${from}`, { effect: "wipe", duration: 1200, from })),
    plain("m-1", "morph from", { effect: "none", duration: 0 }, [hero(100, 100, 0), box(6, "leaves")]),
    plain("m-2", "morph to", { effect: "morph", duration: 1000 }, [hero(800, 400, 30), box(4, "enters")]),
  ];
  // Group boxes as core keeps them (the union of the children), and a stable id for the animation targets.
  const grp = deck.slides.find((s) => s.id === "grp")!;
  grp.elements[0].id = "e-cards";
  grp.elements = normalize(grp.elements);
  return DeckSchema.parse(deck);
}


async function imageDeck(): Promise<Deck> {
  const deck = newDeck();
  const ids = await Promise.all([putAsset(WIDE_PNG),putAsset(TALL_PNG)]);
  deck.slides[0].elements = ids.flatMap((assetId,row) => (["cover","contain","fill","cover"] as const).flatMap((fit,col): Element[] => {
    const x=60+col*300,y=80+row*320;
    return [text(x,y-35,240,30,`${row?"Tall":"Wide"} ${col===3?"crop":fit}`),{
      ...at(x,y,240,220),type:"image",assetId,fit,
      ...(col===3 && {crop:{l:0.15,t:0.1,r:0.05,b:0.15},rotation:10,opacity:0.6}),
    }];
  }));
  const contained: Element[] = [];
  for (const [i, assetId] of [ids[0], ids[0], ids[1], ids[1]].entries()) {
    const x = i % 2 ? 700 : 60, y = i < 2 ? 100 : 420;
    const w = i < 2 ? 320 : 160, h = i < 2 ? 160 : 240;
    const crop = i < 2 ? {l:0.5,t:0,r:0,b:0} : {l:0,t:0.5,r:0,b:0};
    contained.push(
      text(x,y-40,480,30,`${i<2?"Left half removed":"Top half removed"}${i%2?", rotated / translucent":""}`),
      {...at(x,y,w,h),type:"shape",geometry:"rect",fill:"surface"},
      {...at(x,y,w,h),type:"image",assetId,fit:"contain",crop,...(i%2 && {rotation:15,opacity:0.6})},
    );
  }
  deck.slides.push({...deck.slides[0],id:"cropped-contain",elements:contained});
  return DeckSchema.parse(deck);
}

function tableDeck(): Deck {
  const d=newDeck();d.theme.fonts.body="Arial";
  const t=newTable(4,4,1040,400);t.x=120;t.y=180;t.name="Quarterly table";
  t.columns=[280,260,260,240];t.rows=[100,100,100,100];
  t.cells=t.cells.map((row,r)=>row.map((cell,c)=>({...cell,fill:r===0?"accent1":r%2?"surface":"bg",verticalAlign:r===0?"middle":"top",paragraphs:[{runs:[{text:r===0?["Region","Q1","Q2","Total"][c]:c===0?["North","South","Summary"][r-1]:`${r*10+c}`,color:r===0?"bg":"text",bold:r===0}]}]})));
  const m=merge(t,1,0,2,1);m.cells[1][0].paragraphs=[{runs:[{text:"Merged 2×2",bold:true}]},{runs:[{text:"Native editable cells",color:"muted"}]}];
  d.slides[0].elements=[text(120,70,1040,70,"Tables",{paragraphs:[{runs:[{text:"Regional results",size:48,bold:true}]}]}),m];
  // A ruled table as add gives one (header, rules by role, figures right, a total row, outer columns flush) and the
  // table-clean component filled from tab-separated rows, with one row on a surface fill.
  const ruled=applyOps(newDeck(),[{op:"add",slide:0,element:{type:"table",name:"Ruled table",x:80,y:200,columns:[480,200,200,240],rows:[48,56,56,56,56],
    cells:[["Item","2025","2026","Change"],["Revenue","1,180","1,284","+8.8%"],["Cost","868","922","+6.2%"],["Margin","6.9%","6.8%","−0.1%p"],["Total","2,048","2,206","+7.7%"]].map((r)=>r.map((t)=>({verticalAlign:"middle",paragraphs:[{runs:[{text:t}]}]})))}},
    {op:"addSlide"},{op:"insertComponent",slide:1,component:"table-clean",text:{table:"Region\tQ1\tQ2\tQ3\nNorth\t12\t18\t15\nSouth\t9\t11\t14\nTotal\t21\t29\t29",source:"Source: sales ledger"}},
    {op:"updateCell",slide:1,target:"table",row:2,col:0,props:{fill:"surface"}}]);
  if(!ruled.ok) throw new Error(ruled.message);
  d.slides=[d.slides[0],...ruled.deck.slides.map((s)=>({...s,elements:[text(80,70,1120,70,"Ruled",{paragraphs:[{runs:[{text:"Ruled table",size:48,bold:true}]}]}),...s.elements]}))];
  return DeckSchema.parse(d);
}

function chartDeck(): Deck {
  const d = newDeck();
  d.theme.colors.accent2 = "#0d9488";
  const c = (x: number, y: number, name: string, over: Partial<Element & { type: "chart" }>): Element => ({ id: `e${++n}`, name, x, y, ...newChart(), w: 560, h: 280, ...over } as Element);
  const quarters = ["Q1", "Q2", "Q3", "Q4"];
  const first = { ...d.slides[0], elements: [
    c(60, 60, "Columns", { categories: quarters, series: [{ name: "2025", values: [12, 18, 15, 22] }, { name: "2026", values: [14, 21, -4, 26] }], labels: true }),
    c(660, 60, "Bars", { horizontal: true, categories: ["North", "South", "East"], series: [{ name: "Units", values: [40, 25, 33] }] }),
    c(60, 380, "Line", { kind: "line", categories: quarters, series: [{ name: "Visitors", values: [1.2, 1.8, 1.6, 2.4] }] }),
  ] };
  const second = { ...newSlide(), elements: [
    c(60, 160, "Pie", { kind: "pie", categories: ["Product", "Services", "Other"], series: [{ name: "Revenue", values: [60, 30, 10] }], labels: true }),
    c(660, 160, "Donut", { kind: "pie", donut: true, categories: ["Yes", "No"], series: [{ name: "Answers", values: [72, 28] }] }),
  ] };
  d.slides = [first, second];
  return DeckSchema.parse(d);
}

// Design system v3 charts: a series highlight (line and bar), several lines named at their ends with values, value
// labels under a lower line, horizontal bars with labels and a legend. The plot area is placed by hand from the app's
// geometry, so the LibreOffice render and the ref render should put bars and lines in the same place.
function chartLayoutDeck(): Deck {
  const d = newDeck();
  d.theme.colors.accent2 = "#0d9488";
  const c = (x: number, y: number, name: string, over: Partial<Element & { type: "chart" }>): Element => ({ id: `e${++n}`, name, x, y, ...newChart(), w: 560, h: 300, ...over } as Element);
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun"];
  d.slides = [{ ...d.slides[0], elements: [
    c(40, 40, "Series highlight", { kind: "line", categories: months, series: [{ name: "Plan", values: [10, 12, 14, 16, 18, 20] }, { name: "Actual", values: [8, 13, 15, 19, 22, 27] }, { name: "Last year", values: [6, 8, 9, 11, 12, 14] }], highlight: ["Actual"] }),
    c(680, 40, "End labels", { kind: "line", categories: months, series: [{ name: "Seoul", values: [42, 45, 44, 50, 53, 55] }, { name: "Busan", values: [30, 33, 38, 41, 47, 54] }], labels: true }),
    c(40, 380, "Bar series", { categories: ["Q1", "Q2", "Q3", "Q4"], series: [{ name: "2024", values: [12, 15, 14, 18] }, { name: "2025", values: [14, 18, 17, 24] }, { name: "2026", values: [16, 21, 19, 29] }], highlight: ["2026"], labels: true }),
    c(680, 380, "Bars labelled", { horizontal: true, categories: ["Air conditioners", "Fridges", "Washers", "Other"], series: [{ name: "Units", values: [486, 352, 241, 87] }], labels: true, highlight: ["Fridges"] }),
  ] }];
  return DeckSchema.parse(d);
}

// Design system v2 media: rounded and ellipse-masked pictures with crop and fit, a stroke, empty image slots,
// highlighted bar and line categories, and slide-number fields (numbers 1–3, as core keeps them).
async function mediaDeck(): Promise<Deck> {
  const d = newDeck();
  const [wide, tall] = await Promise.all([putAsset(WIDE_PNG), putAsset(TALL_PNG)]);
  const img = (x: number, y: number, w: number, h: number, over: Partial<Element & { type: "image" }>): Element => ({ ...at(x, y, w, h), type: "image", fit: "cover", ...over } as Element);
  const page = (i: number): Element => text(1120, 668, 80, 24, "", { paragraphs: [{ align: "right", runs: [{ text: String(i + 1), field: "slideNumber", size: 16, color: "muted" }] }] });
  const c = (x: number, y: number, name: string, over: Partial<Element & { type: "chart" }>): Element => ({ id: `e${++n}`, name, x, y, ...newChart(), w: 560, h: 280, ...over } as Element);
  const quarters = ["Q1", "Q2", "Q3", "Q4"];
  d.slides = [
    { ...newSlide(), id: "pictures", elements: [
      text(60, 30, 400, 30, "radius 24, crop, cover / ellipse, crop / radius 16, contain / stroke"),
      img(60, 80, 280, 200, { assetId: wide, radius: 24, crop: { l: 0.1, t: 0.1, r: 0.2, b: 0 } }),
      img(380, 80, 200, 200, { assetId: tall, mask: "ellipse", crop: { l: 0, t: 0.2, r: 0, b: 0.2 } }),
      img(620, 80, 280, 200, { assetId: tall, fit: "contain", radius: 16 }),
      img(940, 80, 280, 200, { assetId: wide, radius: 12, stroke: { color: "muted", width: 2 } }),
      text(60, 330, 400, 30, "empty slots"),
      img(60, 380, 360, 240, { radius: 8 }),
      img(480, 380, 240, 240, { mask: "ellipse" }),
      page(0),
    ] },
    { ...newSlide(), id: "highlight", elements: [
      c(60, 60, "Highlighted column", { categories: quarters, series: [{ name: "Revenue", values: [12, 18, 15, 26] }], highlight: ["Q4"], labels: true }),
      c(660, 60, "Highlighted bars", { horizontal: true, categories: ["North", "South", "East"], series: [{ name: "Units", values: [40, 25, 33] }], highlight: ["South"] }),
      c(60, 380, "Highlighted line", { kind: "line", categories: quarters, series: [{ name: "Visitors", values: [1.2, 1.8, 1.6, 2.4] }], highlight: ["Q2", "Q4"] }),
      c(660, 380, "Two series", { categories: quarters, series: [{ name: "2025", values: [12, 18, 15, 22] }, { name: "2026", values: [14, 21, 4, 26] }], highlight: ["Q4"] }),
      page(1),
    ] },
    { ...newSlide(), id: "third", elements: [text(80, 300, 1120, 80, "Third slide: the field reads 3"), page(2)] },
  ];
  return DeckSchema.parse(d);
}

// Design system v3: chart axis modes and sparse value labels at a larger text size, a framed table column, and
// shown-deck layouts inserted through the ops (keynote recipe) with a step run.
function v3Deck(): Deck {
  const quarters = ["3Q25", "4Q25", "1Q26", "2Q26", "3Q26"], values = [79, 81, 80, 86, 93];
  const c = (x: number, y: number, name: string, over: Partial<Element & { type: "chart" }>): Element => ({ id: `e${++n}`, name, x, y, ...newChart(), w: 560, h: 280, categories: quarters, series: [{ name: "Revenue", values }], highlight: ["3Q26"], ...over } as Element);
  const charts = { ...newSlide(), id: "axes", elements: [
    c(60, 60, "No axis, ends", { axis: "none", labels: "ends" }),
    c(660, 60, "Grid only, focus", { axis: "minimal", labels: "focus" }),
    c(60, 380, "No axis, 24px", { axis: "none", labels: "focus", fontSize: 24 }),
    c(660, 380, "Horizontal, no axis", { horizontal: true, axis: "none", labels: "ends" }),
  ] };
  let d: Deck = { ...newDeck(), slides: [charts] };
  const r = applyOps(d, [
    { op: "addSlide" },
    { op: "add", slide: 1, element: { type: "table", name: "Framed column", x: 80, y: 200, columns: [400, 240, 240, 240], rows: [48, 56, 56, 56],
      cells: [["Item", "2Q26", "3Q26", "YoY"], ["Revenue", "2,210", "2,341", "+6%"], ["Cost", "1,318", "1,377", "+4%"], ["Profit", "178", "197", "+11%"]].map((row) => row.map((t) => ({ paragraphs: [{ runs: [{ text: t }] }] }))),
      emphasisColumn: { index: 2 } } },
    { op: "setTheme", recipe: "keynote" },
    { op: "addSlide" },
    { op: "insertComponent", slide: 2, component: "hero-stat", text: { number: "71%", caption: "Decks that repeated a layout", footnote: "Source: 310 beta decks" } },
    { op: "addSlide" },
    { op: "insertComponent", slide: 3, component: "focus-list", text: { "item-1": "Cover", "item-2": "Number", "item-3": "Close", focus: "1" } },
    { op: "stepRun", slide: 3, steps: [{ focus: ["item-1"] }, { focus: ["item-2"] }], transition: "morph" },
  ]);
  if (!r.ok) throw new Error(r.message);
  d = r.deck;
  return DeckSchema.parse(d);
}

// Round r1: list paragraphs (bullets, dashes, numbers) in a text box and a shape, and value-label formats (decimals,
// a signed percent with the real minus, a prefix, every series labelled) beside the same chart unformatted.
function r1Deck(): Deck {
  const quarters = ["1Q", "2Q", "3Q"];
  const c = (x: number, y: number, name: string, over: Partial<Element & { type: "chart" }>): Element => ({ id: `e${++n}`, name, x, y, ...newChart(), w: 560, h: 280, categories: quarters, series: [{ name: "Revenue", values: [131.5, 141, 128.4] }], labels: true, ...over } as Element);
  const charts = { ...newSlide(), id: "formats", elements: [
    c(60, 60, "As typed", {}),
    c(660, 60, "One decimal", { format: { decimals: 1, suffix: "억" } }),
    c(60, 380, "Signed percent", { series: [{ name: "Growth", values: [6.6, 4.1, -1.4] }], format: { decimals: 1, suffix: "%", sign: true } }),
    c(660, 380, "Every series", { series: [{ name: "2025", values: [12, 18, 15] }, { name: "2026", values: [14, 21, 19] }], highlight: ["2026"], labels: "all", format: { prefix: "$", decimals: 0 } }),
  ] };
  const r = applyOps({ ...newDeck(), slides: [charts] }, [
    { op: "addSlide" },
    { op: "add", slide: 1, element: { type: "text", name: "Bullets", x: 80, y: 80, w: 540, h: 300, paragraphs: [
      { list: "bullet", lineHeight: 1.6, runs: [{ text: "원재료비 비중이 2.3%p 올라 영업이익률 하락의 대부분을 설명함", size: 24 }] },
      { list: "bullet", lineHeight: 1.6, runs: [{ text: "Labour cost fell by the same amount", size: 24 }] },
      { list: "dash", lineHeight: 1.6, runs: [{ text: "대시 항목", size: 24, color: "muted" }] }] } },
    { op: "add", slide: 1, element: { type: "text", name: "Numbers", x: 680, y: 80, w: 520, h: 300, paragraphs: [
      { list: "number", runs: [{ text: "예산 승인", size: 28 }] }, { list: "number", runs: [{ text: "공동구매 계약", size: 28 }] }, { list: "number", runs: [{ text: "Review", size: 28 }] }] } },
    { op: "add", slide: 1, element: { type: "shape", name: "Listed shape", geometry: "rect", x: 80, y: 440, w: 1120, h: 200, fill: "surface", verticalAlign: "top", paragraphs: [
      { list: "bullet", align: "left", runs: [{ text: "Inside a shape, with its inset", size: 24 }] }, { list: "number", align: "left", runs: [{ text: "첫째", size: 24 }] }] } },
  ]);
  if (!r.ok) throw new Error(r.message);
  return DeckSchema.parse(r.deck);
}

// Design system v3 depth: gradients on a background, shapes (linear three-stop, radial with alpha) and a text run;
// a greyscale picture with a shadow beside the same picture plain, and a scrim over a picture under text.
async function depthDeck(): Promise<Deck> {
  const [wide] = await Promise.all([putAsset(WIDE_PNG)]);
  const lin = { kind: "linear", angle: 0, stops: [{ color: "#2563eb", pos: 0 }, { color: "#22c55e", pos: 0.5 }, { color: "#f59e0b", pos: 1 }] } as const;
  const d = applyOps(newDeck(), [
    { op: "updateSlide", slide: 0, props: { background: { kind: "linear", angle: 270, stops: [{ color: "#ffffff", pos: 0 }, { color: "#cbd5e1", pos: 1 }] } } },
    { op: "add", slide: 0, element: { type: "shape", name: "Linear three stops", geometry: "rect", x: 60, y: 60, w: 560, h: 240, fill: lin } },
    { op: "add", slide: 0, element: { type: "shape", name: "Radial glow", geometry: "ellipse", x: 660, y: 60, w: 560, h: 240, fill: { kind: "radial", stops: [{ color: "#2563eb", pos: 0, alpha: 0.8 }, { color: "#2563eb", pos: 0.7, alpha: 0 }] } } },
    { op: "add", slide: 0, element: { type: "text", name: "Gradient text", x: 60, y: 380, w: 1160, h: 200, paragraphs: [{ runs: [{ text: "Gradient 글자", size: 120, bold: true, color: lin }] }] } },
    { op: "addSlide", background: { kind: "radial", stops: [{ color: "#f8fafc", pos: 0 }, { color: "#94a3b8", pos: 1 }] } },
    { op: "add", slide: 1, element: { type: "image", name: "Greyscale with shadow", assetId: wide, x: 60, y: 80, w: 520, h: 260, fit: "cover", radius: 12, grayscale: true, shadow: { color: "#00000080", blur: 24, x: 0, y: 12 } } },
    { op: "add", slide: 1, element: { type: "image", name: "Colour", assetId: wide, x: 700, y: 80, w: 520, h: 260, fit: "cover", radius: 12 } },
    { op: "add", slide: 1, element: { type: "image", name: "Under scrim", assetId: wide, x: 60, y: 400, w: 1160, h: 280, fit: "cover" } },
    { op: "add", slide: 1, element: { type: "shape", name: "Scrim", geometry: "rect", x: 60, y: 400, w: 1160, h: 280, fill: { kind: "linear", angle: 90, stops: [{ color: "#000000", pos: 0, alpha: 0.9 }, { color: "#000000", pos: 1, alpha: 0 }] } } },
    { op: "add", slide: 1, element: { type: "text", name: "On the scrim", x: 100, y: 580, w: 1000, h: 80, paragraphs: [{ runs: [{ text: "Text on a scrim", size: 48, bold: true, color: "#ffffff" }] }] } },
  ]);
  if (!d.ok) throw new Error(d.message);
  return DeckSchema.parse(d.deck);
}

const defaultFrom = (table: Partial<Record<string, From>>, effect: string, from?: From) => from ?? table[effect];

// The LibreOffice check verifies LibreOffice's reading of the export, not these helpers (unit-tested).
/** What scripts/pptx-check.mjs should find after a LibreOffice round trip, per slide: the exported
 * name, effect and trigger of each animated shape (split text boxes run withPrevious), the transition with
 * its resolved side, and the "!!" morph names. */
function expected(deck: Deck) {
  const morph = morphIds(deck);
  return deck.slides.map((slide, i) => {
    const name = (e: Element) => (morph[i].has(e.id) ? `!!${e.name}` : e.name);
    const t = slide.transition;
    return {
      transition: { effect: t.effect, from: defaultFrom(DEFAULT_FROM.transition, t.effect, t.from) },
      tables: walk(slide.elements).filter((n)=>n.el.type==="table").map((n)=>({name:n.el.name,rows:n.el.type==="table"?n.el.rows.length:0,cols:n.el.type==="table"?n.el.columns.length:0,merges:n.el.type==="table"?anchors(n.el).filter((a)=>(a.cell.rowSpan??1)>1||(a.cell.colSpan??1)>1).map((a)=>({rows:a.cell.rowSpan??1,cols:a.cell.colSpan??1})):[]})),
      charts: walk(slide.elements).flatMap(({ el }) => el.type === "chart" ? [{ name: el.name, kind: el.kind === "pie" && el.donut ? "donut" : el.kind }] : []),
      groups: walk(slide.elements).filter((n) => n.el.type === "group").map((n) => name(n.el)), // a morphed group exports as !!name
      morphNames: slide.elements.filter((e) => morph[i].has(e.id)).flatMap((e) => [name(e), ...(splitsText(e) ? [`${name(e)} text`] : [])]),
      shapes: slide.animations.flatMap((a) => {
        const e = slide.elements.find((x) => x.id === a.target)!;
        const row = { name: name(e), kind: a.kind, effect: a.effect, from: defaultFrom(DEFAULT_FROM.animation, a.effect, a.from), trigger: a.trigger };
        return splitsText(e) ? [row, { ...row, name: `${row.name} text`, trigger: "withPrevious" }] : [row];
      }),
    };
  });
}

describe.skipIf(process.env.COLABO_EXPORT_CHECK !== "1")("golden PPTX decks", () => {
  it("writes golden decks", async () => {
    mkdirSync(OUT, { recursive: true });
    for (const [name, deck] of [["text", textDeck()], ["type", typeDeck()], ["shapes", shapeDeck()], ["motion", motionDeck()], ["images", await imageDeck()], ["tables", tableDeck()], ["charts", chartDeck()], ["chart-layout", chartLayoutDeck()], ["media", await mediaDeck()], ["design-noir", designDeck("noir")], ["design-paper", designDeck("paper")], ["design-v3", v3Deck()], ["depth", await depthDeck()], ["r1", r1Deck()]] as const) {
      writeFileSync(`${OUT}/${name}.pptx`, exportPptx(deck));
      writeFileSync(`${OUT}/${name}.json`, JSON.stringify({ ...deck, expect: expected(deck) }, null, 2));
      deck.slides.forEach((slide, i) => {
        let body = renderToStaticMarkup(createElement(SlideView, { slide, theme: deck.theme }));
        for (const {el} of walk(slide.elements)) if (el.type === "image" && el.assetId) {
          const a=getAsset(el.assetId)!;
          body=body.replaceAll(assetUrl(el.assetId), `data:${a.mime};base64,${btoa(String.fromCharCode(...a.bytes))}`);
        }
        writeFileSync(`${OUT}/${name}-ref-${i + 1}.html`, `<!doctype html><meta charset="utf-8"><style>body{margin:0;font:12px system-ui}</style>${body}`);
      });
    }
    // PDF writer structure for pdfinfo (fake image bytes: pdfinfo does not decode them).
    const page = { jpeg: new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), width: 2560, height: 1440 };
    writeFileSync(`${OUT}/writepdf.pdf`, writePdf([page, page]));
  });
});
