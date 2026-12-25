import { isMac, undoRedoKey } from "../env";
import { en, ko, t, type Key } from "../i18n";
import { memo, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { ask } from "@tauri-apps/plugin-dialog";
import { BUILTIN_COMPONENTS, componentId, componentName, snapshot, takenComponentIds, type Component } from "../core/components";
import { newDeck, type Slide, type Theme } from "../core/model";
import { applyOps } from "../core/ops";
import { walk } from "../core/tree";
import { SlideView } from "../render/SlideView";
import { registerVirtualTarget, virtualActionRunning } from "../ai/pointer";
import { Icon } from "./Icon";
import { imageError } from "./images";
import { causeText, deleteComponent, loadLibrary, renameComponent, revealComponent, saveComponent, unreadable, useLibrary } from "./library";
import { commit, focusCanvas, getState, select, setTool, useStore } from "./store";

const W = 164, H = 92; // thumbnail box, 16:9

/** Built-ins grouped by the content's shape, in the order of the layout-picking guide (skills/colabo-design, Layout). */
export const GROUPS: [Key, string[]][] = [
  ["componentGroup.plain", ["plain-cover", "plain-list", "plain-numbers", "plain-statement", "plain-bars", "plain-table", "plain-image", "plain-code", "plain-diagram", "plain-free", "plain-sources"]],
  ["componentGroup.numbers", ["hero-stat", "metric-grid-2", "metric-grid", "metric-grid-4", "bar-compare", "kpi-verdict"]],
  ["componentGroup.statements", ["statement", "statement-center", "feature-name", "callout", "closing-line"]],
  ["componentGroup.images", ["split-image", "image-full", "image-grid", "team", "team-list", "screenshot", "screen-zoom", "spec-callout", "product-stage", "availability"]],
  ["componentGroup.lists", ["bento", "label-list", "focus-list", "recap-grid"]],
  ["componentGroup.comparisons", ["comparison", "feature-matrix", "before-after", "matrix-2x2"]],
  ["componentGroup.sequence", ["process", "timeline-years"]],
  ["componentGroup.data", ["chart-focus", "chart-pair", "exhibit", "table-clean", "spec-list", "pricing"]],
  ["componentGroup.quotes", ["quote", "quote-portrait", "quote-on-image"]],
  ["componentGroup.structure", ["cover", "cover-image", "section", "section-panel", "agenda", "agenda-progress", "report-page", "closing"]],
  ["componentGroup.furniture", ["page-furniture", "agenda-tracker", "deck-mark"]],
];

// Thumbnails: the component as inserted on an empty slide of the deck's theme, computed once per component and theme
// (a replaced component is a new object, a theme change a new key) and drawn only once scrolled into view.
const themeKeys = new WeakMap<Theme, string>();
const drawn = new WeakMap<Component, { key: string; slide: Slide | null }>();
export function thumbSlide(c: Component, theme: Theme): Slide | null {
  let key = themeKeys.get(theme);
  if (key === undefined) themeKeys.set(theme, (key = JSON.stringify(theme)));
  const hit = drawn.get(c);
  if (hit?.key === key) return hit.slide;
  const r = applyOps({ ...newDeck(), theme }, [{ op: "insertComponent", slide: 0, component: c.id }]);
  const slide = r.ok ? r.deck.slides[0] : null;
  drawn.set(c, { key, slide });
  return slide;
}

/** True once `ref` has come within reach of its scrolling popover (always, where IntersectionObserver is missing). */
function useSeen(ref: RefObject<HTMLElement | null>) {
  const [seen, setSeen] = useState(typeof IntersectionObserver === "undefined");
  useEffect(() => {
    if (seen || !ref.current) return;
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { setSeen(true); io.disconnect(); } }, { root: ref.current.closest(".component-scroll"), rootMargin: "200px 0px" });
    io.observe(ref.current);
    return () => io.disconnect();
  }, [seen]);
  return seen;
}

// A whole-slide layout fills its thumbnail; a body layout is cropped to its box with 6 px clear around it.
const Thumb = memo(function Thumb({ c, theme }: { c: Component; theme: Theme }) {
  const ref = useRef<HTMLSpanElement>(null);
  const seen = useSeen(ref);
  const slide = seen ? thumbSlide(c, theme) : null;
  const whole = c.kind === "slide", s = whole ? W / 1280 : Math.min((W - 12) / Math.max(c.w, 1), (H - 12) / Math.max(c.h, 1));
  const left = whole ? 0 : (W - c.w * s) / 2 - c.x * s, top = whole ? 0 : (H - c.h * s) / 2 - c.y * s;
  return (
    <span ref={ref} className="component-thumb" aria-hidden="true" style={{ background: theme.colors.bg }}>
      {slide && <span style={{ position: "absolute", left, top }}><SlideView slide={slide} theme={theme} scale={s} /></span>}
    </span>
  );
});

