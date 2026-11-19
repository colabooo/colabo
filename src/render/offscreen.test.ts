// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from "vitest";
import { loadFonts } from "./offscreen";

afterEach(() => { Reflect.deleteProperty(document, "fonts"); document.body.replaceChildren(); });

it("asks for each font with the text it draws, so fallback faces in the stack load too", async () => {
  const load = vi.fn(async () => []);
  Object.defineProperty(document, "fonts", { configurable: true, value: { load } });
  const root = document.createElement("div");
  for (const t of ["제목 A", "가", " "]) {
    const span = document.createElement("span");
    if (t.trim()) span.style.fontFamily = 'Geist, "Pretendard@800"';
    span.textContent = t;
    root.append(span);
  }
  document.body.append(root);
  await loadFonts(root);
  expect(load).toHaveBeenCalledTimes(1);
  const [font, text] = load.mock.calls[0] as unknown as [string, string];
  expect(font).toContain("Pretendard@800");
  expect([...text].sort().join("")).toBe([..."제목 A가"].sort().join(""));
});
