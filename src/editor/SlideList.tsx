import { Icon } from "./Icon";
import { t } from "../i18n";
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
  const job = useStore((s) => s.ai.job);
  const name = useStore((s) => s.ai.agent.name) ?? "AI";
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
      {deck.slides.map((s, i) => {
        // The canvas shows the cursor on the current slide, so only another slide gets the dot.
        const here = job?.slide === i && i !== current ? t("agentHere", { name }) : null;
        return (
        <button key={s.id} className={`thumb${i === current ? " current" : ""}`} aria-label={here ? `${t("slideN", { n: i + 1 })}, ${here}` : t("slideN", { n: i + 1 })} aria-current={i === current ? "page" : undefined} tabIndex={i === current ? 0 : -1} onClick={() => setSlide(i)}
          onKeyDown={(e) => {
            if (!["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
            e.preventDefault(); e.stopPropagation();
            const next = e.key === "Home" ? 0 : e.key === "End" ? deck.slides.length - 1 : Math.max(0, Math.min(deck.slides.length - 1, i + (e.key === "ArrowDown" || e.key === "ArrowRight" ? 1 : -1)));
            setSlide(next);
            list.current?.querySelectorAll<HTMLButtonElement>(".thumb")[next]?.focus();
          }}>
          <span className="thumb-number">{i + 1}</span>
          <span className="thumb-preview" aria-hidden="true"><SlideView slide={s} theme={deck.theme} scale={scale} />{here && <span className="thumb-ai" title={here} />}</span>
        </button>
        );
      })}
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
