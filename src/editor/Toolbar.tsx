import { Icon, type IconName } from "./Icon";
import { t, type Key } from "../i18n";
import { newTable } from "../core/table";
import { insertChart } from "./design/Chart";
import { ComponentsMenu } from "./ComponentsMenu";
import { commit, focusCanvas, getState, select, setTableCell } from "./store";
import { virtualActionRunning } from "../ai/pointer";
import { chooseImages, imageError } from "./images";
import { setMode, setTool, useStore, type Tool } from "./store";

const TOOLS: [Tool, Key, IconName][] = [
  ["V", "toolSelect", "select"],
  ["T", "toolText", "text"],
  ["R", "toolRectangle", "rectangle"],
  ["O", "toolEllipse", "ellipse"],
  ["L", "toolLine", "line"],
];

export function Toolbar() {
  const imagesBusy = useStore((s) => s.imagesBusy);
  const grid = useStore((s) => s.mode === "grid");
  const tool = useStore((s) => s.tool);
  return (
    <div className="toolbar" role="group" aria-label={t("drawingTools")}>
      {TOOLS.map(([key, label, icon]) => (
        <button key={key} className={tool === key && !grid ? "active" : ""} title={`${t(label)} (${key})`} aria-label={t(label)} aria-pressed={tool === key && !grid} disabled={grid && key !== "V"} onClick={() => setTool(key)}>
          <Icon name={icon} />
        </button>
      ))}
      <button data-native-action title={t("insertImage")} aria-label={t("insertImage")} disabled={grid || imagesBusy} onClick={() => void chooseImages().catch(imageError)}><Icon name="image" /></button>
      <button title={t("insertTable")} aria-label={t("insertTable")} disabled={grid} onClick={() => {
        const {id:_id,name:_name,...table}=newTable(3,3,720,240);
        const r=commit([{op:"add",slide:getState().slide,element:{...table,x:280,y:240}}]);
        if(r.ok) {select(r.created);setTableCell(null);setTool("V");if(!virtualActionRunning()) focusCanvas();}
      }}><Icon name="table" /></button>
      <button title={t("insertChart")} aria-label={t("insertChart")} disabled={grid} onClick={() => { insertChart(); if (!virtualActionRunning()) focusCanvas(); }}><Icon name="chart" /></button>
      <ComponentsMenu disabled={grid} />
      <span className="toolbar-sep" />
      <button className={grid ? "" : "active"} title={t("singleView")} aria-label={t("singleView")} aria-pressed={!grid} onClick={() => setMode("single")}><Icon name="single" /></button>
      <button className={grid ? "active" : ""} title={t("gridView")} aria-label={t("gridView")} aria-pressed={grid} onClick={() => setMode("grid")}><Icon name="grid" /></button>
    </div>
  );
}
