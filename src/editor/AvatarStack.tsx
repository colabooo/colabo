import { useState, type ReactNode } from "react";
import { t, type Key } from "../i18n";
import { agentVars } from "../ai/AiCursor";
import { Icon } from "./Icon";
import { setAi, useStore, type Speed } from "./store";
import { getThemePref, setThemePref, type ThemePref } from "./theme";
import { useMenu } from "./useMenu";

const SPEEDS: [Speed, Key][] = [["watch", "speedWatch"], ["fast", "speedFast"], ["instant", "speedInstant"]];
const THEMES: [ThemePref, Key][] = [["system", "themeSystem"], ["light", "themeLight"], ["dark", "themeDark"]];
const initial = (s: string) => [...s][0];

function Item({ role, checked, onPick, children }: { role: "menuitemcheckbox" | "menuitemradio"; checked: boolean; onPick: () => void; children: ReactNode }) {
  return (
    <button role={role} aria-checked={checked} tabIndex={-1} onClick={onPick}>
      <span className="check" aria-hidden="true">{checked ? "✓" : ""}</span>{children}
    </button>
  );
}

export function AvatarStack() {
  const ai = useStore((s) => s.ai);
  const name = ai.agent.name ?? "AI";
  const state = ai.paused ? "paused" : ai.job && ai.agent.name ? "working" : "idle";
  const agentMenu = useMenu();
  const meMenu = useMenu();
  const [theme, setTheme] = useState(getThemePref);
  const pick = (menu: ReturnType<typeof useMenu>, f: () => void) => () => { f(); menu.close(); };

  return (
    <div className="avatars">
      <button className={`avatar ai ${state}`} style={agentVars(ai.agent.color)} aria-label={t(ai.paused ? "followAgentPaused" : "followAgent", { name })} title={t(ai.paused ? "followAgentPaused" : "followAgent", { name })}
        aria-pressed={ai.follow} onClick={() => setAi({ follow: !ai.follow })}>
        {initial(name)}
        {ai.paused && <span className="avatar-badge" aria-hidden="true">❚❚</span>}
      </button>
      <div className="menu" {...agentMenu.wrapper}>
        <button className="avatar-caret" aria-label={t("agentMenu")} title={t("agentMenu")} {...agentMenu.trigger}><Icon name="chevron" /></button>
        {agentMenu.open && (
          <div className="menu-list" {...agentMenu.list} aria-label={t("agentMenu")}>
            <Item role="menuitemcheckbox" checked={ai.follow} onPick={pick(agentMenu, () => setAi({ follow: !ai.follow }))}>{t("followAgent", { name })}</Item>
            <Item role="menuitemcheckbox" checked={ai.paused} onPick={pick(agentMenu, () => setAi({ paused: !ai.paused }))}>{t("pauseAi")}</Item>
            <div role="separator" />
            <div role="group" aria-label={t("agentSpeed")}>
              <div className="menu-heading" role="presentation" aria-hidden="true">{t("playbackSpeed")}</div>
              {SPEEDS.map(([v, k]) => (
                <Item key={v} role="menuitemradio" checked={ai.speed === v} onPick={pick(agentMenu, () => setAi({ speed: v }))}>{t(k)}</Item>
              ))}
            </div>
          </div>
        )}
      </div>
      <div className="menu" {...meMenu.wrapper}>
        <button className="avatar me" aria-label={t("me")} title={t("me")} {...meMenu.trigger}>{initial(t("me"))}</button>
        {meMenu.open && (
          <div className="menu-list" {...meMenu.list} aria-label={t("me")}>
            <div role="group" aria-label={t("theme")}>
              {THEMES.map(([v, k]) => (
                <Item key={v} role="menuitemradio" checked={theme === v} onPick={pick(meMenu, () => { setThemePref(v); setTheme(getThemePref()); })}>{t(k)}</Item>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
