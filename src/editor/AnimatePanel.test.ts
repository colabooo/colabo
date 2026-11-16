// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it } from "vitest";
import { newDeck } from "../core/model";
import { applyOps } from "../core/ops";
import { setLang } from "../i18n";
import { AnimatePanel } from "./AnimatePanel";
import { setDeck } from "./store";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => setLang("en"));

const effectLabels = (kind: "entrance" | "exit") => {
  let r = applyOps(newDeck(), [{ op: "add", slide: 0, element: { type: "shape" } }]);
  if (!r.ok) throw new Error(r.message);
  r = applyOps(r.deck, [{ op: "setAnimations", slide: 0, animations: [{ target: r.deck.slides[0].elements[0].id, kind, effect: "fly" }] }]);
  if (!r.ok) throw new Error(r.message);
  setDeck(r.deck, null);
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  act(() => root.render(createElement(AnimatePanel)));
  const select = [...host.querySelectorAll("select")].find((s) => s.value === "fly")!;
  const text = { selected: select.selectedOptions[0].textContent, all: [...select.options].map((o) => o.textContent) };
  act(() => root.unmount());
  host.remove();
  return text;
};

it("Korean exit animations name fly and float as leaving", () => {
  setLang("ko");
  const exit = effectLabels("exit");
  expect(exit.selected).toBe("날아가기");
  expect(exit.all).toContain("가라앉기");
  const entrance = effectLabels("entrance");
  expect(entrance.selected).toBe("날아오기");
  expect(entrance.all).toContain("떠오르기");
});

const msFieldNames = () => {
  let r = applyOps(newDeck(), [{ op: "add", slide: 0, element: { type: "shape" } }]);
  if (!r.ok) throw new Error(r.message);
  r = applyOps(r.deck, [{ op: "setAnimations", slide: 0, animations: [{ target: r.deck.slides[0].elements[0].id, kind: "entrance", effect: "fade" }] }]);
  if (!r.ok) throw new Error(r.message);
  setDeck(r.deck, null);
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  act(() => root.render(createElement(AnimatePanel)));
  // An input's accessible name is its wrapping <label>'s text.
  const names = [...host.querySelectorAll("input")].map((i) => i.closest("label")?.textContent);
  act(() => root.unmount());
  host.remove();
  return names;
};

it("labels the transition and animation timing fields with what they are and their unit", () => {
  expect(msFieldNames()).toEqual(["Duration (ms)", "Delay (ms)", "Duration (ms)"]);
  setLang("ko");
  expect(msFieldNames()).toEqual(["재생 시간 (ms)", "지연 (ms)", "재생 시간 (ms)"]);
});

it("English keeps one name for both kinds", () => {
  expect(effectLabels("exit").selected).toBe("Fly");
  expect(effectLabels("entrance").selected).toBe("Fly");
});
