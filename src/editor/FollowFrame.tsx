import { useEffect, useState } from "react";
import { t } from "../i18n";
import { agentVars } from "../ai/AiCursor";
import { useStore, type AiState } from "./store";

const RECENT_MS = 5000;

/** The frame shows while following a batch, or a cursor that moved in the last 5s. App's Esc uses it too. */
export const followVisible = (ai: AiState, now = Date.now()) =>
  ai.follow && (ai.job !== null || (ai.cursor !== null && now - ai.cursor.at < RECENT_MS));

// A 2px AI border around the canvas with a tag at the top; pan/zoom turns follow off, so it goes with it.
export function FollowFrame() {
  const ai = useStore((s) => s.ai);
  const [, tick] = useState(0);
  const at = ai.cursor?.at;
  useEffect(() => {
    if (at === undefined) return;
    const timer = setTimeout(() => tick((n) => n + 1), Math.max(0, RECENT_MS - (Date.now() - at)));
    return () => clearTimeout(timer);
  }, [at]);
  if (!followVisible(ai)) return null;
  const name = ai.agent.name ?? "AI";
  return (
    <div className="follow-frame" style={agentVars(ai.agent.color)}>
      <span className="follow-tag">{t("followingAgent", { name })} · {t("escToStop")}</span>
    </div>
  );
}
