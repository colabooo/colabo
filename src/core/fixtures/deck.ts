// What the round tests (r3 to r13) read a deck with.
import { lintDeck } from "../../lint/rules";
import { newDeck, type Deck, type TextEl } from "../model";
import { applyOps } from "../ops";
import { walk } from "../tree";

export const ok = (d: Deck, ops: unknown[]) => { const r = applyOps(d, ops); if (!r.ok) throw new Error(r.message); return r; };
export const deckFor = (preset: string, recipe: string) => ok(newDeck(), [{ op: "setTheme", preset, recipe }]).deck;
export const els = (d: Deck, slide = 0) => walk(d.slides[slide].elements).map((n) => n.el);
export const named = (d: Deck, name: string, slide = 0) => els(d, slide).find((e) => e.name === name) as TextEl | undefined;
export const notes = (r: { notes?: string[] }) => (r.notes ?? []).join("\n");
export const lint = (d: Deck, rule: string) => lintDeck(d).filter((f) => f.rule === rule);
export const ins = (slide: number, component: string, text?: Record<string, string>, more: Record<string, unknown> = {}) => ({ op: "insertComponent", slide, component, ...(text && { text }), ...more });
