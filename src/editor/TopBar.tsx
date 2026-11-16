import { Icon } from "./Icon";
import { t } from "../i18n";
import { useState } from "react";
import { startPresenting } from "../present/Presenter";
import { ExportMenu, type Status } from "./ExportMenu";
import { setAi, useStore, type Speed } from "./store";

type Props = { error: string | null; recoveryError: string | null; onDiscardRecovery: () => void; onSave: () => void; onOpen: () => void; run: (f: () => Promise<void>) => void };

export function TopBar({ error, recoveryError, onDiscardRecovery, onSave, onOpen, run }: Props) {
  const [status, setStatus] = useState<Status>(null);
  const filePath = useStore((s) => s.filePath);
  const dirty = useStore((s) => s.dirty);
  const paused = useStore((s) => s.ai.paused);
  const follow = useStore((s) => s.ai.follow);
  const speed = useStore((s) => s.ai.speed);
  const name = filePath?.split(/[\\/]/).pop() ?? t("untitled");
  return (
    <div className="topbar">
      <div className="document-info">
        <span className="title" title={filePath ?? name}>{name}</span>
        <span className={`save-state${dirty ? " dirty" : ""}`} role="status">{dirty ? t("unsavedChanges") : filePath ? t("saved") : t("notSavedYet")}</span>
      </div>
      <button className="open-file" data-native-action title={t("openDeckTitle")} onClick={onOpen}><Icon name="folder" />{t("open")}</button>
      <div className="notifications" aria-live="polite">
      {error && <span className="error" role="alert" title={error}>{error}</span>}
      {recoveryError && <span className="error" role="alert" title={recoveryError}>{recoveryError} <button data-native-action onClick={onDiscardRecovery}>{t("discardStoredRecovery")}</button></span>}
      {status && (
        <span className="status" role="status" title={status.warning ?? undefined}>
          {status.text}
          {status.warning && <small>{status.warning}</small>}
        </span>
      )}
      </div>
      <div className="spacer" />
      <div className="agent-controls" role="group" aria-label={t("agentControls")}>
        <button
          aria-label={t("followAgent")} aria-pressed={follow}
          className={`avatar${follow ? " following" : ""}`}
          title={follow ? t("followingAgentTitle") : t("followAgentTitle")}
          onClick={() => setAi({ follow: !follow })}
        >
          A
        </button>
        <span className="agent-label">{follow ? t("followingAgent") : t("agent")}</span>
        <select aria-label={t("agentSpeed")} value={speed} onChange={(e) => setAi({ speed: e.target.value as Speed })}>
          <option value="watch">{t("speedWatch")}</option>
          <option value="fast">{t("speedFast")}</option>
          <option value="instant">{t("speedInstant")}</option>
        </select>
        <button className="agent-pause" onClick={() => setAi({ paused: !paused })}><Icon name={paused ? "play" : "pause"} />{paused ? t("resumeAi") : t("pauseAi")}</button>
      </div>
      <button onClick={startPresenting}><Icon name="play" />{t("present")}</button>
      <ExportMenu run={run} setStatus={setStatus} />
      <button className="primary" data-native-action title={t("saveDeckTitle")} onClick={onSave}>{t("save")}</button>
    </div>
  );
}
