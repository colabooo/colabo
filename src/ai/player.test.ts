import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { newDeck, type Deck } from "../core/model";
import { applyOps } from "../core/ops";
import { commit, getState, setAi, setDeck, setDragging, setEditing, setSlide, undo } from "../editor/store";
import { play } from "./player";

const strip = (d: Deck) => d.slides.map((s) => s.elements.map(({ id: _id, ...rest }) => rest));

const batch = [
  { op: "add", slide: 0, element: { type: "text", name: "A", x: 0, y: 0, w: 100, h: 100 } },
  { op: "update", target: "A", props: { x: 200 } },
  { op: "add", slide: 0, element: { type: "shape", name: "B", x: 400, y: 100, w: 200, h: 50 } },
];

async function run(ops: unknown[]) {
  const p = play(ops, "label");
  await vi.runAllTimersAsync();
  return p;
}

beforeEach(() => {
  vi.useFakeTimers();
  setDeck(newDeck(), null);
  setAi({ paused: false, speed: "fast", follow: true, cursor: null, selection: [] });
});
afterEach(() => vi.useRealTimers());

describe("play", () => {
  it("invalid batch changes nothing", async () => {
    const before = getState().deck;
    const r = await run([{ op: "addSlide" }, { op: "delete", target: "nope" }]);
    expect(r).toMatchObject({ ok: false, index: 1 });
    expect(getState().deck).toBe(before);
    expect(getState().history.past).toHaveLength(0);
  });

  it("fast: replays to the dry-run result as one undo step", async () => {
    const d0 = getState().deck;
    const dry = applyOps(d0, batch);
    const r = await run(batch);
    if (!r.ok || !dry.ok) throw new Error("expected ok");
    expect(strip(getState().deck)).toEqual(strip(dry.deck));
    expect(r.created).toHaveLength(2);
    expect(getState().history.past).toHaveLength(1);
    const { ai } = getState();
    expect(ai.cursor).toMatchObject({ x: 500, y: 125, slide: 0, label: "label" });
    expect(ai.selection).toEqual([r.created[1]]);
    undo();
    expect(getState().deck).toBe(d0);
  });

  it("instant: same result, no timers", async () => {
    setAi({ speed: "instant" });
    const d0 = getState().deck;
    const dry = applyOps(d0, batch);
    const r = await play(batch, "label");
    if (!r.ok || !dry.ok) throw new Error("expected ok");
    expect(strip(getState().deck)).toEqual(strip(dry.deck));
    expect(getState().history.past).toHaveLength(1);
    expect(getState().ai.selection).toEqual(r.created);
    undo();
    expect(getState().deck).toBe(d0);
  });

  it("instant: selection tracks a renamed target", async () => {
    setAi({ speed: "instant" });
    const a = commit([{ op: "add", slide: 0, element: { type: "shape", name: "A" } }]);
    if (!a.ok) throw new Error();
    await play([{ op: "update", target: "A", props: { name: "Z" } }], "label");
    expect(getState().ai.selection).toEqual(a.created);
  });

  it("follows the op's slide only when follow is on", async () => {
    commit([{ op: "addSlide" }]);
    const op = { op: "add", slide: 1, element: { type: "shape" } };
    setSlide(0);
    await run([op]);
    expect(getState().slide).toBe(1);
    setSlide(0);
    setAi({ follow: false });
    await run([op]);
    expect(getState().slide).toBe(0);
  });

  it("does not follow while the user is editing", async () => {
    const a = commit([{ op: "add", slide: 0, element: { type: "text", name: "A" } }, { op: "addSlide" }]);
    if (!a.ok) throw new Error();
    setSlide(0);
    setEditing(a.created[0]);
    const r = await run([{ op: "add", slide: 1, element: { type: "shape" } }]);
    const { slide, editing } = getState();
    setEditing(null);
    expect(r.ok).toBe(true);
    expect(getState().deck.slides[1].elements).toHaveLength(1);
    expect(slide).toBe(0);
    expect(editing).toBe(a.created[0]);
  });

  it("stops at an op the user invalidated mid-batch", async () => {
    commit([
      { op: "add", slide: 0, element: { type: "shape", name: "A" } },
      { op: "add", slide: 0, element: { type: "shape", name: "B" } },
    ]);
    const p = play(
      [
        { op: "update", target: "A", props: { x: 300 } },
        { op: "update", target: "B", props: { x: 300 } },
      ],
      "label",
    );
    await vi.advanceTimersByTimeAsync(80); // op 1 applied
    commit([{ op: "delete", target: "B" }], { history: false });
    await vi.runAllTimersAsync();
    expect(await p).toMatchObject({ ok: false, index: 1 });
    expect(getState().deck.slides[0].elements.find((e) => e.name === "A")?.x).toBe(300);
  });

  describe("interruptions after step 1 stop the batch", () => {
    let b = "";
    async function interrupt(act: () => void) {
      const r = commit([
        { op: "add", slide: 0, element: { type: "shape", name: "A" } },
        { op: "add", slide: 0, element: { type: "shape", name: "B" } },
      ]);
      if (!r.ok) throw new Error();
      b = r.created[1];
      const p = play(
        [
          { op: "update", target: "A", props: { x: 300 } },
          { op: "update", target: "B", props: { x: 300 } },
        ],
        "label",
      );
      await vi.advanceTimersByTimeAsync(80); // op 1 applied
      act();
      await vi.runAllTimersAsync();
      const res = await p;
      expect(getState().deck.slides[0].elements.find((e) => e.id === b)?.x).not.toBe(300);
      return res;
    }
    const interrupted = { ok: false, index: 1, message: expect.stringMatching(/^interrupted:/) };

    it("user undo", async () => expect(await interrupt(undo)).toMatchObject(interrupted));
    it("user edit", async () =>
      expect(await interrupt(() => commit([{ op: "update", target: "A", props: { y: 5 } }]))).toMatchObject(interrupted));
    it("pause", async () =>
      expect(await interrupt(() => setAi({ paused: true }))).toMatchObject({
        ok: false,
        index: 1,
        message: expect.stringMatching(/^paused_by_user:/),
      }));
    it("dragging the next target", async () => {
      const r = await interrupt(() => setDragging([b]));
      setDragging([]);
      expect(r).toMatchObject({ ok: false, index: 1, message: expect.stringMatching(/^user_editing: .*'B'/) });
    });
  });
});
