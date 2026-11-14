import { SLIDE_H, SLIDE_W } from "../core/model";
import { commit, getState, select } from "./store";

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
  return (
    <div className="toolbar">
      <button className="active" title="Select (V)">V</button>
      <button title="Text (T)" onClick={() => addElement("T")}>T</button>
      <button title="Rectangle (R)" onClick={() => addElement("R")}>R</button>
      <button title="Ellipse (O)" onClick={() => addElement("O")}>O</button>
    </div>
  );
}
