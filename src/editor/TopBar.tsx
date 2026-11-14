import { setAi, useStore } from "./store";

export function TopBar({ error, onSave }: { error: string | null; onSave: () => void }) {
  const filePath = useStore((s) => s.filePath);
  const dirty = useStore((s) => s.dirty);
  const paused = useStore((s) => s.ai.paused);
  const name = filePath?.split(/[\\/]/).pop() ?? "Untitled";
  return (
    <div className="topbar">
      <span className="title">
        {name}
        {dirty && " •"}
      </span>
      {error && <span className="error">{error}</span>}
      <div className="spacer" />
      <span className="avatar">C</span>
      <span>Claude</span>
      <button onClick={() => setAi({ paused: !paused })}>{paused ? "▶ Resume AI" : "⏸ Pause AI"}</button>
      <button onClick={onSave}>Save</button>
    </div>
  );
}
