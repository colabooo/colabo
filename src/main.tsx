import { createRoot } from "react-dom/client";
import { startBridge } from "./ai/bridge";
import { App } from "./editor/App";

createRoot(document.getElementById("root")!).render(<App />);
startBridge().catch(console.error);
