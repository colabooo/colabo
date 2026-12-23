import { createRoot } from "react-dom/client";
import { invoke } from "@tauri-apps/api/core";
import { startBridge } from "./ai/bridge";
import { App } from "./editor/App";
import { initializeRecovery } from "./editor/recovery-lifecycle";
import { decodeCarried } from "./editor/carry";
import { initTheme } from "./editor/theme";
import { setTextHeight } from "./editor/store";
import { cellTextHeight } from "./lint/measure";
import { inTauri, keepAltRelease } from "./env";
import { errorMessage, lang, t } from "./i18n";
import { fontFaceCss } from "./fonts/registry";

document.documentElement.lang = lang;
// The bundled fonts besides Pretendard (app.css); each face downloads only when text first uses it.
document.head.append(Object.assign(document.createElement("style"), { id: "bundled-fonts", textContent: fontFaceCss() }));
initTheme();
setTextHeight(cellTextHeight); // table rows grow to fit their text on commit
keepAltRelease();
if (inTauri()) invoke("set_menu_lang", { lang }).catch(console.error); // the native menu follows the page

const root = createRoot(document.getElementById("root")!);
async function start() {
  root.render(<div role="status">{t("checkingRecovery")}</div>);
  try {
    // A page reloaded by the app carries its state over (a recycle) or comes back after its web process ended.
    // "crashed_again": it ended twice in a row, perhaps because of the draft itself, so the user is asked first.
    const resume = inTauri() ? await invoke<ArrayBuffer | "crashed" | "crashed_again" | null>("ai_resume") : null;
    if (resume instanceof ArrayBuffer) await decodeCarried(new Uint8Array(resume));
    else await initializeRecovery(resume !== "crashed");
  } catch (e) {
    root.render(<div role="alert">{t("recoveryFailed", { error: errorMessage(e) })} <button onClick={() => void start()}>{t("retry")}</button></div>);
    return;
  }
  root.render(<App />);
  await startBridge().catch(console.error);
}
void start();
