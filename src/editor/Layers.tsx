import { dragWithPointer } from "./gestures";
import { virtualRef, type VirtualGesture } from "../ai/pointer";
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import type { Element } from "../core/model";
import { chainOf } from "../core/tree";
import { dropIndex, layerRows, rangeIds, type Row } from "./layertree";
import { t } from "../i18n";
import { Icon, type IconName } from "./Icon";
import { lockOps } from "./policy";
import { beginInteraction, commit, endInteraction, getState, interactionValid, select, setHoverTarget, setScope, useStore, type Interaction } from "./store";

const kindOf = (el: Element) => (el.type === "shape" ? el.geometry : el.type);
const KIND_ICON: Record<ReturnType<typeof kindOf>, IconName> = {
  text: "text", rect: "rectangle", roundRect: "roundRect", ellipse: "ellipse", triangle: "triangle", line: "line",
  image: "image", table: "table", chart: "chart", group: "group",
};

type Gesture = { row: Row; session: Interaction };

export function Layers() {
  const deck = useStore((s) => s.deck);
  const slide = deck.slides[useStore((s) => s.slide)];
  const selection = useStore((s) => s.selection);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [renaming, setRenaming] = useState<string | null>(null);
  const [error, setError] = useState<{ id: string; message: string } | null>(null);
  const anchor = useRef<string | null>(null);
  const gesture = useRef<Gesture | null>(null);
  const [focused, setFocused] = useState<string | null>(null);
  const list = useRef<HTMLUListElement>(null);
  const cancelPhysical = useRef<(() => void) | undefined>(undefined);

  function stop() {
    const g = gesture.current;
    gesture.current = null;
    endInteraction(g?.session);
  }
  useEffect(() => () => { cancelPhysical.current?.(); stop(); setHoverTarget(null); }, []);
  // A new deck snapshot invalidates pending events, even when its element ids are reused.
  useEffect(() => {
    stop();
    setRenaming(null);
    setError(null);
    anchor.current = null;
    setHoverTarget(null);
  }, [deck, slide.id]);

  // Open the groups around a selection made on the canvas, then bring its row into view.
  // Only on a selection change, so collapsing a group around the selection stays collapsed.
  useEffect(() => {
    const groups = selection.flatMap((id) => chainOf(getState().deck.slides[getState().slide], id).slice(0, -1).map((g) => g.id));
    setExpanded((cur) => (groups.every((g) => cur.has(g)) ? cur : new Set([...cur, ...groups])));
  }, [selection]);
  useEffect(() => {
    list.current?.querySelector(".layer.selected")?.scrollIntoView({ block: "nearest" });
  }, [selection, expanded]);

  useEffect(() => {
    if (!error) return;
    const timer = setTimeout(() => setError(null), 3000);
    return () => clearTimeout(timer);
  }, [error]);

  const rows = layerRows(slide.elements, expanded);

  function current() {
    const s = getState();
    return s.deck === deck && s.deck.slides[s.slide].id === slide.id;
  }

  function onClick(e: Pick<MouseEvent, "shiftKey" | "metaKey" | "ctrlKey">, r: Row) {
    if (!current()) return;
    const id = r.el.id;
    // Selection lives among one parent's children; that parent becomes the entered group.
    const same = selection.every((s) => rows.find((x) => x.el.id === s)?.parent === r.parent);
    if (r.parent !== getState().scope) setScope(r.parent);
    if (e.shiftKey && same) return select(rangeIds(rows, anchor.current, id));
    anchor.current = id;
    if ((e.metaKey || e.ctrlKey) && same) select(selection.includes(id) ? selection.filter((s) => s !== id) : [...selection, id]);
    else select([id]);
  }

  function begin(kind: "rename" | "reorder", row: Row) {
    if (!current()) return;
    stop();
    gesture.current = { row, session: beginInteraction(kind, [row.el.id]) };
    setError(null);
    if (kind === "rename") setRenaming(row.el.id);
  }

  function rename(id: string, name: string) {
    const g = gesture.current;
    const valid = g?.session.kind === "rename" && g.row.el.id === id && interactionValid(g.session, true);
    stop();
    setRenaming(null);
    name = name.trim();
    if (!valid || !name || name === g.row.el.name) return;
    const r = commit([{ op: "update", target: id, props: { name } }]);
    if (!r.ok) setError({ id, message: r.message });
  }

  function reorder(from: Row, to: Row) {
    if (!current()) return;
    const index = dropIndex(from, to);
    if (index === null) return;
    const r = commit([{ op: "reorder", target: from.el.id, index }]);
    if (!r.ok) setError({ id: from.el.id, message: r.message });
  }

  function startReorder(row: Row): VirtualGesture {
    begin("reorder", row);
    const g = gesture.current;
    let to: Row | undefined;
    return {
      move: (at) => {
        const node = document.elementFromPoint(at.x, at.y)?.closest<HTMLElement>("[data-layer-id]");
        to = node && list.current?.contains(node) ? rows.find(r => r.el.id === node.dataset.layerId) : undefined;
      },
      end: () => {
        const valid = g && interactionValid(g.session, true) && gesture.current === g;
        if (gesture.current === g) stop();
        if (valid && to) reorder(g.row, to);
      },
      cancel: () => { if (gesture.current === g) stop(); },
    };
  }

  function focus(r: Row, e: Pick<MouseEvent, "shiftKey" | "metaKey" | "ctrlKey">) {
    const node = [...(list.current?.querySelectorAll<HTMLElement>("[data-layer-id]") ?? [])].find((n) => n.dataset.layerId === r.el.id);
    node?.focus();
    onClick(e, r);
  }

  function toggle(id: string, open: boolean) {
    setExpanded((cur) => {
      const next = new Set(cur);
      if (open) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  function onKey(e: KeyboardEvent<HTMLDivElement>, r: Row) {
    if (e.target !== e.currentTarget) return;
    const i = rows.indexOf(r);
    let next: Row | undefined;
    if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
      const siblings = rows.filter((x) => x.parent === r.parent);
      const to = siblings[siblings.indexOf(r) + (e.key === "ArrowUp" ? -1 : 1)];
      if (to) reorder(r, to);
    } else if (e.key === "ArrowDown") next = rows[i + 1];
    else if (e.key === "ArrowUp") next = rows[i - 1];
    else if (e.key === "Home") next = rows[0];
    else if (e.key === "End") next = rows.at(-1);
    else if (e.key === "ArrowRight") {
      if (r.el.type === "group") {
        if (!expanded.has(r.el.id)) toggle(r.el.id, true);
        else next = rows[i + 1];
      }
    } else if (e.key === "ArrowLeft") {
      if (r.el.type === "group" && expanded.has(r.el.id)) toggle(r.el.id, false);
      else next = rows.find((x) => x.el.id === r.parent);
    } else if (e.key === "F2") begin("rename", r);
    else if (e.key === " " || e.key === "Enter") onClick(e, r);
    else return;
    e.preventDefault();
    e.stopPropagation(); // Arrow keys belong to this tree, not the canvas's nudge handler.
    if (next) focus(next, e);
  }

  const tabStop = rows.some((r) => r.el.id === focused) ? focused : rows.find((r) => selection.includes(r.el.id))?.el.id ?? rows[0]?.el.id;
  // Delete on a focused row removes it and focus would fall to the page: keep it in the tree, on the row now in its
  // place (else the last one).
  const at = useRef(-1);
  at.current = rows.findIndex((r) => r.el.id === focused);
  const lastAt = useRef(-1);
  useLayoutEffect(() => {
    if (document.activeElement === document.body && lastAt.current >= 0 && rows.length && !rows.some((r) => r.el.id === focused)) {
      list.current?.querySelectorAll<HTMLElement>("[data-layer-id]")[Math.min(lastAt.current, rows.length - 1)]?.focus();
    }
    lastAt.current = at.current;
  });

  return (
    <ul className="layers" ref={list} role="tree" aria-label={t("layers")} aria-multiselectable="true">
      {rows.map((r) => {
        const { el } = r;
        const open = expanded.has(el.id);
        return (
          <li key={el.id} role="none">
            <div
              role="treeitem"
              aria-level={r.depth + 1}
              aria-selected={selection.includes(el.id)}
              aria-expanded={el.type === "group" ? open : undefined}
              aria-label={el.name}
              data-layer-id={el.id}
              data-kind={kindOf(el)}
              tabIndex={tabStop === el.id ? 0 : -1}
              onFocus={() => setFocused(el.id)}
              onKeyDown={(e) => onKey(e, r)}
              title={t("layerHint")}
              className={`layer${selection.includes(el.id) ? " selected" : ""}`}
              style={{ paddingLeft: 4 + r.depth * 14 }}
              ref={virtualRef({
                click: () => onClick({ shiftKey: false, metaKey: false, ctrlKey: false }, r),
                begin: () => startReorder(r),
              })}
              onClick={(e) => onClick(e, r)}
              onMouseEnter={() => setHoverTarget(el.id)}
              onMouseLeave={() => setHoverTarget(null)}
              onPointerDown={(e) => { if (e.button === 0 && !(e.target as HTMLElement).closest("button,input")) { cancelPhysical.current?.(); cancelPhysical.current = dragWithPointer(e, () => startReorder(r)); } }}
            >
              {el.type === "group" ? (
                <button
                  className="disclosure"
                  tabIndex={-1}
                  onKeyDown={(e) => e.stopPropagation()}
                  aria-label={t(open ? "collapseLayer" : "expandLayer", { name: el.name })}
                  aria-expanded={open}
                  onClick={(e) => {
                    e.stopPropagation();
                    toggle(el.id, !open);
                    e.currentTarget.parentElement?.focus();
                  }}
                >
                  {open ? "▾" : "▸"}
                </button>
              ) : (
                <span className="disclosure" />
              )}
              <span className="layer-kind"><Icon name={KIND_ICON[kindOf(el)]} /></span>
              {renaming === el.id ? (
                <input
                  aria-label={t("renameLayer", { name: el.name })}
                  autoFocus
                  defaultValue={el.name}
                  onFocus={(e) => e.currentTarget.select()}
                  onClick={(e) => e.stopPropagation()}
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key !== "Enter" && e.key !== "Escape") return;
                    e.preventDefault();
                    const row = e.currentTarget.parentElement;
                    if (e.key === "Escape") {
                      stop();
                      setRenaming(null);
                    }
                    e.currentTarget.blur();
                    row?.focus();
                  }}
                  onBlur={(e) => rename(el.id, e.currentTarget.value)}
                />
              ) : (
                <span
                  className="layer-name"
                  onDoubleClick={() => begin("rename", r)}
                >
                  {el.name}
                </span>
              )}
              <button
                className={`layer-lock${el.locked ? " on" : ""}`}
                tabIndex={tabStop === el.id ? 0 : -1}
                aria-label={t("lockLayer", { name: el.name })}
                aria-pressed={!!el.locked}
                title={t(el.locked ? "unlock" : "lock")}
                onKeyDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  if (current()) commit(lockOps([el]));
                }}
              >
                <Icon name={el.locked ? "lock" : "unlock"} />
              </button>
            </div>
            {error?.id === el.id && <div className="layer-error" role="alert">{error.message}</div>}
          </li>
        );
      })}
    </ul>
  );
}
