import { useState } from "react";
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
  return (
    <div className="slides">
      {deck.slides.map((s, i) => (
        <div data-virtual-click key={s.id} className={`thumb${i === current ? " current" : ""}`} onClick={() => setSlide(i)}>
          <span>{i + 1}</span>
          <SlideView slide={s} theme={deck.theme} scale={0.14} />
        </div>
      ))}
      <button className="add-slide" onClick={addSlide} title="Add slide">+</button>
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
