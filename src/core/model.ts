import { z } from "zod";

export const SLIDE_W = 1280;
export const SLIDE_H = 720;

// Tokens or hex only: any other CSS colour string could be url(...) and make the webview fetch.
export const HexColor = z.string().regex(/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/, "expected #hex");
export const Color = z.union([z.string().regex(/^[A-Za-z][\w-]*$/), HexColor], { error: "expected a theme token or #hex" });
export type Color = z.infer<typeof Color>;
/** A gradient: linear (angle 0 = left → right, 90 = bottom → top) or radial (from the centre out to the
 * box's corners), 2–3 stops, each a colour at a position 0–1 with an optional alpha. PPTX a:gradFill. */
const GradientSchema = z.strictObject({
  kind: z.enum(["linear", "radial"]),
  angle: z.number().min(0).max(360).optional(),
  stops: z.array(z.strictObject({ color: Color, pos: z.number().min(0).max(1), alpha: z.number().min(0).max(1).optional() })).min(2).max(3),
});
export type Gradient = z.infer<typeof GradientSchema>;
/** A theme gradient by name: "gradient.<name>" (Theme.gradients). */
const GradientRef = z.string().regex(/^gradient\.[A-Za-z][\w-]*$/, "expected gradient.<name>");
/** What fills a shape, a slide background or a text run: a colour, a gradient, or a theme gradient's name. */
export const Paint = z.union([Color, GradientRef, GradientSchema], { error: "expected a theme token, #hex, gradient.<name> or a gradient {kind, angle, stops}" });
export type Paint = z.infer<typeof Paint>;
const Font = z.string().refine((f) => !/url\(|[;{}]/i.test(f), "font name may not contain url(, ;, { or }");

const Weight = z.number().int().min(100).max(900).multipleOf(100);

export const RunSchema = z.strictObject({
  text: z.string(),
  bold: z.boolean().optional(), // 700; `weight` wins when both are set
  /** 100–900. Unset: 700 with bold, else 400. */
  weight: Weight.optional(),
  italic: z.boolean().optional(),
  underline: z.boolean().optional(),
  color: Paint.optional(),
  size: z.number().nonnegative().optional(),
  font: Font.optional(),
  /** Letter spacing in 1/1000 em (−100…300); PPTX spc = tracking × size(pt) / 10. */
  tracking: z.number().min(-100).max(300).optional(),
  /** A live field: its text is kept equal to the slide's number (core renumbers after every op); PPTX a:fld slidenum. */
  field: z.enum(["slideNumber"]).optional(),
});
export type Run = z.infer<typeof RunSchema>;

export const ParagraphSchema = z.strictObject({
  align: z.enum(["left", "center", "right"]).optional(),
  /** Line box = lineHeight × the paragraph's largest run size (0.8–2.5, default 1.2). */
  lineHeight: z.number().min(0.8).max(2.5).optional(),
  /** A list item: a marker ("•", "–", or its number "1." counting the number paragraphs in a row) hanging in an indent
   * of listIndent px, the text's wrapped lines under the text (PPTX a:buChar / a:buAutoNum, marL and indent). */
  list: z.enum(["bullet", "dash", "number"]).optional(),
  runs: z.array(RunSchema),
});
export type Paragraph = z.infer<typeof ParagraphSchema>;

const base = {
  id: z.string(),
  name: z.string().min(1),
  x: z.number(),
  y: z.number(),
  w: z.number().nonnegative(),
  h: z.number().nonnegative(),
  rotation: z.number().optional(),
  opacity: z.number().min(0).max(1).optional(),
  locked: z.boolean().optional(),
  /** A component part whose name was taken when it was placed or copied (names are unique on a slide): the slot it is
   * ("metric-1" drawn as "metric-4"). Unset, its name is its slot. The app's own; slotOf reads it. A hint, not data the
   * deck needs (as a component record is, recordOf): a value that is no name is dropped, never a deck that does not open. */
  slot: z.preprocess((v) => (typeof v === "string" && v.trim() ? v.trim() : undefined), z.string().optional()).optional(),
};

export const TextElSchema = z.strictObject({
  ...base,
  type: z.literal("text"),
  paragraphs: z.array(ParagraphSchema),
  verticalAlign: z.enum(["top", "middle", "bottom"]).optional(),
});
export type TextEl = z.infer<typeof TextElSchema>;

const StrokeSchema = z.strictObject({ color: Color, width: z.number().nonnegative() });
const ShadowSchema = z.strictObject({ color: Color, blur: z.number().nonnegative(), x: z.number(), y: z.number() });
export const ShapeElSchema = z.strictObject({
  ...base,
  type: z.literal("shape"),
  geometry: z.enum(["rect", "roundRect", "ellipse", "triangle", "line"]),
  fill: Paint.optional(),
  stroke: StrokeSchema.optional(),
  radius: z.number().nonnegative().optional(),
  shadow: ShadowSchema.optional(),
  paragraphs: z.array(ParagraphSchema).optional(),
  verticalAlign: z.enum(["top", "middle", "bottom"]).optional(),
  /** A line's arrowheads: "start" at its (0,0) end, "end" at its (w,h) end. Other geometries ignore it. */
  arrow: z.enum(["start", "end", "both"]).optional(),
});
export type ShapeEl = z.infer<typeof ShapeElSchema>;
/** Where text sits vertically: text boxes default to top, shapes to middle; a line's label is always centred. */
export const textVAlign = (el: TextEl | ShapeEl) =>
  el.type === "text" ? el.verticalAlign ?? "top" : el.geometry === "line" ? "middle" : el.verticalAlign ?? "middle";
/** The stroke a shape draws: its own, else a 2px text-coloured one for lines and none for other shapes. Width 0 draws no line. */
export const shapeStroke = (el: ShapeEl) => el.stroke ?? (el.geometry === "line" ? { color: "text", width: 2 } : undefined);

const CropSchema = z.strictObject({ l: z.number().min(0).max(1), t: z.number().min(0).max(1), r: z.number().min(0).max(1), b: z.number().min(0).max(1) })
  .refine((c) => c.l + c.r < 1 && c.t + c.b < 1, "crop sums must be less than 1");
/** No assetId: an empty image slot, drawn as a placeholder panel until an image fills it. `mask: "ellipse"` wins over
 * `radius`; both clip the picture's box (PPTX prstGeom ellipse / roundRect). The stroke is centred on that edge. */
export const ImageElSchema = z.strictObject({
  ...base, type: z.literal("image"), assetId: z.string().optional(), fit: z.enum(["cover", "contain", "fill"]), crop: CropSchema.optional(),
  radius: z.number().nonnegative().optional(), mask: z.enum(["ellipse"]).optional(), stroke: StrokeSchema.optional(),
  /** Drawn in greys (PPTX a:grayscl). */
  grayscale: z.boolean().optional(),
  /** An outer shadow of the picture's shape, as a shape's (PPTX a:outerShdw). */
  shadow: ShadowSchema.optional(),
});
export type ImageEl = z.infer<typeof ImageElSchema> & { paragraphs?: undefined };

export const CellSchema = z.strictObject({
  paragraphs: z.array(ParagraphSchema),
  fill: Color.optional(),
  verticalAlign: z.enum(["top", "middle", "bottom"]).optional(),
  rowSpan: z.number().int().positive().optional(),
  colSpan: z.number().int().positive().optional(),
});
export type Cell = z.infer<typeof CellSchema>;
// PowerPoint draws tables and charts (graphic frames) unrotated and refuses to rotate them, so Colabo does too.
const NO_FRAME_ROTATION = "tables and charts cannot be rotated (PowerPoint draws them unrotated)";
/** Rules of a ruled table (core/table cellStyle): horizontal lines at the top and bottom edges, under the header row,
 * above the total row and between the other rows; vertical lines at the sides and between columns. Unset: no line. */
const TableRulesSchema = z.strictObject({
  top: StrokeSchema.optional(), header: StrokeSchema.optional(), rows: StrokeSchema.optional(), total: StrokeSchema.optional(),
  bottom: StrokeSchema.optional(), columns: StrokeSchema.optional(), sides: StrokeSchema.optional(),
});
export type TableRules = z.infer<typeof TableRulesSchema>;
const Align = z.enum(["left", "center", "right"]);
export const TableElSchema = z.strictObject({
  ...base, type: z.literal("table"),
  columns: z.array(z.number().positive()).min(1),
  rows: z.array(z.number().positive()).min(1),
  cells: z.array(z.array(CellSchema)),
  /** Without `rules`: a grid, every cell edge in this stroke (default 1px muted). */
  stroke: z.strictObject({ color: Color, width: z.number().nonnegative() }).optional(),
  /** Set: the table draws these rules instead of the grid (outer columns then take no side padding). */
  rules: TableRulesSchema.optional(),
  /** First row as a header (label type: 16px, 600, muted), last row as a total (bold); runs' own style wins. */
  header: z.boolean().optional(),
  total: z.boolean().optional(),
  /** Each column's text alignment, for paragraphs that set none (numbers right). */
  columnAlign: z.array(Align).optional(),
  /** Space left and right of the text in each cell, px (default 8; top and bottom stay 8). */
  padding: z.number().min(0).max(64).optional(),
  /** One column framed (the current period in an IR table): a rule down both sides, closed above the header row and
   * under the last row (default 2px text); optionally a fill under its cells that set none. */
  emphasisColumn: z.strictObject({ index: z.number().int().min(0), rule: StrokeSchema.optional(), fill: Color.optional() }).optional(),
}).superRefine((t, ctx) => {
  const issue = (message: string) => ctx.addIssue({ code: "custom", message });
  if (t.emphasisColumn && t.emphasisColumn.index >= t.columns.length) issue(`emphasisColumn index ${t.emphasisColumn.index} is past the last column (${t.columns.length - 1})`);
  if (t.rotation) ctx.addIssue({ code: "custom", path: ["rotation"], message: NO_FRAME_ROTATION });
  if (t.cells.length !== t.rows.length || t.cells.some((r) => r.length !== t.columns.length)) { issue("cells must match rows × columns"); return; }
  if (t.columnAlign && t.columnAlign.length !== t.columns.length) issue(`columnAlign has ${t.columnAlign.length} entries for ${t.columns.length} columns`);
  if (Math.abs(t.w - t.columns.reduce((a,b) => a+b,0)) > 1e-6 || Math.abs(t.h - t.rows.reduce((a,b) => a+b,0)) > 1e-6) issue("table box must match columns and rows");
  const occupied = new Set<string>();
  t.cells.forEach((row,r) => row.forEach((c,col) => {
    const rs = c.rowSpan ?? 1, cs = c.colSpan ?? 1;
    if (occupied.has(`${r}:${col}`)) {
      if (c.paragraphs.length || rs !== 1 || cs !== 1) issue("covered cells must be empty without spans (merged regions overlap)");
      return;
    }
    if (r+rs > t.rows.length || col+cs > t.columns.length) { issue("merged region extends outside table"); return; }
    for (let y=r; y<r+rs; y++) for (let x=col; x<col+cs; x++) {
      const key = `${y}:${x}`;
      if (occupied.has(key)) issue("merged regions overlap");
      occupied.add(key);
    }
  }));
});
export type TableEl = z.infer<typeof TableElSchema> & { paragraphs?: undefined };
type HighlightOf = { highlight?: string[]; categories: string[]; series: { name: string }[] };
/** What `highlight` names: categories (all of them are), else series (all of them are), else null (none or invalid). */
export function highlightMode(c: HighlightOf): "category" | "series" | null {
  const h = c.highlight ?? [];
  if (!h.length) return null;
  if (h.every((n) => c.categories.includes(n))) return "category";
  if (h.every((n) => c.series.some((s) => s.name === n))) return "series";
  return null;
}
/** Why `highlight` is invalid, or "" (checked by the chart schema). */
function highlightIssue(c: HighlightOf): string {
  if (!c.highlight?.length || highlightMode(c)) return "";
  const lists = `categories: ${c.categories.join(", ")}; series: ${c.series.map((s) => s.name).join(", ")}`;
  const bad = c.highlight.find((n) => !c.categories.includes(n) && !c.series.some((s) => s.name === n));
  return bad !== undefined ? `highlight '${bad}' is not a category or a series; ${lists}` : `highlight names categories or series, not both; ${lists}`;
}

const ChartSeriesSchema = z.strictObject({ name: z.string(), values: z.array(z.number()), color: Color.optional() });
export type ChartKind = "bar" | "line" | "pie";
export const ChartElSchema = z.strictObject({
  ...base, type: z.literal("chart"),
  kind: z.enum(["bar", "line", "pie"]),
  horizontal: z.boolean().optional(),
  donut: z.boolean().optional(),
  categories: z.array(z.string()).min(1, "a chart needs at least one category"),
  series: z.array(ChartSeriesSchema).min(1, "a chart needs at least one series"),
  legend: z.boolean().optional(),
  /** Value labels: true on every point (with several series, of the highlighted ones); "all" on every point of every
   * series; "ends" on the first, last and highlighted; "focus" on the highlighted only (the last point without a
   * highlight). */
  labels: z.union([z.boolean(), z.enum(["all", "ends", "focus"])]).optional(),
  /** How value labels are written: fixed `decimals`, a `prefix` and `suffix` ("$", "%", "억"), `sign` a "+" on positive
   * changes; with a format, negatives take the real minus sign (U+2212). PPTX c:numFmt on the data labels. Unset: as
   * typed (thousands grouped when every value is whole and one reaches 1,000). */
  format: z.strictObject({
    decimals: z.number().int().min(0).max(6).optional(),
    prefix: z.string().max(8).refine((t) => !/["\\;]/.test(t), "prefix may not contain \", \\ or ;").optional(),
    suffix: z.string().max(8).refine((t) => !/["\\;]/.test(t), "suffix may not contain \", \\ or ;").optional(),
    sign: z.boolean().optional(),
  }).optional(),
  /** Chart text size in px (category, value and axis labels, legend; default 16). Shown decks set it larger. */
  fontSize: z.number().min(10).max(48).optional(),
  /** The value axis: "full" (gridlines and tick labels, the default), "minimal" (gridlines only), "none" (a baseline). */
  axis: z.enum(["full", "minimal", "none"]).optional(),
  /** Category names (a pie's slices), or series names, kept in colour while the rest recede; see core/chart chartPaint. */
  highlight: z.array(z.string()).optional(),
  /** The value axis's ends (bar, line): two charts side by side on one measure share them. Unset: from the data
   * (core/chart valueScale); a value past an end widens the axis to it. PPTX c:scaling c:min / c:max. */
  min: z.number().optional(),
  max: z.number().optional(),
  /** The least room (px) the category labels take before the plot starts (bar, line): two charts side by side with the
   * same `labelWidth` and width start and end their plots alike, so equal values draw at equal lengths (r3 B12). */
  labelWidth: z.number().min(0).max(800).optional(),
}).superRefine((c, ctx) => {
  const issue = (message: string) => ctx.addIssue({ code: "custom", message });
  if (c.rotation) ctx.addIssue({ code: "custom", path: ["rotation"], message: NO_FRAME_ROTATION });
  for (const s of c.series) {
    if (s.values.length !== c.categories.length) issue(`series '${s.name}' has ${s.values.length} values but there are ${c.categories.length} categories`);
    const big = s.values.find((v) => Math.abs(v) > 1e15); // keeps sums and scales finite
    if (big !== undefined) issue(`series '${s.name}' value ${big} is outside ±1e15`);
  }
  if (c.horizontal && c.kind !== "bar") issue("horizontal applies only to bar charts");
  if (c.min !== undefined && c.max !== undefined && !(c.min < c.max)) issue(`min ${c.min} must be under max ${c.max}`);
  if ((c.min !== undefined || c.max !== undefined) && c.kind === "pie") issue("min and max apply only to bar and line charts");
  if (c.donut && c.kind !== "pie") issue("donut applies only to pie charts");
  if (c.highlight?.length && c.kind === "pie" && highlightMode(c) !== "category") issue("a pie's highlight names its categories (the slices it is about)");
  else if (highlightIssue(c)) issue(highlightIssue(c));
  if (c.kind === "pie") {
    if (c.series.length !== 1) issue(`a pie chart takes exactly one series (got ${c.series.length})`);
    else if (c.series[0].values.some((v) => v < 0) || !(c.series[0].values.reduce((a, b) => a + b, 0) > 0)) issue("pie values must be ≥ 0 and add up to more than 0");
  }
});
export type ChartEl = z.infer<typeof ChartElSchema> & { paragraphs?: undefined };

type Base = { id: string; name: string; x: number; y: number; w: number; h: number; rotation?: number; opacity?: number; locked?: boolean; slot?: string };
/** The component slot a part is: its name, unless it was renamed when it was placed (a slide's second group of a layout). */
export const slotOf = (e: { name: string; slot?: string }) => e.slot ?? e.name;
/** The component a group was inserted as and the options its insert calls gave ("size", "focus", "table-columns"…),
 * saved with the deck: what a replace into the same component keeps of what its call leaves out. `scale` is the type's
 * scale when the group was placed at another width than its design's (insertComponent w): a size it draws there is
 * its box's, not the role's. */
const ComponentRecordSchema = z.strictObject({
  id: z.string().min(1), options: z.record(z.string(), z.string()), scale: z.number().positive().optional(),
  // The box its calls gave (insertComponent x, y, w, h), kept by a replace that gives none (r5 B11, C10).
  box: z.strictObject({ x: z.number().optional(), y: z.number().optional(), w: z.number().positive().optional(), h: z.number().positive().optional() }).optional(),
  // Where the group's body (its parts out of the head and foot bands) was drawn when the record was written (r7 review: a
  // copy pasted 300px lower replaced back onto the original): a replace moves the recorded box by as much as the group
  // has moved since, however it was moved (update, the editor's copy and paste, a copy added by hand).
  // `parts`: each body part's type, x, y and w then, so a move is read from the parts that are still there (r8 review: a
  // title deleted by hand lowered the body's top and read as a move).
  at: z.strictObject({ x: z.number(), y: z.number(), w: z.number().nonnegative(), h: z.number().nonnegative(), parts: z.array(z.tuple([z.string(), z.number(), z.number(), z.number()])).optional() }).optional(),
  // The fill the app set the scrim over the group's photo to: a scrim that has another now was set by hand.
  scrim: GradientSchema.optional(),
  // How the app drew each chart (its slot; chartKept as JSON): what its chart has otherwise now was set by hand.
  look: z.record(z.string(), z.string()).optional(),
});
export type ComponentRecord = z.infer<typeof ComponentRecordSchema>;
/** What a record keeps as JSON (`look`'s values); `or` when there is none or it cannot be read. */
export function parsed<T>(json: string | undefined, or: T): T {
  try { return JSON.parse(json ?? "") as T; } catch { return or; }
}
/** A saved record as a hint, not data the deck needs (r5 review: a numeric "size" made the whole deck refuse to open):
 * a value of another type is read as its text when it is a number or a flag, else dropped; a record with no id goes. */
export function recordOf(raw: unknown): ComponentRecord | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== "string" || !r.id) return undefined;
  const options = Object.fromEntries(Object.entries(r.options && typeof r.options === "object" && !Array.isArray(r.options) ? r.options : {})
    .flatMap(([k, v]): [string, string][] => (typeof v === "string" ? [[k, v]] : (typeof v === "number" && Number.isFinite(v)) || typeof v === "boolean" ? [[k, String(v)]] : [])));
  const fine = (v: unknown, positive = false) => typeof v === "number" && Number.isFinite(v) && (!positive || v > 0);
  const b = r.box && typeof r.box === "object" && !Array.isArray(r.box) ? (r.box as Record<string, unknown>) : {};
  const box = Object.fromEntries((["x", "y", "w", "h"] as const).filter((k) => fine(b[k], k === "w" || k === "h")).map((k) => [k, b[k] as number]));
  const a = r.at && typeof r.at === "object" && !Array.isArray(r.at) ? (r.at as Record<string, unknown>) : {};
  const parts = Array.isArray(a.parts) ? (a.parts as unknown[]).filter((q): q is [string, number, number, number] => Array.isArray(q) && q.length === 4 && typeof q[0] === "string" && fine(q[1]) && fine(q[2]) && fine(q[3])) : [];
  const at = fine(a.x) && fine(a.y) && fine(a.w) && fine(a.h) && (a.w as number) >= 0 && (a.h as number) >= 0 ? { x: a.x as number, y: a.y as number, w: a.w as number, h: a.h as number, ...(parts.length && { parts }) } : undefined;
  const scrim = GradientSchema.safeParse(r.scrim);
  const look = typeof r.look === "object" && r.look && !Array.isArray(r.look) ? Object.fromEntries(Object.entries(r.look).filter((e): e is [string, string] => typeof e[1] === "string")) : undefined;
  return { id: r.id, options, ...(fine(r.scale, true) && { scale: r.scale as number }), ...(Object.keys(box).length && { box }), ...(at && { at }), ...(scrim.success && { scrim: scrim.data }), ...(look && Object.keys(look).length && { look }) };
}
/** Children use slide coordinates; x·y·w·h are the union of the children's unrotated boxes (core keeps it so). */
// paragraphs?: undefined lets `el.paragraphs ?? []` read any element.
export type GroupEl = Base & { type: "group"; children: Element[]; component?: ComponentRecord; paragraphs?: undefined };
export type Element = TextEl | ShapeEl | ImageEl | TableEl | ChartEl | GroupEl;
export const isLine = (el: Element) => el.type === "shape" && el.geometry === "line";

// ponytail: groups never rotate; a rotated group needs children stored relative to the group to stay consistent.
export const GroupElSchema = z
  .strictObject({
    ...base,
    type: z.literal("group"),
    children: z.lazy((): z.ZodType<Element[]> => z.array(ElementSchema).min(1, "a group needs at least one child")),
    component: z.preprocess(recordOf, ComponentRecordSchema.optional()).optional(),
  })
  .superRefine((g, ctx) => {
    if (g.rotation) ctx.addIssue({ code: "custom", path: ["rotation"], message: "groups cannot be rotated; rotate the children or ungroup" });
  });
export const ElementSchema: z.ZodType<Element> = z.discriminatedUnion("type", [TextElSchema, ShapeElSchema, ImageElSchema, TableElSchema, ChartElSchema, GroupElSchema]);

const FromSchema = z.enum(["left", "right", "top", "bottom"]);
export type From = z.infer<typeof FromSchema>;

const MOVES = ["appear", "fade", "fly", "wipe", "zoom", "float"] as const;
export const EFFECTS_BY_KIND = { entrance: MOVES, exit: MOVES, emphasis: ["pulse", "spin", "grow"] } as const;
const EffectSchema = z.enum([...MOVES, ...EFFECTS_BY_KIND.emphasis]);
export type Effect = z.infer<typeof EffectSchema>;
const Duration = z.number().min(0).max(10000);

export const AnimationSchema = z
  .strictObject({
    id: z.string(),
    target: z.string(),
    kind: z.enum(["entrance", "emphasis", "exit"]),
    effect: EffectSchema,
    from: FromSchema.optional(),
    trigger: z.enum(["onClick", "withPrevious", "afterPrevious"]),
    delay: z.number().min(0),
    duration: Duration,
  })
  .superRefine((a, ctx) => {
    const allowed: readonly string[] = EFFECTS_BY_KIND[a.kind];
    if (!allowed.includes(a.effect))
      ctx.addIssue({ code: "custom", message: `effect '${a.effect}' is not valid for kind '${a.kind}' (use one of ${allowed.join(", ")})` });
    if (a.from !== undefined && a.effect !== "fly" && a.effect !== "wipe")
      ctx.addIssue({ code: "custom", message: "'from' only applies to fly and wipe" });
  });
export type Animation = z.infer<typeof AnimationSchema>;
/** What an animation runs (ms) when nobody says: an exit is shorter than an entrance (motion.exit.duration). */
export const defaultMs = (kind: Animation["kind"], effect: Effect) => (effect === "appear" ? 0 : kind === "exit" ? 250 : 500);

export const TransitionSchema = z
  .strictObject({
    effect: z.enum(["none", "fade", "push", "wipe", "morph"]),
    duration: Duration,
    from: FromSchema.optional(),
  })
  .superRefine((t, ctx) => {
    if (t.from !== undefined && t.effect !== "push" && t.effect !== "wipe")
      ctx.addIssue({ code: "custom", message: "'from' only applies to push and wipe" });
  });
export type Transition = z.infer<typeof TransitionSchema>;

/** Side used when `from` is omitted: PowerPoint's defaults, as PowerPoint saves them (Fly In and Wipe
 * entrances subtype 4 = from bottom; Push transition dir="u" = from bottom; Wipe transition with the schema
 * default dir="l" = from right). Captures: https://github.com/office-kit/pptx/tree/main/test/fixtures/native */
export const DEFAULT_FROM = {
  animation: { fly: "bottom", wipe: "bottom" },
  transition: { push: "bottom", wipe: "right" },
} as const satisfies { animation: Partial<Record<Effect, From>>; transition: Partial<Record<Transition["effect"], From>> };

export const SlideSchema = z.strictObject({
  id: z.string(),
  background: Paint,
  elements: z.array(ElementSchema),
  notes: z.string(),
  animations: z.array(AnimationSchema).default([]),
  transition: TransitionSchema.default({ effect: "none", duration: 0 }),
  /** A step of a step run (op stepRun): the id of the run's first slide. Agent and lint metadata, not exported. */
  stepOf: z.string().optional(),
}).superRefine((s, ctx) => {
  for (const [i, a] of s.animations.entries())
    if (!s.elements.some((e) => e.id === a.target))
      ctx.addIssue({
        code: "custom",
        path: ["animations", i, "target"],
        message: `animation '${a.id}' targets '${a.target}', which is not on this slide`,
      });
});
export type Slide = z.infer<typeof SlideSchema>;

/** A theme's type: `heading` and `body` families (PPTX major/minor fonts). A run's `font` may name the tokens
 * "heading" (heading family, Hangul in `headingEa` when the heading is Latin-only, at `headingWeight` /
 * `headingEaWeight` unless the run sets a weight) or "mono" (`mono`, else the body). `headingMin` (px) is for a
 * display-only heading face: "heading" runs smaller than it take the body family, heavy (fonts/registry runType). */
export const ThemeFontsSchema = z.strictObject({
  heading: Font, body: Font, headingEa: Font.optional(), mono: Font.optional(),
  headingWeight: Weight.optional(), headingEaWeight: Weight.optional(), headingMin: z.number().int().min(8).max(400).optional(),
});
const ThemeSchema = z.strictObject({
  colors: z.record(z.string(), HexColor),
  fonts: ThemeFontsSchema,
  /** Named gradients ("gradient.<name>" in a paint), from the preset (core/themes.ts). */
  gradients: z.record(z.string(), GradientSchema).optional(),
});
export type Theme = z.infer<typeof ThemeSchema>;

// The default (plain), shown decks (watched while someone talks), then read decks; src/kb/recipes.json holds each one (kb.test.ts).
export const RECIPE_IDS = ["plain", "keynote", "launch", "pitch", "editorial", "lesson", "report", "ir", "review"] as const;
export const DeckSchema = z.strictObject({
  version: z.literal(1),
  theme: ThemeSchema,
  /** The deck's style recipe (core/recipes.ts): agent-facing metadata, not exported. */
  recipe: z.enum(RECIPE_IDS).optional(),
  /** How long the talk is (minutes): agent-facing metadata for the slide count outline suggests, not exported. */
  minutes: z.number().min(1).max(240).optional(),
  slides: z.array(SlideSchema).min(1),
});
export type Deck = z.infer<typeof DeckSchema>;

export function newId(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 8).padEnd(6, "0")}`;
}

export function newSlide(): Slide {
  return { id: newId("s"), background: "bg", elements: [], notes: "", animations: [], transition: { effect: "none", duration: 0 } };
}

export function newDeck(): Deck {
  return {
    version: 1,
    theme: {
      colors: { bg: "#ffffff", surface: "#f4f4f5", text: "#18181b", muted: "#71717a", accent1: "#2563eb" },
      fonts: { heading: "Pretendard", body: "Pretendard" },
    },
    slides: [newSlide()],
  };
}

export function resolveColor(theme: Theme, c: Color): string {
  if (Object.hasOwn(theme.colors, c)) return theme.colors[c];
  // A theme gradient where one colour is wanted (swatches, legacy readers): its first stop.
  const g = c.startsWith("gradient.") ? theme.gradients?.[c.slice(9)] : undefined;
  return g ? resolveColor(theme, g.stops[0].color) : c;
}

/** The gradient a paint is (a theme gradient's own value), or undefined for a colour or an unknown name. */
export function gradientOf(theme: Theme, p: Paint | undefined): Gradient | undefined {
  if (p === undefined) return undefined;
  if (typeof p !== "string") return p;
  return p.startsWith("gradient.") ? theme.gradients?.[p.slice(9)] : undefined;
}
/** A paint with its colours (a gradient's stops) mapped through `f`; a theme gradient's name stays. */
export const mapPaint = (p: Paint, f: (c: string) => string): Paint =>
  typeof p !== "string" ? { ...p, stops: p.stops.map((s) => ({ ...s, color: f(s.color) })) } : p.startsWith("gradient.") ? p : f(p);
/** One colour for a paint: itself, else the gradient's first stop (where one colour is all a reader can use). */
export const paintColor = (theme: Theme, p: Paint): string =>
  typeof p === "string" ? resolveColor(theme, p) : resolveColor(theme, p.stops[0].color);

/** #rgb(a) / #rrggbb(aa) → #rrggbbaa with the alpha multiplied by `a` (other values as they are). */
function withAlpha(hex: string, a = 1): string {
  const m = /^#([0-9a-f]{3,8})$/i.exec(hex);
  if (!m || a >= 1 && m[1].length !== 4 && m[1].length !== 8) return hex;
  const h = m[1].length <= 4 ? [...m[1]].map((c) => c + c).join("") : m[1];
  const own = h.length === 8 ? parseInt(h.slice(6), 16) / 255 : 1;
  return `#${h.slice(0, 6)}${Math.round(own * a * 255).toString(16).padStart(2, "0")}`;
}
/** CSS for a gradient: linear at CSS angle 90° − angle; radial a circle out to the box's farthest corner, as
 * PowerPoint draws a:path circle (measured in PowerPoint 2016: a circle, not an ellipse, in a wide box). In an ellipse
 * (`ellipse`) it is the ellipse through the box's corners, which PPTX writes as a:path shape with the stops × √2. */
export function cssGradient(theme: Theme, g: Gradient, ellipse = false): string {
  // In position order, as PPTX writes them (CSS would clamp a stop placed before the one it follows).
  const stops = [...g.stops].sort((a, b) => a.pos - b.pos).map((s) => `${withAlpha(resolveColor(theme, s.color), s.alpha)} ${+(s.pos * 100).toFixed(2)}%`).join(", ");
  return g.kind === "radial" ? `radial-gradient(${ellipse ? "" : "circle "}farthest-corner, ${stops})` : `linear-gradient(${+(90 - (g.angle ?? 0)).toFixed(2)}deg, ${stops})`;
}
/** CSS background for a paint (`ellipse`: an ellipse shape's fill, see cssGradient). */
export const cssPaint = (theme: Theme, p: Paint, ellipse = false): string => { const g = gradientOf(theme, p); return g ? cssGradient(theme, g, ellipse) : paintColor(theme, p); };
