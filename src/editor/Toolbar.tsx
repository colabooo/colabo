import { SLIDE_H, SLIDE_W } from "../core/model";
import { commit, getState, select, setMode, useStore } from "./store";

export type Tool = "T" | "R" | "O";

export function addElement(tool: Tool) {
  const [w, h] = tool === "T" ? [400, 80] : [200, 200];
  const element =
    tool === "T"
      ? { type: "text", paragraphs: [{ runs: [{ text: "Text", size: 32 }] }] }
      : { type: "shape", geometry: tool === "R" ? "rect" : "ellipse" };
  const r = commit([
    { op: "add", slide: getState().slide, element: { ...element, x: (SLIDE_W - w) / 2, y: (SLIDE_H - h) / 2, w, h } },
  ]);
  if (r.ok) select(r.created);
  else console.error(r.message);
}

export function Toolbar() {
  const grid = useStore((s) => s.mode === "grid");
  return (
    <div className="toolbar">
      <button className="active" title="Select (V)">V</button>
      <button title="Text (T)" disabled={grid} onClick={() => addElement("T")}>T</button>
      <button title="Rectangle (R)" disabled={grid} onClick={() => addElement("R")}>R</button>
      <button title="Ellipse (O)" disabled={grid} onClick={() => addElement("O")}>O</button>
      <span className="toolbar-sep" />
      <button className={grid ? "" : "active"} title="Single view" onClick={() => setMode("single")}>▭</button>
      <button className={grid ? "active" : ""} title="Grid view" onClick={() => setMode("grid")}>▦</button>
    </div>
  );
}
