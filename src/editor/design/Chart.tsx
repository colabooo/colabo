import { t } from "../../i18n";
import { IconButton, SectionHead } from "../SectionHead";
import { addCategory, addSeries, chartColors, fmtValue, legendShown, newChart, removeCategory, removeSeries, renameCategory, renameSeries, setSeriesColor, setValue, withKind } from "../../core/chart";
import type { ChartEl, ChartKind, Element, Theme } from "../../core/model";
import { ColorField } from "../ColorField";
import { Field, named, Select } from "../Field";
import { evalExpr } from "../mixed";
import { updateEach } from "../policy";
import { commit, getState, select, setTool } from "../store";

export function insertChart() {
  const r = commit([{ op: "add", slide: getState().slide, element: { ...newChart(), x: 320, y: 180 } }]);
  if (r.ok) { select(r.created); setTool("V"); }
}

function Check({ label, on, toggle }: { label: string; on: boolean; toggle: () => void }) {
  return <label className="check"><input type="checkbox" checked={on} onChange={toggle} />{label}</label>;
}

export function Chart({ els, theme }: { els: Element[]; theme: Theme }) {
  if (els.length !== 1 || els[0].type !== "chart") return null;
  const c = els[0] as ChartEl;
  const set = (p: Record<string, unknown> | null) => !!p && updateEach(els, () => p);
  const colors = chartColors(c, theme);
  // Keys include the grid's shape so an agent's structural change remounts the fields and drops pending text
  // instead of applying it to whatever category or series now sits at that index.
  // ponytail: only a count change is detected; a same-count remove+add in one apply reuses the fields. Stable ids would fix that.
  const shape = `${c.categories.length}x${c.series.length}`;
  return (
    <>
      <SectionHead title={t("chart")} />
      <Select label={t("chartTypeLabel")} name={t("chartType")} value={c.kind} options={named<ChartKind>(["bar", "line", "pie"], (k) => t(`chart.${k}`))} onChange={(k) => set(withKind(c, k))} />
      <div className="chart-flags">
        {c.kind === "bar" && <Check label={t("horizontal")} on={!!c.horizontal} toggle={() => set({ horizontal: c.horizontal ? null : true })} />}
        {c.kind === "pie" && <Check label={t("donut")} on={!!c.donut} toggle={() => set({ donut: c.donut ? null : true })} />}
        <Check label={t("legend")} on={legendShown(c)} toggle={() => set({ legend: !legendShown(c) })} />
      </div>
      {c.kind !== "pie" ? (
        <div className="grid2">
          <Select label={t("values")} value={c.labels === true ? "all" : c.labels || "off"} options={named(["off", "all", "ends", "focus"] as const, (k) => t(`values.${k}`))}
            onChange={(k) => set({ labels: k === "off" ? null : k === "all" ? true : k })} />
          <Select label={t("axis")} value={c.axis ?? "full"} options={named(["full", "minimal", "none"] as const, (k) => t(`axis.${k}`))}
            onChange={(k) => set({ axis: k === "full" ? null : k })} />
        </div>
      ) : <div className="chart-flags"><Check label={t("values")} on={!!c.labels} toggle={() => set({ labels: c.labels ? null : true })} /></div>}
      {c.kind !== "pie" && <Highlight c={c} set={set} />}
      <table className="chart-data">
        <thead>
          <tr>
            <th />
            {c.series.map((s, j) => (
              <th key={`${shape}:${j}`}>
                <Field label="" aria={t("seriesName", { n: j + 1 })} value={s.name} apply={(v) => set(renameSeries(c, j, v))} />
                {c.kind !== "pie" && <ColorField name={t("seriesColour", { n: j + 1 })} values={[s.color ?? colors[j]]} theme={theme} apply={(v) => set(setSeriesColor(c, j, v || undefined))} />}
                {c.series.length > 1 && <IconButton icon="minus" label={t("removeSeries", { n: j + 1 })} onClick={() => set(removeSeries(c, j))} />}
              </th>
            ))}
            {c.categories.length > 1 && <th className="chart-remove" />}
          </tr>
        </thead>
        <tbody>
          {c.categories.map((cat, i) => (
            <tr key={`${shape}:${i}`}>
              <th><Field label="" aria={t("category", { n: i + 1 })} value={cat} apply={(v) => set(renameCategory(c, i, v))} /></th>
              {c.series.map((s, j) => (
                <td key={j}>
                  <Field label="" aria={t("seriesCategory", { s: j + 1, c: i + 1 })} value={fmtValue(s.values[i])} step
                    apply={(v) => { const n = evalExpr(v, s.values[i]); return n !== null && Number.isFinite(n) && set(setValue(c, j, i, n)); }} />
                </td>
              ))}
              {c.categories.length > 1 && <td className="chart-remove"><IconButton icon="minus" label={t("removeCategory", { n: i + 1 })} onClick={() => set(removeCategory(c, i))} /></td>}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="grid2">
        <button onClick={() => set(addCategory(c))}>{t("addRow")}</button>
        {c.kind !== "pie" && <button onClick={() => set(addSeries(c))}>{t("addSeries")}</button>}
      </div>
    </>
  );
}

/** One highlighted category or series (several, set by the agent, show as mixed); option values are "c<i>" / "s<j>". */
function Highlight({ c, set }: { c: ChartEl; set: (p: Record<string, unknown> | null) => boolean }) {
  const cats = c.categories.map((cat, i) => [`c${i}`, cat] as const), series = c.series.length > 1 ? c.series.map((s, j) => [`s${j}`, s.name] as const) : [];
  const lit = [...cats, ...series].filter(([, name]) => c.highlight?.includes(name)).map(([k]) => k);
  const options = { none: t("highlightNone"), ...Object.fromEntries(cats), ...Object.fromEntries(series) };
  return <Select label={t("highlight")} name={t("chartHighlight")} value={!c.highlight?.length ? "none" : lit.length === 1 && c.highlight.length === 1 ? lit[0] : ""} options={options} placeholder={t("mixed")}
    onChange={(v) => set({ highlight: v === "none" ? null : [v[0] === "s" ? c.series[Number(v.slice(1))].name : c.categories[Number(v.slice(1))]] })} />;
}
