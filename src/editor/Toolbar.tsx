import { newTable } from "../core/table";
import { commit, getState, select, setTableCell } from "./store";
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
      <button data-native-action title="Insert image" aria-label="Insert image" disabled={grid || imagesBusy} onClick={() => void chooseImages().catch(imageError)}>▧</button>
      <button title="Insert table" aria-label="Insert table" disabled={grid} onClick={() => {
        const {id:_id,name:_name,...t}=newTable(3,3,720,240);
        const r=commit([{op:"add",slide:getState().slide,element:{...t,x:280,y:240}}]);
        if(r.ok) {select(r.created);setTableCell(null);setTool("V");}
      }}>▤</button>
      <span className="toolbar-sep" />
      <button className={grid ? "" : "active"} title="Single view" onClick={() => setMode("single")}>▭</button>
      <button className={grid ? "active" : ""} title="Grid view" onClick={() => setMode("grid")}>▦</button>
    </div>
  );
}
