import { Icon } from "./Icon";
import { t } from "../i18n";
import { memo, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { flushSync } from "react-dom";
import { SLIDE_W, type Slide, type Theme } from "../core/model";
import type { ApplyResult } from "../core/ops";
import { isMac, shortcutKey } from "../env";
import { agentVars } from "../ai/AiCursor";
import { SlideView } from "../render/SlideView";
import { Layers } from "./Layers";
import { commit, getState, setSlide, useStore } from "./store";

function addSlide() {
  const i = getState().slide + 1;
  if (commit([{ op: "addSlide", index: i }]).ok) setSlide(i);
}

// applyOps keeps untouched slides by reference, so a commit or a slide switch repaints only changed previews.
const Preview = memo(SlideView);

type ThumbProps = { slide: Slide; theme: Theme; index: number; current: boolean; scale: number; list: RefObject<HTMLDivElement | null> };

const Thumb = memo(function Thumb({ slide, theme, index: i, current, scale, list }: ThumbProps) {
  // The canvas shows the cursor on the current slide, so only another slide gets the dot. Selected as a
  // string, so a running job's progress re-renders only the thumbnails the agent enters or leaves.
  const name = useStore((s) => (s.ai.job?.slide === i && i !== s.slide ? (s.ai.agent.name ?? "AI") : null));
  const color = useStore((s) => (s.ai.job?.slide === i ? s.ai.agent.color : undefined));
  const here = name === null ? null : t("agentHere", { name });
  return (
    <button className={`thumb${current ? " current" : ""}`} aria-label={here ? `${t("slideN", { n: i + 1 })}, ${here}` : t("slideN", { n: i + 1 })} aria-current={current ? "page" : undefined} tabIndex={current ? 0 : -1} onClick={() => setSlide(i)}
      aria-keyshortcuts={`Delete ${isMac() ? "Meta" : "Control"}+D Alt+ArrowUp Alt+ArrowDown`}
      // Arrows / Home / End move focus; Delete, Cmd+D and Alt+↑↓ (or Cmd+Shift+↑↓) delete, duplicate and move the
      // slide as GridView does, one undo step each, focus following it. Kept here so the canvas never sees them.
      onKeyDown={(e) => {
        const mod = e.metaKey || e.ctrlKey, last = getState().deck.slides.length - 1, down = e.key === "ArrowDown";
        let r: ApplyResult | null = null, next: number;
        if ((down || e.key === "ArrowUp") && (e.altKey ? !mod && !e.shiftKey : mod && e.shiftKey)) {
          next = Math.max(0, Math.min(last, i + (down ? 1 : -1)));
          if (next !== i) r = commit([{ op: "moveSlide", slide: slide.id, index: next }]);
        } else if (!mod && !e.altKey && (e.key === "Delete" || e.key === "Backspace")) {
          r = commit([{ op: "deleteSlide", slide: slide.id }]);
          next = Math.min(i, last - 1);
        } else if (mod && !e.altKey && !e.shiftKey && shortcutKey(e) === "d") {
          r = commit([{ op: "duplicateSlide", slide: slide.id }]);
          next = i + 1;
        } else if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key))
          next = e.key === "Home" ? 0 : e.key === "End" ? last : Math.max(0, Math.min(last, i + (down || e.key === "ArrowRight" ? 1 : -1)));
        else return;
        e.preventDefault(); e.stopPropagation();
        if (r && !r.ok) { console.error(r.message); next = i; }
        flushSync(() => setSlide(next)); // render now so the thumbnail to focus is in place
        list.current?.querySelectorAll<HTMLButtonElement>(".thumb")[next]?.focus();
      }}>
      <span className="thumb-number">{i + 1}</span>
      <span className="thumb-preview" aria-hidden="true"><Preview slide={slide} theme={theme} scale={scale} />{here && <span className="thumb-ai" style={agentVars(color)} title={here} />}</span>
    </button>
  );
});

function Slides() {
  const deck = useStore((s) => s.deck);
  const current = useStore((s) => s.slide);
  const list = useRef<HTMLDivElement>(null);
  // Thumbnails take the preview slot's width (whatever the panel and scrollbar leave), so they never overflow.
  const [scale, setScale] = useState(0.12);
  useLayoutEffect(() => {
    const el = list.current!;
    // Re-query each time: the first thumbnail is replaced when its slide is deleted or moved.
    const measure = () => {
      const w = el.querySelector<HTMLElement>(".thumb-preview")?.clientWidth;
      if (w) setScale(w / SLIDE_W);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => { list.current?.querySelector(".current")?.scrollIntoView({ block: "nearest", inline: "nearest" }); }, [current]);
  return (
    <div className="slides" ref={list}>
      {deck.slides.map((s, i) => (
        <Thumb key={s.id} slide={s} theme={deck.theme} index={i} current={i === current} scale={scale} list={list} />
      ))}
      <button className="add-slide" aria-label={t("addSlide")} title={t("addSlide")} onClick={addSlide}><Icon name="plus" /><span className="add-slide-label">{t("addSlide")}</span></button>
    </div>
  );
}

type Tab = "slides" | "layers";
const TAB_KEY = "colabo.leftTab";
const loadTab = (): Tab => {
  try {
    return localStorage.getItem(TAB_KEY) === "layers" ? "layers" : "slides";
  } catch {
    return "slides";
  }
};

// Left panel: Slides | Layers tabs, the choice remembered like the Inspector's.
export function SlideList() {
  const [tab, setTab] = useState(loadTab);
  const pick = (t: Tab) => {
    setTab(t);
    try {
      localStorage.setItem(TAB_KEY, t);
    } catch {}
  };
  return (
    <div className="left">
      <div className="tabs" role="tablist" aria-label={t("leftPanel")}>
        {(["slides", "layers"] as const).map((id) => (
          <button key={id} id={`left-tab-${id}`} role="tab" aria-selected={tab === id} aria-controls={`left-panel-${id}`} tabIndex={tab === id ? 0 : -1} className={tab === id ? "active" : ""} onClick={() => pick(id)}
            onKeyDown={(e) => {
              if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
              e.preventDefault();
              e.stopPropagation();
              const next = e.key === "Home" ? "slides" : e.key === "End" ? "layers" : id === "slides" ? "layers" : "slides";
              pick(next);
              document.getElementById(`left-tab-${next}`)?.focus();
            }}>
            {t(id)}
          </button>
        ))}
      </div>
      <div className="left-panel" id={`left-panel-${tab}`} role="tabpanel" aria-labelledby={`left-tab-${tab}`}>
        {tab === "slides" ? <Slides /> : <Layers />}
      </div>
    </div>
  );
}
