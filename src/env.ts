// Keys typed into a field or a text being edited are not shortcuts.
export const typing = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT");
export const inTauri = () => "__TAURI_INTERNALS__" in window;
// Letter of a shortcut: the typed key when it is a Latin letter (so Dvorak / AZERTY keep their labels),
// otherwise the physical key (Hangul input types "ㅊ" for C, Option types "≈" for X).
export const shortcutKey = (e: { key: string; code: string }) =>
  /^[a-z]$/i.test(e.key) ? e.key.toLowerCase() : e.code.startsWith("Key") ? e.code.slice(3).toLowerCase() : e.key.toLowerCase();
