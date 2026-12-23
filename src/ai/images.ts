import type { Deck } from "../core/model";
import { findElement } from "../core/ops";
import { getAt } from "../core/tree";
import { importImage, isNetworkPath, readImagePath } from "../editor/images";
import { errorMessage } from "../i18n";
import { noFit, opAt, prepareBatch, type Step } from "./batch";

const imagePaths = (value: any): boolean =>
  !!value && typeof value === "object" &&
  ((value.type === "image" && "path" in value) || (value.type === "group" && Array.isArray(value.children) && value.children.some(imagePaths)));
// insertComponent images: each value is an asset id, "none" (removes a placed photo), else a path to import.
const ASSET_ID = /^img_[0-9a-f]{16}$/;
const slotPaths = (op: any): [string, string][] => op?.op === "insertComponent" && op.images && typeof op.images === "object"
  ? Object.entries(op.images).filter((e): e is [string, string] => typeof e[1] === "string" && !ASSET_ID.test(e[1]) && !/^\s*none\s*$/i.test(e[1])) : [];
const hasPath = (op: any) => (op?.op === "add" && imagePaths(op.element)) || (op?.op === "update" && !!op.props && Object.hasOwn(op.props, "path")) || slotPaths(op).length > 0;

/** A batch prepared against `deck`, validated and with its disk images imported (on a private op copy). Without image
 * paths it is the batch as prepared; else each op is re-prepared once its images are in, so a later op can target an
 * image an earlier one adds. Throws `op[i]: …` at the first op that cannot be imported or applied. */
export async function prepareImageOps(deck: Deck, batch: Step[]): Promise<Step[]> {
  if (!batch.some((s) => hasPath(s.op))) {
    // An insert whose text does not fit is left to prepareFitOps, which names every one; so is any error after it.
    const bad = batch.findIndex((s) => s.error !== undefined);
    if (bad >= 0 && !noFit(batch[bad].op, batch[bad].error!)) throw new Error(`${opAt(bad, batch[bad].op, deck)}: ${batch[bad].error}`);
    return batch;
  }
  const prepared = structuredClone(batch.map((s) => s.op));
  const steps: Step[] = [];
  let draft = deck, unfit = false;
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
      for (const [slot, path] of slotPaths(op)) {
        const value: Record<string, unknown> = { path };
        await load(value);
        op.images[slot] = value.assetId;
      }
      if (op?.op === "update" && op.props && Object.hasOwn(op.props, "path")) {
        const at = findElement(draft, op.target, op.slide);
        if (typeof at === "string") throw new Error(at);
        if (getAt(draft.slides[at.slideIndex], at.path).type !== "image") throw new Error("path replacement requires an image element");
        await load(op.props);
      }
      const r = prepareBatch(draft, [raw]), error = r.steps[0].error;
      if (error !== undefined && !unfit && !(unfit = noFit(raw, error))) throw new Error(error);
      steps.push(r.steps[0]);
      if (error === undefined) draft = r.deck;
    } catch (e) {
      if (!unfit) throw new Error(`${opAt(index, raw, deck)}: ${errorMessage(e)}`);
      steps.push({ ...prepareBatch(draft, [raw]).steps[0] });
    }
  }
  return steps;
}
