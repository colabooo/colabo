import { t } from "../i18n";
import { createPortal } from "react-dom";
import { useEffect, useState } from "react";
import { setAi, useStore } from "../editor/store";
import { gridRect, toScreen, type View } from "../editor/viewport";
import { STEP_MS } from "./player";

const IDLE_MS = 3000;

// Drawn in the canvas overlay in screen px (same size at any zoom); purely visual, never touches the OS pointer.
// Single view shows it only on the current slide; grid view on whichever slide it is on.
export function AiCursor({ view, grid }: { view: View; grid: boolean }) {
  const cursor = useStore((s) => s.ai.cursor);
  const speed = useStore((s) => s.ai.speed);
  const slide = useStore((s) => s.deck.slides[s.slide]?.id);
  const index = useStore((s) => (cursor ? s.deck.slides.findIndex((x) => x.id === cursor.slide) : -1));
  const selection = useStore((s) => s.ai.selection);
  const [idle, setIdle] = useState(false);

  useEffect(() => {
    if (!cursor) return;
    setIdle(false);
    const timer = setTimeout(() => setIdle(true), Math.max(0, IDLE_MS - (Date.now() - cursor.at)));
    return () => clearTimeout(timer);
  }, [cursor]);

  // The orange outline goes with the cursor: clear it once the AI has been idle (instant speed has no cursor).
  useEffect(() => {
    if (!selection.length) return;
    const timer = setTimeout(() => setAi({ selection: [] }), IDLE_MS);
    return () => clearTimeout(timer);
  }, [selection]);

  if (!cursor || (cursor.space !== "viewport" && (grid ? index < 0 : cursor.slide !== slide))) return null;
  const viewport = cursor.space === "viewport";
  const zoom = viewport ? 1 : view.zoom;
  // The layer maps slide px to the screen and changes instantly with pan/zoom; only the glide in slide px
  // is eased, and the content is scaled back so the cursor keeps its size at any zoom.
  const o = viewport ? { x: 0, y: 0 } : toScreen(view, grid ? gridRect(index).x : 0, grid ? gridRect(index).y : 0);
  const label = cursor.label.length > 60 ? cursor.label.slice(0, 59) + "…" : cursor.label;
  const ms = viewport ? 0 : STEP_MS[speed];
  const visual = (
    <div className="ai-cursor-layer" style={{ ...(viewport && { position: "fixed", inset: 0, zIndex: 1000, pointerEvents: "none" }), transform: `translate(${o.x}px, ${o.y}px) scale(${zoom})` }}>
      <div
        className="ai-cursor"
        style={{
          transform: `translate(${cursor.x}px, ${cursor.y}px)`,
          transition: `${ms ? `transform ${ms}ms ease-out, ` : ""}opacity 300ms`,
          opacity: idle ? 0 : 1,
        }}
      >
        <div style={{ transform: `scale(${1 / zoom})`, transformOrigin: "0 0" }}>
          <svg width="18" height="18" viewBox="0 0 18 18">
            <path d="M1 1 L1 15 L5 11 L8 17 L10.5 16 L7.5 10 L13 10 Z" fill="var(--ai)" stroke="var(--on-select)" strokeWidth="1.2" />
          </svg>
          <div className="ai-tags">
            <span className="ai-name">{t("agent")}</span>
            {label && <span className="ai-bubble">{label}</span>}
          </div>
        </div>
      </div>
    </div>
  );
  return viewport ? createPortal(visual, document.querySelector(".app") ?? document.body) : visual;
}
