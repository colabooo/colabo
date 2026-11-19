import { undoRedoKey } from "../env";
import { t, type Key } from "../i18n";
import { Fragment, useState, type KeyboardEvent } from "react";
import { RECIPE_IDS, type Deck, type Element, type Theme } from "../core/model";
import { THEMES, matchPreset, presetTheme } from "../core/themes";
import { cssFamily, runCss, runType } from "../fonts/registry";
import { named, Select } from "./Field";
import { updated, walk } from "../core/tree";
import { AnimatePanel } from "./AnimatePanel";
import { PaintField } from "./PaintField";
import { Chart } from "./design/Chart";
import { Image } from "./design/Image";
import { Effects } from "./design/Effects";
import { Fill } from "./design/Fill";
import { Layer, Position } from "./design/Position";
import { Stroke } from "./design/Stroke";
import { Table } from "./design/Table";
import { faceName, Text } from "./design/Text";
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

// Built-in deck themes as cards, two to a row, each a small slide of the theme: "가Aa" in its heading face and colour,
// a line in its body face, its accent along the foot; the faces are named in the card's accessible name and tooltip.
// Arrows only move focus (up and down by row): a click or Enter applies, one undo step.
function ThemePicker({ theme }: { theme: Theme }) {
  const current = matchPreset(theme);
  const keys = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "Tab" && !undoRedoKey(e)) e.stopPropagation(); // the list's keys, not App's shortcuts
    const step = { ArrowDown: 2, ArrowRight: 1, ArrowUp: -2, ArrowLeft: -1 }[e.key];
    if (!step && e.key !== "Home" && e.key !== "End") return;
    e.preventDefault();
    const list = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="option"]')];
    const i = list.indexOf(document.activeElement as HTMLButtonElement);
    list[e.key === "Home" ? 0 : e.key === "End" ? list.length - 1 : Math.min(list.length - 1, Math.max(0, i + step!))].focus();
  };
  return (
    <div className="theme-list" role="listbox" aria-label={t("deckTheme")} onKeyDown={keys}>
      {THEMES.map((p, i) => {
        const th = presetTheme(p.id), heading = { text: "", font: "heading", size: 96 } as const;
        const faces = `${faceName(th.fonts.heading)} · ${faceName(th.fonts.body)}`;
        return (
          <button key={p.id} role="option" aria-selected={p.id === current} tabIndex={p.id === current || (!current && i === 0) ? 0 : -1}
            aria-label={`${t(`theme.${p.id}`)}, ${faces}`} title={`${t(`theme.${p.id}`)} · ${faces}`}
            onClick={() => p.id !== current && commit([{ op: "setTheme", preset: p.id }])}>
            <span className="theme-preview" aria-hidden="true" style={{ background: p.colors.bg, color: p.colors.text }}>
              <span className="theme-heading" style={{ fontFamily: runCss(heading, th), fontWeight: runType(heading, th).weight }}>가Aa</span>
              <span className="theme-body" style={{ fontFamily: cssFamily(th.fonts.body), color: p.colors.muted }}>{t("themeBodySample")}</span>
              <i style={{ background: p.colors.accent1 }} />
            </span>
            <span className="theme-name" aria-hidden="true">{t(`theme.${p.id}`)}</span>
          </button>
        );
      })}
    </div>
  );
}

// The deck's style recipe (core/recipes.ts), recorded for the agent with the theme: shown and changed here too, "None"
// clearing it (setTheme recipe null).
function RecipePicker({ recipe }: { recipe: Deck["recipe"] }) {
  return (
    <>
      <Select label={t("recipe")} value={recipe ?? "none"} wide
        options={{ none: t("recipeNone"), ...named(RECIPE_IDS, (r) => t(`recipe.${r}` as Key)) }}
        onChange={(r) => r !== (recipe ?? "none") && commit([{ op: "setTheme", recipe: r === "none" ? null : r }])} />
      {recipe && <p className="inspector-hint recipe-use">{t(`recipe.${recipe}.use` as Key)}</p>}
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
    .map((e) => (scrub?.[e.id] ? updated(e, scrub[e.id]) : e));
  return els.length ? (
    <ElementPanel els={els} theme={deck.theme} />
  ) : (
    <Fragment key={slide.id}>
      <SectionHead title={t("slide")} />
      <p className="inspector-hint">{t("slideHint")}</p>
      <PaintField
        label={t("background")}
        name={t("background")}
        theme={deck.theme}
        values={[slide.background]}
        apply={(v) => !!v && commit([{ op: "updateSlide", slide: slide.id, props: { background: v } }]).ok}
      />
      <SectionHead title={t("deckTheme")} />
      <ThemePicker theme={deck.theme} />
      <RecipePicker recipe={deck.recipe} />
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
