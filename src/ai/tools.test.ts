import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { OpSchema } from "../core/ops";
import contract from "../shared/contract.json";
import { PointerSchema } from "./pointer";
import { APPLY_OPS, LAYOUT_SLOTS, TOOLS } from "./tools";

const OPS_MD = new URL("../../skills/colabo-deck/kb/ops.md", import.meta.url);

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

const is: Record<string, (x: unknown) => boolean> = {
  integer: Number.isInteger,
  number: (x) => typeof x === "number",
  string: (x) => typeof x === "string",
  boolean: (x) => typeof x === "boolean",
};

function normalize(v: any): any {
  if (Array.isArray(v)) return v.map(normalize);
  if (!v || typeof v !== "object") return v;
  const out: any = {};
  for (const [k, x] of Object.entries(v)) {
    if (k === "$schema" || k === "description" || k === "title") continue;
    if (k === "const") out.enum = [x];
    else if (k === "anyOf" || k === "oneOf") out.oneOf = normalize(x);
    else if (k === "required") out.required = [...(x as string[])].sort();
    else out[k] = normalize(x);
  }
  // An enum's type is redundant only when every value has it; a contradicting type is kept so it shows as a diff.
  if (out.enum && out.type && [out.type].flat().some((t: string) => out.enum.every((x: unknown) => is[t]?.(x)))) delete out.type;
  if (out.oneOf?.every((o: any) => Object.keys(o).length === 1 && o.enum)) {
    out.enum = out.oneOf.flatMap((o: any) => o.enum);
    delete out.oneOf;
  }
  return out;
}

describe("tool catalog", () => {
  it("src/shared/tools.json is up to date", async () => {
    await expect(JSON.stringify(TOOLS, null, 2) + "\n").toMatchFileSnapshot("../shared/tools.json", "stale tools.json: run `npm run gen:tools`");
  });

  it("every example op in the apply description is a valid op", () => {
    const ops = exampleOps(APPLY_OPS);
    expect(ops.length).toBe(24); // add has one per element type, update one more: text
    for (const op of ops) expect(OpSchema.safeParse(op).error, JSON.stringify(op)).toBeUndefined();
    // Every op kind has an example.
    expect(new Set(ops.map((o: any) => o.op))).toEqual(new Set(OpSchema.options.map((o) => o.shape.op.value)));
  });

  it("every example op in kb/ops.md is a valid op, and every op kind has a heading there", () => {
    const md = readFileSync(OPS_MD, "utf8"), ops = exampleOps(md);
    expect(ops.length).toBeGreaterThanOrEqual(28);
    for (const op of ops) expect(OpSchema.safeParse(op).error, JSON.stringify(op)).toBeUndefined();
    for (const kind of OpSchema.options.map((o) => o.shape.op.value)) expect(md, kind).toMatch(new RegExp(`^## (\\w+ and )?${kind}\\b`, "m"));
  });

  it("kb/ops.md lists every other built-in's slots as the app does", async () => {
    const md = readFileSync(OPS_MD, "utf8");
    const fresh = md.replace(/(<!-- slots[^\n]*-->\n)[\s\S]*?(\n<!-- \/slots -->)/, (_, a, b) => a + LAYOUT_SLOTS + b);
    await expect(fresh).toMatchFileSnapshot("../../skills/colabo-deck/kb/ops.md", "stale slots in kb/ops.md: run `npm run gen:tools`");
  });

  // The tool list sits in the agent's context on every turn; the rest is in kb/ops.md, read when needed.
  const size = (name: string) => JSON.stringify(TOOLS.find((t) => t.name === name)).length;
  it("the whole tool list stays within 22,000 characters", () => expect(JSON.stringify(TOOLS).length).toBeLessThanOrEqual(22_000));
  it("apply stays within 14,000 characters", () => expect(size("apply")).toBeLessThanOrEqual(14_000));
  it("lint stays within 1,200 characters", () => expect(size("lint")).toBeLessThanOrEqual(1_200));

  it("screenshot advertises exactly the arguments it takes", () => {
    // No zod counterpart: bridge.ts refuses any other argument (bridge.test.ts "rejects screenshot arguments").
    const schema = TOOLS.find((t) => t.name === "screenshot")!.inputSchema as any;
    expect(schema).toMatchObject({ type: "object", required: [], additionalProperties: false });
    expect(Object.fromEntries(Object.entries(schema.properties).map(([k, v]: [string, any]) => [k, v.type]))).toEqual({ path: "string", overwrite: "boolean", chrome: "boolean" });
  });

  it("the pointer variants match the schema pointer actions are validated with", () => {
    const schema = TOOLS.find((t) => t.name === "pointer")!.inputSchema as any;
    const advertised = schema.oneOf;
    // io "input" describes what the schema accepts, so a non-strict object shows as open. Deep-equal after erasing
    // only spelling differences: const ≡ one-value enum, a union of consts ≡ an enum (whose values then carry the
    // type: zod says number for integer literals), required order.
    // The outer wrapper has no zod counterpart (MCP wants type object at the top), so it is stated here.
    const wrapper = { type: "object", properties: {}, required: [] };
    expect(normalize(schema)).toEqual(normalize({ ...wrapper, ...z.toJSONSchema(PointerSchema, { io: "input" }) }));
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

describe("the plain data layouts in apply's description", () => {
  it("say which slots to fill and that the numbered cells are drawn from them, changed later with update", async () => {
    const { APPLY_OPS } = await import("./tools");
    for (const [id, data, cell] of [["plain-bars", "bars", "name-1"], ["plain-table", "table", "cell-1"], ["plain-sources", "sources", "sources-1"]]) {
      const entry = new RegExp(`${id} \\(fill title, [^)]*\\b${data}\\b[^)]*; drawn from ${data}: [^)]*${cell}[^)]*, change one with update\\)`);
      expect(APPLY_OPS, id).toMatch(entry);
    }
  });
});
