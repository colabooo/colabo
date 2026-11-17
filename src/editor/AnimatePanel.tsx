import { en, t, type Key } from "../i18n";
import { dragWithPointer } from "./gestures";
import { virtualRef, type VirtualGesture } from "../ai/pointer";
import { useEffect, useRef, type KeyboardEvent } from "react";
import { DEFAULT_FROM, EFFECTS_BY_KIND, type Animation, type Effect, type From, type Slide, type Transition } from "../core/model";
import { clampMs, clickLabels, hasFrom, move, toInputs, transitionHasFrom, withRow, withTransition, type AnimInput } from "./animations";
import { Field, named, Select } from "./Field";
import { IconButton, SectionHead } from "./SectionHead";
import { commit, getState, setDragging, setHoverTarget, setPreviewing, useStore } from "./store";

const FROMS: From[] = ["left", "right", "top", "bottom"];
const KINDS = ["entrance", "emphasis", "exit"] as const;
const TRIGGERS = ["onClick", "withPrevious", "afterPrevious"] as const;
const TRANSITIONS: Transition["effect"][] = ["none", "fade", "push", "wipe", "morph"];
const MAX_MS = 10000;
// Timing fields name what they set and their unit ("Duration (ms)").
const msLabel = (key: "duration" | "delay") => `${t(key)} (ms)`;

/** Effect display name; exits use their own wording where the generic one describes arriving. */
const effectName = (kind: Animation["kind"], v: Effect) => {
  const exit = `effect.exit.${v}`;
  return t(kind === "exit" && exit in en ? (exit as Key) : `effect.${v}`);
};

function run(op: Record<string, unknown>) {
  const r = commit([op]);
  if (!r.ok) console.error(r.message);
  return r.ok;
}

function TransitionRow({ slide }: { slide: Slide }) {
  const tr = slide.transition;
  // Built from the store's transition at commit time, so a concurrent change is not overwritten.
  const set = (patch: Partial<Transition>) => {
    const cur = getState().deck.slides.find((s) => s.id === slide.id)?.transition;
    return !!cur && run({ op: "setTransition", slide: slide.id, transition: withTransition(cur, patch) });
  };
  return (
    <>
      <SectionHead title={t("transition")} />
      <div className="grid2 anim-fields">
        <Select label={t("effect")} value={tr.effect} options={named(TRANSITIONS, (v) => t(`effect.${v}`))} onChange={(effect) => set({ effect })} />
        <Field label={msLabel("duration")} value={String(tr.duration)} apply={(v) => { const d = clampMs(v, MAX_MS); return d !== null && d !== tr.duration && set({ duration: d }); }} />
        {transitionHasFrom(tr.effect) && (
          <Select label={t("from")} value={tr.from ?? DEFAULT_FROM.transition[tr.effect as "push" | "wipe"]} options={named(FROMS, (v) => t(`from.${v}`))} onChange={(from) => set({ from })} />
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
  const cancelPhysical = useRef<(() => void) | undefined>(undefined);
  useEffect(
    () => () => {
      cancelPhysical.current?.();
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
  const add = () => target && save([...toInputs(current() ?? slide), { target: target.id, kind: "entrance", effect: "fade", trigger: "onClick" }]);

  function onRowKey(e: KeyboardEvent<HTMLLIElement>, id: string) {
    if (e.target !== e.currentTarget || !e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
    e.preventDefault();
    e.stopPropagation(); // the window handler would nudge the selected elements
    const to = indexOf(id) + (e.key === "ArrowUp" ? -1 : 1);
    if (reorder(id, to)) requestAnimationFrame(() => (list.current?.children[to] as HTMLElement | undefined)?.focus());
  }

  function startReorder(id: string): VirtualGesture {
    const owner = getState(), ids = [slide.animations.find(a => a.id === id)!.target];
    let over = id, dead = false;
    setDragging(ids);
    const cancel = () => { dead = true; if (getState().dragging === ids) setDragging([]); };
    return {
      move: (at) => {
        const node = document.elementFromPoint(at.x, at.y)?.closest<HTMLElement>("[data-animation-id]");
        over = node && list.current?.contains(node) ? node.dataset.animationId! : "";
      },
      end: () => {
        const valid = !dead && getState().deck === owner.deck && getState().documentGeneration === owner.documentGeneration && getState().slide === owner.slide && getState().dragging === ids;
        cancel();
        if (valid) reorder(id, indexOf(over));
      },
      cancel,
    };
  }

  return (
    <>
      <TransitionRow key={slide.id} slide={slide} />
      <SectionHead title={t("animations")}>
        <IconButton icon={previewing ? "stop" : "play"} label={previewing ? t("stopPreview") : t("previewAnimations")} disabled={!slide.animations.length && !previewing} onClick={() => setPreviewing(!getState().previewing)} />
        <IconButton icon="plus" label={t("addAnimation")} disabled={!target} onClick={add} />
      </SectionHead>
      {rows.length ? (
        <ol className="anims" ref={list}>
          {rows.map((a, i) => {
            const id = slide.animations[i].id;
            const name = slide.elements.find((e) => e.id === a.target)?.name ?? t("missingTarget");
            const effects: readonly Effect[] = EFFECTS_BY_KIND[a.kind];
            return (
              <li
                key={id}
                tabIndex={0}
                className="anim"
                onKeyDown={(e) => onRowKey(e, id)}
                onMouseEnter={() => setHoverTarget(a.target)}
                onMouseLeave={() => setHoverTarget(null)}
                data-animation-id={id}
              >
                {labels[i] !== null && <div className="click-label">{t("clickN", { n: labels[i]! })}</div>}
                <div className="anim-title">
                  <span
                    className="handle-drag"
                    title={t("dragToReorder")}
                    ref={virtualRef({ begin: () => startReorder(id) })}
                    onPointerDown={(e) => { if (e.button === 0) { cancelPhysical.current?.(); cancelPhysical.current = dragWithPointer(e, () => startReorder(id)); } }}
                  >
                    {i + 1}
                  </span>
                  <span className="anim-name">{name}</span>
                  <button className="anim-del" aria-label={t("deleteAnimation")} onClick={() => edit(id, (rs, j) => rs.filter((_, k) => k !== j))}>
                    ×
                  </button>
                </div>
                <div className="grid2 anim-fields">
                  <Select wide label={t("start")} value={a.trigger} options={named(TRIGGERS, (v) => t(`trigger.${v}`))} onChange={(trigger) => patch(id, { trigger })} />
                  <Select label={t("kind")} value={a.kind} options={named(KINDS, (v) => t(`kind.${v}`))} onChange={(kind) => patch(id, { kind })} />
                  <Select label={t("effect")} value={a.effect} options={named(effects, (v) => effectName(a.kind, v))} onChange={(effect) => patch(id, { effect })} />
                  {hasFrom(a.effect) && (
                    <Select label={t("from")} value={a.from ?? DEFAULT_FROM.animation[a.effect as "fly" | "wipe"]} options={named(FROMS, (v) => t(`from.${v}`))} onChange={(from) => patch(id, { from })} />
                  )}
                  <Field label={msLabel("delay")} value={String(a.delay)} apply={(v) => { const d = clampMs(v); return d !== null && d !== a.delay && patch(id, { delay: d }); }} />
                  <Field label={msLabel("duration")} value={String(a.duration)} apply={(v) => { const d = clampMs(v, MAX_MS); return d !== null && d !== a.duration && patch(id, { duration: d }); }} />
                </div>
              </li>
            );
          })}
        </ol>
      ) : (
        <p className="empty">{t("noAnimations")}</p>
      )}
    </>
  );
}
