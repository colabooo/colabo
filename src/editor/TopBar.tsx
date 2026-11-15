import { useState } from "react";
import { startPresenting } from "../present/Presenter";
import { ExportMenu, type Status } from "./ExportMenu";
import { setAi, useStore, type Speed } from "./store";

type Props = { error: string | null; recoveryError: string | null; onDiscardRecovery: () => void; onSave: () => void; run: (f: () => Promise<void>) => void };

export function TopBar({ error, recoveryError, onDiscardRecovery, onSave, run }: Props) {
  const [status, setStatus] = useState<Status>(null);
  const filePath = useStore((s) => s.filePath);
  const dirty = useStore((s) => s.dirty);
  const paused = useStore((s) => s.ai.paused);
  const follow = useStore((s) => s.ai.follow);
  const speed = useStore((s) => s.ai.speed);
  const name = filePath?.split(/[\\/]/).pop() ?? "Untitled";
  return (
    <div className="topbar">
      <span className="title">
        {name}
        {dirty && " •"}
      </span>
      {error && <span className="error">{error}</span>}
      {recoveryError && <span className="error" role="alert" title={recoveryError}>{recoveryError} <button data-native-action onClick={onDiscardRecovery}>Discard stored recovery</button></span>}
      {status && (
        <span className="status" title={status.warning ?? undefined}>
          {status.text}
          {status.warning && <small>{status.warning}</small>}
        </span>
      )}
      <div className="spacer" />
      <button
        className={`avatar${follow ? " following" : ""}`}
        title={follow ? "Following Agent (click to stop)" : "Follow Agent"}
        onClick={() => setAi({ follow: !follow })}
      >
        A
      </button>
      <span>{follow ? "Following Agent" : "Agent"}</span>
      <select value={speed} onChange={(e) => setAi({ speed: e.target.value as Speed })}>
        <option value="watch">Watch</option>
        <option value="fast">Fast</option>
        <option value="instant">Instant</option>
      </select>
      <button onClick={() => setAi({ paused: !paused })}>{paused ? "▶ Resume AI" : "⏸ Pause AI"}</button>
      <button onClick={startPresenting}>▶ Present</button>
      <ExportMenu run={run} setStatus={setStatus} />
      <button data-native-action onClick={onSave}>Save</button>
    </div>
  );
}
