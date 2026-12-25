// @vitest-environment happy-dom
// The text that ships with the app (tool text, the skills' kb files) says what the app does, and the mix agrees. Titles
// keep their round and item ids (r4 B8, r10 M2, …): item numbers are the friction logs' and the reviews'. Examples are
// from other trades (a clinic network, a ferry line, a city library, a hospital), never the test briefs.
import { describe, expect, it } from "vitest";
import { ok, deckFor, named } from "./fixtures/deck";
import { lintDeck } from "../lint/rules";

const TABLE = "운항편\t정시율\t비고\n아침 첫 배\t96%\t날씨 영향 적음\n오후 배\t88%\t물때 영향\n저녁 배\t91%\t승객 많음";

describe("r6 item 6: shipped text and the mix agree with the app", () => {
  it("an appendix after the close is outside the mix, and the close is the closing slide (C12)", async () => {
    const { mixLine } = await import("./outline");
    const d = ok(deckFor("cobalt", "pitch"), [
      { op: "insertComponent", slide: 0, component: "cover", text: { title: "섬마을 항로 개편" } },
      ...[1, 2, 3, 4].map((i) => ({ op: "addSlide", index: i })),
      { op: "insertComponent", slide: 1, component: "statement", text: { claim: "아침 첫 배가 가장 붐빕니다" } },
      { op: "insertComponent", slide: 2, component: "table-clean", text: { title: "운항편별 정시율", table: TABLE } },
      { op: "insertComponent", slide: 3, component: "closing", text: { message: "새 시간표 시행을 승인해 주십시오" } },
      { op: "insertComponent", slide: 4, component: "table-clean", text: { title: "부록: 계산 근거", table: TABLE } },
    ]).deck;
    const m = mixLine(d);
    expect(m).toMatch(/^Mix of 2 slides/);
    expect(m).toMatch(/evidence 0\.50 \(aim 0\.5\): table-clean;/);
    expect(m).not.toMatch(/closing/);
    expect(m).toMatch(/after the close, an appendix \(not presented, outside the mix\): slide 5/);
  });
  it("the skill's example source line for a figure the user cites passes lint missing-source (A3)", async () => {
    const { readFileSync } = await import("node:fs");
    const skill = readFileSync("skills/colabo-deck/kb/editing.md", "utf8");
    const line = /as its source line, starting with "자료:"[^(]*\("([^"]+)"/.exec(skill)?.[1];
    expect(line).toBeDefined();
    const d = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "hero-stat", text: { number: "40%", caption: "잠이 부족한 성인", footnote: line! } }]).deck;
    expect(lintDeck(d).filter((f) => f.rule === "missing-source")).toEqual([]);
  });
  it("pitch.md says its layouts-by-beat table is the investor sequence's (C2); keynote opens a one-background deck's sections on the inverted panel (A1)", async () => {
    const { readFileSync } = await import("node:fs");
    const pitch = readFileSync("skills/colabo-deck/kb/recipes/pitch.md", "utf8");
    expect(pitch).toMatch(/## Layouts by beat \(an investor deck\)\nThis table is the investor sequence's\. A proposal to one customer takes the layouts its own beats list above/);
    const { RECIPES } = await import("./recipes");
    const k = RECIPES.find((r) => r.id === "keynote")!;
    expect(k.beats.find((b) => b.id === "section-open")!.layouts).toContain("section-panel");
    expect(JSON.stringify(k)).not.toMatch(/with surface for section openers/);
    // and on daylight the panel is the text colour, not a near-bg surface
    const d = ok(deckFor("daylight", "keynote"), [{ op: "insertComponent", slide: 0, component: "section-panel", text: { number: "02", title: "밤을 되찾는 법" } }]).deck;
    expect((named(d, "panel") as unknown as { fill: string }).fill).toBe("text");
    expect(lintDeck(d).filter((f) => f.rule === "weak-hierarchy")).toEqual([]);
  });
});

describe("r7 finding 12: the insertComponent tool text", () => {
  it("no longer says short text is centred under the title, and says what none does plainly", async () => {
    const { readFileSync } = await import("node:fs");
    for (const f of ["src/ai/tools.ts", "skills/colabo-deck/kb/ops.md"]) {
      const tools = readFileSync(f, "utf8");
      expect(tools, f).not.toMatch(/centred under the title/);
      expect(tools, f).not.toMatch(/stays off through later replaces — the way to add a slot/);
    }
  });
});

describe("r8 shipped text: the rules these fixes changed are said", () => {
  it("tool text and layouts.md", async () => {
    const { readFileSync } = await import("node:fs");
    const tools = readFileSync("skills/colabo-deck/kb/ops.md", "utf8"), layouts = readFileSync("skills/colabo-design/kb/layouts.md", "utf8");
    expect(tools).toMatch(/one beside it or under it does not count/);
    expect(tools).toMatch(/a group moved since, by update or by copy and paste, keeps its box where it is now/);
    expect(tools).toMatch(/a slot given by its own name wins over an older name for it in the same call/);
    expect(tools).toMatch(/a before-after side whose head changes between a figure and a sentence leaves its old note off/);
    expect(layouts).toMatch(/a copy replaces where it is, not over the original/);
    expect(layouts).toMatch(/a replace that turns a side's figure into a sentence, or back, leaves its old note off/);
    expect(layouts).toMatch(/unless it would not fit there: then it keeps the `y` given/);
  });
});
