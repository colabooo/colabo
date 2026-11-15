import { chooseImages, imageError } from "./images";
import { setMode, setTool, useStore, type Tool } from "./store";

const TOOLS: [Tool, string][] = [
  ["V", "Select (V)"],
  ["T", "Text (T)"],
  ["R", "Rectangle (R)"],
  ["O", "Ellipse (O)"],
  ["L", "Line (L)"],
];

export function Toolbar() {
  const imagesBusy = useStore((s) => s.imagesBusy);
  const grid = useStore((s) => s.mode === "grid");
  const tool = useStore((s) => s.tool);
  return (
    <div className="toolbar">
      {TOOLS.map(([t, title]) => (
        <button key={t} className={tool === t && !grid ? "active" : ""} title={title} disabled={grid && t !== "V"} onClick={() => setTool(t)}>
          {t}
        </button>
      ))}
      <button title="Insert image" aria-label="Insert image" disabled={grid || imagesBusy} onClick={() => void chooseImages().catch(imageError)}>▧</button>
      <span className="toolbar-sep" />
      <button className={grid ? "" : "active"} title="Single view" onClick={() => setMode("single")}>▭</button>
      <button className={grid ? "active" : ""} title="Grid view" onClick={() => setMode("grid")}>▦</button>
    </div>
  );
}
