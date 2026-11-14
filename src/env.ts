// Keys typed into a field or a text being edited are not shortcuts.
export const typing = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT");
export const inTauri = () => "__TAURI_INTERNALS__" in window;
