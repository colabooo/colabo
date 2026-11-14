import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { SLIDE_H, SLIDE_W } from "../core/model";
import { playStep, playTransition } from "../motion/play";
import { buildSteps, hiddenAt, stepCount } from "../motion/timeline";
import { SlideView } from "../render/SlideView";
import { getState, setPresenting } from "../editor/store";

const fullscreen = (on: boolean) => {
  if ("__TAURI_INTERNALS__" in window) getCurrentWindow().setFullscreen(on).catch(console.error);
};
export function startPresenting() {
  setPresenting(true);
  fullscreen(true);
}
export function stopPresenting() {
  fullscreen(false);
  setPresenting(false);
}

// `slide` === slides.length is the end screen; `done` = last finished step (-1 = before step 0);
// `from` = the slide still shown under a transition; bumping `epoch` remounts the layers (jumps).
type View = { slide: number; done: number; from: number | null; epoch: number };

const fit = () => Math.min(innerWidth / SLIDE_W, innerHeight / SLIDE_H);

export function Presenter() {
  // AI edits are refused and the editor is covered while presenting, so the deck stays put.
  const [deck] = useState(() => getState().deck);
  const slides = deck.slides;
  const [view, setView] = useState<View>(() => ({ slide: getState().slide, done: -1, from: null, epoch: 0 }));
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
    if ((await play((signal) => playStep(toRef.current!, s, buildSteps(s.animations)[k], { signal }))) !== "stale") go({ done: k });
  }

  function jump(slide: number, done: number) {
    playing.current?.abort();
    playing.current = null;
    go({ slide, done, from: null, epoch: viewRef.current.epoch + 1 });
  }

  async function next() {
    if (playing.current) return playing.current.abort();
    const v = viewRef.current;
    if (v.slide >= slides.length) return stopPresenting();
    if (v.done < stepCount(slides[v.slide])) return playStepAt(v.done + 1);
    const n = v.slide + 1;
    if (n === slides.length) return go({ slide: n, done: 0 });
    go({ slide: n, done: -1, from: v.slide });
    const r = await play((signal) => playTransition({ from: fromRef.current!, to: toRef.current! }, slides[n].transition, slides[v.slide], slides[n], { signal }));
    if (r === "stale") return;
    go({ from: null });
    if (r === "done") await playStepAt(0);
  }

  function prev() {
    const v = viewRef.current;
    if (v.slide < slides.length && v.done > 0) jump(v.slide, v.done - 1);
    else if (v.slide > 0) jump(v.slide - 1, stepCount(slides[v.slide - 1]));
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const last = slides.length - 1;
      if (e.key === "ArrowRight" || e.key === " " || e.key === "PageDown") void next();
      else if (e.key === "ArrowLeft" || e.key === "PageUp") prev();
      else if (e.key === "Home") jump(0, stepCount(slides[0]));
      else if (e.key === "End") jump(last, stepCount(slides[last]));
      else if (e.key === "Escape") stopPresenting();
      else return;
      e.preventDefault();
    };
    const onResize = () => setScale(fit());
    window.addEventListener("keydown", onKey);
    window.addEventListener("resize", onResize);
    void playStepAt(0);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onResize);
      playing.current?.abort();
    };
  }, []);

  const layers = view.from === null ? [view.slide] : [view.from, view.slide];
  return (
    <div className="presenter" onClick={() => void next()}>
      {view.slide >= slides.length ? (
        <span className="presenter-end">End of presentation</span>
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
