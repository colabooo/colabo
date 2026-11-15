import { Icon } from "./Icon";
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
  const name = filePath?.split(/[\\/]/).pop() ?? "Untitled";
  return (
    <div className="topbar">
      <div className="document-info">
        <span className="title" title={filePath ?? name}>{name}</span>
        <span className={`save-state${dirty ? " dirty" : ""}`} role="status">{dirty ? "Unsaved changes" : filePath ? "Saved" : "Not saved yet"}</span>
      </div>
      <button className="open-file" data-native-action title="Open deck (Ctrl/Cmd+O)" onClick={onOpen}><Icon name="folder" />Open</button>
      <div className="notifications" aria-live="polite">
      {error && <span className="error" role="alert" title={error}>{error}</span>}
      {recoveryError && <span className="error" role="alert" title={recoveryError}>{recoveryError} <button data-native-action onClick={onDiscardRecovery}>Discard stored recovery</button></span>}
      {status && (
        <span className="status" role="status" title={status.warning ?? undefined}>
          {status.text}
          {status.warning && <small>{status.warning}</small>}
        </span>
      )}
      </div>
      <div className="spacer" />
      <div className="agent-controls" role="group" aria-label="Agent controls">
        <button
          aria-label="Follow agent" aria-pressed={follow}
          className={`avatar${follow ? " following" : ""}`}
          title={follow ? "Following Agent (click to stop)" : "Follow Agent"}
          onClick={() => setAi({ follow: !follow })}
        >
          A
        </button>
        <span className="agent-label">{follow ? "Following agent" : "Agent"}</span>
        <select aria-label="Agent playback speed" value={speed} onChange={(e) => setAi({ speed: e.target.value as Speed })}>
          <option value="watch">Watch</option>
          <option value="fast">Fast</option>
          <option value="instant">Instant</option>
        </select>
        <button className="agent-pause" onClick={() => setAi({ paused: !paused })}><Icon name={paused ? "play" : "pause"} />{paused ? "Resume AI" : "Pause AI"}</button>
      </div>
      <button onClick={startPresenting}><Icon name="play" />Present</button>
      <ExportMenu run={run} setStatus={setStatus} />
      <button className="primary" data-native-action title="Save deck (Ctrl/Cmd+S)" onClick={onSave}>Save</button>
    </div>
  );
}
