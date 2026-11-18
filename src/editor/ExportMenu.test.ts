// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { save } from "@tauri-apps/plugin-dialog";
import { newDeck } from "../core/model";
import { fontWarning } from "../export/fonts";
import { setLang } from "../i18n";
import { saveFontFiles, writeBytes } from "./fileio";
import { setDeck } from "./store";
import { TopBar } from "./TopBar";

vi.mock("../env", async (original) => ({ ...(await original<typeof import("../env")>()), inTauri: () => true }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ ask: vi.fn(), open: vi.fn(), save: vi.fn() }));
vi.mock("./fileio", () => ({ pathExists: vi.fn(), writeBytes: vi.fn(async () => {}), saveFontFiles: vi.fn(async () => ({ dir: "/out-fonts", count: 2, missing: ["MaruBuri Regular"] })) }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: ReturnType<typeof createRoot> | undefined, host: HTMLDivElement | undefined;
afterEach(() => { act(() => root?.unmount()); host?.remove(); setLang("en"); });

// Exports through the real menu and returns the font warning the top bar shows.
async function exportPptxWarning(item = 0) {
  const deck = newDeck(); // body font Pretendard
  deck.slides[0].elements.push({ id: "t", name: "t", type: "text", x: 0, y: 0, w: 100, h: 50, paragraphs: [{ runs: [{ text: "x", font: "Comic Neue" }] }] });
  setDeck(deck, null);
  vi.mocked(save).mockResolvedValue("/out.pptx");
  host = document.body.appendChild(document.createElement("div")); root = createRoot(host);
  const run = (f: () => Promise<void>) => void f();
  await act(async () => root!.render(createElement(TopBar, { error: null, recoveryError: null, onSave: vi.fn(), onSaveAs: vi.fn(), onOpen: vi.fn(), onDiscardRecovery: vi.fn(), run })));
  await act(async () => host!.querySelector<HTMLButtonElement>(".export-menu > button")!.click());
  await act(async () => host!.querySelectorAll<HTMLButtonElement>('.export-menu [role="menuitem"]')[item].click());
  expect(writeBytes).toHaveBeenCalledWith("/out.pptx", expect.any(Uint8Array));
  return { deck, shown: host.querySelector(".status small")?.textContent };
}

it("shows the PPTX font warning with the agent's English words", async () => {
  const { deck, shown } = await exportPptxWarning();
  expect(shown).toBe("Fonts not embedded: Pretendard, Comic Neue. PCs without them will substitute another font.");
  expect(shown).toBe(fontWarning(deck));
});

it("shows the PPTX font warning in Korean", async () => {
  setLang("ko");
  const { shown } = await exportPptxWarning();
  expect(shown).toBe("포함하지 못한 글꼴: Pretendard, Comic Neue. 이 글꼴이 없는 PC에서는 다른 글꼴로 바뀌어요.");
});

it("saves the font files beside the PPTX from its own menu item", async () => {
  const { deck, shown } = await exportPptxWarning(1);
  expect(host!.querySelectorAll('.export-menu [role="menuitem"]')).toHaveLength(0); // the menu closed
  expect(saveFontFiles).toHaveBeenCalledWith(deck, "/out.pptx");
  expect(shown).toBe("Font files and their licences saved to out-fonts. No font file in Colabo for: MaruBuri Regular.");
});
