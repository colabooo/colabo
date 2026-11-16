// Keys typed into a field or a text being edited are not shortcuts.
export const typing = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT");
export const inTauri = () => "__TAURI_INTERNALS__" in window;
export const isMac = () => /Mac/.test(navigator.platform);
// Shortcut hint in the platform's style: "⇧⌘S" on macOS, "Ctrl+Shift+S" elsewhere.
export const shortcutLabel = (key: string, shift = false) =>
  isMac() ? `${shift ? "⇧" : ""}⌘${key}` : `Ctrl+${shift ? "Shift+" : ""}${key}`;
// Letter of a shortcut: the typed key when it is a Latin letter (so Dvorak / AZERTY keep their labels),
// otherwise the physical key (Hangul input types "ㅊ" for C, Option types "≈" for X).
export const shortcutKey = (e: { key: string; code: string }) =>
  /^[a-z]$/i.test(e.key) ? e.key.toLowerCase() : e.code.startsWith("Key") ? e.code.slice(3).toLowerCase() : e.key.toLowerCase();
