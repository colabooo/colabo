import { describe, expect, it } from "vitest";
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
});
