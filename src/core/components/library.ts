// Every component an insert can name: the built-ins, the older ids they replaced, and the user's library.
import { walk } from "../tree";
import { slotsOf, type Component } from "./parts";
import { BUILTIN_COMPONENTS } from "./builtins";
import { PLAIN_COMPONENTS } from "./plain";

// v1 ids that were redrawn under a new one: an insert by the old id gets the new design.
export const RENAMED: Record<string, string> = { "section-title": "section-panel", "chart-takeaway": "chart-focus", steps: "process", timeline: "timeline-years", "big-number": "hero-stat" };
/** Every id an insert accepts: the built-ins and the older ids they replaced. */
export const LAYOUT_IDS = new Set([...BUILTIN_COMPONENTS.map((c) => c.id), ...Object.keys(RENAMED)]);

// ---- the user's library, registered by src/editor/library.ts once read from disk ----
const mine = new Map<string, Component>();
export const userComponents = () => [...mine.values()].sort((a, b) => a.name.localeCompare(b.name));
export const putUserComponent = (c: Component) => void mine.set(c.id, c);
export const dropUserComponent = (id: string) => void mine.delete(id);
export const getComponent = (id: string) => BUILTIN_COMPONENTS.find((c) => c.id === (RENAMED[id] ?? id)) ?? mine.get(id);
export const componentIds = () => [...BUILTIN_COMPONENTS.map((c) => c.id), ...mine.keys()];
// Ids of library files that could not be read: a new component must not take (and overwrite) them.
const reserved = new Set<string>();
export const reserveComponentId = (id: string) => void reserved.add(id);
export const takenComponentIds = () => [...componentIds(), ...reserved];
/** Image assets the library holds, kept when a deck is replaced. */
export const componentAssets = () => [...mine.values()].flatMap((c) => walk(c.elements).flatMap(({ el }) => (el.type === "image" && el.assetId ? [el.assetId] : [])));

/** The agent's listing (outline with components: true). */
/** `plain`: a plain deck's listing, its own layouts and the user's in full, the other built-ins by id only. */
export function listComponents(unreadable: { id: string; error: string }[] = [], plain = false): string {
  const row = (kind: string, c: Component) => {
    // A built-in's photo slot that is drawn only when filled (cover's image behind the title) is listed with the others.
    const slots = slotsOf(c), images = [...walk(c.elements).flatMap(({ el }) => (el.type === "image" ? [`${el.name}${el.assetId ? "" : " (empty)"}`] : [])), ...(c.imageSlots ?? []).map((s) => `${s} (behind the text, under a scrim)`)];
    const r = Math.round;
    const scales = (["show", "read"] as const).filter((sc) => c.variants?.[sc]).map((sc) => `; in ${sc} decks: ${slotsOf(c, sc).join(", ")}`).join("");
    const limits = c.limits ? `; limits (Hangul / Latin characters, lines) ${Object.entries(c.limits).map(([k, [a, b, n]]) => `${k} ${a}/${b}${n ? `×${n}` : ""}`).join(", ")}` : "";
    const required = c.required?.length ? `; required: ${c.required.join(", ")}` : "";
    return `${kind} ${c.id} "${c.name}" at ${r(c.x)},${r(c.y)} ${r(c.w)}×${r(c.h)}; text slots: ${slots.join(", ") || "none"}${required}${images.length ? `; image slots: ${images.join(", ")}` : ""}${scales}${limits}${c.use ? ` — ${c.use}` : ""}`;
  };
  const own = userComponents();
  return [
    `Components. Insert: {"op":"insertComponent","slide":0,"component":"<id>","x":80,"y":200,"w":600,"text":{"<slot>":"…"},"images":{"<image slot>":"/absolute/photo.jpg"}} (x, y default to the listed place; w scales it, keeping the aspect, type included). A built-in filled with text: a required slot left out fails the insert; every other text slot left out is not drawn; focus, current, recommend(ed), variant, gradient, bar-N, now-at and spec-N-at take a value (focus "0": none lit); chart and table take tab-separated rows; source sets a source line in the foot band. An image slot left out stays as it is (an empty one a placeholder), except a photo behind the text, drawn only when given. Slots and their use: the colabo-design skill's kb/layouts.md. Save: {"op":"saveComponent","target":"<group>","name":"…"}.`,
    ...(plain
      ? [...PLAIN_COMPONENTS.map((c) => row("built-in", c)), `other built-ins (all: true lists their slots): ${BUILTIN_COMPONENTS.filter((c) => !PLAIN_COMPONENTS.includes(c)).map((c) => c.id).join(", ")}`]
      : BUILTIN_COMPONENTS.map((c) => row("built-in", c))),
    ...(own.length ? own.map((c) => row("mine", c)) : ["mine: none yet"]),
    ...unreadable.map((u) => `unreadable: ${u.id}.component (${u.error}); left in place`),
  ].join("\n");
}
