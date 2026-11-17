import { describe, expect, it } from "vitest";
import { z } from "zod";
import { OpSchema } from "../core/ops";
import contract from "../shared/contract.json";
import { PointerSchema } from "./pointer";
import { APPLY_OPS, TOOLS } from "./tools";

// Every {"op":...} object in the prose, cut out by brace matching (the examples hold no braces inside strings).
function exampleOps(text: string): unknown[] {
  const ops = [];
  for (let start = text.indexOf('{"op":'); start >= 0; start = text.indexOf('{"op":', start + 1)) {
    let depth = 0, end = start;
    do depth += text[end] === "{" ? 1 : text[end] === "}" ? -1 : 0;
    while (depth && ++end < text.length);
    ops.push(JSON.parse(text.slice(start, end + 1)));
  }
  return ops;
}

describe("tool catalog", () => {
  it("src/shared/tools.json is up to date", async () => {
    await expect(JSON.stringify(TOOLS, null, 2) + "\n").toMatchFileSnapshot("../shared/tools.json", "stale tools.json: run `npm run gen:tools`");
  });

  it("every example op in the apply description is a valid op", () => {
    const ops = exampleOps(APPLY_OPS);
    expect(ops.length).toBe(18);
    for (const op of ops) expect(OpSchema.safeParse(op).error, JSON.stringify(op)).toBeUndefined();
    // Every op kind has an example.
    expect(new Set(ops.map((o: any) => o.op))).toEqual(new Set(OpSchema.options.map((o) => o.shape.op.value)));
  });

  it("the pointer variants match the schema pointer actions are validated with", () => {
    const advertised = (TOOLS.find((t) => t.name === "pointer")!.inputSchema as any).oneOf;
    const real = (z.toJSONSchema(PointerSchema) as any).oneOf;
    const shape = (v: any) => ({
      action: v.properties.action.const ?? v.properties.action.enum[0],
      properties: Object.keys(v.properties).sort(),
      required: [...v.required].sort(),
      additionalProperties: v.additionalProperties,
    });
    expect(advertised.map(shape)).toEqual(real.map(shape));
    const [move, click, drag, type] = advertised;
    expect(type.properties.text.maxLength).toBe(contract.maxRequestBytes - 64);
    const ok = (args: object) => PointerSchema.safeParse(args).success;
    expect(ok({ action: "move", x: 1, y: 2 })).toBe(true);
    for (const clicks of click.properties.clicks.enum) expect(ok({ action: "click", x: 1, y: 2, clicks })).toBe(true);
    expect(ok({ action: "click", x: 1, y: 2, clicks: 3 })).toBe(false);
    expect(ok({ action: "move", x: -1, y: 0 })).toBe(move.properties.x.minimum <= -1);
    expect(ok({ action: "drag", from: { x: 0, y: 0 }, to: { x: 1, y: 1, z: 1 } })).toBe(drag.properties.to.additionalProperties !== false);
    expect(ok({ action: "type", text: "x".repeat(type.properties.text.maxLength + 1) })).toBe(false);
  });
});
