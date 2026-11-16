// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import css from "./app.css?raw";
import { contrastRatio } from "../lint/color";
import { getThemePref, initTheme, setThemePref } from "./theme";

const block = (theme: string) => {
  const m = new RegExp(`:root\\[data-theme="${theme}"\\]\\s*\\{([^}]*)\\}`).exec(css);
  if (!m) throw new Error(`no ${theme} token block`);
  return Object.fromEntries([...m[1].matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((x) => [x[1], x[2].trim()]));
};

describe("theme tokens", () => {
  for (const theme of ["light", "dark"]) {
    it(`${theme}: text and accents meet contrast`, () => {
      const v = block(theme);
      for (const bg of ["--bg-panel", "--bg-canvas", "--bg-field"]) expect(contrastRatio(v["--text"], v[bg])).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(v["--text-dim"], v["--bg-panel"])).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(v["--select"], v["--bg-panel"])).toBeGreaterThanOrEqual(3);
      expect(contrastRatio(v["--ai"], v["--bg-panel"])).toBeGreaterThanOrEqual(3);
      expect(contrastRatio(v["--pill-fg"], v["--pill-bg"])).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(v["--on-select"], v["--select"])).toBeGreaterThanOrEqual(3);
      expect(contrastRatio(v["--on-select"], v["--select-fill"])).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(v["--stage-text"], v["--stage"])).toBeGreaterThanOrEqual(4.5);
    });
  }
  it("both themes define the same tokens", () => expect(Object.keys(block("dark")).sort()).toEqual(Object.keys(block("light")).sort()));
  it("no colour literal outside the token blocks (except the rotate cursor data URI)", () => {
    const rest = css.replace(/:root\[data-theme="(light|dark)"\]\s*\{[^}]*\}/g, "").replace(/url\("data:[^"]*"\)/g, "");
    expect(rest.match(/#[0-9a-fA-F]{3,8}\b|rgba?\(/g) ?? []).toEqual([]);
  });
});

describe("theme preference", () => {
  afterEach(() => { try { localStorage.clear(); } catch {} });
  it("follows the system until the user picks, and remembers the pick", () => {
    const stop = initTheme();
    expect(getThemePref()).toBe("system");
    expect(["light", "dark"]).toContain(document.documentElement.dataset.theme);
    setThemePref("dark");
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(getThemePref()).toBe("dark");
    setThemePref("light");
    expect(document.documentElement.dataset.theme).toBe("light");
    stop();
  });
});
