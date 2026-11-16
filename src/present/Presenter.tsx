import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { SLIDE_H, SLIDE_W } from "../core/model";
import { inTauri } from "../env";
import { playStep, playTransition } from "../motion/play";
import { hiddenAt, stepCount } from "../motion/timeline";
import { SlideView } from "../render/SlideView";
import { getState, setPresenting } from "../editor/store";
import { t } from "../i18n";
import { endKey, home, next, prev, type Nav, type Result } from "./nav";

const fullscreen = (on: boolean) => {
  if (inTauri()) getCurrentWindow().setFullscreen(on).catch(console.error);
};
export function startPresenting() {
  // A focused button would otherwise turn Space into a click on it.
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  setPresenting(true);
  fullscreen(true);
}
export function stopPresenting() {
  fullscreen(false);
  setPresenting(false);
}

// The first resize after setFullscreen (or 400 ms), so step 0 does not play during the zoom.
const fullscreenSettled = () =>
  inTauri()
    ? new Promise<void>((resolve) => {
        const done = () => {
          clearTimeout(timer);
          window.removeEventListener("resize", done);
          resolve();
        };
        const timer = setTimeout(done, 400);
        window.addEventListener("resize", done);
      })
    : Promise.resolve();

// `from` = the slide still shown under a transition; bumping `epoch` remounts the layers (jumps).
type View = Nav & { from: number | null; epoch: number };

const fit = () => Math.min(innerWidth / SLIDE_W, innerHeight / SLIDE_H);

export function Presenter() {
  // AI edits are refused and the editor is covered while presenting, so the deck stays put.
  const [deck] = useState(() => getState().deck);
  const slides = deck.slides;
  const [counts] = useState(() => slides.map(stepCount));
  const [view, setView] = useState<View>(() => ({ slide: getState().slide, done: -1, end: false, from: null, epoch: 0 }));
  const [scale, setScale] = useState(fit);
  const viewRef = useRef(view);
  const fromRef = useRef<HTMLDivElement>(null);
  const toRef = useRef<HTMLDivElement>(null);
  const playing = useRef<AbortController | null>(null);

  const go = (patch: Partial<View>) => {
    viewRef.current = { ...viewRef.current, ...patch };
    flushSync(() => setView(viewRef.current));
  };

  // "done": ran to the end; "skipped": finished early by a key press; "stale": a jump replaced it.
  async function play(run: (signal: AbortSignal) => Promise<void>) {
    const ctrl = new AbortController();
    playing.current = ctrl;
    await run(ctrl.signal);
    if (playing.current !== ctrl) return "stale";
    playing.current = null;
    return ctrl.signal.aborted ? "skipped" : "done";
  }

  async function playStepAt(k: number) {
    const s = slides[viewRef.current.slide];
    if ((await play((signal) => playStep(toRef.current!, s, k, { signal }))) !== "stale") go({ done: k });
  }

  async function run({ nav, effect }: Result) {
    switch (effect.kind) {
      case "finish":
        return playing.current?.abort();
      case "exit":
        return stopPresenting();
      case "render":
        return go(nav);
      case "jump":
        // ponytail: remounting drops `grow` emphasis, so a jump back shows it at normal size; replay held emphasis if that matters.
        playing.current?.abort();
        playing.current = null;
        return go({ ...nav, from: null, epoch: viewRef.current.epoch + 1 });
      case "step":
        return playStepAt(effect.step);
      case "transition": {
        go({ ...nav, from: effect.from });
        const [a, b] = [slides[effect.from], slides[nav.slide]];
        const r = await play((signal) => playTransition({ from: fromRef.current!, to: toRef.current! }, b.transition, a, b, { signal }));
        if (r === "stale") return;
        go({ from: null });
        if (r === "done") await playStepAt(0);
      }
    }
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const v = viewRef.current;
      const busy = !!playing.current;
      if (e.key === "ArrowRight" || e.key === " " || e.key === "PageDown") void run(next(v, counts, busy));
      else if (e.key === "ArrowLeft" || e.key === "PageUp") void run(prev(v, counts, busy));
      else if (e.key === "Home") void run(home(counts));
      else if (e.key === "End") void run(endKey(counts));
      else if (e.key === "Escape") stopPresenting();
      else return;
      e.preventDefault();
    };
    const onResize = () => setScale(fit());
    window.addEventListener("keydown", onKey);
    window.addEventListener("resize", onResize);
    const start = viewRef.current;
    let alive = true;
    void fullscreenSettled().then(() => {
      // Skip if a key press already moved on, or the presenter closed, during the wait.
      if (alive && viewRef.current === start && !playing.current) void playStepAt(0);
    });
    return () => {
      alive = false;
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onResize);
      playing.current?.abort();
    };
  }, []);

  const layers = view.from === null ? [view.slide] : [view.from, view.slide];
  return (
    <div className="presenter" onClick={() => void run(next(viewRef.current, counts, !!playing.current))}>
      {view.end ? (
        <span className="presenter-end">{t("endOfPresentation")}</span>
      ) : (
        <div style={{ position: "relative", width: SLIDE_W * scale, height: SLIDE_H * scale, overflow: "hidden" }}>
          {layers.map((i) => (
            <div key={`${i}-${view.epoch}`} ref={i === view.slide ? toRef : fromRef} style={{ position: "absolute", inset: 0 }}>
              <SlideView slide={slides[i]} theme={deck.theme} scale={scale} hidden={hiddenAt(slides[i], i === view.slide ? view.done : Infinity)} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
