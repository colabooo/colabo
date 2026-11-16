// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { keepAltRelease, shortcutKey } from "./env";

describe("shortcutKey", () => {
  it("uses the typed Latin letter, so Dvorak / AZERTY keep their labels", () => {
    expect(shortcutKey({ key: "d", code: "KeyE" })).toBe("d"); // Dvorak D sits on QWERTY E
    expect(shortcutKey({ key: "A", code: "KeyQ" })).toBe("a"); // AZERTY
  });
  it("falls back to the physical key for non-Latin input", () => {
    expect(shortcutKey({ key: "ㅊ", code: "KeyC" })).toBe("c");
    expect(shortcutKey({ key: "≈", code: "KeyX" })).toBe("x");
    expect(shortcutKey({ key: "Enter", code: "Enter" })).toBe("enter");
  });
});

describe("keepAltRelease", () => {
  const up = (key: string, target: EventTarget = document.body) => {
    const e = new KeyboardEvent("keyup", { key, bubbles: true, cancelable: true });
    target.dispatchEvent(e);
    return e.defaultPrevented;
  };
  it("keeps a lone Alt release from the window, so Windows does not enter menu mode", () => {
    const stop = keepAltRelease();
    expect(up("Alt")).toBe(true);
    const field = document.body.appendChild(document.createElement("input"));
    expect(up("Alt", field)).toBe(true);
    expect(up("a")).toBe(false);
    expect(up("F4")).toBe(false);
    stop();
    expect(up("Alt")).toBe(false);
    field.remove();
  });
});
