import { describe, expect, it } from "vitest";
import { shortcutKey } from "./env";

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
