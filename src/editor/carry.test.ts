// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { clearAssets, getAsset, putAsset } from "../core/assets";
import { WIDE_PNG } from "../core/fixtures/images";
import { newDeck } from "../core/model";
import { remember, staleError } from "../ai/seen";
import { prepareBatch } from "../ai/batch";
import { decodeCarried, encodeCarried } from "./carry";
import { commit, getState, markSaved, redo, setDeck, setSlide, undo } from "./store";

describe("a page reload carries the editor's state (r2: the web process is recycled between calls)", () => {
  it("brings back the deck, its undo history with the saved step, the file, the slide, the assets and what the agent read", async () => {
    setDeck(newDeck(), "/docs/talk.colabo");
    const id = await putAsset(WIDE_PNG);
    const done = (r: { ok: boolean; message?: string }) => expect(r.ok ? "" : r.message).toBe("");
    done(commit([{ op: "add", slide: 0, element: { type: "image", name: "photo", assetId: id, x: 0, y: 0, w: 640, h: 360, fit: "fill" } }]));
    done(commit([{ op: "addSlide" }]));
    markSaved("/docs/talk.colabo", getState().deck, "5:120"); // saved after two steps
    done(commit([{ op: "add", slide: 1, element: { type: "text", name: "t", x: 80, y: 80, w: 400, h: 60, paragraphs: [{ runs: [{ text: "가나다" }] }] } }]));
    done(commit([{ op: "addSlide" }]));
    undo(); // one step on the redo stack
    setSlide(1);
    remember(getState().deck.slides);
    const before = getState(), json = (d: unknown) => JSON.stringify(d);
    const bytes = encodeCarried();

    // A new page: nothing of it is left (store, assets, what the agent read).
    setDeck(newDeck(), null);
    remember([]); // a new page's reader has read nothing
    clearAssets();
    expect(getAsset(id)).toBeUndefined();
    await decodeCarried(bytes);

    const s = getState();
    expect(json(s.deck)).toBe(json(before.deck));
    expect([s.history.past.length, s.history.future.length]).toEqual([3, 1]);
    expect([s.filePath, s.fileStamp, s.dirty, s.slide, s.documentGeneration, s.documentId]).toEqual(["/docs/talk.colabo", "5:120", true, 1, before.documentGeneration, before.documentId]);
    expect(getAsset(id)?.bytes).toEqual(WIDE_PNG);
    // Slides untouched between steps stay one object, as copy-on-write left them.
    expect(s.history.past[2].slides[0]).toBe(s.deck.slides[0]);
    // Undo reaches the saved step and the document is clean there again; redo and the redo stack still work.
    undo();
    expect(getState().dirty).toBe(false);
    redo(); redo();
    expect(getState().deck.slides).toHaveLength(3);
    expect(getState().dirty).toBe(true);
    // What the agent read survives: an update to the text it saw passes, and once the user moves that text the
    // agent's update is refused as stale (a page that forgot the reads would let it overwrite the user's edit).
    undo();
    const t = getState().deck.slides[1].elements[0], agent = () => staleError(prepareBatch(getState().deck, [{ op: "update", target: t.id, props: { x: 90 } }]).steps);
    expect(agent()).toBeNull();
    commit([{ op: "update", target: t.id, props: { y: 200 } }]);
    expect(agent()?.message).toMatch(/^stale: 't' changed since you last read it/);
  });
});
