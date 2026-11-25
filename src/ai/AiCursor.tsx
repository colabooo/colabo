import { createPortal } from "react-dom";
import { useEffect, useState, type CSSProperties } from "react";
import { setMark, useStore, type AgentMark } from "../editor/store";
import { gridRect, toScreen, type View } from "../editor/viewport";
import { STEP_MS } from "./player";

const IDLE_MS = 3000;

/** An agent's colour: slot 0 keeps the AI orange, 1-3 their own, -1 the shared grey (app.css --agent-N). */
export const markColor = (color: number) => (color === 0 ? "var(--ai)" : `var(--agent-${color < 0 ? "grey" : color})`);
const markFill = (color: number) => (color === 0 ? "var(--ai-fill)" : `var(--agent-${color < 0 ? "grey" : color}-fill)`);

/** The app's AI colours (frame, pill, avatar, thumbnail dot) as those of the agent on show. */
export const agentVars = (color = 0) => (color === 0 ? undefined : ({ "--ai": markColor(color), "--ai-fill": markFill(color) } as CSSProperties));

// One cursor per agent, each fading on its own; one taken over from an agent that left goes on from where it was.
export function AiCursor({ view, grid }: { view: View; grid: boolean }) {
  const marks = useStore((s) => s.ai.marks);
  return <>{Object.entries(marks).map(([key, mark]) => <AgentCursor key={mark.color} id={key} mark={mark} view={view} grid={grid} />)}</>;
}

// Drawn in the canvas overlay in screen px (same size at any zoom); purely visual, never touches the OS pointer.
// Single view shows it only on the current slide; grid view on whichever slide it is on.
function AgentCursor({ id, mark: { cursor, selection, name, color }, view, grid }: { id: string; mark: AgentMark; view: View; grid: boolean }) {
  const speed = useStore((s) => s.ai.speed);
  const slide = useStore((s) => s.deck.slides[s.slide]?.id);
  const index = useStore((s) => (cursor ? s.deck.slides.findIndex((x) => x.id === cursor.slide) : -1));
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
    const timer = setTimeout(() => setMark(id, { selection: [] }), IDLE_MS);
    return () => clearTimeout(timer);
  }, [selection, id]);

  if (!cursor || (cursor.space !== "viewport" && (grid ? index < 0 : cursor.slide !== slide))) return null;
  const viewport = cursor.space === "viewport";
  const zoom = viewport ? 1 : view.zoom;
  // The layer maps slide px to the screen and changes instantly with pan/zoom; only the glide in slide px
  // is eased, and the content is scaled back so the cursor keeps its size at any zoom.
  const o = viewport ? { x: 0, y: 0 } : toScreen(view, grid ? gridRect(index).x : 0, grid ? gridRect(index).y : 0);
  const ms = viewport ? 0 : STEP_MS[speed];
  const visual = (
    <div className="ai-cursor-layer" style={{ ...(viewport && { position: "fixed", inset: 0, zIndex: 1000, pointerEvents: "none" }), transform: `translate(${o.x}px, ${o.y}px) scale(${zoom})` }}>
      <div
        className="ai-cursor"
        data-agent={name}
        style={{
          transform: `translate(${cursor.x}px, ${cursor.y}px)`,
          transition: `${ms ? `transform ${ms}ms ease-out, ` : ""}opacity 300ms`,
          opacity: idle ? 0 : 1,
        }}
      >
        <div style={{ transform: `scale(${1 / zoom})`, transformOrigin: "0 0" }}>
          <svg width="18" height="18" viewBox="0 0 18 18">
            <path d="M1 1 L1 15 L5 11 L8 17 L10.5 16 L7.5 10 L13 10 Z" fill={markColor(color)} stroke="var(--on-select)" strokeWidth="1.2" />
          </svg>
          <span className="ai-name" style={{ background: markFill(color) }}>{name}</span>
        </div>
      </div>
    </div>
  );
  return viewport ? createPortal(visual, document.querySelector(".app") ?? document.body) : visual;
}
