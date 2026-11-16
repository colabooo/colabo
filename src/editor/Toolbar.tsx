import { Icon, type IconName } from "./Icon";
import { newTable } from "../core/table";
import { insertChart } from "./design/Chart";
import { commit, getState, select, setTableCell } from "./store";
import { chooseImages, imageError } from "./images";
import { setMode, setTool, useStore, type Tool } from "./store";

const TOOLS: [Tool, string, IconName][] = [
  ["V", "Select", "select"],
  ["T", "Text", "text"],
  ["R", "Rectangle", "rectangle"],
  ["O", "Ellipse", "ellipse"],
  ["L", "Line", "line"],
];

export function Toolbar() {
  const imagesBusy = useStore((s) => s.imagesBusy);
  const grid = useStore((s) => s.mode === "grid");
  const tool = useStore((s) => s.tool);
  return (
    <div className="toolbar" role="group" aria-label="Drawing tools and views">
      {TOOLS.map(([t, title, icon]) => (
        <button key={t} className={tool === t && !grid ? "active" : ""} title={`${title} (${t})`} aria-label={title} aria-pressed={tool === t && !grid} disabled={grid && t !== "V"} onClick={() => setTool(t)}>
          <Icon name={icon} />
        </button>
      ))}
      <button data-native-action title="Insert image" aria-label="Insert image" disabled={grid || imagesBusy} onClick={() => void chooseImages().catch(imageError)}><Icon name="image" /></button>
      <button title="Insert table" aria-label="Insert table" disabled={grid} onClick={() => {
        const {id:_id,name:_name,...t}=newTable(3,3,720,240);
        const r=commit([{op:"add",slide:getState().slide,element:{...t,x:280,y:240}}]);
        if(r.ok) {select(r.created);setTableCell(null);setTool("V");}
      }}><Icon name="table" /></button>
      <button title="Insert chart" aria-label="Insert chart" disabled={grid} onClick={insertChart}><Icon name="chart" /></button>
      <span className="toolbar-sep" />
      <button className={grid ? "" : "active"} title="Single view" aria-label="Single view" aria-pressed={!grid} onClick={() => setMode("single")}><Icon name="single" /></button>
      <button className={grid ? "active" : ""} title="Grid view" aria-label="Grid view" aria-pressed={grid} onClick={() => setMode("grid")}><Icon name="grid" /></button>
    </div>
  );
}
