import { t } from "../../i18n";
import { SectionHead } from "../SectionHead";
import type { Element, ImageEl } from "../../core/model";
import { named, Select } from "../Field";
import { chooseImages, imageError } from "../images";
import { mixed, MIXED } from "../mixed";
import { Num } from "../Scrub";
import { updateEach } from "../policy";
import { useStore } from "../store";
import { Check } from "./Table";
const ZERO={l:0,t:0,r:0,b:0};
const opposite={l:"r",r:"l",t:"b",b:"t"} as const;

export function Image({els}:{els:Element[]}) {
  const busy=useStore(s=>s.imagesBusy);
  if (!els.every(e=>e.type==="image")) return null;
  const images=els as ImageEl[], fit=mixed(images.map(e=>e.fit)), shape=mixed(images.map(e=>e.mask??"rect"));
  const empty=images.every(e=>!e.assetId);
  // shortcut: numeric crop fields only; add a Figma-style crop mode when direct crop manipulation is needed.
  return <>
    <SectionHead title={t("image")} />
    <Select label={t("fit")} name={t("imageFit")} value={fit===MIXED?"":fit??""} options={named(["cover","contain","fill"] as const,v=>t(`fit.${v}`))} placeholder={t("mixed")} onChange={fit=>updateEach(els,()=>({fit}))}/>
    <div className="grid2">
      {(["l","t","r","b"] as const).map(k=><Num key={k} label={k.toUpperCase()+"%"} name={t(`crop.${k}`)} els={els}
        get={e=>((e as ImageEl).crop?.[k]??0)*100}
        set={(e,f)=>{ const c={...ZERO,...(e as ImageEl).crop}; return {crop:{...c,[k]:Math.max(0,Math.min(0.999-c[opposite[k]],f(c[k]*100)/100))}}; }}/>) }
    </div>
    <Select label={t("imageShape")} name={t("imageShapeName")} value={shape===MIXED?"":shape??""} options={named(["rect","ellipse"] as const,v=>t(`mask.${v}`))} placeholder={t("mixed")} onChange={v=>updateEach(els,()=>({mask:v==="ellipse"?v:null}))}/>
    {!empty&&<Check label={t("grayscale")} on={images.every(e=>e.grayscale)} toggle={()=>{const on=!images.every(e=>e.grayscale); updateEach(els,()=>({grayscale:on||null}));}}/>}
    <button data-native-action disabled={busy} onClick={()=>void chooseImages(images.map(e=>e.id)).catch(imageError)}>{t(empty?"chooseImage":"replaceImage")}</button>
  </>;
}
