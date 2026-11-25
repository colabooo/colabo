import { useEffect, useRef, useState } from "react";
import { t, type Key } from "../i18n";
import { agentVars } from "../ai/AiCursor";
import { Icon } from "./Icon";
import { setAi, undo, useStore } from "./store";

const SHOW_MS = 6000;

// Above the toolbar while the AI applies a batch, then for 6s with how it ended (longer while the pointer or
// keyboard focus is on it), and for as long as the AI is paused.
export function WorkPill() {
  const ai = useStore((s) => s.ai);
  const history = useStore((s) => s.history);
  const presenting = useStore((s) => s.presenting);
  const { job, lastJob } = ai;
  const name = ai.agent.name ?? "AI";
  const [shownAt, setShownAt] = useState<number | null>(null);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { if (lastJob?.at !== undefined) setShownAt(lastJob.at); }, [lastJob?.at]);
  // Never vanishes under the pointer; the countdown restarts when the pointer or focus leaves.
  useEffect(() => {
    if (shownAt === null || hovered) return;
    let timer = setTimeout(function expire() {
      // Focus is read from the page: a button disabled under focus (Undo, once used) may never send blur.
      const active = document.activeElement as HTMLButtonElement | null;
      if (active && ref.current?.contains(active) && !active.disabled) timer = setTimeout(expire, 1000);
      else setShownAt(null);
    }, SHOW_MS);
    return () => clearTimeout(timer);
  }, [shownAt, hovered, focused]);

  const ended = !job && lastJob && shownAt === lastJob.at ? lastJob : null;
  const paused = !job && ai.paused;
  const visible = !presenting && !!(job || ended || paused);
  // Hidden under the pointer (presenting) sends no mouseleave; start the next showing unheld.
  useEffect(() => { if (!visible) { setHovered(false); setFocused(false); } }, [visible]);
  if (!visible) return null;
  return (
    <div ref={ref} className="work-pill" aria-live="polite" style={agentVars(ai.agent.color)}
      onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocused(false); }}>
      <span className="work-pill-avatar" aria-hidden="true">{[...name][0]}</span>
      {job ? <>
        <strong>{job.label || t("pillWorking")}</strong>
        <span className="work-pill-dim">{t("pillSlide", { n: job.slide + 1 })}</span>
        <span className="work-pill-bar" aria-hidden="true"><span style={{ width: `${Math.round(job.total ? (job.done / job.total) * 100 : 0)}%` }} /></span>
        <span className="work-pill-dim">{job.done}/{job.total}</span>
        <button aria-label={t("pauseAgent")} title={t("pauseAgent")} onClick={() => setAi({ paused: true })}><Icon name="pause" /></button>
        {!ai.follow && <button aria-label={t("followAgent", { name })} title={t("followAgent", { name })} onClick={() => setAi({ follow: true })}><Icon name="follow" /></button>}
      </> : paused ? <>
        <span>{t("pillPaused")}</span>
        <button className="work-pill-text" aria-label={t("resumeAi")} onClick={() => setAi({ paused: false })}>{t("resumeAi")}</button>
      </> : ended!.outcome === "done" ? <>
        <span>{ended!.changes === 1 ? t("pillDoneOne") : t("pillDone", { n: ended!.changes })}</span>
        {/* The user's: an agent's pointer could take back another's apply here. Its `undo` takes back its own. */}
        <button data-native-action className="work-pill-text" aria-label={t("undo")} disabled={ended!.history === null || history !== ended!.history} onClick={undo}>{t("undo")}</button>
      </> : <span>{t("pillStopped", { reason: t(`stopReason.${ended!.outcome}` as Key) })}</span>}
    </div>
  );
}
