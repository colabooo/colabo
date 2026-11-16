import { useEffect, useState } from "react";
import { t, type Key } from "../i18n";
import { Icon } from "./Icon";
import { setAi, undo, useStore } from "./store";

// Above the toolbar while the AI applies a batch, then for 2s with how it ended.
export function WorkPill() {
  const ai = useStore((s) => s.ai);
  const history = useStore((s) => s.history);
  const presenting = useStore((s) => s.presenting);
  const { job, lastJob } = ai;
  const name = ai.agent.name ?? "AI";
  const [shownAt, setShownAt] = useState<number | null>(null);
  useEffect(() => {
    if (lastJob?.at === undefined) return;
    setShownAt(lastJob.at);
    const timer = setTimeout(() => setShownAt(null), 2000);
    return () => clearTimeout(timer);
  }, [lastJob?.at]);

  const ended = !job && lastJob && shownAt === lastJob.at ? lastJob : null;
  if (presenting || (!job && !ended)) return null;
  return (
    <div className="work-pill" aria-live="polite">
      <span className="work-pill-avatar" aria-hidden="true">{[...name][0]}</span>
      {job ? <>
        <strong>{job.label || t("pillWorking")}</strong>
        <span className="work-pill-dim">{t("pillSlide", { n: job.slide + 1 })}</span>
        <span className="work-pill-bar" aria-hidden="true"><span style={{ width: `${Math.round(job.total ? (job.done / job.total) * 100 : 0)}%` }} /></span>
        <span className="work-pill-dim">{job.done}/{job.total}</span>
        <button aria-label={t("pauseAgent")} title={t("pauseAgent")} onClick={() => setAi({ paused: true })}><Icon name="pause" /></button>
        {!ai.follow && <button aria-label={t("followAgent", { name })} title={t("followAgent", { name })} onClick={() => setAi({ follow: true })}><Icon name="follow" /></button>}
      </> : ended!.outcome === "done" ? <>
        <span>{ended!.changes === 1 ? t("pillDoneOne") : t("pillDone", { n: ended!.changes })}</span>
        <button className="work-pill-text" aria-label={t("undo")} disabled={ended!.history === null || history !== ended!.history} onClick={undo}>{t("undo")}</button>
      </> : <span>{t("pillStopped", { reason: t(`stopReason.${ended!.outcome}` as Key) })}</span>}
    </div>
  );
}