const label = (c: Component) => (c.id.startsWith("my-") ? c.name : t(`component.${c.id}` as Key));
// Search matches either language's name (and the group's), ignoring case and spaces.
const squash = (s: string) => s.toLowerCase().replace(/\s+/g, "");
const names = (k: Key) => [en[k], ko[k]];
const matches = (q: string, ...texts: string[]) => !q || texts.some((x) => squash(x).includes(q));

function insert(c: Component) {
  const r = commit([{ op: "insertComponent", slide: getState().slide, component: c.id }]);
  if (!r.ok) return imageError(r.message);
  select(r.created);
  setTool("V");
}

const revealLabel = (file: string) => t(isMac() ? "revealFinder" : /Win/.test(navigator.platform) ? "revealExplorer" : "revealFolder", { file });

/** Toolbar popover: insert a built-in or saved component, save the selection as one, rename or delete your own. */
export function ComponentsMenu({ disabled }: { disabled: boolean }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  // The name being typed: for a new component from the selection (id null) or a rename.
  const [naming, setNaming] = useState<{ id: string | null; value: string } | null>(null);
  const mine = useLibrary();
  const theme = useStore((s) => s.deck.theme);
  const selection = useStore((s) => s.selection);
  const wrap = useRef<HTMLDivElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const shut = () => { setOpen(false); setNaming(null); setQuery(""); };
  const close = () => { shut(); button.current?.focus(); };

  useEffect(() => { if (open) loadLibrary().catch(imageError); }, [open]);
  useLayoutEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => wrap.current?.contains(e.target as Node) || shut();
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);
  // Opening focuses the search field; naming focuses its field, and finishing goes back to the search. Not when the
  // agent's virtual pointer did it: a focused field would read as the user typing and refuse its next action.
  const isNaming = !!naming;
  useLayoutEffect(() => {
    if (!open || virtualActionRunning()) return;
    (field.current ?? search.current)?.focus();
  }, [open, isNaming]);
  // Deleting a component removes its focused tile and focus falls to the page, where Esc and arrows act on the slide.
  const count = useRef(mine.length);
  useLayoutEffect(() => {
    const removed = mine.length < count.current;
    count.current = mine.length;
    if (open && removed && document.activeElement === document.body && !virtualActionRunning()) search.current?.focus();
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
  const pick = (c: Component) => {
    insert(c);
    shut();
    // The inserted group is selected on the canvas, where Enter, arrows and Delete act on it.
    if (!virtualActionRunning()) focusCanvas();
  };

  const q = squash(query);
  const myShown = mine.filter((c) => matches(q, c.name));
  const groups = GROUPS.map(([k, ids]) => [k, ids.map((id) => BUILTIN_COMPONENTS.find((c) => c.id === id)!).filter((c) => matches(q, ...names(k), ...names(`component.${c.id}` as Key), c.id))] as const).filter(([, cs]) => cs.length);
  const broken = q ? [] : unreadable;
  // Tiles laid out two to a row within each section: arrows move by row and column.
  const tiles = () => [...pop.current!.querySelectorAll<HTMLButtonElement>(".component-tile")];
  let row = 0;
  const grid = (cs: Component[], render: (c: Component, at: { row: number; col: number }) => ReactNode) => {
    const first = row;
    row += Math.ceil(cs.length / 2);
    return <div className="component-grid">{cs.map((c, i) => render(c, { row: first + Math.floor(i / 2), col: i % 2 }))}</div>;
  };

  const keys = (e: KeyboardEvent<HTMLDivElement>) => {
    // The popover's keys (arrows, Enter, Delete, typing) are not App's shortcuts.
    if (e.key !== "Tab" && !undoRedoKey(e)) e.stopPropagation();
    // Keys that build or end a Hangul (IME) syllable belong to the input method: Enter would insert, arrows move and
    // Esc clear mid-syllable. WebKit sends the key that ends a composition with keyCode 229 and isComposing false.
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    const target = e.target as HTMLElement;
    if (target === field.current && e.key === "Enter") { e.preventDefault(); void finish(); return; }
    if (e.key === "Escape") {
      e.preventDefault();
      if (naming) setNaming(null);
      else if (query && target === search.current) setQuery("");
      else close();
      return;
    }
    if (target === field.current) return;
    const all = tiles();
    if (target === search.current) {
      if (e.key === "ArrowDown" || (e.key === "Enter" && all.length && q)) { e.preventDefault(); if (e.key === "Enter") all[0].click(); else all[0]?.focus(); }
      return;
    }
    const tile = target.closest<HTMLElement>(".component-cell");
    const at = all.indexOf(target as HTMLButtonElement);
    if (at < 0 || !tile) return;
    const mineId = tile.dataset.mine;
    if (mineId && (e.key === "F2" || e.key === "Delete" || e.key === "Backspace")) {
      e.preventDefault();
      const c = mine.find((m) => m.id === mineId)!;
      if (e.key === "F2") setNaming({ id: c.id, value: c.name });
      else void remove(c);
      return;
    }
    const r = Number(target.dataset.row), col = Number(target.dataset.col);
    const inRow = (n: number) => all.filter((b) => Number(b.dataset.row) === n);
    let next: HTMLElement | undefined;
    if (e.key === "ArrowRight") next = all[at + 1];
    else if (e.key === "ArrowLeft") next = all[at - 1];
    else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      const line = inRow(r + (e.key === "ArrowDown" ? 1 : -1));
      next = line.length ? line[Math.min(col, line.length - 1)] : e.key === "ArrowUp" ? search.current ?? undefined : undefined;
    } else if (e.key === "Home") next = all[0];
    else if (e.key === "End") next = all.at(-1);
    else return;
    e.preventDefault();
    next?.focus();
  };

  const nameInput = (aria: string) => (
    <input ref={field} className="component-name" aria-label={aria} value={naming!.value} maxLength={60} onChange={(e) => setNaming({ ...naming!, value: e.target.value })} />
  );
  const cell = (c: Component, at: { row: number; col: number }, own = false) => (
    <div key={c.id} className="component-cell" data-mine={own ? c.id : undefined}>
      {own && naming?.id === c.id ? (
        <div className="component-tile renaming"><Thumb c={c} theme={theme} />{nameInput(t("renameComponent", { name: c.name }))}</div>
      ) : (
        <button className="component-tile" data-row={at.row} data-col={at.col} title={label(c)} onClick={() => pick(c)}>
          <Thumb c={c} theme={theme} />
          <span className="component-label">{label(c)}</span>
        </button>
      )}
      {own && naming?.id !== c.id && (
        <span className="component-actions">
          <button className="icon-btn" title={t("renameComponent", { name: c.name })} aria-label={t("renameComponent", { name: c.name })} onClick={() => setNaming({ id: c.id, value: c.name })}><Icon name="rename" /></button>
          <button data-native-action className="icon-btn" title={t("deleteComponent", { name: c.name })} aria-label={t("deleteComponent", { name: c.name })} onClick={() => void remove(c)}><Icon name="trash" /></button>
        </span>
      )}
    </div>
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
          onBlur={(e) => { if (e.relatedTarget && !wrap.current!.contains(e.relatedTarget as Node)) shut(); }}>
          <label className="component-search">
            <Icon name="search" />
            <input ref={search} type="search" aria-label={t("componentSearch")} placeholder={t("componentSearch")} value={query} onChange={(e) => setQuery(e.target.value)} />
          </label>
          <div className="component-scroll">
            {(!q || myShown.length > 0) && <div role="group" aria-label={t("componentsMine")}>
              <div className="component-heading">
                <span>{t("componentsMine")}</span>
                <button className="icon-btn component-save" title={t("saveAsComponent")} aria-label={t("saveAsComponent")} disabled={!selection.length}
                  onClick={() => setNaming({ id: null, value: selected().length === 1 ? selected()[0].name : "" })}><Icon name="plus" /></button>
              </div>
              {naming && naming.id === null && <div className="component-new">{nameInput(t("componentName"))}</div>}
              {myShown.length ? grid(myShown, (c, at) => cell(c, at, true)) : !broken.length && !q && <p className="component-empty">{t("componentsNoneMine")}</p>}
              {broken.map((u) => {
                const file = `${u.id}.component`;
                return (
                  <div key={u.id} className="component-broken" title={t("componentUnreadable", { file, why: causeText(u.cause) })}>
                    <span className="component-broken-thumb" aria-hidden="true" />
                    <span className="component-broken-text"><span>{file}</span><span>{causeText(u.cause)}</span></span>
                    <button data-native-action className="icon-btn" title={revealLabel(file)} aria-label={revealLabel(file)} onClick={() => void revealComponent(u.id).catch(imageError)}><Icon name="folder" /></button>
                  </div>
                );
              })}
            </div>}
            {groups.map(([k, cs]) => (
              <div key={k} role="group" aria-label={t(k)}>
                <div className="component-heading"><span>{t(k)}</span></div>
                {grid(cs, (c, at) => cell(c, at))}
              </div>
            ))}
            {q && !myShown.length && !groups.length && <p className="component-empty">{t("componentsNoMatch", { q: query.trim() })}</p>}
          </div>
        </div>
      )}
    </div>
  );
}
