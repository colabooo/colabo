import { useEffect, useRef, type DragEvent, type KeyboardEvent } from "react";
import { DEFAULT_FROM, EFFECTS_BY_KIND, type Effect, type From, type Slide, type Transition } from "../core/model";
import { clampMs, clickLabels, hasFrom, move, toInputs, transitionHasFrom, withRow, withTransition, type AnimInput } from "./animations";
import { Field } from "./Field";
import { commit, getState, setHoverTarget, setPreviewing, useStore } from "./store";

const FROMS: From[] = ["left", "right", "top", "bottom"];
const KINDS = { entrance: "Entrance", emphasis: "Emphasis", exit: "Exit" } as const;
const TRIGGERS = { onClick: "On click", withPrevious: "With previous", afterPrevious: "After previous" } as const;
const TRANSITIONS: Transition["effect"][] = ["none", "fade", "push", "wipe", "morph"];
const MAX_MS = 10000;

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

function run(op: Record<string, unknown>) {
  const r = commit([op]);
  if (!r.ok) console.error(r.message);
  return r.ok;
}

function Select<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: readonly T[] | Record<T, string>; onChange: (v: T) => void }) {
  const entries: [T, string][] = Array.isArray(options) ? options.map((o: T) => [o, cap(o)]) : (Object.entries(options) as [T, string][]);
  return (
    <label className="field">
      <span>{label}</span>
      <select value={value} onChange={(e) => onChange(e.currentTarget.value as T)}>
        {entries.map(([v, text]) => (
          <option key={v} value={v}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );
}

function TransitionRow({ slide }: { slide: Slide }) {
  const t = slide.transition;
  const set = (patch: Partial<Transition>) => run({ op: "setTransition", slide: slide.id, transition: withTransition(t, patch) });
  return (
    <>
      <h3>Transition</h3>
      <div className="grid2 anim-fields">
        <Select label="Effect" value={t.effect} options={TRANSITIONS} onChange={(effect) => set({ effect })} />
        <Field label="ms" value={String(t.duration)} apply={(v) => { const d = clampMs(v, MAX_MS); return d !== null && d !== t.duration && set({ duration: d }); }} />
        {transitionHasFrom(t.effect) && (
          <Select label="From" value={t.from ?? DEFAULT_FROM.transition[t.effect as "push" | "wipe"]} options={FROMS} onChange={(from) => set({ from })} />
        )}
      </div>
    </>
  );
}

export function AnimatePanel() {
  const deck = useStore((s) => s.deck);
  const slide = deck.slides[useStore((s) => s.slide)];
  const selection = useStore((s) => s.selection);
  const previewing = useStore((s) => s.previewing);
  const list = useRef<HTMLOListElement>(null);
  const dragFrom = useRef<number | null>(null);
  useEffect(() => () => setHoverTarget(null), []);

  const rows = toInputs(slide);
  const labels = clickLabels(slide);
  const save = (animations: unknown[]) => run({ op: "setAnimations", slide: slide.id, animations });
  const patch = (i: number, p: Partial<AnimInput>) => save(withRow(rows, i, p));
  const reorder = (from: number, to: number) => {
    if (from === to || to < 0 || to >= rows.length) return false;
    return save(move(rows, from, to));
  };
  const target = selection.length === 1 ? slide.elements.find((e) => e.id === selection[0]) : undefined;

  function onRowKey(e: KeyboardEvent<HTMLLIElement>, i: number) {
    if (!e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
    e.preventDefault();
    e.stopPropagation(); // the window handler would nudge the selected elements
    const to = i + (e.key === "ArrowUp" ? -1 : 1);
    if (reorder(i, to)) requestAnimationFrame(() => (list.current?.children[to] as HTMLElement | undefined)?.focus());
  }

  function onDrop(e: DragEvent, i: number) {
    e.preventDefault();
    if (dragFrom.current !== null) reorder(dragFrom.current, i);
    dragFrom.current = null;
  }

  return (
    <>
      <TransitionRow key={slide.id} slide={slide} />
      <div className="anim-head">
        <h3>Animations</h3>
        <button disabled={!slide.animations.length && !previewing} onClick={() => setPreviewing(!getState().previewing)}>
          {previewing ? "■ Stop" : "▶︎ Preview"}
        </button>
      </div>
      {rows.length ? (
        <ol className="anims" ref={list}>
          {rows.map((a, i) => {
            const name = slide.elements.find((e) => e.id === a.target)?.name ?? "missing";
            const effects: readonly Effect[] = EFFECTS_BY_KIND[a.kind];
            return (
              <li
                key={i}
                tabIndex={0}
                className="anim"
                onKeyDown={(e) => onRowKey(e, i)}
                onMouseEnter={() => setHoverTarget(a.target)}
                onMouseLeave={() => setHoverTarget(null)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => onDrop(e, i)}
              >
                {labels[i] !== null && <div className="click-label">Click {labels[i]}</div>}
                <div className="anim-title">
                  <span
                    className="handle-drag"
                    draggable
                    title="Drag to reorder (Alt+Up/Down)"
                    onDragStart={(e) => {
                      dragFrom.current = i;
                      e.dataTransfer.effectAllowed = "move";
                      e.dataTransfer.setData("text/plain", String(i));
                    }}
                  >
                    {i + 1}
                  </span>
                  <span className="anim-name">{name}</span>
                  <button className="anim-del" aria-label="Delete animation" onClick={() => save(rows.filter((_, j) => j !== i))}>
                    ×
                  </button>
                </div>
                <div className="grid2 anim-fields">
                  <Select label="Kind" value={a.kind} options={KINDS} onChange={(kind) => patch(i, { kind })} />
                  <Select label="Effect" value={a.effect} options={effects} onChange={(effect) => patch(i, { effect })} />
                  {hasFrom(a.effect) && (
                    <Select label="From" value={a.from ?? DEFAULT_FROM.animation[a.effect as "fly" | "wipe"]} options={FROMS} onChange={(from) => patch(i, { from })} />
                  )}
                  <Select label="Start" value={a.trigger} options={TRIGGERS} onChange={(trigger) => patch(i, { trigger })} />
                  <Field label="Delay" value={String(a.delay)} apply={(v) => { const d = clampMs(v); return d !== null && d !== a.delay && patch(i, { delay: d }); }} />
                  <Field label="ms" value={String(a.duration)} apply={(v) => { const d = clampMs(v, MAX_MS); return d !== null && d !== a.duration && patch(i, { duration: d }); }} />
                </div>
              </li>
            );
          })}
        </ol>
      ) : (
        <p className="empty">No animations on this slide. Select an element and add one.</p>
      )}
      <button disabled={!target} onClick={() => target && save([...rows, { target: target.id, kind: "entrance", effect: "fade", trigger: "onClick" }])}>
        + Add animation
      </button>
    </>
  );
}
