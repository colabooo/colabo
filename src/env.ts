// Keys typed into a field or a text being edited are not shortcuts.
export const typing = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT");
// Fields that take typed text and keep their own undo: a select, checkbox, range or colour well does not.
const TEXT_INPUT = new Set(["text", "search", "email", "url", "tel", "password", "number"]);
export const textEntry = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || t.tagName === "TEXTAREA" || (t instanceof HTMLInputElement && TEXT_INPUT.has(t.type)));
export const inTauri = () => "__TAURI_INTERNALS__" in window;
export const isMac = () => /Mac/.test(navigator.platform);
/** The last part of a path, with either platform's separators. */
export const fileName = (path: string) => path.split(/[\\/]/).pop()!;
// Shortcut hint in the platform's style: "⇧⌘S" on macOS, "Ctrl+Shift+S" elsewhere.
export const shortcutLabel = (key: string, shift = false) =>
  isMac() ? `${shift ? "⇧" : ""}⌘${key}` : `Ctrl+${shift ? "Shift+" : ""}${key}`;
// Letter of a shortcut: the typed key when it is a Latin letter (so Dvorak / AZERTY keep their labels),
// otherwise the physical key (Hangul input types "ㅊ" for C, Option types "≈" for X).
export const shortcutKey = (e: { key: string; code: string }) =>
  /^[a-z]$/i.test(e.key) ? e.key.toLowerCase() : e.code.startsWith("Key") ? e.code.slice(3).toLowerCase() : e.key.toLowerCase();
// Ctrl+Y: the Windows / Linux redo, beside Ctrl+Shift+Z. Not on macOS, where Cmd+Y is not redo.
export const redoYKey = (e: { key: string; code: string; metaKey: boolean; ctrlKey: boolean; altKey: boolean; shiftKey?: boolean }) =>
  !isMac() && e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && shortcutKey(e) === "y";
// Undo / redo (Cmd/Ctrl+Z, with Shift to redo; Ctrl+Y): a focused list or popover that keeps its keys from the editor
// still lets these through; on Windows / Linux there is no menu bar to take them.
export const undoRedoKey = (e: { key: string; code: string; metaKey: boolean; ctrlKey: boolean; altKey: boolean; shiftKey?: boolean }) =>
  ((e.metaKey || e.ctrlKey) && !e.altKey && shortcutKey(e) === "z") || redoYKey(e);
// Windows: releasing a lone Alt puts a window without a menu bar into system-menu mode. That swallows the next
// key and stalls the native event loop (agent calls time out) until a key or click. Alt is only a modifier here
// (measure, duplicate), so the page keeps its release. Only the Alt release is held back; other keys are untouched.
export function keepAltRelease(target: Window = window) {
  const up = (e: KeyboardEvent) => { if (e.key === "Alt") e.preventDefault(); };
  target.addEventListener("keyup", up);
  return () => target.removeEventListener("keyup", up);
}
