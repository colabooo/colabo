import { z } from "zod";

export const SLIDE_W = 1280;
export const SLIDE_H = 720;

const Color = z.string();
export type Color = z.infer<typeof Color>;

export const RunSchema = z.strictObject({
  text: z.string(),
  bold: z.boolean().optional(),
  italic: z.boolean().optional(),
  underline: z.boolean().optional(),
  color: Color.optional(),
  size: z.number().optional(),
  font: z.string().optional(),
});
export type Run = z.infer<typeof RunSchema>;

export const ParagraphSchema = z.strictObject({
  align: z.enum(["left", "center", "right"]).optional(),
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
};

export const TextElSchema = z.strictObject({
  ...base,
  type: z.literal("text"),
  paragraphs: z.array(ParagraphSchema),
  verticalAlign: z.enum(["top", "middle", "bottom"]).optional(),
});
export type TextEl = z.infer<typeof TextElSchema>;

export const ShapeElSchema = z.strictObject({
  ...base,
  type: z.literal("shape"),
  geometry: z.enum(["rect", "roundRect", "ellipse", "triangle", "line"]),
  fill: Color.optional(),
  stroke: z.strictObject({ color: Color, width: z.number() }).optional(),
  radius: z.number().optional(),
  paragraphs: z.array(ParagraphSchema).optional(),
});
export type ShapeEl = z.infer<typeof ShapeElSchema>;

export const ElementSchema = z.discriminatedUnion("type", [TextElSchema, ShapeElSchema]);
export type Element = z.infer<typeof ElementSchema>;

export const SlideSchema = z.strictObject({
  id: z.string(),
  background: Color,
  elements: z.array(ElementSchema),
  notes: z.string(),
});
export type Slide = z.infer<typeof SlideSchema>;

export const ThemeSchema = z.strictObject({
  colors: z.record(z.string(), z.string()),
  fonts: z.strictObject({ heading: z.string(), body: z.string() }),
});
export type Theme = z.infer<typeof ThemeSchema>;

export const DeckSchema = z.strictObject({
  version: z.literal(1),
  theme: ThemeSchema,
  slides: z.array(SlideSchema).min(1),
});
export type Deck = z.infer<typeof DeckSchema>;

export function newId(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 8).padEnd(6, "0")}`;
}

export function newSlide(): Slide {
  return { id: newId("s"), background: "bg", elements: [], notes: "" };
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
  return Object.hasOwn(theme.colors, c) ? theme.colors[c] : c;
}
