import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { imageMime, inspectImage, getAsset, invalidImage, notAnImage, putAsset, type ImageMime } from "../core/assets";
import { jpegOrientation } from "../core/jpeg";
import { SLIDE_W, SLIDE_H, type Slide } from "../core/model";
import { chainOf, walk } from "../core/tree";
import { inTauri } from "../env";
import { errorText, t } from "../i18n";
import contract from "../shared/contract.json";
import { commit, getState, select, setImagesBusy, setTool } from "./store";

type Point = {x:number;y:number};
export const IMAGE_EXTENSIONS = contract.imageExtensions;
const absolute = (path:string) => /^(\/|[A-Za-z]:[\\/]|\\\\)/.test(path);
// \\host\share, \\?\, \\.\ (and their slash spellings) reach the network or raw devices; Windows reads both slashes alike.
// Only agent-supplied paths refuse them (src/ai/images.ts, src/ai/bridge.ts): the user may drop an image from a network share.
export const isNetworkPath = (path:string) => /^[\\/]{2}/.test(path);
const PATH_MIMES: Record<string, ImageMime | "image/webp"> = {png:"image/png",jpg:"image/jpeg",jpeg:"image/jpeg",gif:"image/gif",webp:"image/webp"};
const pathMime = (path:string) => PATH_MIMES[path.split(".").at(-1)!.toLowerCase()];

export async function readImagePath(path: string): Promise<Uint8Array> {
  if (!absolute(path)) throw new Error("image path must be absolute");
  const expected = pathMime(path);
  if (!expected) throw notAnImage(path);
  const bytes = new Uint8Array(await invoke<ArrayBuffer>("read_file", {path}));
  try { if (imageMime(bytes) !== expected) throw new Error(); }
  catch { throw notAnImage(path); }
  return bytes;
}

/** Decode in display orientation; bake nontrivial EXIF into PNG so app and PowerPoint share pixels. */
export async function importImage(bytes: Uint8Array): Promise<string> {
  const mime = imageMime(bytes);
  const meta = mime !== "image/webp" ? inspectImage(bytes) : null;
  // Exif we cannot read (a bad orientation entry, offsets outside its segment) is not the image: the frame and the
  // decoder are trusted, the picture baked as decoded so the app and PowerPoint show the same pixels (r3). 0: unknown.
  const orientation = mime === "image/jpeg" ? (() => { try { return jpegOrientation(bytes); } catch { return 0; } })() : 1;
  const turned = meta && { width: meta.height, height: meta.width };
  const expected = meta && (orientation >= 5 ? [turned!] : orientation ? [meta] : [meta, turned!]);
  // WHATWG ImageBitmap uses from-image; the historical none value did not disable EXIF orientation.
  const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes)], {type:mime}), {imageOrientation:"from-image"});
  try {
    if (!bitmap.width || !bitmap.height || (expected && !expected.some((e) => e.width === bitmap.width && e.height === bitmap.height))) throw invalidImage("dimensions do not match decoded pixels");
    if (mime === "image/webp" || orientation !== 1) {
      const canvas=document.createElement("canvas"); canvas.width=bitmap.width; canvas.height=bitmap.height;
      const ctx=canvas.getContext("2d"); if (!ctx) throw new Error("image conversion unavailable");
      ctx.drawImage(bitmap,0,0);
      const png=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(new Error("image conversion failed")),"image/png"));
      return await putAsset(new Uint8Array(await png.arrayBuffer()));
    }
    return await putAsset(bytes);
  } finally { bitmap.close(); }
}

const editable = () => {
  const s=getState();
  if (s.presenting || s.mode!=="single" || s.editing || s.interaction) throw new Error(t("finishEditingFirst"));
};

/** The topmost element under `p` when it is an unlocked empty image slot: a drop there fills it.
 * ponytail: unrotated boxes; a rotated slot is hit by its box, not its drawn outline. */
export function slotAt(slide: Slide, p: Point): string | undefined {
  const top = walk(slide.elements).map((n) => n.el).filter((e) => e.type !== "group" && p.x >= e.x && p.x <= e.x + e.w && p.y >= e.y && p.y <= e.y + e.h).at(-1);
  return top?.type === "image" && !top.assetId && !chainOf(slide, top.id).some((c) => c.locked) ? top.id : undefined;
}

/** Capture before even opening the dialog: a late import must never land in a different document.
 * Dropped at `point` on an empty image slot, the first image fills the slot instead of being added. */
export async function insertImages(load:()=>Promise<Uint8Array[]>, point?:Point, targets?:string[]): Promise<void> {
  if (getState().imagesBusy) throw new Error(t("imageImportBusy"));
  editable();
  const start=getState(), slide=start.deck.slides[start.slide];
  const slot=!targets && point ? slotAt(slide,point) : undefined;
  if (slot) targets=[slot];
  const selected=targets?.map(id=>walk(slide.elements).find(n=>n.el.id===id)?.el);
  if (selected?.some(e=>!e || e.type!=="image" || chainOf(slide,e.id).some(c=>c.locked))) throw new Error(t("selectUnlockedImages"));
  setImagesBusy(true);
  try {
    const bytes=await load(); if (!bytes.length) return;
    const ids=await Promise.all(bytes.map(importImage));
    const now=getState();
    if (now.deck!==start.deck || now.deck.slides[now.slide].id!==slide.id || now.scope!==start.scope) throw new Error(t("imageImportCancelled"));
    editable();
    const ops=targets ? targets.map(target=>({op:"update",target,props:{assetId:ids[0]}})) : ids.map((assetId,i)=>{
      const a=getAsset(assetId)!; const scale=Math.min(1,640/a.width,640/a.height), w=a.width*scale,h=a.height*scale;
      return {op:"add",slide:slide.id, ...(start.scope && {parent:start.scope}),element:{type:"image",assetId,w,h,x:(point?.x??(SLIDE_W-w)/2)+i*24,y:(point?.y??(SLIDE_H-h)/2)+i*24}};
    });
    const r=commit(ops); if (!r.ok) throw new Error(r.message);
    if (!targets) select(r.created);
    else if (slot) select([slot]);
    setTool("V");
  } finally { setImagesBusy(false); }
}
export const insertImageFiles = (files:File[],point?:Point) => insertImages(()=>Promise.all(files.map(async file=>new Uint8Array(await file.arrayBuffer()))),point);
export const insertImagePaths = (paths:string[],point?:Point) => insertImages(()=>Promise.all(paths.map(readImagePath)),point);

export function chooseImages(targets?:string[]): Promise<void> {
  return insertImages(async()=>{
    if (inTauri()) {
      const result=await open({multiple:!targets,filters:[{name:t("imagesFilter"),extensions:IMAGE_EXTENSIONS}]});
      const paths=typeof result==="string"?[result]:result??[];
      return Promise.all(paths.map(readImagePath));
    }
    const files=await new Promise<File[]>((resolve)=>{
      const input=document.createElement("input"); input.type="file"; input.accept=IMAGE_EXTENSIONS.map(e=>`.${e}`).join(","); input.multiple=!targets;
      input.onchange=()=>resolve(Array.from(input.files??[])); input.oncancel=()=>resolve([]); input.click();
    });
    return Promise.all(files.map(async file=>new Uint8Array(await file.arrayBuffer())));
  },undefined,targets);
}
export const imageError = (error:unknown) => window.dispatchEvent(new CustomEvent("image-error",{detail:errorText(error)}));
