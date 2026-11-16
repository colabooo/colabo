// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { Toolbar } from "./editor/Toolbar";
import { insertChart } from "./editor/design/Chart";
import { Inspector } from "./editor/Inspector";
import { setDeck } from "./editor/store";
import { newDeck } from "./core/model";
import { en, ko, pickLang, setLang, t } from "./i18n";

describe("i18n", () => {
  it("has the same keys in both languages", () => expect(Object.keys(ko).sort()).toEqual(Object.keys(en).sort()));
  it("picks Korean only for ko locales", () => {
    expect(pickLang("ko-KR")).toBe("ko");
    expect(pickLang("ko")).toBe("ko");
    expect(pickLang("en-US")).toBe("en");
    expect(pickLang(undefined)).toBe("en");
  });
  it("fills {vars}", () => {
    setLang("en");
    expect(t("slideOf", { n: 2, total: 5 })).toBe("Slide 2 of 5");
    setLang("ko");
    expect(t("slideOf", { n: 2, total: 5 })).toBe("슬라이드 2 / 5");
    setLang("en");
  });
  it("renders Korean labels when the language is Korean", () => {
    setLang("ko");
    try {
      // renderToStaticMarkup would need a server snapshot from useStore, so mount on happy-dom instead.
      (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
      const host = document.createElement("div");
      const root = createRoot(host);
      act(() => root.render(createElement(Toolbar)));
      const html = host.innerHTML;
      act(() => root.unmount());
      expect(html).toContain('aria-label="차트 삽입"');
      expect(html).toContain('title="선택 (V)"');
      expect(html).not.toContain("Insert chart");
    } finally {
      setLang("en");
    }
  });
  it("shows the chart section in Korean when a chart is selected", () => {
    setLang("ko");
    try {
      (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
      localStorage.removeItem("colabo.inspectorTab");
      setDeck(newDeck(), null);
      insertChart();
      const host = document.createElement("div");
      const root = createRoot(host);
      act(() => root.render(createElement(Inspector)));
      const text = host.textContent;
      act(() => root.unmount());
      expect(text).toContain("행 추가");
      expect(text).toContain("계열 추가");
      expect(text).not.toContain("Add row");
    } finally {
      setLang("en");
    }
  });
});
