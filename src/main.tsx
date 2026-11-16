import { createRoot } from "react-dom/client";
import { invoke } from "@tauri-apps/api/core";
import { startBridge } from "./ai/bridge";
import { App } from "./editor/App";
import { initializeRecovery } from "./editor/recovery-lifecycle";
import { initTheme } from "./editor/theme";
import { inTauri, keepAltRelease } from "./env";
import { lang, t } from "./i18n";

document.documentElement.lang = lang;
initTheme();
keepAltRelease();
if (inTauri()) invoke("set_menu_lang", { lang }).catch(console.error); // the native menu follows the page

const root = createRoot(document.getElementById("root")!);
async function start() {
  root.render(<div role="status">{t("checkingRecovery")}</div>);
  try {
    await initializeRecovery();
  } catch (e) {
    root.render(<div role="alert">{t("recoveryFailed", { error: String(e instanceof Error ? e.message : e) })} <button onClick={() => void start()}>{t("retry")}</button></div>);
    return;
  }
  root.render(<App />);
  await startBridge().catch(console.error);
}
void start();
