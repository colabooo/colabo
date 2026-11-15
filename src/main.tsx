import { createRoot } from "react-dom/client";
import { startBridge } from "./ai/bridge";
import { App } from "./editor/App";
import { initializeRecovery } from "./editor/recovery-lifecycle";

const root = createRoot(document.getElementById("root")!);
async function start() {
  root.render(<div role="status">Checking unsaved changes…</div>);
  try {
    await initializeRecovery();
  } catch (e) {
    root.render(<div role="alert">Could not resolve recovery: {String(e instanceof Error ? e.message : e)} <button onClick={() => void start()}>Retry</button></div>);
    return;
  }
  root.render(<App />);
  await startBridge().catch(console.error);
}
void start();
