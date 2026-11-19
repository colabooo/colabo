import { newDeck, type Deck, type Theme } from "./model";

// Built-in themes. The agent picks one with {"op":"setTheme","preset":id}; the Inspector lists them when nothing is
// selected. Each sets every standard token and the fonts, so switching presets replaces the whole palette and type
// (custom tokens stay). `mood` is agent-facing (tools.ts); the UI name is t(`theme.${id}`). Fonts are bundled ones
// (fonts/registry.ts): runs with font "heading" take `heading` (Hangul in `headingEa`) at the heading weights, runs
// with font "mono" take `mono`; cobalt's display-only face draws titles from 72px up, smaller headings are Pretendard
// ExtraBold (headingMin). themes.test.ts checks WCAG AA for every palette and that each pairing exports cleanly.
type Fonts = Theme["fonts"];
const sans: Fonts = { heading: "Pretendard", body: "Pretendard" }; // headings 700 unless a theme says otherwise
const mono = "JetBrains Mono";
export const THEMES = [
  { id: "ink", mood: "light, warm paper with ink-black text and a vermilion accent; Pretendard Bold headings; editorial, culture, essays, reports",
    colors: { bg: "#fbf9f6", surface: "#f1ede6", text: "#1a1a1a", muted: "#5e5a54", accent1: "#c2321b", accent2: "#2f2f2f", accent3: "#9a8f80" },
    fonts: sans },
  { id: "forest", mood: "light, cool white with a deep forest-green accent; Pretendard SemiBold headings; finance, health, sustainability, research",
    colors: { bg: "#f7f9f8", surface: "#e9efeb", text: "#13201a", muted: "#4f5d56", accent1: "#1d6b45", accent2: "#66844a", accent3: "#8a7d5c" },
    fonts: { ...sans, headingWeight: 600 } },
  { id: "harbor", mood: "dark navy with a teal accent; Geist headings, mono labels; banking, engineering, data, infrastructure",
    colors: { bg: "#0e1b26", surface: "#172a38", text: "#eef3f6", muted: "#9db1be", accent1: "#3cc4b4", accent2: "#7fa7c9", accent3: "#4f6b80" },
    fonts: { heading: "Geist", headingEa: "Pretendard", body: "Pretendard", mono, headingWeight: 600 } },
  { id: "tomato", mood: "dark warm espresso with a tomato accent; Paperlogy Bold headings; food, retail, consumer brands, launches",
    colors: { bg: "#1d1815", surface: "#332a26", text: "#f6efea", muted: "#b5a89f", accent1: "#ff6b4f", accent2: "#e8b26a", accent3: "#7d6d64" },
    fonts: { heading: "Paperlogy", body: "Pretendard" } },
  { id: "moss", mood: "light, sage-green paper with a moss-olive accent; MaruBuri serif headings; climate, agriculture, craft, education",
    colors: { bg: "#e4e8d4", surface: "#d3d9bf", text: "#1d2216", muted: "#4b5240", accent1: "#4a6123", accent2: "#8a6326", accent3: "#6d7559" },
    fonts: { heading: "MaruBuri", body: "Pretendard" } },
  { id: "graphite", mood: "dark graphite with an amber accent; Pretendard Bold headings, mono labels; product demos, developer tools, technical talks",
    colors: { bg: "#1b1c1e", surface: "#2f3135", text: "#f2f2f0", muted: "#a3a5a8", accent1: "#f0b33c", accent2: "#d0d2d6", accent3: "#6b6e73" },
    fonts: { ...sans, mono } },
  { id: "noir", mood: "pure black with a lime accent; Geist SemiBold and Pretendard ExtraBold headings, mono labels; keynotes, launches, tech conferences",
    colors: { bg: "#0a0a0b", surface: "#1d1e20", text: "#f4f4f1", muted: "#a2a4a7", accent1: "#c8f169", accent2: "#e9e9e4", accent3: "#5f6266" },
    fonts: { heading: "Geist", headingEa: "Pretendard", body: "Pretendard", mono, headingWeight: 600, headingEaWeight: 800 } },
  { id: "paper", mood: "light cream paper with an oxblood accent; Instrument Serif and MaruBuri headings at regular weight; editorial, humanities, annual reports, lectures",
    colors: { bg: "#f5f0e6", surface: "#e9e1d2", text: "#201c17", muted: "#5c544a", accent1: "#7a2e2a", accent2: "#3f5a4c", accent3: "#917b5a" },
    fonts: { heading: "Instrument Serif", headingEa: "MaruBuri", body: "Pretendard", headingWeight: 400 } },
  { id: "stone", mood: "light warm grey with a rust accent; Inter Light and Pretendard Medium headings; architecture, spaces, research findings",
    colors: { bg: "#e3e0d8", surface: "#d3cfc4", text: "#1b1a17", muted: "#4f4b44", accent1: "#8f3a1c", accent2: "#3d3a35", accent3: "#7a7366" },
    fonts: { heading: "Inter", headingEa: "Pretendard", body: "Pretendard", headingWeight: 300, headingEaWeight: 500 } },
  { id: "cobalt", mood: "white with cobalt blue and black; Black Han Sans display headings (72px and up; content titles and smaller headings Pretendard ExtraBold); posters, campaigns, education (no gradients)",
    colors: { bg: "#ffffff", surface: "#eef0f3", text: "#0d0d0d", muted: "#55585e", accent1: "#1745d1", accent2: "#0d0d0d", accent3: "#8a8f98" },
    fonts: { heading: "Black Han Sans", body: "Pretendard", headingWeight: 400, headingMin: 72 } },
  { id: "marigold", mood: "marigold-yellow background with a deep green accent for text and covers; Paperlogy Bold headings; colour-block decks, events, brands",
    colors: { bg: "#f1c64b", surface: "#e3b53a", text: "#1c1708", muted: "#4a3d12", accent1: "#1f4a33", accent2: "#a4401c", accent3: "#5f6f86" },
    fonts: { heading: "Paperlogy", body: "Pretendard" } },
  { id: "report", mood: "white with a report blue; Pretendard Bold headings; Korean business reports, IR, public sector",
    colors: { bg: "#ffffff", surface: "#eef3f8", text: "#14202e", muted: "#4f5b69", accent1: "#1658c4", accent2: "#6f8fb4", accent3: "#7f8a97" },
    fonts: sans },
] as const satisfies readonly { id: string; mood: string; colors: Record<string, string>; fonts: Fonts }[];
export type ThemeId = (typeof THEMES)[number]["id"];
export const THEME_IDS = THEMES.map((p) => p.id);
export const DEFAULT_THEME: ThemeId = "ink";

export function presetTheme(id: ThemeId): Theme {
  const p = THEMES.find((p) => p.id === id)!;
  return { colors: { ...p.colors }, fonts: { ...p.fonts } };
}

const sameFonts = (a: Fonts, b: Fonts) => {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]) as Set<keyof Fonts>;
  return [...keys].every((k) => a[k] === b[k]);
};

/** The preset a theme currently is, if every preset token and font matches. */
export function matchPreset(theme: Theme): ThemeId | undefined {
  return THEMES.find((p) => Object.entries(p.colors).every(([k, v]) => theme.colors[k]?.toLowerCase() === v) && sameFonts(theme.fonts, p.fonts))?.id;
}

/** The deck the app opens with and deck_new makes. newDeck() keeps the plain palette that tests, golden exports and
 * PPTX token fallbacks are written against. */
export const startingDeck = (): Deck => ({ ...newDeck(), theme: presetTheme(DEFAULT_THEME) });
