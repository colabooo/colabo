import { newDeck, type Deck, type Theme } from "./model";

// Built-in themes. The agent picks one with {"op":"setTheme","preset":id}; the Inspector lists them when nothing is
// selected. Each sets every standard token, so switching presets replaces the whole palette (custom tokens stay).
// `mood` is agent-facing (tools.ts); the UI name is t(`theme.${id}`). Pretendard is the only bundled font.
// themes.test.ts checks WCAG AA for every palette.
const fonts = { heading: "Pretendard", body: "Pretendard" };
export const THEMES = [
  { id: "ink", mood: "light, warm paper with ink-black text and a vermilion accent; editorial, culture, essays, reports",
    colors: { bg: "#fbf9f6", surface: "#f1ede6", text: "#1a1a1a", muted: "#5e5a54", accent1: "#c2321b", accent2: "#2f2f2f", accent3: "#9a8f80" } },
  { id: "forest", mood: "light, cool white with a deep forest-green accent; finance, health, sustainability, research",
    colors: { bg: "#f7f9f8", surface: "#e9efeb", text: "#13201a", muted: "#4f5d56", accent1: "#1d6b45", accent2: "#66844a", accent3: "#8a7d5c" } },
  { id: "harbor", mood: "dark navy with a teal accent; banking, engineering, data, infrastructure",
    colors: { bg: "#0e1b26", surface: "#172a38", text: "#eef3f6", muted: "#9db1be", accent1: "#3cc4b4", accent2: "#7fa7c9", accent3: "#4f6b80" } },
  { id: "tomato", mood: "dark warm espresso with a tomato accent; food, retail, consumer brands, launches",
    colors: { bg: "#1d1815", surface: "#332a26", text: "#f6efea", muted: "#b5a89f", accent1: "#ff6b4f", accent2: "#e8b26a", accent3: "#7d6d64" } },
  { id: "moss", mood: "light, sage-green paper with a moss-olive accent; climate, agriculture, craft, education",
    colors: { bg: "#e4e8d4", surface: "#d3d9bf", text: "#1d2216", muted: "#4b5240", accent1: "#4a6123", accent2: "#8a6326", accent3: "#6d7559" } },
  { id: "graphite", mood: "dark graphite with an amber accent; product demos, developer tools, technical talks",
    colors: { bg: "#1b1c1e", surface: "#2f3135", text: "#f2f2f0", muted: "#a3a5a8", accent1: "#f0b33c", accent2: "#d0d2d6", accent3: "#6b6e73" } },
] as const;
export type ThemeId = (typeof THEMES)[number]["id"];
export const THEME_IDS = THEMES.map((p) => p.id);
export const DEFAULT_THEME: ThemeId = "ink";

export function presetTheme(id: ThemeId): Theme {
  return { colors: { ...THEMES.find((p) => p.id === id)!.colors }, fonts: { ...fonts } };
}

/** The preset a theme currently is, if every preset token and font matches. */
export function matchPreset(theme: Theme): ThemeId | undefined {
  return THEMES.find((p) => Object.entries(p.colors).every(([k, v]) => theme.colors[k]?.toLowerCase() === v)
    && theme.fonts.heading === fonts.heading && theme.fonts.body === fonts.body)?.id;
}

/** The deck the app opens with and deck_new makes. newDeck() keeps the plain palette that tests, golden exports and
 * PPTX token fallbacks are written against. */
export const startingDeck = (): Deck => ({ ...newDeck(), theme: presetTheme(DEFAULT_THEME) });
