import { describe, expect, it } from "vitest";
import { uniqueName } from "./names";

const slide = (...names: string[]) => ({ elements: names.map((name) => ({ name })) });

describe("uniqueName", () => {
  it("keeps a free name", () => expect(uniqueName(slide("body"), "title")).toBe("title"));
  it("numbers from 2", () => {
    expect(uniqueName(slide("title"), "title")).toBe("title-2");
    expect(uniqueName(slide("title", "title-2"), "title")).toBe("title-3");
  });
  it("numbers from the stem, not the copy", () => {
    expect(uniqueName(slide("title", "title-2"), "title-2")).toBe("title-3");
    expect(uniqueName(slide("text-1", "text-2"), "text-1")).toBe("text-3");
  });
  it("treats the element type as the family of default names", () => {
    expect(uniqueName(slide("text-1"), "text-1", "text")).toBe("text-2");
    expect(uniqueName(slide("shape-1"), "shape-1", "shape")).toBe("shape-2");
  });
  it("keeps a number that is part of the name", () => {
    expect(uniqueName(slide("plan-2024"), "plan-2024")).toBe("plan-2024-2");
  });
});
