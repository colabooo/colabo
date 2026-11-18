import { undoRedoKey } from "../env";
import { t, type Key } from "../i18n";
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { ask } from "@tauri-apps/plugin-dialog";
import { BUILTIN_COMPONENTS, componentId, componentName, snapshot, takenComponentIds, type Component } from "../core/components";
import { newDeck, type Theme } from "../core/model";
import { applyOps } from "../core/ops";
import { walk } from "../core/tree";
import { SlideView } from "../render/SlideView";
import { registerVirtualTarget, virtualActionRunning } from "../ai/pointer";
import { Icon } from "./Icon";
import { imageError } from "./images";
import { deleteComponent, loadLibrary, renameComponent, saveComponent, useLibrary } from "./library";
import { commit, getState, select, setTool, useStore } from "./store";

const W = 112, H = 63; // thumbnail box, 16:9

// The component as inserted on an empty slide of this theme, cropped to its box.
const Thumb = memo(function Thumb({ c, theme }: { c: Component; theme: Theme }) {
  const slide = useMemo(() => {
    const r = applyOps({ ...newDeck(), theme }, [{ op: "insertComponent", slide: 0, component: c.id }]);
    return r.ok ? r.deck.slides[0] : null;
  }, [c, theme]);
  const s = Math.min((W - 12) / Math.max(c.w, 1), (H - 12) / Math.max(c.h, 1)); // 6 px clear on every side
  return (
    <span className="component-thumb" aria-hidden="true">
      {slide && <span style={{ position: "absolute", left: (W - c.w * s) / 2 - c.x * s, top: (H - c.h * s) / 2 - c.y * s }}><SlideView slide={slide} theme={theme} scale={s} /></span>}
    </span>
  );
});

const label = (c: Component) => (c.id.startsWith("my-") ? c.name : t(`component.${c.id}` as Key));

function insert(c: Component) {
  const r = commit([{ op: "insertComponent", slide: getState().slide, component: c.id }]);
  if (!r.ok) return imageError(r.message);
  select(r.created);
  setTool("V");
}

