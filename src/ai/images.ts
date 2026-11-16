import type { Deck } from "../core/model";
import { applyOps, findElement } from "../core/ops";
import { getAt } from "../core/tree";
import { importImage, isNetworkPath, readImagePath } from "../editor/images";

/** Resolve disk images on a private op copy, validating earlier ops before resolving later targets. */
export async function prepareImageOps(deck: Deck, ops: unknown[]): Promise<unknown[]> {
  const prepared = structuredClone(ops);
  let draft = deck;
  const load = async (value: Record<string, unknown>) => {
    if (!("path" in value)) return;
    if (typeof value.path !== "string") throw new Error("image path must be a string");
    if (isNetworkPath(value.path)) throw new Error("network and device paths are not allowed; use a local absolute path");
    value.assetId = await importImage(await readImagePath(value.path));
    delete value.path;
  };
  const element = async (value: any): Promise<void> => {
    if (!value || typeof value !== "object") return;
    if (value.type === "image") await load(value);
    if (value.type === "group" && Array.isArray(value.children)) for (const child of value.children) await element(child);
  };
  for (const [index, raw] of prepared.entries()) {
    try {
      const op = raw as any;
      if (op?.op === "add") await element(op.element);
      if (op?.op === "update" && op.props && Object.hasOwn(op.props, "path")) {
        const at = findElement(draft, op.target, op.slide);
        if (typeof at === "string") throw new Error(at);
        if (getAt(draft.slides[at.slideIndex], at.path).type !== "image") throw new Error("path replacement requires an image element");
        await load(op.props);
      }
      const r = applyOps(draft, [raw]);
      if (!r.ok) throw new Error(r.message);
      draft = r.deck;
    } catch (e) { throw new Error(`op[${index}]: ${e instanceof Error ? e.message : e}`); }
  }
  return prepared;
}
