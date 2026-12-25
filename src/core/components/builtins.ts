// The built-in components: every layout with its slots, its limits and what the agent is told of it.
import { roleLadder } from "../../kb";
import { wideOf, roleStyle, centres, faceOf, fits, numberWidth, sizeFor, most, koLh, hangulIn, type Role, type Style } from "./type";
import { text, rect, line, dot, image, display, title, number, lead, body, label, caption, centredBlock, def, adaptive, filled, count, range, capOf, centred, columns, sourceLine, RATIO, smallRead, roleSize, valueOf, ownTitle, underTitle, lit, reachOf, type Component, type DefOpts } from "./parts";
import { PLAIN_COMPONENTS } from "./plain";
import { metricGrid, processLayout, timelineLayout, labelList, ruledTable, showCover, showStatement, statementBuild, showSection, HERO_ROLES, heroStat, chartFocusShow, statementCenter, featureName, focusList, barCompare, recapGrid, agendaProgress, closingLine, headBand, kpiVerdict, exhibit, screenZoom, specCallout, productStage, quoteOnImage, availability, comparisonLayout, specList, beforeAfter, chartPair, chartFocus, splitImage, sectionPanel, closingPage, reportPage, teamList, pricing, bento, quoteSize } from "./layouts";

const CALLOUT_PREVIEW = [
  rect("panel", 80, 216, 1120, 320, "text", { radius: 4 }),
  text("heading", 128, 248, 1024, 176, "The one thing to remember, said in a sentence", title(56, { color: "bg", lh: 1.2 }), { verticalAlign: "bottom" }),
  text("body", 128, 440, 1024, 80, "One sentence on why it matters", body(24, { color: "bg", lh: 1.2 })),
];
const QUOTE_PREVIEW = [
  text("mark", 56, 240, 112, 264, "“", display(200, { color: "accent1", tracking: 0, lh: 0.8 })),
  text("quote-text", 176, 296, 1024, 176, "The exact words, as the person said them, kept short enough to read aloud", title(48, { lh: 1.2 })),
  line("rule", 176, 520, 40, 0, "text", 2),
  text("attribution", 232, 504, 968, 64, "Name, role", body(24, { color: "muted", lh: 1.2 })),
];
const TABLE_OPTS = ["table-emphasis", "table-columns", "table-align", "focus"];
const METRIC_OPTS: DefOpts = { slots: ["focus", "title", "size", "variant"], twoTone: /^label-\d+$/, required: ["metric-1"], centre: "body", heads: ["title"] };
export const BUILTIN_COMPONENTS: Component[] = [
  // ---- the house style (recipe plain), first: the default ----
  ...PLAIN_COMPONENTS,
  // ---- whole-slide layouts: the deck's skeleton (open, turn, prove, close) ----
  def("cover", "Cover", "title set large and low, subtitle, hairline, meta lines; image: a photo behind it all, under a scrim", [
    // Tall enough for the label role of a shown deck (32px, Hangul line height 1.4), still in the head band (y ≤ 64),
    // its line centred where a read deck's 16px label has always sat (y 30–52).
    text("label", 80, 16, 1120, 48, "Event or series name", label(), { verticalAlign: "middle" }),
    text("title", 80, 136, 1080, 376, "A title that says\nwhat this is about", display(112), { verticalAlign: "bottom" }),
    text("subtitle", 80, 528, 960, 100, "One line on who it is for and why now", lead(28, { weight: 500, color: "muted" })), // room for a second line
    line("rule", 80, 636, 1120, 0, "text", 1),
    text("meta-left", 80, 652, 560, 24, "Presenter, team", label(16, { color: "text" })),
    text("meta-right", 640, 652, 560, 24, "Month 2027", label(16, { color: "text", align: "right" })),
  ], { kind: "slide", required: ["title"], imageSlots: ["image"], ties: { rule: ["meta-left", "meta-right"] }, fit: { title: [64, 56, 48], subtitle: [24, 22] },
    // The meta row is a credit (presenter, date): the caption role, small in every deck.
    roles: { label: "label", title: "display", subtitle: "lead", "meta-left": "caption", "meta-right": "caption" },
    variants: { show: { build: showCover, slots: ["label"], roles: { title: "display", subtitle: "lead", label: "label" } } } }),
  def("cover-image", "Cover with image", "cover with an image filling the right half", [
    image("image", 720, 0, 560, 720),
    text("label", 80, 16, 560, 48, "Event or series name", label(), { verticalAlign: "middle" }),
    text("title", 80, 120, 576, 376, "A title that says what this is about", display(80), { verticalAlign: "bottom" }),
    // Three lines of the talk lead role's smallest (28px × 1.4 × 3 = 118) above the rule at y 636.
    text("subtitle", 80, 508, 576, 124, "One line on who it is for", lead(24, { weight: 500, color: "muted" })),
    line("rule", 80, 636, 576, 0, "text", 1),
    text("meta-left", 80, 652, 576, 24, "Presenter · Month 2027", label(16, { color: "text" })),
  ], { kind: "slide", required: ["title"], ties: { rule: ["meta-left"] }, roles: { label: "label", title: "display", subtitle: "lead", "meta-left": "caption" },
    // Past the role's smallest size a long title steps on in the title role (a half-width cover), a subtitle to 22.
    fit: { title: [64, 56, 48, 44], subtitle: [24, 22] } }),
  adaptive("statement", "Statement", "one claim at display size, centred when short, else on the left; label above, one supporting line", statementBuild,
    // The supporting line is the lead role in shown and talk decks (rules.json type.support.min), the body role in read decks.
    { kind: "slide", required: ["claim"], slots: ["accent", "size"], roles: { label: "label", claim: "statement", support: "lead" }, variants: { show: { build: showStatement, slots: ["label", "support", "accent", "size"], roles: { label: "label", claim: "statement", support: "lead" } },
      read: { build: statementBuild, slots: ["accent", "size"], roles: { label: "label", claim: "statement", support: "body" } } }, foot: true }),
  adaptive("split-image", "Image half", "image fills the right half (bleed), or variant inset: inside the margins so page furniture stays readable; title and short text left", splitImage,
    { kind: "slide", required: ["title"], slots: ["variant", "size"], centre: "slide", leading: /^title$/ }),
  adaptive("section", "Section", "section opener on the slide background; big number in the accent; up to three next items (those left out go)", (f) => [
    text("number", 80, 96, 400, 136, "01", number(128, { color: "accent1" })),
    text("title", 80, 304, 1080, 200, "Section title", display(96), { verticalAlign: "bottom" }),
    line("rule", 80, 536, 1120, 0, "text", 1),
    // What the section covers, on the grid's three columns under the rule (the first at the title's left edge).
    ...columns(3, 48).xs.slice(0, count(f, /^next-(\d+)/, 0, 3)).map((x, i) => text(`next-${i + 1}`, x, 560, 341, 72, ["What comes first", "What comes next", "Where it ends"][i], body(22, { color: "muted" }))),
  ], { kind: "slide", fit: { title: [96, 80, 64, 56] }, variants: { show: { build: showSection, slots: ["number"], roles: { number: "body", title: "display" } } } }),
  adaptive("section-panel", "Section divider", "louder section opener on a full-bleed panel: the recipe's section colour (accent1 in a pitch deck, else the text colour); number, title, one line", sectionPanel,
    { kind: "slide", required: ["title"] }),
  adaptive("closing", "Closing", "last slide: the sentence to remember, then one to three who / what / when rows; contact optional", closingPage,
    { kind: "slide", required: ["message"], centre: "slide", leading: /^message$/ }),
  // The body area starts at y 244 (table-clean's default place); a few short findings take larger type. Filled with a
  // table (tab-separated), the ruled table takes the body's place and the rule under the head message goes: the table's
  // own 2px header rule would sit just below it and read as a double line.
  adaptive("report-page", "Report page", "Korean report/IR page: section label, optional deck-name, topic title, head message, body (several lines are set as 개조식 bullets, one as prose), or fill \"table\" with tab-separated rows for a ruled table there (table-emphasis: the column framed, 1 = first; table-columns: relative widths \"2,3,3,4\"; table-align: \"left,right,right\"); source, page number. The body area is x 80, y 244 (36px under a two-line head), w 1120, h 388 (to y 632). Leave body and table out and the page draws no rule under its head: a spec-list, comparison, metric-grid, table-clean, process or timeline inserted next fills the body area by itself and its own top rule is the page's (pass y 244 and h 388 to place it yourself; a chart: x 80, y 244, w 1120, h 388). With body filled, a metric-grid (or row layout, or a chart added with no y or h) shares the body area with the bullets: figures on top, bullets under them, in either order (the summary page: head message, figures, bullets). A page whose body was filled keeps its rule: deleting the body leaves it — delete \"rule\" too", reportPage,
    { kind: "slide", slots: ["table", ...TABLE_OPTS], required: ["title"] }),
  def("screenshot", "Screenshot", "a real product screen large on a surface band, cropped at the foot", [
    text("title", 80, 56, 760, 120, "What this screen lets you do", title(44, { lh: 1.1 })),
    text("caption", 880, 56, 320, 128, "One line on what to look at", caption(18)),
    rect("band", 0, 192, 1280, 528, "surface"),
    image("image", 160, 224, 960, 496, { radius: 12, stroke: { color: "muted", width: 1 } }),
  ], { kind: "slide", required: ["title"], roles: { title: "title", caption: "body" } }),
  // ---- body layouts, under a slide title ----
  adaptive("metric-grid", "Numbers", "two or three key numbers over hairlines, each with what it measures; source (numbers as large as the widest allows); variant lead: the lit one large on the left, the others beside it", (f, theme, sq, scale, _r, room) => metricGrid(f, undefined, theme, sq, scale, room), METRIC_OPTS),
  adaptive("metric-grid-2", "Two numbers", "two key numbers", (f, theme, sq, scale, _r, room) => metricGrid(f, 2, theme, sq, scale, room), METRIC_OPTS),
  adaptive("metric-grid-4", "Four numbers", "four key numbers: one row when every label is one short line and the row fills its room, else 2 × 2", (f, theme, sq, scale, _r, room) => metricGrid(f, 4, theme, sq, scale, room), METRIC_OPTS),
  // A ruled table for figures: header over a 2px rule, hairlines between rows, figure columns right; filled from
  // tab-separated text, it takes the rows and columns given. At y 244, under a report-page's head message too.
  adaptive("table-clean", "Table", "a ruled table for figures: fill \"table\" with tab-separated rows (first row the header; a last row starting 합계/Total is set as a total); columns as wide as their text needs, or table-columns (relative widths \"2,3,3,4\"); focus lights a row (its number, 1 = the first under the header, or its first cell); table-emphasis frames a column (1 = first: the current period); table-align \"left,right,right\"; h opens the rows to fill that height (up to 88px a row; a short table then steps its body type up so its rows reach the box); source in the foot band; on a report page use its own table slot instead", (f, _t, _s, scale = "talk") => [
    ruledTable(), ...sourceLine(f, scale),
  ], { required: ["table"], slots: TABLE_OPTS }),
  adaptive("chart-focus", "Chart with takeaway", "bar chart with one highlighted category beside its takeaway: fill \"chart\" with tab-separated rows (header: label, series names; then category and values) and focus (the category lit, its name or number, default the last; with several series the series lit, its name, default the last: the current period); unit (over the chart: left out, the unit every series header gives in brackets, none for no line), note and source optional", chartFocus,
    { required: ["takeaway", "chart"], slots: ["chart", "focus", "unit"], keep: /^unit$/,
      variants: { show: { build: chartFocusShow, slots: ["unit", "chart", "focus"], roles: { takeaway: "title", unit: "caption", source: "caption" } } } }),
  adaptive("chart-pair", "Two charts", "two small charts side by side on one measure (shares, counts): chart-1 and chart-2 take tab-separated rows as chart does, chart-1-title and chart-2-title name each, focus-1 / focus-2 the bar lit in each; one value scale and aligned plots, so equal values draw at equal lengths; unit and source optional", chartPair,
    { required: ["chart-1", "chart-2"], slots: ["chart-1", "chart-2", "focus-1", "focus-2", "unit", "title"], foot: true }),
  adaptive("bento", "Bento", "feature or results summary: a hero tile and four tiles, one in the accent", bento, { required: ["hero-title"], centre: "body" }),
  adaptive("label-list", "Label and list", "heading left, two to four parallel points right", labelList, { fit: { heading: [56, 48, 44, 40, 36, 32] }, required: ["heading"], centre: "body" }),
  // Step and year numbers at display size above the track (64px only in the tighter short-text variant), the row a
  // little below the middle of the space under the title.
  adaptive("process", "Steps", "two to four steps in order, numbered; focus: the step lit in the accent (1 = first, 0 = none); step-N-body optional", processLayout,
    { slots: ["focus", "title", "variant"], keep: /^num-\d+$/, required: ["step-1"], foot: true, centre: "body", heads: ["title"] }),
  adaptive("timeline-years", "Timeline", "two to five years, dates or quarters (\"26 Q3\") on an axis, the current span marked (current: its item, 1 = first, 0 = none), or with now (its label, e.g. 지금) and now-at (the item it follows) a now marker between two", timelineLayout,
    { slots: ["now", "now-at", "current", "title", "variant"], aliases: Object.fromEntries(range(4).map((i) => [`date-${i + 1}`, [`year-${i + 1}`]])), required: ["year-1"], foot: true, centre: "body", heads: ["title"] }),
  // Two to four people: a column each; with fewer, taller photos.
  adaptive("team", "Team", "two to four people: photo, name, role", (f, theme, sq, scale = "talk") => {
    const n = count(f, /^(?:photo|name|role)-(\d+)/, 2, 4), { xs, w } = columns(n, 32), ph = n === 4 ? 256 : 288, y = n === 4 ? 192 : 184;
    const names = range(n).map((i) => f[`name-${i + 1}`] ?? "Name Surname"), roles = range(n).map((i) => f[`role-${i + 1}`] ?? "Role, one line");
    const ns = roleStyle("lead", scale, hangulIn(...names)), rs = roleStyle("body", scale, hangulIn(...roles), { color: "muted" });
    const nz = sizeFor(names, roleLadder("lead", scale, hangulIn(...names)), w, 1, faceOf(theme, ns, wideOf(sq, "name-#"))), rz = sizeFor(roles, roleLadder("body", scale, hangulIn(...roles)), w, 2, faceOf(theme, rs, wideOf(sq, "role-#")));
    const nh = Math.ceil(Math.min(2, most(names, nz, w, faceOf(theme, ns))) * nz * koLh(names, ns.lh ?? 1.2)) + 4, rh = Math.ceil(Math.min(3, most(roles, rz, w, faceOf(theme, rs))) * rz * koLh(roles, rs.lh ?? 1.4)) + 4;
    const pic = Math.min(ph, 648 - y - 16 - nh - 8 - rh);
    return xs.flatMap((x, i) => [
      image(`photo-${i + 1}`, x, y, w, pic, { radius: 8 }),
      text(`name-${i + 1}`, x, y + pic + 16, w, nh, "Name Surname", { ...ns, size: nz }),
      text(`role-${i + 1}`, x, y + pic + 16 + nh + 8, w, rh, "Role, one line", { ...rs, size: rz }),
    ]);
  }, { required: ["name-1"], centre: "body" }),
  // Names and credentials, no photos (pitch: "use photos or a names-and-credentials list"): two to six people in two
  // columns, the name in the lead role over its credentials in the body role, on hairlines.
  adaptive("team-list", "Team list", "two to six people without photos: name-N (name and role) over credential-N lines (track record); two columns on hairlines", teamList,
    // Its preview draws three; an insert takes up to six (r3 C4: the listing said name-1…3, layouts.md 1..6).
    { required: ["name-1"], centre: "body", slots: [3, 4, 5].flatMap((i) => [`name-${i + 1}`, `credential-${i + 1}`]) }),
  def("quote-portrait", "Quote with portrait", "quotation beside the speaker's photo", [
    image("photo", 0, 0, 448, 720),
    text("quote-text", 528, 96, 672, 432, "The exact words, as the person said them, short enough to read aloud", title(44, { lh: 1.2 }), { verticalAlign: "bottom" }),
    line("mark", 528, 564, 48, 0, "accent1", 4),
    text("attribution", 528, 584, 672, 88, "Name\nRole, organisation", body(20, { color: "muted" })),
  ], { kind: "slide", required: ["quote-text"], roles: { "quote-text": "title", attribution: "body" }, twoTone: /^attribution$/ }),
  adaptive("image-full", "Full image", "image across the slide above a caption band: the caption (the slide's words, in the body role; size sets them larger, up to the title role on one line) and an optional credit right", (f, theme, sq, scale = "talk") => {
    const cap = valueOf(f, "caption", "What and where this is"), cs = roleStyle("body", scale, hangulIn(cap), { color: "text" });
    // The credit's box is as wide as its longest line needs on one line (half the band at most) and the caption takes the
    // rest, a 40px gap between them (r6 A10: a 280px credit box wrapped an ordinary credit, and widened by hand it ran over
    // an 840px caption box whose caption was short).
    const cls = roleStyle("caption", scale, hangulIn(f.label), { align: "right", color: "muted" }), credit = f.label?.trim() ?? "";
    const lw = !filled(f) ? 280 : credit ? Math.min(540, Math.max(160, Math.ceil(Math.max(...credit.split("\n").map((l) => numberWidth(l, cls.size!, faceOf(theme, cls, wideOf(sq, "label"))))) / 0.94) + 16)) : 0;
    const cw = !filled(f) ? 840 : lw ? 1120 - lw - 40 : 1120;
    // `size` sets a caption that is the slide's only words larger than body text, on one line (r7 A23).
    const bodies = roleLadder("body", scale, hangulIn(cap)), ups = ["title", "lead"].flatMap((r) => roleLadder(r, scale, hangulIn(cap))).filter((z) => z > bodies[0] && z <= (capOf(f) ?? 0)), up = ups.find((z) => fits(cap, z, cw, 1, faceOf(theme, cs, wideOf(sq, "caption"))));
    const cz = up ?? sizeFor([cap], bodies, cw, 1, faceOf(theme, cs, wideOf(sq, "caption")));
    const lines = Math.min(2, most([cap], cz, cw, faceOf(theme, cs))), ch = Math.ceil(lines * cz * koLh([cap], cs.lh ?? 1.4)) + 4, band = ch + 32;
    return [
      image("image", 0, 0, 1280, 720 - band),
      text("caption", 80, 720 - band + 16, cw, ch, "What and where this is", { ...cs, size: cz }, { verticalAlign: "middle" }),
      ...(f.label?.trim() || !filled(f) ? [text("label", 1200 - lw, 720 - band + 16, lw, ch, "Credit or date", cls, { verticalAlign: "middle" })] : []),
    ];
  }, { kind: "slide", required: ["caption"], roles: { caption: "body", label: "caption" }, aliases: { credit: ["label"] }, slots: ["size"] }), // the label is the photo's credit
  adaptive("image-grid", "Image grid", "two or three examples, an image and caption each", (f, theme, sq, scale = "talk") => {
    const n = count(f, /^(?:image|caption|sub)-(\d+)/, 2, 3), { xs, w } = columns(n, 48);
    const caps = range(n).map((i) => f[`caption-${i + 1}`] ?? "Name of the example"), subs = range(n).map((i) => f[`sub-${i + 1}`] ?? (filled(f) ? "" : "What it shows, one line"));
    const ls = roleStyle("lead", scale, hangulIn(...caps)), cz = sizeFor(caps, roleLadder("lead", scale, hangulIn(...caps)), w, 2, faceOf(theme, ls, wideOf(sq, "caption-#")));
    const cl = Math.min(2, most(caps, cz, w, faceOf(theme, ls))), ch = Math.ceil(cl * cz * koLh(caps, ls.lh ?? 1.2)) + 4;
    const ss = smallRead(scale, hangulIn(...subs)), sh = subs.some(Boolean) ? Math.ceil(2 * ss.size! * koLh(subs, ss.lh ?? 1.35)) + 4 : 0;
    // The pictures take the room the captions leave above the foot band.
    const ih = Math.min(n === 3 ? 320 : 360, 640 - 176 - 16 - ch - (sh ? 8 + sh : 0));
    return xs.flatMap((x, i) => [
      image(`image-${i + 1}`, x, 176, w, ih),
      text(`caption-${i + 1}`, x, 176 + ih + 16, w, ch, "Name of the example", { ...ls, size: cz }),
      ...(subs[i] ? [text(`sub-${i + 1}`, x, 176 + ih + 16 + ch + 8, w, sh, "What it shows, one line", ss)] : []),
    ]);
  }, { required: ["caption-1"], centre: "body" }),
  adaptive("matrix-2x2", "2 × 2 matrix", "positioning on two axes; ours a larger accent dot; up to three others (those left out go); title: the slide's title over it", (f, theme, sq, scale = "talk", recipe) => {
    // Its own content title (r4 C3): the axes then span the room under it, every label kept on its anchor.
    const head = ownTitle(f, scale, theme, sq), top0 = head.length ? Math.max(168, underTitle(head)) : 168, Y = (y: number) => Math.round(top0 + ((y - 168) * (640 - top0)) / (640 - 168));
    // Quadrant and option labels in the body role (two lines where they need them).
    const bs = roleStyle("body", scale, true, { color: "muted" }), bz = bs.size!, line2 = Math.ceil(2 * bz * 1.55) + 4, line1 = Math.ceil(bz * 1.55) + 4;
    const qh = (t: string | undefined) => (t && !fits(t, bz, 240, 1, faceOf(theme, bs, wideOf(sq, "q#"))) ? line2 : line1);
    // Ours at weight 700 beside its accent dot. With a recipe in the body role: one text level under the slide title, as
    // the rest (a lead-size label came within 2× of a 48px title, lint weak-hierarchy); without one in the lead role (the
    // old check wants one text over 24px under a title).
    const ut = f["us-label"] ?? "Us", usRole: Role = recipe ? "body" : "lead", usBase = roleStyle(usRole, scale, true, { weight: 700 });
    const uz = [...roleLadder(usRole, scale, true), ...roleLadder("body", scale, true)].find((z) => fits(ut, z, 300, 1, faceOf(theme, usBase))) ?? roleLadder("body", scale, true).at(-1)!;
    const us = { ...usBase, size: uz }, ul = Math.min(2, most([ut], uz, 300, faceOf(theme, us))), uh0 = Math.ceil(ul * uz * 1.55) + 4, uy = Y(ul > 1 ? 360 : 330);
    // The label's top on the dot's when they would sit a few px apart (lint near-align).
    const uh = Math.abs(uh0 / 2 - 14) <= 6 ? 28 + Math.max(0, uh0 - 28) : uh0, ly = Math.abs(uy - Math.round(uh / 2) - (uy - 14)) <= 6 ? uy - 14 : uy - Math.round(uh / 2);
    // The item labels (r7 legacy sweep): a dot stays where it is; its label is beside it, above or below the x-axis
    // (8px clear, on the dot's side, level with the x-label below) when it would cross it, and on the dot's left when the
    // right crosses the y-axis, if that box stays in the plot and overlaps no other text of the layout.
    const ax = Y(404), qs = [0, 1, 2, 3].map((i) => { const h = qh(f[`q${i + 1}`]); return { x: i % 2 ? 880 : 160, y: i < 2 ? Y(184) : 640 - h, w: 240, h }; });
    const boxes: { x: number; y: number; w: number; h: number }[] = [...qs, { x: 880, y: ax + 8, w: 240, h: 24 }, { x: 656, y: top0, w: 200, h: 24 }, { x: 836, y: ly, w: 300, h: uh }];
    const hit = (a: typeof boxes[number], b: typeof boxes[number]) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
    const spots = ([[320, uy + 64], [440, Y(548)], [660, Y(480)]] as const).slice(0, count(f, /^item-(\d+)/, 0, 3)).map(([x, y]) => {
      const cy = y + 8, ty = cy - Math.round(line2 / 2), cross = ty < ax && ty + line2 > ax, above = ax - 8 - line2;
      // Set above, its top lines up with that of "us" or its label within 6px, or clears it by 7 (lint near-align).
      const near = cross && cy <= ax ? [uy - 14, ly].find((t) => Math.abs(above - t) <= 6) : undefined;
      const iy = !cross ? ty : cy <= ax ? (near === undefined ? above : near <= above ? near : near - 7) : ax + 8;
      return { x, y, cross, up: cy <= ax, box: { x: x + 32, y: iy, w: 200, h: cross && cy <= ax ? ax - 8 - iy : line2 }, left: false };
    });
    for (const sp of spots) {
      const b = sp.box, flip = { ...b, x: sp.x - 216 };
      const others = [...boxes, ...spots.filter((o) => o !== sp).map((o) => o.box)];
      if (b.x < 640 && b.x + b.w > 640 && flip.x >= 160 && flip.x + flip.w <= 1120 && !others.some((o) => hit(flip, o))) { sp.box = flip; sp.left = true; }
    }
    // Set below the axis, a box ends where the next label's starts, if it still holds its two lines (lint text-overlap).
    for (const sp of spots) {
      const nx = sp.cross && !sp.up ? spots.filter((o) => o !== sp && o.box.y > sp.box.y && hit(sp.box, o.box)).map((o) => o.box.y) : [];
      if (nx.length && Math.min(...nx) - sp.box.y >= Math.ceil(2 * bz * 1.55)) sp.box = { ...sp.box, h: Math.min(...nx) - sp.box.y };
    }
    const items = spots.flatMap((sp, i) => [
      dot(`item-${i + 1}`, sp.x, sp.y, 16, "text"),
      text(`item-${i + 1}-label`, sp.box.x, sp.box.y, sp.box.w, sp.box.h, `Option ${["A", "B", "C"][i]}`, { ...bs, color: "text", ...(sp.left && { align: "right" as const }) },
        { verticalAlign: !sp.cross ? "middle" : sp.up ? "bottom" : "top" }),
    ]);
    return [
      ...head,
      line("x-axis", 160, Y(404), 960, 0, "muted", 1),
      line("y-axis", 640, top0, 0, 640 - top0, "muted", 1),
      text("x-label", 880, Y(404) + 8, 240, 24, "Axis label →", label(16, { align: "right" })),
      text("y-label", 656, top0, 200, 24, "↑ Axis label", label(16)),
      // The top two end where the "us" label starts; the bottom two end above the foot band.
      ...([[160, 184, "left"], [880, 184, "right"], [160, 640, "left"], [880, 640, "right"]] as const).map(([x, y, align], i) => {
        const h = qh(f[`q${i + 1}`]);
        return text(`q${i + 1}`, x, i < 2 ? Y(y) : y - h, 240, h, ["Quadrant one", "Quadrant two", "Quadrant three", "Quadrant four"][i], { ...bs, align, ...(h === line2 && { lh: 1.2 }) });
      }),
      dot("us", 796, uy - 14, 28, "accent1"),
      text("us-label", 836, ly, 300, uh, "Us", us, { verticalAlign: "middle" }),
      ...items,
    ];
  }, { slots: ["title"] }),
  // Two to four features against one to three options, the rows centred under the title (taller with fewer).
  adaptive("feature-matrix", "Feature comparison", "two to four features against us and up to two alternatives (● / –)", (f, theme, sq, scale = "talk", recipe) => {
    const n = count(f, /^(?:feature|mark)-(\d+)/, 2, 4), m = count(f, /^(?:head-|mark-\d+-)(\d+)$/, 1, 3);
    const feats = range(n).map((i) => f[`feature-${i + 1}`] ?? "First capability"), bs = roleStyle("body", scale, hangulIn(...feats));
    const rowAt = (z: number) => Math.max(n === 4 ? 80 : 96, Math.ceil(Math.min(3, most(feats, z, 400, faceOf(theme, bs, wideOf(sq, "feature-#")))) * z * koLh(feats, bs.lh ?? 1.4)) + 24);
    const fl = [...roleLadder("body", scale, hangulIn(...feats)), ...(recipe ? [] : [18, 16])];
    const fz = fl.find((z) => 76 + n * rowAt(z) <= 448) ?? fl.at(-1)!, row = rowAt(fz);
    const top = filled(f) ? centred(76 + n * row, 184) : 184, colW = 680 / m;
    const cx = (j: number) => 520 + j * colW + (colW - 200) / 2;
    return [
      // Column heads are read in a shown deck: the body role there, a label in a read one.
      text("head-feature", 80, top, 400, 48, "Feature", scale === "read" ? label(16) : roleStyle("body", scale, hangulIn(f["head-feature"]), { color: "muted" })),
      ...range(m).map((j) => text(`head-${j + 1}`, cx(j), top, 200, 48, ["Us", "Option A", "Option B"][j], { ...(scale === "read" ? label(16) : roleStyle("body", scale, hangulIn(f[`head-${j + 1}`]), { color: "muted" })), align: "center", ...(j === 0 && { color: "accent1", weight: 700 }) })),
      line("head-rule", 80, top + 56, 1120, 0, "text", 2),
      ...range(n).flatMap((i) => {
        const y = top + 56 + i * row + (row - 48) / 2;
        return [
          text(`feature-${i + 1}`, 80, top + 64 + i * row, 400, row - 16, ["First capability", "Second capability", "Third capability", "Fourth capability"][i], { ...bs, size: fz }, { verticalAlign: "middle" }),
          // Every mark one size (a row family); ours in the text colour, the others muted.
          ...range(m).map((j) => text(`mark-${i + 1}-${j + 1}`, cx(j), y, 200, Math.ceil(roleStyle("lead", scale, false).size! * 1.2) + 4, j === 0 || (i + j) % 2 ? "●" : "–", { ...bs, size: roleStyle("lead", scale, false).size!, align: "center", lh: 1.2, ...(j ? { color: "muted" } : { weight: 700 }) }, { verticalAlign: "middle" })),
          line(`rule-${i + 1}`, 80, top + 56 + (i + 1) * row, 1120, 0, "muted", 1),
        ];
      }),
    ];
  }, { required: ["feature-1"], centre: "body" }),
  // ---- kept from v1, set in the type roles ----
  adaptive("quote", "Quote", "a short quotation large under an accent quotation mark, who said it under it (a short one centred)", (f, theme, sq, scale = "talk") => {
    if (!filled(f)) return structuredClone(QUOTE_PREVIEW);
    const q = valueOf(f, "quote-text", ""), short = centres(q);
    const block = centredBlock(f, [
      // A short quote at the statement size; a longer one in the title role (the room under a title holds four lines).
      { name: "quote-text", placeholder: "The exact words", role: short ? "statement" : "title", lines: short ? 2 : 4, ...(!short && { style: { size: quoteSize(q, scale, theme) }, fixed: true }) },
      { name: "attribution", placeholder: "Name, role", role: "body", lines: 3, style: { color: "muted" }, gap: 32, under: RATIO[scale] },
    ], scale, theme, sq, short ? { x: 160, w: 960 } : { x: 176, w: 1024, align: "left" });
    const qt = block.find((e) => e.name === "quote-text"), at = block.find((e) => e.name === "attribution");
    if (!qt) return block; // no quote given: the insert names what is missing
    // The mark beside the first line (above it when centred), the rule before a left-set attribution; the whole is
    // centred under the title by the finishing pass.
    const mark = text("mark", short ? 540 : 168, qt.y - 136, 200, 128, "“", display(160, { color: "accent1", tracking: 0, lh: 0.8, ...(short && { align: "center" as const }) }));
    return [mark, ...block.map((e) => (e === at && !short ? { ...e, x: 232, w: 968 } : e)), ...(at && !short ? [line("rule", 176, at.y + 16, 40, 0, "text", 2)] : [])];
  }, { required: ["quote-text"], keep: /^mark$/, foot: true, centre: "body" }),
  // Two or three rows a side, the block centred under the title. Two equal options stand side by side on the page;
  // recommend (1 or 2) puts that option on a surface panel.
  adaptive("comparison", "Two columns", "two options side by side, two or three rows each; recommend: 1 or 2 puts that option on a panel (left out: two equal options, no panel)", comparisonLayout,
    { aliases: { "left-body": ["left-1", "left-2", "left-3"], "right-body": ["right-1", "right-2", "right-3"] }, slots: ["recommend"], required: ["left-1", "right-1"], centre: "body" }),
  adaptive("callout", "Callout", "one point not to miss, large on a text-colour panel", (f, theme, sq, scale = "talk", recipe) => {
    if (!filled(f)) return structuredClone(CALLOUT_PREVIEW);
    // The panel holds its text: the heading in the statement role (three lines at most, then the title role), the body
    // in the body role, 32px in from the panel's edges; the whole centred under the slide title.
    const h = valueOf(f, "heading", ""), b = f.body ?? "", w = 1024;
    const hd = [...roleLadder("statement", scale, hangulIn(h)).map((z) => ({ st: roleStyle("statement", scale, hangulIn(h), { color: "bg" }), z })), ...roleLadder("title", scale, hangulIn(h)).map((z) => ({ st: roleStyle("title", scale, hangulIn(h), { color: "bg" }), z }))];
    const bs = roleStyle("body", scale, hangulIn(b), { color: "bg" }), bl = [...roleLadder("body", scale, hangulIn(b)), ...(recipe ? [] : [18, 16])];
    const H = (t: string, st: Style, z: number) => (t ? Math.ceil(most([t], z, w, faceOf(theme, st, wideOf(sq, "heading"))) * z * koLh([t], st.lh ?? 1.2)) + 4 : 0);
    const room = 448 - 64;
    // The measuring pass steps the heading down (its squeeze) past what the estimate allows.
    const hd1 = hd.slice(Math.min(hd.length - 1, Math.max(0, sq?.heading ?? 0)));
    const pick = hd1.find((o) => H(h, o.st, o.z) <= room * 0.66) ?? hd1.at(-1)!, hh = H(h, pick.st, pick.z);
    const bz = bl.find((z) => H(b, bs, z) + 16 + hh <= room) ?? bl.at(-1)!, bh = b ? H(b, bs, bz) : 0;
    const panelH = 64 + hh + (bh ? 16 + bh : 0), top = centred(panelH, 176, reachOf(recipe));
    return [
      rect("panel", 80, top, 1120, panelH, "text", { radius: 4 }),
      text("heading", 128, top + 32, w, hh, h, { ...pick.st, size: pick.z }),
      ...(bh ? [text("body", 128, top + 32 + hh + 16, w, bh, b, { ...bs, size: bz })] : []),
    ];
  }, { required: ["heading"] }),
  adaptive("spec-list", "Key–value list", "three or four label–value rows; focus: the row lit in the accent (1 = first; none by default)", specList, { required: ["key-1", "value-1"], centre: "body", foot: true, slots: ["focus"] }),
  adaptive("before-after", "Before and after", "two states, the after side on a panel: before and after each a number with its unit, then a line on it (e.g. \"3일\\n손으로 맞추던 재고 대사\"), or one short sentence; the after number in the accent", beforeAfter,
    { required: ["before", "after"], centre: "body", slots: ["before-note", "after-note", "size"], aliases: { before: ["before", "before-note"], after: ["after", "after-note"] }, foot: true }),
  adaptive("agenda", "Agenda", "contents list of three to five numbered sections; focus: the section lit (1 = first, 0 = none)", (f, theme, sq, scale = "talk") => {
    const n = count(f, /^(?:number|item)-(\d+)/, 3, 5), on = lit(f, "focus", n);
    const items = range(n).map((i) => f[`item-${i + 1}`] ?? ["Where we are", "What we found", "What we propose", "What it costs", "Next steps"][i]);
    // The items in the title role, as large as fits one line; rows 2.2 lines apart, the list centred under the title.
    const t = filled(f) ? roleSize("title", scale, items, 1024, 1, theme, wideOf(sq, "item-#")) : { size: 36, st: title(36) };
    const rowH = Math.ceil(t.size * 1.3) + 4, pitch = Math.max(rowH + 20, Math.min(96, Math.floor(448 / n))), top = !filled(f) ? 208 : centred(n * pitch - 16);
    return range(n).flatMap((i) => [
      text(`number-${i + 1}`, 80, top + i * pitch, 88, rowH, String(i + 1), number(t.size, { tracking: 0, lh: 1.2, color: i + 1 === on ? "accent1" : "muted" })),
      text(`item-${i + 1}`, 176, top + i * pitch, 1024, rowH, ["Where we are", "What we found", "What we propose", "What it costs", "Next steps"][i], { ...t.st, size: t.size, lh: 1.2 }),
      line(`rule-${i + 1}`, 176, top + rowH + 12 + i * pitch, 1024, 0),
    ]);
  }, { slots: ["focus"], keep: /^number-\d+$/, required: ["item-1"], centre: "body" }),
  // ---- shown and read deck layouts (set in the deck's type scale) ----
  adaptive("hero-stat", "Hero number", "one number at stage size, centred, what it measures in one line, its source small at the foot; accent: \"0\" sets the number in the text colour (a problem, a cost)", (f, theme, sq, scale = "talk") => heroStat(f, theme, sq, scale, "footnote"),
    { kind: "slide", limits: { number: [8, 8], caption: [28, 48, 1], footnote: [60, 100] }, aliases: { source: ["footnote"] }, roles: HERO_ROLES("footnote"), slots: ["size", "accent"] }),
  adaptive("statement-center", "Centred statement", "a short claim centred: its second line (the payoff) is set in accent1 (one line stays in the text colour); one supporting line", statementCenter,
    { kind: "slide", limits: { claim: [24, 40, 2], support: [40, 80, 1] }, roles: { claim: "statement", support: "lead" }, imageSlots: ["image"], required: ["claim"], foot: true, slots: ["accent", "size"] }),
  adaptive("feature-name", "Feature name", "a section or feature named alone at display size: a small kicker over 1–4 words, centred; gradient: a theme gradient's name (hero) paints the name", featureName,
    { kind: "slide", limits: { kicker: [12, 24], name: [14, 28, 1] }, roles: { name: "display" }, slots: ["gradient"] }),
  adaptive("focus-list", "Focus list", "a list with the item being discussed lit and the rest dimmed (focus: its number, 1 = first); optional large figure left; step it with stepRun", focusList,
    { kind: "slide", limits: { "item-1..11": [24, 48, 1] }, slots: ["focus", "figure", "title"], foot: true }),
  adaptive("bar-compare", "Bar comparison", "two to four options on one measure: name (and a small sub-name), value at the end, a thin bar to scale (bar-N: its relative length), no axis; focus: the row lit", barCompare,
    { kind: "slide", limits: { title: [20, 40], "name-1..4": [16, 32], "sub-1..4": [12, 20], "value-1..4": [10, 16] }, slots: ["focus", ...range(4).map((i) => `bar-${i + 1}`)], roles: { title: "title" }, foot: true }),
  adaptive("recap-grid", "Recap grid", "everything announced: up to 18 names in three columns, no descriptions; optional title", recapGrid,
    { kind: "slide", limits: { "item-1..18": [14, 28, 1] }, slots: ["title"] }),
  adaptive("agenda-progress", "Agenda with progress", "the agenda again before each section (current: the item now, 1 = first): done items muted, the current one lit, the rest faint; talk and read decks set it as a ruled list with section numbers and, given page-N, page numbers; optional title label", agendaProgress,
    { kind: "slide", limits: { "item-1..7": [18, 36, 1] }, slots: ["current", "title", ...range(7).map((i) => `page-${i + 1}`)], roles: { title: "label" } }),
  adaptive("closing-line", "Closing line", "the end of a shown deck: the line to remember, what is available where, a URL; no thank-you", closingLine,
    { kind: "slide", limits: { line: [28, 56, 2], availability: [20, 40] }, roles: { line: "statement", availability: "lead", url: "label" }, imageSlots: ["image"], required: ["line"] }),
  adaptive("kpi-verdict", "KPI and verdict", "IR figure on report-page's head: section label, optional deck-name, metric label (the topic), the verdict in figures (the head message), unit line (32px under the verdict), the chart from under it to y 640 (704 wide, a 368px note right whose lines are bullets — U+2028 breaks a line inside one; no note: 1120 wide) (fill \"chart\" with tab-separated rows; labelled as the recipe says: every bar in report and review, the ends in IR), a note, source", kpiVerdict,
    { kind: "slide", required: ["verdict", "chart"], slots: ["chart", "focus"], limits: { "metric-label": [16, 32], verdict: [30, 50, 2] } }),
  adaptive("exhibit", "Exhibit", "consulting exhibit: figure label, action title (the conclusion as a sentence), metric and unit, the chart or table (replace the data), notes, source", exhibit,
    { kind: "slide", required: ["title", "chart"], keep: /^exhibit-label$/, slots: ["chart", "focus", "section-label", "deck-name"], limits: { "exhibit-label": [10, 16], "chart-title": [30, 60] }, roles: { "exhibit-label": "label", title: "title", "chart-title": "lead", unit: "caption", notes: "caption", source: "caption" } }),
  adaptive("screen-zoom", "Screen and zoom", "a real screen on a stage panel, the part being discussed framed and shown enlarged (fill image and zoom with the same picture, crop the zoom to the frame); optional title", screenZoom,
    { kind: "slide", limits: { label: [16, 32] }, slots: ["title"], roles: { label: "body" } }),
  adaptive("spec-callout", "Spec callouts", "a product detail on the right, up to three specs (spec-N-label small, spec-N the name) on thin leader lines to the point each names (spec-N-at: \"x,y\", fractions of the image, e.g. \"0.4,0.3\")", specCallout,
    { kind: "slide", limits: { "spec-1..3-label": [10, 16], "spec-1..3": [14, 28, 2] }, slots: range(3).map((i) => `spec-${i + 1}-at`) }),
  adaptive("product-stage", "Product stage", "a product alone (a cut-out PNG in image) with one light behind it from the theme (bloom), a small kicker and a two-line label right; no shadow with the light", productStage,
    { kind: "slide", limits: { kicker: [12, 24], label: [16, 32, 2] }, roles: { kicker: "lead", label: "lead" } }),
  adaptive("quote-on-image", "Quote on image", "a quotation over a full-bleed photo of the place or scene, on a scrim rising from the bottom in the background colour; who said it under it", quoteOnImage,
    { kind: "slide", limits: { "quote-text": [40, 80, 3], attribution: [20, 40] }, roles: { "quote-text": "statement", attribution: "body" } }),
  adaptive("availability", "Availability", "when and where: a small kicker, the date or 'Today' large, the line-up or screens under it", availability,
    { kind: "slide", limits: { kicker: [10, 20], when: [12, 20, 1] }, roles: { kicker: "lead", when: "display" } }),
  adaptive("pricing", "Pricing", "two or three tiers side by side: tier-N its name, price-N the figure (unit at half size), includes-N what it includes (a line each); recommended: the tier framed (its number), its price in the accent; size: the most px the prices take", pricing,
    { required: ["tier-1", "price-1"], slots: ["recommended", "size"], foot: true, centre: "body", limits: { "tier-1..3": [10, 20], "includes-n": [20, 40] } }),
  // ---- page furniture: the same small text in the same place on every content slide ----
  adaptive("page-furniture", "Page furniture", "section name, deck name, slide number (always the live number; \"page-number\": \"none\" leaves it off)", (_f, _theme, _sq, scale = "talk") => headBand(scale, "Section name"), { kind: "furniture" }),
  def("deck-mark", "Deck mark", "one small mark (the event or deck name) in the same corner of every slide of a shown deck", [
    text("mark", 80, 30, 400, 24, "Deck name", label(14)),
  ], { kind: "furniture", limits: { mark: [12, 24] } }),
  adaptive("agenda-tracker", "Section tracker", "the deck's two to five sections across the top, the current one in the text colour", (f) =>
    range(count(f, /^item-(\d+)/, 2, 5)).map((i) => text(`item-${i + 1}`, 80 + i * 224, 30, 208, 24, ["Context", "Findings", "Proposal", "Cost", "Next steps"][i], label(14, i === 0 ? { color: "text", weight: 700 } : {}))),
  { kind: "furniture" }),
];
export const BUILTIN_IDS = new Set(BUILTIN_COMPONENTS.map((c) => c.id));
