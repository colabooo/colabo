import { useEffect, useRef, useState, type FocusEvent, type KeyboardEvent } from "react";

const ITEM = '[role^="menuitem"]';

/** Popup menu behaviour: focus the first item on open, close on outside click, blur or Escape, move with arrows/Home/End. */
export function useMenu() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    ref.current?.querySelector<HTMLButtonElement>(ITEM)?.focus();
    const outside = (e: MouseEvent) => ref.current?.contains(e.target as Node) || setOpen(false);
    document.addEventListener("mousedown", outside);
    return () => document.removeEventListener("mousedown", outside);
  }, [open]);

  const close = () => { setOpen(false); button.current?.focus(); };

  const wrapper = {
    ref,
    onBlur: (e: FocusEvent<HTMLDivElement>) => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false); },
    onKeyDown: (e: KeyboardEvent<HTMLDivElement>) => {
      if (e.key === "Escape" && open) {
        e.preventDefault(); e.stopPropagation(); close(); return;
      }
      if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
      e.preventDefault(); e.stopPropagation();
      if (!open) { setOpen(true); return; }
      const items = Array.from(ref.current!.querySelectorAll<HTMLButtonElement>(ITEM));
      const index = items.indexOf(document.activeElement as HTMLButtonElement);
      const next = e.key === "Home" ? 0 : e.key === "End" ? items.length - 1 : (index + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
      items[next]?.focus();
    },
  };
  // On the menu list: keys typed in an open menu are its own (Enter, Delete…), so App's shortcuts must not act on the selection.
  // Stopping here also hides them from `wrapper`, so its arrow/Escape handling runs first.
  const list = { role: "menu" as const, onKeyDown: (e: KeyboardEvent<HTMLDivElement>) => { wrapper.onKeyDown(e); if (e.key !== "Tab") e.stopPropagation(); } };
  const trigger = { ref: button, "aria-haspopup": "menu" as const, "aria-expanded": open, onClick: () => setOpen(!open) };
  return { open, setOpen, close, wrapper, trigger, list };
}