/** Toolbar popover: insert a built-in or saved component, save the selection as one, rename or delete your own. */
export function ComponentsMenu({ disabled }: { disabled: boolean }) {
  const [open, setOpen] = useState(false);
  // The name being typed: for a new component from the selection (id null) or a rename.
  const [naming, setNaming] = useState<{ id: string | null; value: string } | null>(null);
  const mine = useLibrary();
  const theme = useStore((s) => s.deck.theme);
  const selection = useStore((s) => s.selection);
  const wrap = useRef<HTMLDivElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const close = () => { setOpen(false); setNaming(null); button.current?.focus(); };

  useEffect(() => { if (open) loadLibrary().catch(imageError); }, [open]);
  useLayoutEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => wrap.current?.contains(e.target as Node) || (setOpen(false), setNaming(null));
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);
  // Opening focuses the first enabled control; naming focuses its field, and finishing goes back to the list. Not when
  // the agent's virtual pointer did it: a focused field would read as the user typing and refuse its next action.
  const isNaming = !!naming;
  useLayoutEffect(() => {
    if (!open || virtualActionRunning()) return;
    (pop.current!.querySelector<HTMLElement>("input") ?? pop.current!.querySelector<HTMLElement>("button:not(:disabled)"))?.focus();
  }, [open, isNaming]);
  // Deleting a row removes its focused button and focus falls to the page, where Esc and arrows act on the slide.
  useLayoutEffect(() => {
    if (open && document.activeElement === document.body) pop.current!.querySelector<HTMLElement>("button:not(:disabled)")?.focus();
  }, [open, mine.length]);

  const selected = () => {
    const s = getState();
    return walk(s.deck.slides[s.slide].elements).map((n) => n.el).filter((e) => s.selection.includes(e.id));
  };
  const finish = async (value = naming?.value) => {
    if (!naming || value === undefined) return;
    const name = componentName(value);
    if (!name) return imageError(t("componentNameInvalid"));
    try {
      if (naming.id) await renameComponent(naming.id, name);
      else {
        const els = selected();
        if (els.length) await saveComponent(snapshot(getState().deck.theme, els, name, componentId(name, takenComponentIds())));
      }
      setNaming(null);
    } catch (e) { imageError(e); }
  };
  // The agent's virtual pointer types a name the way a Field commits one: the typed text is the name, saved at once.
  const finishing = useRef(finish);
  finishing.current = finish;
  useLayoutEffect(() => {
    const node = field.current;
    if (!node) return;
    return registerVirtualTarget(node, {
      click: () => ({
        node, valid: () => field.current === node, read: () => node.value,
        replace: (text, start, end) => {
          const next = node.value.slice(0, start) + text + node.value.slice(end);
          if (!componentName(next)) return false;
          void finishing.current(next);
          return true;
        },
      }),
    });
  }, [isNaming, naming?.id]);
  const remove = async (c: Component) => {
    if (!(await ask(t("deleteComponentAsk", { name: c.name }), { title: t("components"), kind: "warning" }))) return;
    await deleteComponent(c.id).catch(imageError);
  };

  const keys = (e: KeyboardEvent<HTMLDivElement>) => {
    // The popover's keys (arrows, Enter, Delete, typing a name) are not App's shortcuts.
    if (e.key !== "Tab" && !undoRedoKey(e)) e.stopPropagation();
    const typing = (e.target as HTMLElement).tagName === "INPUT";
    if (typing && e.key === "Enter") { e.preventDefault(); void finish(); return; }
    if (e.key === "Escape") { e.preventDefault(); if (naming) setNaming(null); else close(); return; }
    if (typing || !["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
    e.preventDefault();
    const list = [...pop.current!.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")];
    const i = list.indexOf(document.activeElement as HTMLButtonElement);
    list[e.key === "Home" ? 0 : e.key === "End" ? list.length - 1 : (i + (e.key === "ArrowDown" ? 1 : -1) + list.length) % list.length]?.focus();
  };

  const nameInput = (aria: string) => (
    <input ref={field} className="component-name" aria-label={aria} value={naming!.value} maxLength={60} onChange={(e) => setNaming({ ...naming!, value: e.target.value })} />
  );
  const item = (c: Component) => (
    <button className="component-item" onClick={() => { insert(c); close(); }}>
      <Thumb c={c} theme={theme} />
      <span>{label(c)}</span>
    </button>
  );

  return (
    <div ref={wrap} className="components-menu">
      <button ref={button} title={t("components")} aria-label={t("components")} aria-haspopup="dialog" aria-expanded={open} disabled={disabled}
        onClick={() => (open ? close() : setOpen(true))}>
        <Icon name="component" />
      </button>
      {open && (
        <div ref={pop} className="components-pop" role="dialog" aria-label={t("components")} onKeyDown={keys}
          // Tabbing out closes it; a press elsewhere is the pointerdown above (a removed control blurs to nothing).
          onBlur={(e) => { if (e.relatedTarget && !wrap.current!.contains(e.relatedTarget as Node)) { setOpen(false); setNaming(null); } }}>
          {naming && naming.id === null ? nameInput(t("componentName")) : (
            <button className="component-save" disabled={!selection.length} onClick={() => setNaming({ id: null, value: selected().length === 1 ? selected()[0].name : "" })}>
              {t("saveAsComponent")}
            </button>
          )}
          <div className="component-heading">{t("componentsMine")}</div>
          {mine.length ? mine.map((c) => (
            <div key={c.id} className="component-row">
              {naming?.id === c.id ? <div className="component-item"><Thumb c={c} theme={theme} />{nameInput(t("renameComponent", { name: c.name }))}</div> : item(c)}
              <button className="component-action" title={t("renameComponent", { name: c.name })} aria-label={t("renameComponent", { name: c.name })} onClick={() => setNaming({ id: c.id, value: c.name })}><Icon name="rename" /></button>
              <button data-native-action className="component-action" title={t("deleteComponent", { name: c.name })} aria-label={t("deleteComponent", { name: c.name })} onClick={() => void remove(c)}><Icon name="trash" /></button>
            </div>
          )) : <p className="component-empty">{t("componentsNoneMine")}</p>}
          <div className="component-heading">{t("componentsBuiltIn")}</div>
          {BUILTIN_COMPONENTS.map((c) => <div key={c.id} className="component-row">{item(c)}</div>)}
        </div>
      )}
    </div>
  );
}
