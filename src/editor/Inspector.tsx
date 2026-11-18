import { undoRedoKey } from "../env";
import { t } from "../i18n";
import { Fragment, useState, type KeyboardEvent } from "react";
import type { Element, Theme } from "../core/model";
import { THEMES, matchPreset } from "../core/themes";
import { updated, walk } from "../core/tree";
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
import { SectionHead } from "./SectionHead";
import { commit, useStore } from "./store";

// Section order (design §6). A section returns null when the selection has nothing for it;
// new element types add their own sections here.
const SECTIONS = [Position, Layer, Image, Table, Chart, Fill, Stroke, Effects, Text];

function ElementPanel({ els, theme }: { els: Element[]; theme: Theme }) {
  return (
    <>
      <h3 className="selection-title" title={els.length === 1 ? els[0].name : undefined}>{els.length === 1 ? els[0].name : t("nSelected", { n: els.length })}</h3>
      {SECTIONS.map((S, i) => (
        <S key={i} els={els} theme={theme} />
      ))}
    </>
  );
}

// Built-in deck themes; the swatch is the theme's background with its accent along the bottom.
// Arrows only move focus: a click or Enter applies, one undo step.
function ThemePicker({ theme }: { theme: Theme }) {
  const current = matchPreset(theme);
  const keys = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "Tab" && !undoRedoKey(e)) e.stopPropagation(); // the list's keys, not App's shortcuts
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
    if (!step && e.key !== "Home" && e.key !== "End") return;
    e.preventDefault();
    const list = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="option"]')];
    const i = list.indexOf(document.activeElement as HTMLButtonElement);
    list[e.key === "Home" ? 0 : e.key === "End" ? list.length - 1 : (i + step! + list.length) % list.length].focus();
  };
  return (
    <div className="theme-list" role="listbox" aria-label={t("deckTheme")} onKeyDown={keys}>
      {THEMES.map((p, i) => (
        <button key={p.id} role="option" aria-selected={p.id === current} tabIndex={p.id === current || (!current && i === 0) ? 0 : -1}
          onClick={() => p.id !== current && commit([{ op: "setTheme", preset: p.id }])}>
          <span className="check" aria-hidden="true">{p.id === current ? "✓" : ""}</span>
          <i className="swatch theme-swatch" style={{ background: p.colors.bg }}><i style={{ background: p.colors.accent1 }} /></i>
          {t(`theme.${p.id}`)}
        </button>
      ))}
    </div>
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
    .map((e) => (scrub?.[e.id] ? updated(e, scrub[e.id]) : e));
  return els.length ? (
    <ElementPanel els={els} theme={deck.theme} />
  ) : (
    <Fragment key={slide.id}>
      <SectionHead title={t("slide")} />
      <p className="inspector-hint">{t("slideHint")}</p>
      <ColorField
        label={t("background")}
        name={t("background")}
        theme={deck.theme}
        values={[slide.background]}
        apply={(v) => !!v && commit([{ op: "updateSlide", slide: slide.id, props: { background: v } }]).ok}
      />
      <SectionHead title={t("deckTheme")} />
      <ThemePicker theme={deck.theme} />
    </Fragment>
  );
}

export function Inspector() {
  const [tab, setTab] = useState(loadTab);
  const pick = (next: Tab) => {
    setTab(next);
    try {
      localStorage.setItem(TAB_KEY, next);
    } catch {}
  };
  return (
    <div className="inspector">
      <div className="tabs" role="tablist" aria-label={t("inspector")}>
        {(["design", "animate"] as const).map((id) => (
          <button key={id} id={`inspector-tab-${id}`} role="tab" aria-selected={tab === id} aria-controls={`inspector-panel-${id}`} tabIndex={tab === id ? 0 : -1} className={tab === id ? "active" : ""} onClick={() => pick(id)}
            onKeyDown={(e) => {
              if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
              e.preventDefault(); e.stopPropagation();
              const next = e.key === "Home" ? "design" : e.key === "End" ? "animate" : id === "design" ? "animate" : "design";
              pick(next); document.getElementById(`inspector-tab-${next}`)?.focus();
            }}>
            {t(id === "design" ? "tabDesign" : "tabAnimate")}
          </button>
        ))}
      </div>
      <div className="inspector-panel" id={`inspector-panel-${tab}`} role="tabpanel" aria-labelledby={`inspector-tab-${tab}`}>
        {tab === "design" ? <DesignPanel /> : <AnimatePanel />}
      </div>
    </div>
  );
}
