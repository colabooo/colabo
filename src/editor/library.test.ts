import { beforeEach, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { getAsset } from "../core/assets";
import { encodeComponent, getComponent, snapshot } from "../core/components";
import { newDeck } from "../core/model";

vi.mock("../env", async (original) => ({ ...(await original<typeof import("../env")>()), inTauri: () => true }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

const file = (id: string, name = "Card") => encodeComponent(snapshot(newDeck().theme, [
  { id: "e", name: "t", type: "text", x: 0, y: 0, w: 10, h: 10, paragraphs: [{ runs: [{ text: name }] }] },
], name, id), getAsset);

beforeEach(() => { vi.resetModules(); vi.mocked(invoke).mockReset(); });

it("reads every file once, keeps unreadable ones listed and untouched, and retries a failed listing", async () => {
  const files: Record<string, Uint8Array> = { "my-a": file("my-a"), "my-bad": new Uint8Array([1, 2]), "my-c": file("my-other") };
  vi.mocked(invoke).mockRejectedValueOnce("no folder");
  vi.mocked(invoke).mockImplementation(async (cmd: string, args?: any) =>
    cmd === "component_list" ? Object.keys(files) : cmd === "component_read" ? files[args.id].buffer : undefined);
  const lib = await import("./library");
  const core = await import("../core/components");
  await expect(lib.loadLibrary()).rejects.toMatchObject({ message: "no folder" });
  await lib.loadLibrary();
  await lib.loadLibrary();
  expect(vi.mocked(invoke).mock.calls.filter(([c]) => c === "component_list")).toHaveLength(2);
  expect(core.userComponents().map((c) => c.id)).toEqual(["my-a"]);
  expect(lib.unreadable.map((u) => u.id)).toEqual(["my-bad", "my-c"]);
  expect(lib.unreadable[1].error).toBe("invalid component: id 'my-other' does not match the file name");
  expect(vi.mocked(invoke).mock.calls.some(([c]) => c === "component_delete")).toBe(false);
});

it("renames by rewriting the same file and deletes the file and the entry", async () => {
  vi.mocked(invoke).mockImplementation(async (cmd: string) => (cmd === "component_list" ? [] : undefined));
  const lib = await import("./library");
  const core = await import("../core/components");
  await lib.saveComponent(snapshot(newDeck().theme, [{ id: "e", name: "s", type: "shape", geometry: "rect", x: 0, y: 0, w: 1, h: 1 }], "Old", "my-old"));
  await lib.renameComponent("my-old", "새 이름");
  expect(core.getComponent("my-old")?.name).toBe("새 이름");
  const writes = vi.mocked(invoke).mock.calls.filter(([c]) => c === "component_write");
  expect(writes.map((w) => (w[2] as any).headers["x-colabo-component"])).toEqual(["my-old", "my-old"]);
  await expect(lib.renameComponent("quote", "Mine")).rejects.toThrow("no component 'quote' of yours");
  await lib.deleteComponent("my-old");
  expect(vi.mocked(invoke)).toHaveBeenLastCalledWith("component_delete", { id: "my-old" });
  expect(core.getComponent("my-old")).toBeUndefined();
  expect(getComponent("quote")).toBeDefined();
});

it("never reuses the id of a file it could not read, and creates new files without replacing", async () => {
  vi.mocked(invoke).mockImplementation(async (cmd: string) => (cmd === "component_list" ? ["my-card"] : cmd === "component_read" ? new Uint8Array([9]).buffer : undefined));
  const lib = await import("./library");
  const core = await import("../core/components");
  await lib.loadLibrary();
  const id = core.componentId("Card", core.takenComponentIds());
  expect(id).toBe("my-card-2");
  await lib.saveComponent(snapshot(newDeck().theme, [{ id: "e", name: "s", type: "shape", geometry: "rect", x: 0, y: 0, w: 1, h: 1 }], "Card", id));
  expect(vi.mocked(invoke)).toHaveBeenLastCalledWith("component_write", expect.any(Uint8Array), { headers: { "x-colabo-component": "my-card-2" } });
  await lib.renameComponent("my-card-2", "Card 2");
  expect(vi.mocked(invoke)).toHaveBeenLastCalledWith("component_write", expect.any(Uint8Array), { headers: { "x-colabo-component": "my-card-2", "x-colabo-replace": "1" } });
});

it("words file errors for people in the UI language and keeps the raw text for the agent", async () => {
  const { errorText, setLang } = await import("../i18n");
  const lib = await import("./library");
  vi.mocked(invoke).mockImplementation(async (cmd: string) => {
    if (cmd === "component_list") return [];
    if (cmd === "component_write") throw "full: my-card: No space left on device (os error 28)";
    if (cmd === "component_delete") throw "denied: my-card: Permission denied (os error 13)";
    if (cmd === "component_reveal") throw "missing: my-gone: no such component file";
  });
  const card = snapshot(newDeck().theme, [{ id: "e", name: "s", type: "shape", geometry: "rect", x: 0, y: 0, w: 1, h: 1 }], "Card", "my-card");
  const saving = await lib.saveComponent(card).catch((e) => e);
  expect(saving.message).toBe("full: my-card: No space left on device (os error 28)");
  setLang("en");
  expect(errorText(saving)).toBe("Couldn’t save the component “Card”. The disk is full. Free up some space, then try again.");
  setLang("ko");
  expect(errorText(saving)).toBe("“Card” 컴포넌트를 저장하지 못했어요. 디스크 공간이 부족해요. 공간을 비운 뒤 다시 해 보세요.");
  setLang("en");
  expect(errorText(await lib.deleteComponent("my-card").catch((e) => e))).toMatch(/^Couldn’t delete the component “my-card”\. Colabo isn’t allowed/);
  expect(errorText(await lib.revealComponent("my-gone").catch((e) => e))).toMatch(/^Couldn’t show “my-gone\.component”\. The file is gone/);
  expect(errorText(saving)).not.toMatch(/os error|my-card:/);
});

it("says why each unreadable file could not be read", async () => {
  const lib = await import("./library");
  const files: Record<string, Uint8Array> = { "my-bad": new Uint8Array([1, 2]), "my-c": file("my-other") };
  vi.mocked(invoke).mockImplementation(async (cmd: string, args?: any) => {
    if (cmd === "component_list") return [...Object.keys(files), "my-locked"];
    if (cmd === "component_read") { if (args.id === "my-locked") throw "denied: my-locked: Permission denied (os error 13)"; return files[args.id].buffer; }
  });
  await lib.loadLibrary();
  expect(lib.unreadable.map((u) => [u.id, u.cause])).toEqual([["my-bad", "corrupt"], ["my-c", "mismatch"], ["my-locked", "denied"]]);
});
