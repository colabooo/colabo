import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { newDeck, type Deck } from "../core/model";
import { applyOps } from "../core/ops";
import { commit, getState, setAi, setDeck, beginInteraction, endInteraction, setEditing, setPresenting, setSlide, subscribe, undo } from "../editor/store";
import { prepareBatch } from "./batch";
import { lockError, PAUSED, PRESENTING, play } from "./player";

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
  setPresenting(false);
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
    expect(ai.cursor).toMatchObject({ x: 500, y: 125, slide: getState().deck.slides[0].id, label: "label" });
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

  it("a hidden page (occluded window, locked screen) commits at once at any speed: its timers are throttled", async () => {
    setAi({ speed: "watch" });
    vi.stubGlobal("document", { visibilityState: "hidden" });
    try {
      const dry = applyOps(getState().deck, batch);
      const r = await play(batch, "label"); // no timer advanced
      if (!r.ok || !dry.ok) throw new Error("expected ok");
      expect(strip(getState().deck)).toEqual(strip(dry.deck));
      expect(getState().history.past).toHaveLength(1);
    } finally { vi.unstubAllGlobals(); }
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

  it("a stop at op 0 leaves no undo step and no applied-ops note", async () => {
    commit([{ op: "add", slide: 0, element: { type: "shape", name: "A" } }]);
    const h = getState().history;
    const p = play([{ op: "update", target: "A", props: { x: 300 } }], "label");
    setAi({ paused: true }); // during the glide before op 0
    await vi.runAllTimersAsync();
    expect(await p).toEqual({ ok: false, index: 0, message: PAUSED });
    expect(getState().history).toBe(h);
  });

  it("presenting blocks the batch before op 0", async () => {
    setPresenting(true);
    const before = getState().deck;
    expect(await run([{ op: "addSlide" }])).toEqual({ ok: false, index: 0, message: PRESENTING });
    expect(getState().deck).toBe(before);
  });

  it("pre-batch guards report op 0 without the note", async () => {
    setAi({ paused: true });
    expect(await run([{ op: "addSlide" }])).toEqual({ ok: false, index: 0, message: PAUSED });
  });

  it("empty batch leaves no undo step", async () => {
    const r = await run([]);
    expect(r.ok).toBe(true);
    expect(getState().history.past).toHaveLength(0);
  });

  it("long batches at watch speed finish within 60 s", async () => {
    commit([{ op: "add", slide: 0, element: { type: "shape", name: "A" } }]);
    setAi({ speed: "watch" });
    const ops = Array.from({ length: 300 }, (_, i) => ({ op: "update", target: "A", props: { x: i } }));
    const t0 = Date.now();
    const r = await run(ops);
    expect(r.ok).toBe(true);
    expect(Date.now() - t0).toBeLessThanOrEqual(60_000);
  });

  it("instant follows the slide the last op lands on", async () => {
    setAi({ speed: "instant" });
    await play([{ op: "addSlide" }, { op: "add", slide: 1, element: { type: "shape" } }], "label");
    expect(getState().slide).toBe(1);
    await play([{ op: "addSlide", index: 0 }], "label");
    expect(getState().slide).toBe(0);
  });

  it("duplicateSlide follows the copy", async () => {
    setAi({ speed: "instant" });
    await play([{ op: "duplicateSlide", slide: 0 }], "label");
    expect(getState().slide).toBe(1);
    setSlide(0);
    setAi({ speed: "fast" });
    await run([{ op: "duplicateSlide", slide: 1, index: 0 }]);
    expect(getState().slide).toBe(0);
    await run([{ op: "duplicateSlide", slide: 2 }]);
    expect(getState().slide).toBe(3);
  });

  it("the cursor stays on its slide when an earlier slide is inserted", async () => {
    await run(batch);
    const sid = getState().deck.slides[0].id;
    commit([{ op: "addSlide", index: 0 }]);
    expect(getState().ai.cursor?.slide).toBe(sid);
  });

  describe("job progress and outcome", () => {
    it("watch: job counts up op by op, then clears into lastJob", async () => {
      setAi({ speed: "watch", job: null, lastJob: null });
      const seen: number[] = [];
      const off = subscribe(() => {
        const { job } = getState().ai;
        if (job && job.total === 3 && job.label === "label" && seen.at(-1) !== job.done) seen.push(job.done);
      });
      const p = play(batch, "label");
      await vi.advanceTimersByTimeAsync(1);
      expect(getState().ai.job).toMatchObject({ label: "label", slide: 0, total: 3 });
      await vi.runAllTimersAsync();
      await p;
      off();
      expect(seen).toEqual([0, 1, 2, 3]);
      const { ai, history } = getState();
      expect(ai.job).toBeNull();
      expect(ai.lastJob).toMatchObject({ label: "label", changes: 3, outcome: "done" });
      expect(ai.lastJob!.history).toBe(history);
    });

    it("lastJob.history matches the state until the user commits", async () => {
      await run(batch);
      expect(getState().history).toBe(getState().ai.lastJob!.history);
      commit([{ op: "addSlide" }]);
      expect(getState().history).not.toBe(getState().ai.lastJob!.history);
    });

    it("a user commit before op 2 ends the job as interrupted after 1 change", async () => {
      setAi({ lastJob: null });
      const p = play(batch, "label");
      await vi.advanceTimersByTimeAsync(80); // op 1 applied
      commit([{ op: "addSlide" }]);
      await vi.runAllTimersAsync();
      await p;
      expect(getState().ai.job).toBeNull();
      expect(getState().ai.lastJob).toMatchObject({ outcome: "interrupted", changes: 1 });
      // The user's commit is on top of the AI's step, so undo must not be offered for the batch.
      expect(getState().history).not.toBe(getState().ai.lastJob!.history);
      expect(getState().ai.lastJob!.history).not.toBeNull();
    });

    it("pause midway ends the job as paused", async () => {
      const p = play(batch, "label");
      await vi.advanceTimersByTimeAsync(80);
      setAi({ paused: true });
      await vi.runAllTimersAsync();
      await p;
      expect(getState().ai.lastJob).toMatchObject({ outcome: "paused", changes: 1 });
    });

    it("instant: no job, lastJob records every op", async () => {
      setAi({ speed: "instant", job: null, lastJob: null });
      const jobs: unknown[] = [];
      const off = subscribe(() => void (getState().ai.job && jobs.push(getState().ai.job)));
      await play(batch, "label");
      off();
      expect(jobs).toEqual([]);
      expect(getState().ai.lastJob).toMatchObject({ label: "label", changes: batch.length, outcome: "done", history: getState().history });
    });

    it("a refused batch leaves lastJob alone", async () => {
      const last = { label: "old", changes: 1, outcome: "done" as const, history: null, at: 1 };
      setAi({ paused: true, lastJob: last });
      await run(batch);
      expect(getState().ai.lastJob).toBe(last);
      expect(getState().ai.job).toBeNull();
    });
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
    const applied = " (ops 0..0 were already applied as one undo step; read the outline before retrying)";
    const interrupted = { ok: false, index: 1, message: expect.stringMatching(/^interrupted:/) };

    it("says which ops were already applied", async () => {
      const r = await interrupt(() => setAi({ paused: true }));
      expect(r).toMatchObject({ ok: false, index: 1, message: expect.stringMatching(/^paused_by_user:/) });
      expect(!r.ok && r.message.endsWith(applied)).toBe(true);
    });

    it("user undo", async () => expect(await interrupt(undo)).toMatchObject(interrupted));
    it("user edit", async () =>
      expect(await interrupt(() => commit([{ op: "update", target: "A", props: { y: 5 } }]))).toMatchObject(interrupted));
    it("pause", async () =>
      expect(await interrupt(() => setAi({ paused: true }))).toMatchObject({
        ok: false,
        index: 1,
        message: expect.stringMatching(/^paused_by_user:/),
      }));
    it("presenting", async () =>
      expect(await interrupt(() => setPresenting(true))).toMatchObject({
        ok: false,
        index: 1,
        message: expect.stringMatching(/^presenting: the user is presenting; wait until they exit \(ops 0\.\.0/),
      }));
    it("dragging the next target", async () => {
      const r = await interrupt(() => beginInteraction("drag", [b]));
      endInteraction(getState().interaction);
      expect(r).toMatchObject({ ok: false, index: 1, message: expect.stringMatching(/^user_editing: .*'B'/) });
    });
  });
});

describe("groups", () => {
  beforeEach(() => {
    commit([
      { op: "add", slide: 0, element: { type: "shape", name: "A", x: 0, y: 0, w: 100, h: 100 } },
      { op: "add", slide: 0, element: { type: "shape", name: "B", x: 200, y: 0, w: 100, h: 100 } },
    ]);
  });

  it("a group op glides over the targets and ends on the new group, selected", async () => {
    const r = await run([{ op: "group", targets: ["A", "B"], name: "g" }]);
    expect(r.ok).toBe(true);
    const g = getState().deck.slides[0].elements[0];
    expect(getState().ai.cursor).toMatchObject({ x: 150, y: 50 });
    expect(getState().ai.selection).toEqual([g.id]);
  });

  it("refuses ops on a group whose child the user is dragging, and on a child of a dragged group", async () => {
    commit([{ op: "group", targets: ["A", "B"], name: "g" }]);
    const g = getState().deck.slides[0].elements[0];
    if (g.type !== "group") throw new Error("not a group");
    beginInteraction("drag", [g.children[0].id]);
    expect(await run([{ op: "update", target: "g", props: { x: 5 } }])).toMatchObject({ ok: false, message: expect.stringMatching(/^user_editing: .*'A'/) });
    beginInteraction("drag", [g.id]);
    expect(await run([{ op: "update", target: "B", props: { x: 5 } }])).toMatchObject({ ok: false, message: expect.stringMatching(/^user_editing: .*'g'/) });
    endInteraction(getState().interaction);
  });

  it("refuses an add into a group that is busy, or whose child is busy", async () => {
    commit([{ op: "group", targets: ["A", "B"], name: "g" }]);
    const g = getState().deck.slides[0].elements[0];
    if (g.type !== "group") throw new Error("not a group");
    const add = [{ op: "add", slide: 0, parent: "g", element: { type: "shape", name: "C" } }];
    beginInteraction("drag", [g.id]);
    expect(await run(add)).toMatchObject({ ok: false, message: expect.stringMatching(/^user_editing: .*'g'/) });
    beginInteraction("drag", [g.children[1].id]);
    expect(await run(add)).toMatchObject({ ok: false, message: expect.stringMatching(/^user_editing: .*'B'/) });
    endInteraction(getState().interaction);
    expect((await run(add)).ok).toBe(true);
  });
});

describe("locked elements", () => {
  const locked = (name: string) => `locked: '${name}' is locked by the user; leave it as is or ask the user to unlock it`;
  beforeEach(() => {
    commit([
      { op: "add", slide: 0, element: { type: "shape", name: "A", x: 0, y: 0, w: 100, h: 100, locked: true } },
      { op: "add", slide: 0, element: { type: "shape", name: "B", x: 200, y: 0, w: 100, h: 100 } },
      { op: "add", slide: 0, element: { type: "shape", name: "C", x: 400, y: 0, w: 100, h: 100 } },
      { op: "add", slide: 0, element: { type: "table", name: "T", x: 0, y: 300, locked: true } },
      { op: "addSlide" },
    ]);
  });

  it.each<[string, unknown, string]>([
    ["update", { op: "update", target: "A", props: { x: 5 } }, "A"],
    ["unlock", { op: "update", target: "A", props: { locked: false } }, "A"],
    ["delete", { op: "delete", target: "A" }, "A"],
    ["reorder", { op: "reorder", target: "A", index: 2 }, "A"],
    ["group", { op: "group", targets: ["B", "A"] }, "A"],
    ["updateCell", { op: "updateCell", target: "T", row: 0, col: 0, props: { fill: "accent1" } }, "T"],
    ["deleteSlide", { op: "deleteSlide", slide: 0 }, "A"],
  ])("refuses %s before anything changes", async (_, op, name) => {
    const before = getState().deck;
    const r = await run([{ op: "update", target: "B", props: { x: 210 } }, op]);
    expect(r).toEqual({ ok: false, index: 1, message: locked(name) });
    expect(getState().deck).toBe(before);
    expect(getState().history.past).toHaveLength(1);
  });

  it("allows locking, adding locked elements, animating and duplicating", async () => {
    const r = await run([
      { op: "update", target: "B", props: { locked: true } },
      { op: "update", target: "A", props: { locked: true } },
      { op: "add", slide: 0, element: { type: "shape", name: "D", locked: true } },
      { op: "setAnimations", slide: 0, animations: [{ target: "A", kind: "entrance", effect: "fade" }] },
      { op: "duplicateSlide", slide: 0 },
      { op: "updateSlide", slide: 0, props: { background: "surface" } },
    ]);
    expect(r.ok).toBe(true);
    expect(getState().deck.slides[0].elements.find((e) => e.name === "B")?.locked).toBe(true);
  });

  it("refuses a later op on an element the same batch locked, also instantly and after a rename", async () => {
    setAi({ speed: "instant" });
    const before = getState().deck;
    expect(await play([{ op: "update", target: "B", props: { locked: true } }, { op: "update", target: "B", props: { x: 1 } }], "l")).toEqual({ ok: false, index: 1, message: locked("B") });
    expect(await play([{ op: "update", target: "B", props: { name: "Z", locked: true } }, { op: "delete", target: "Z" }], "l")).toEqual({ ok: false, index: 1, message: locked("Z") });
    expect(getState().deck).toBe(before);
  });

  it("protects everything inside a locked group, and a group holding a locked element", async () => {
    commit([{ op: "group", targets: ["B", "C"], name: "g" }, { op: "update", target: "g", props: { locked: true } }]);
    for (const op of [
      { op: "update", target: "B", props: { x: 5 } },
      { op: "ungroup", target: "g" },
      { op: "add", slide: 0, parent: "g", element: { type: "shape" } },
      { op: "update", target: "B", props: { locked: false } },
    ])
      expect(await run([op])).toEqual({ ok: false, index: 0, message: locked("g") });
    commit([{ op: "update", target: "g", props: { locked: false } }, { op: "update", target: "C", props: { locked: true } }]);
    expect(await run([{ op: "update", target: "g", props: { x: 5 } }])).toEqual({ ok: false, index: 0, message: locked("C") });
    expect(await run([{ op: "delete", target: "g" }])).toEqual({ ok: false, index: 0, message: locked("C") });
    expect((await run([{ op: "update", target: "B", props: { x: 5 } }])).ok).toBe(true);
  });

  it("refuses a later op that reaches a locked child through its group, before anything changes", async () => {
    commit([{ op: "group", targets: ["B", "C"], name: "g" }, { op: "update", target: "C", props: { locked: true } }]);
    const before = getState().deck;
    expect(await run([{ op: "update", target: "B", props: { x: 210 } }, { op: "update", target: "A", props: { locked: true } }, { op: "ungroup", target: "g" }])).toEqual({ ok: false, index: 2, message: locked("C") });
    expect(getState().deck).toBe(before);
  });

  it("a user drag that starts mid-playback stops the batch at the op touching it", async () => {
    const c = getState().deck.slides[0].elements.find((e) => e.name === "C")!;
    const p = play([{ op: "update", target: "B", props: { x: 300 } }, { op: "update", target: "C", props: { x: 300 } }], "label");
    await vi.advanceTimersByTimeAsync(80); // op 0 applied
    beginInteraction("drag", [c.id]);
    await vi.runAllTimersAsync();
    endInteraction(getState().interaction);
    expect(await p).toMatchObject({ ok: false, index: 1, message: expect.stringMatching(/^user_editing: .*'C'/) });
  });

  it("a lock the user makes mid-playback stops the batch, and the retry is refused", async () => {
    const p = play([{ op: "update", target: "B", props: { x: 300 } }, { op: "update", target: "C", props: { x: 300 } }], "label");
    await vi.advanceTimersByTimeAsync(80); // op 0 applied
    commit([{ op: "update", target: "C", props: { locked: true } }]);
    await vi.runAllTimersAsync();
    expect(await p).toMatchObject({ ok: false, index: 1, message: expect.stringMatching(/^interrupted:/) });
    expect(getState().deck.slides[0].elements.find((e) => e.name === "C")?.x).toBe(400);
    expect(await run([{ op: "update", target: "C", props: { x: 300 } }])).toEqual({ ok: false, index: 0, message: locked("C") });
  });

  it("lockError checks against the given deck", () => {
    const op = { op: "update", target: "B", props: { x: 1 } };
    const r = applyOps(getState().deck, [{ op: "update", target: "B", props: { locked: true } }]);
    if (!r.ok) throw new Error();
    expect(lockError(prepareBatch(getState().deck, [op]).steps)).toBeNull();
    expect(lockError(prepareBatch(r.deck, [op]).steps)).toEqual({ index: 0, message: locked("B") });
  });
});
