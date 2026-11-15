import { Icon } from "./Icon";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { SLIDE_W } from "../core/model";
import { SlideView } from "../render/SlideView";
import { Layers } from "./Layers";
import { commit, getState, setSlide, useStore } from "./store";

function addSlide() {
  const i = getState().slide + 1;
  if (commit([{ op: "addSlide", index: i }]).ok) setSlide(i);
}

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
        <button key={s.id} className={`thumb${i === current ? " current" : ""}`} aria-label={`Slide ${i + 1}`} aria-current={i === current ? "page" : undefined} tabIndex={i === current ? 0 : -1} onClick={() => setSlide(i)}
          onKeyDown={(e) => {
            if (!["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
            e.preventDefault(); e.stopPropagation();
            const next = e.key === "Home" ? 0 : e.key === "End" ? deck.slides.length - 1 : Math.max(0, Math.min(deck.slides.length - 1, i + (e.key === "ArrowDown" || e.key === "ArrowRight" ? 1 : -1)));
            setSlide(next);
            list.current?.querySelectorAll<HTMLButtonElement>(".thumb")[next]?.focus();
          }}>
          <span className="thumb-number">{i + 1}</span>
          <span className="thumb-preview" aria-hidden="true"><SlideView slide={s} theme={deck.theme} scale={scale} /></span>
        </button>
      ))}
      <button className="add-slide" onClick={addSlide}><Icon name="plus" />Add slide</button>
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
      <div className="tabs" role="tablist" aria-label="Left panel">
        {(["slides", "layers"] as const).map((t) => (
          <button key={t} id={`left-tab-${t}`} role="tab" aria-selected={tab === t} aria-controls={`left-panel-${t}`} tabIndex={tab === t ? 0 : -1} className={tab === t ? "active" : ""} onClick={() => pick(t)}
            onKeyDown={(e) => {
              if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
              e.preventDefault();
              e.stopPropagation();
              const next = e.key === "Home" ? "slides" : e.key === "End" ? "layers" : t === "slides" ? "layers" : "slides";
              pick(next);
              document.getElementById(`left-tab-${next}`)?.focus();
            }}>
            {t === "slides" ? "Slides" : "Layers"}
          </button>
        ))}
      </div>
      <div className="left-panel" id={`left-panel-${tab}`} role="tabpanel" aria-labelledby={`left-tab-${tab}`}>
        {tab === "slides" ? <Slides /> : <Layers />}
      </div>
    </div>
  );
}
