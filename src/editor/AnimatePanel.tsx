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
  // Built from the store's transition at commit time, so a concurrent change is not overwritten.
  const set = (patch: Partial<Transition>) => {
    const cur = getState().deck.slides.find((s) => s.id === slide.id)?.transition;
    return !!cur && run({ op: "setTransition", slide: slide.id, transition: withTransition(cur, patch) });
  };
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
  const dragged = useRef<string | null>(null);
  useEffect(
    () => () => {
      setHoverTarget(null);
      setPreviewing(false);
    },
    [],
  );

  // Any new list (ours, undo, the AI) remounts the rows under new ids, so mouseleave never comes.
  useEffect(() => setHoverTarget(null), [slide.animations]);

  const rows = toInputs(slide);
  const labels = clickLabels(slide);
  // Edits name rows by animation id and resolve them against the store at the moment of the edit,
  // so a concurrent change (undo, the AI) is never overwritten with a stale list.
  const current = () => getState().deck.slides.find((s) => s.id === slide.id);
  const indexOf = (id: string) => current()?.animations.findIndex((a) => a.id === id) ?? -1;
  const save = (animations: unknown[]) => run({ op: "setAnimations", slide: slide.id, animations });
  const edit = (id: string, f: (rows: AnimInput[], i: number) => AnimInput[]) => {
    const s = current();
    const i = indexOf(id);
    return !!s && i >= 0 && save(f(toInputs(s), i));
  };
  const patch = (id: string, p: Partial<AnimInput>) => edit(id, (rs, i) => withRow(rs, i, p));
  const reorder = (id: string, to: number) => {
    const i = indexOf(id);
    const n = current()?.animations.length ?? 0;
    return i >= 0 && i !== to && to >= 0 && to < n && edit(id, (rs) => move(rs, i, to));
  };
  const target = selection.length === 1 ? slide.elements.find((e) => e.id === selection[0]) : undefined;

  function onRowKey(e: KeyboardEvent<HTMLLIElement>, id: string) {
    if (e.target !== e.currentTarget || !e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
    e.preventDefault();
    e.stopPropagation(); // the window handler would nudge the selected elements
    const to = indexOf(id) + (e.key === "ArrowUp" ? -1 : 1);
    if (reorder(id, to)) requestAnimationFrame(() => (list.current?.children[to] as HTMLElement | undefined)?.focus());
  }

  function onDrop(e: DragEvent, overId: string) {
    e.preventDefault();
    const to = indexOf(overId);
    if (dragged.current && to >= 0) reorder(dragged.current, to);
    dragged.current = null;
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
            const id = slide.animations[i].id;
            const name = slide.elements.find((e) => e.id === a.target)?.name ?? "missing";
            const effects: readonly Effect[] = EFFECTS_BY_KIND[a.kind];
            return (
              <li
                key={id}
                tabIndex={0}
                className="anim"
                onKeyDown={(e) => onRowKey(e, id)}
                onMouseEnter={() => setHoverTarget(a.target)}
                onMouseLeave={() => setHoverTarget(null)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => onDrop(e, id)}
              >
                {labels[i] !== null && <div className="click-label">Click {labels[i]}</div>}
                <div className="anim-title">
                  <span
                    className="handle-drag"
                    draggable
                    title="Drag to reorder (Alt+Up/Down)"
                    onDragStart={(e) => {
                      dragged.current = id;
                      e.dataTransfer.effectAllowed = "move";
                      e.dataTransfer.setData("text/plain", String(i));
                    }}
                  >
                    {i + 1}
                  </span>
                  <span className="anim-name">{name}</span>
                  <button className="anim-del" aria-label="Delete animation" onClick={() => edit(id, (rs, j) => rs.filter((_, k) => k !== j))}>
                    ×
                  </button>
                </div>
                <div className="grid2 anim-fields">
                  <Select label="Kind" value={a.kind} options={KINDS} onChange={(kind) => patch(id, { kind })} />
                  <Select label="Effect" value={a.effect} options={effects} onChange={(effect) => patch(id, { effect })} />
                  {hasFrom(a.effect) && (
                    <Select label="From" value={a.from ?? DEFAULT_FROM.animation[a.effect as "fly" | "wipe"]} options={FROMS} onChange={(from) => patch(id, { from })} />
                  )}
                  <Select label="Start" value={a.trigger} options={TRIGGERS} onChange={(trigger) => patch(id, { trigger })} />
                  <Field label="Delay" value={String(a.delay)} apply={(v) => { const d = clampMs(v); return d !== null && d !== a.delay && patch(id, { delay: d }); }} />
                  <Field label="ms" value={String(a.duration)} apply={(v) => { const d = clampMs(v, MAX_MS); return d !== null && d !== a.duration && patch(id, { duration: d }); }} />
                </div>
              </li>
            );
          })}
        </ol>
      ) : (
        <p className="empty">No animations on this slide. Select an element and add one.</p>
      )}
      <button disabled={!target} onClick={() => target && save([...toInputs(current() ?? slide), { target: target.id, kind: "entrance", effect: "fade", trigger: "onClick" }])}>
        + Add animation
      </button>
    </>
  );
}
