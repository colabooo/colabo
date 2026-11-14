import { startPresenting } from "../present/Presenter";
import { setAi, useStore, type Speed } from "./store";

export function TopBar({ error, onSave }: { error: string | null; onSave: () => void }) {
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
      <div className="spacer" />
      <button
        className={`avatar${follow ? " following" : ""}`}
        title={follow ? "Following Claude (click to stop)" : "Follow Claude"}
        onClick={() => setAi({ follow: !follow })}
      >
        C
      </button>
      <span>{follow ? "Following Claude" : "Claude"}</span>
      <select value={speed} onChange={(e) => setAi({ speed: e.target.value as Speed })}>
        <option value="watch">Watch</option>
        <option value="fast">Fast</option>
        <option value="instant">Instant</option>
      </select>
      <button onClick={() => setAi({ paused: !paused })}>{paused ? "▶ Resume AI" : "⏸ Pause AI"}</button>
      <button onClick={startPresenting}>▶ Present</button>
      <button onClick={onSave}>Save</button>
    </div>
  );
}
