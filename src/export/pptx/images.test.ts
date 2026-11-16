import { expect, it } from "vitest";
import { unzipSync, strFromU8 } from "fflate";
import { imageContentBox, imageSourceRect } from "../../core/image";
import { putAsset } from "../../core/assets";
import { WIDE_PNG, TALL_PNG, WIDE_JPEG, WIDE_GIF } from "../../core/fixtures/images";
import { newDeck, type ImageEl } from "../../core/model";
import { newChart } from "../../core/chart";
import { exportPptx } from "./package";

it("cover crops the long axis; contain pads the short axis with negative srcRect", () => {
  const image = {w:100,h:100,fit:"cover" as const};
  expect(imageSourceRect(image,{width:200,height:100})).toEqual({l:0.25,t:0,r:0.25,b:0});
  expect(imageSourceRect(image,{width:100,height:200})).toEqual({l:0,t:0.25,r:0,b:0.25});
  expect(imageSourceRect({...image,fit:"contain"},{width:200,height:100})).toEqual({l:0,t:-0.5,r:0,b:-0.5});
  expect(imageSourceRect({...image,fit:"contain"},{width:100,height:200})).toEqual({l:-0.5,t:0,r:-0.5,b:0});
  const crop = {l:0.1,t:0.2,r:0.3,b:0.1};
  expect(imageSourceRect({...image,fit:"fill",crop},{width:200,height:100})).toEqual(crop);
});
it("writes shared media, per-slide relationships, content types, crop, rotation and opacity", async () => {
  const assetId = await putAsset(WIDE_PNG); await putAsset(TALL_PNG);
  const image: ImageEl = {id:"i",name:"photo",type:"image",assetId,fit:"cover",x:10,y:20,w:100,h:100,rotation:15,opacity:0.4};
  const deck = newDeck(); deck.slides[0].elements=[image,{...image,id:"i2"}];
  deck.slides.push({...deck.slides[0],id:"s2",notes:"notes"});
  const files=unzipSync(exportPptx(deck));
  expect(Object.keys(files).filter(p=>p.startsWith("ppt/media/"))).toEqual(["ppt/media/image1.png"]);
  expect(files["ppt/media/image1.png"]).toEqual(WIDE_PNG);
  const xml=strFromU8(files["ppt/slides/slide1.xml"]);
  expect(xml.match(/<p:pic>/g)).toHaveLength(2);
  expect(xml).toContain('<a:srcRect l="25000" t="0" r="25000" b="0"/>');
  expect(xml).toContain('rot="900000"'); expect(xml).toContain('<a:alphaModFix amt="40000"/>');
  expect(strFromU8(files["ppt/slides/_rels/slide1.xml.rels"])).toContain('Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/image1.png"');
  expect(strFromU8(files["ppt/slides/_rels/slide2.xml.rels"])).toContain('Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image"');
  expect(strFromU8(files["[Content_Types].xml"])).toContain('<Default Extension="png" ContentType="image/png"/>');
});

it("preserves JPEG and GIF bytes with their own media types", async () => {
  const ids=await Promise.all([putAsset(WIDE_JPEG),putAsset(WIDE_GIF)]);
  const deck=newDeck();
  deck.slides[0].elements=ids.map((assetId,i)=>({type:"image",id:`i${i}`,name:`photo${i}`,assetId,fit:"fill",x:0,y:0,w:160,h:80}));
  const files=unzipSync(exportPptx(deck)), types=strFromU8(files["[Content_Types].xml"]);
  expect(files["ppt/media/image1.jpeg"]).toEqual(WIDE_JPEG);
  expect(files["ppt/media/image2.gif"]).toEqual(WIDE_GIF);
  expect(types).toContain('Extension="jpeg" ContentType="image/jpeg"');
  expect(types).toContain('Extension="gif" ContentType="image/gif"');
});
// Compression method (0 stored, 8 deflate) of each entry, from the zip's local file headers.
const methods = (zip: Uint8Array) => {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength), out: Record<string, number> = {};
  for (let at = 0; view.getUint32(at, true) === 0x04034b50; ) {
    const n = view.getUint16(at + 26, true), extra = view.getUint16(at + 28, true);
    out[strFromU8(zip.subarray(at + 30, at + 30 + n))] = view.getUint16(at + 8, true);
    at += 30 + n + extra + view.getUint32(at + 18, true);
  }
  return out;
};
it("stores already-compressed media and workbooks without deflating them again; XML is deflated", async () => {
  const assetId = await putAsset(WIDE_JPEG), deck = newDeck();
  deck.slides[0].elements = [{ type: "image", id: "i", name: "photo", assetId, fit: "fill", x: 0, y: 0, w: 160, h: 80 }, { ...newChart(), id: "c", name: "chart", x: 0, y: 200 }];
  const m = methods(exportPptx(deck));
  expect(m["ppt/media/image1.jpeg"]).toBe(0);
  expect(m["ppt/embeddings/Microsoft_Excel_Worksheet1.xlsx"]).toBe(0);
  expect(m["ppt/slides/slide1.xml"]).toBe(8);
});
it("keeps cropped contain pixels clipped while centering the smaller picture", async () => {
  const crop={l:0.5,t:0,r:0,b:0};
  expect(imageSourceRect({w:320,h:160,fit:"contain",crop},{width:160,height:80})).toEqual(crop);
  expect(imageContentBox({w:320,h:160,fit:"contain",crop},{width:160,height:80})).toEqual({x:80,y:0,w:160,h:160});
  expect(imageContentBox({w:160,h:320,fit:"contain",crop:{l:0,t:0.5,r:0,b:0}},{width:80,height:160})).toEqual({x:0,y:80,w:160,h:160});
  const assetId=await putAsset(WIDE_PNG);
  const image:ImageEl={id:"cropped",name:"cropped",type:"image",assetId,fit:"contain",crop,x:10,y:20,w:320,h:160,rotation:15,opacity:0.4};
  const deck=newDeck(); deck.slides[0].elements=[image];
  const files=unzipSync(exportPptx(deck)),xml=strFromU8(files["ppt/slides/slide1.xml"]);
  expect(xml).toContain('<a:srcRect l="50000" t="0" r="0" b="0"/>');
  expect(xml).toContain('<a:xfrm rot="900000"><a:off x="857250" y="190500"/><a:ext cx="1524000" cy="1524000"/>');
  expect(xml).toContain('<a:alphaModFix amt="40000"/>');
});
