import type { Guide } from "./snap";
import { toScreen, type View } from "./viewport";

// Snap guides, gap markers and distance lines in screen px, so they stay 1px at any zoom.
export function Guides({ guides, view }: { guides: Guide[]; view: View }) {
  return (
    <>
      {guides.map((g, i) => {
        const x = g.axis === "x";
        const [a, b] = g.gap === undefined ? [g.at, g.from] : [g.from, g.at];
        const [c, d] = g.gap === undefined ? [g.at, g.to] : [g.to, g.at];
        const p = x ? toScreen(view, a, b) : toScreen(view, b, a);
        const q = x ? toScreen(view, c, d) : toScreen(view, d, c);
        const style = { left: p.x, top: p.y, width: q.x - p.x, height: q.y - p.y };
        if (g.gap === undefined) return <div key={i} className="guide" style={style} />;
        return (
          <div key={i} className={`gap ${x ? "gx" : "gy"}`} style={style}>
            <span className="gap-label">{Math.round(g.gap)}</span>
          </div>
        );
      })}
    </>
  );
}
