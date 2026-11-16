import { Fragment, useState } from "react";
import type { Element, Theme } from "../core/model";
import { walk } from "../core/tree";
import { AnimatePanel } from "./AnimatePanel";
import { ColorField } from "./ColorField";
import { Chart } from "./design/Chart";
import { Image } from "./design/Image";
import { Effects } from "./design/Effects";
import { Fill } from "./design/Fill";
import { Layer, Position } from "./design/Position";
import { Stroke } from "./design/Stroke";
import { Table } from "./design/Table";
import { Text } from "./design/Text";
import { commit, useStore } from "./store";

// Section order (design §6). A section returns null when the selection has nothing for it;
// new element types add their own sections here.
const SECTIONS = [Position, Layer, Image, Table, Chart, Fill, Stroke, Effects, Text];

function ElementPanel({ els, theme }: { els: Element[]; theme: Theme }) {
  return (
    <>
      <h3 className="selection-title" title={els.length === 1 ? els[0].name : undefined}>{els.length === 1 ? els[0].name : `${els.length} selected`}</h3>
      {SECTIONS.map((S, i) => (
        <S key={i} els={els} theme={theme} />
      ))}
    </>
  );
}

type Tab = "design" | "animate";
const TAB_KEY = "colabo.inspectorTab";
const loadTab = (): Tab => {
  try {
    return localStorage.getItem(TAB_KEY) === "animate" ? "animate" : "design";
  } catch {
    return "design";
  }
};

function DesignPanel() {
  const deck = useStore((s) => s.deck);
  const slide = deck.slides[useStore((s) => s.slide)];
  const selection = useStore((s) => s.selection);
  const scrub = useStore((s) => s.preview);
  const els = walk(slide.elements)
    .map((n) => n.el)
    .filter((e) => selection.includes(e.id))
    .map((e) => (scrub?.[e.id] ? ({ ...e, ...scrub[e.id] } as Element) : e));
  return els.length ? (
    <ElementPanel els={els} theme={deck.theme} />
  ) : (
    <Fragment key={slide.id}>
      <h3>Slide</h3>
      <p className="inspector-hint">Select an object to edit its appearance, or choose a tool below the canvas to add one.</p>
      <ColorField
        label="Background"
        name="Background"
        theme={deck.theme}
        values={[slide.background]}
        apply={(v) => !!v && commit([{ op: "updateSlide", slide: slide.id, props: { background: v } }]).ok}
      />
    </Fragment>
  );
}

export function Inspector() {
  const [tab, setTab] = useState(loadTab);
  const pick = (t: Tab) => {
    setTab(t);
    try {
      localStorage.setItem(TAB_KEY, t);
    } catch {}
  };
  return (
    <div className="inspector">
      <div className="tabs" role="tablist" aria-label="Inspector">
        {(["design", "animate"] as const).map((t) => (
          <button key={t} id={`inspector-tab-${t}`} role="tab" aria-selected={tab === t} aria-controls={`inspector-panel-${t}`} tabIndex={tab === t ? 0 : -1} className={tab === t ? "active" : ""} onClick={() => pick(t)}
            onKeyDown={(e) => {
              if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
              e.preventDefault(); e.stopPropagation();
              const next = e.key === "Home" ? "design" : e.key === "End" ? "animate" : t === "design" ? "animate" : "design";
              pick(next); document.getElementById(`inspector-tab-${next}`)?.focus();
            }}>
            {t === "design" ? "Design" : "Animate"}
          </button>
        ))}
      </div>
      <div className="inspector-panel" id={`inspector-panel-${tab}`} role="tabpanel" aria-labelledby={`inspector-tab-${tab}`}>
        {tab === "design" ? <DesignPanel /> : <AnimatePanel />}
      </div>
    </div>
  );
}
