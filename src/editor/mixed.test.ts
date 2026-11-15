import { describe, expect, it } from "vitest";
import { MIXED, evalExpr, mixed } from "./mixed";

describe("mixed", () => {
  it("returns the shared value or MIXED", () => {
    expect(mixed([3, 3, 3])).toBe(3);
    expect(mixed(["a"])).toBe("a");
    expect(mixed([undefined, undefined])).toBeUndefined();
    expect(mixed([1, 2])).toBe(MIXED);
    expect(mixed(["accent1", undefined])).toBe(MIXED);
    expect(mixed([])).toBeUndefined();
  });
});

describe("evalExpr", () => {
  it("reads plain numbers and arithmetic as absolute values", () => {
    expect(evalExpr("42", 7)).toBe(42);
    expect(evalExpr(" 1.5 ", 7)).toBe(1.5);
    expect(evalExpr("-5", 7)).toBe(-5);
    expect(evalExpr("100+20", 7)).toBe(120);
    expect(evalExpr("(640-20)/2", 7)).toBe(310);
    expect(evalExpr("2+3*4", 0)).toBe(14);
    expect(evalExpr("-(2+3)", 0)).toBe(-5);
  });

  it("applies a leading +, * or / to the current value", () => {
    expect(evalExpr("+10", 7)).toBe(17);
    expect(evalExpr("+-5", 7)).toBe(2);
    expect(evalExpr("*2", 7)).toBe(14);
    expect(evalExpr("/2", 7)).toBe(3.5);
    expect(evalExpr("*2+1", -3)).toBe(-5);
    expect(evalExpr("*2", 1e-7)).toBe(2e-7);
  });

  it("rejects anything that is not a finite number", () => {
    for (const s of ["", "abc", "1+", "2**3", "(1", "1)", "/0", "1/0", "+", "1e999", "x+1", "1 2"]) expect(evalExpr(s, 7), s).toBeNull();
  });
});
