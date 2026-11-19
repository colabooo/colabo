// PPTX package writer. Package layout follows OPC (ECMA-376 Part 2: content types §10.1.2, relationships
// §9.3, core properties §11) and the part set PowerPoint writes for a blank 16:9 deck. Part skeletons:
// presentation 19.2.1.26, presProps 19.2.1.27, viewProps 19.2.2.18, slideMaster 19.3.1.42,
// slideLayout 19.3.1.39, tableStyles 20.1.4.2.27, extended properties Part 1 §22.2.
import { strToU8, zipSync, type Zippable } from "fflate";
import { getAsset, imageExt, referencedAssets } from "../../core/assets";
import { walk } from "../../core/tree";
import { chartWorkbook } from "./xlsx";
import { chartXml } from "./chart";
import { SLIDE_H, SLIDE_W, paintColor, type ChartEl, type Deck, type Element } from "../../core/model";
import { CLR_MAP, NS, XML_DECL, el, emu } from "./xml";
import { themeXml } from "./theme";
import { groupHeader, slideXml } from "./slide";
import { notesMasterXml, notesSlideXml } from "./notes";
import { morphPairs } from "../../motion/morph";

const PML = "application/vnd.openxmlformats-officedocument.presentationml.";
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/";
const ns = { "xmlns:a": NS.a, "xmlns:r": NS.r, "xmlns:p": NS.p };

/** Relationship part; ids are rId1.. in list order. */
const rels = (list: [type: string, target: string][]) =>
  XML_DECL +
  el(
    "Relationships",
    { xmlns: "http://schemas.openxmlformats.org/package/2006/relationships" },
    list.map(([type, target], i) => el("Relationship", { Id: `rId${i + 1}`, Type: type.includes("/") ? type : REL + type, Target: target })),
  );

const emptySpTree = () => el("p:spTree", {}, groupHeader());

/** Per slide, the ids of elements paired (by morphPairs) across a morph transition into or out of it. */
export function morphIds(deck: Deck): Set<string>[] {
  const ids = deck.slides.map(() => new Set<string>());
  deck.slides.forEach((s, i) => {
    if (i === 0 || s.transition.effect !== "morph") return;
    for (const [p, n] of morphPairs(deck.slides[i - 1], s).pairs) {
      ids[i - 1].add(p.id);
      ids[i].add(n.id);
    }
  });
  return ids;
}

/** Charts in z-order with the opacity of their groups multiplied in (DrawingML groups have none). */
const chartsOf = (els: Element[], alpha = 1): [ChartEl, number][] =>
  els.flatMap((e): [ChartEl, number][] => e.type === "group" ? chartsOf(e.children, alpha * (e.opacity ?? 1)) : e.type === "chart" ? [[e, alpha * (e.opacity ?? 1)]] : []);

export function exportPptx(deck: Deck): Uint8Array {
  const media: Record<string, Uint8Array> = {};
  const mediaNames = new Map<string, string>();
  const mimeTypes = new Map<string, string>();
  for (const id of referencedAssets(deck)) {
    const a = getAsset(id);
    if (!a) throw new Error(`no image asset '${id}'`);
    const name = `image${mediaNames.size+1}.${imageExt(a.mime)}`;
    mediaNames.set(id, name); media[`ppt/media/${name}`] = a.bytes;
    mimeTypes.set(imageExt(a.mime), a.mime);
  }
  const n = deck.slides.length;
  const hasNotes = deck.slides.some((s) => s.notes.trim());
  // [path, content type, xml]. [Content_Types].xml is built from this list and zipped first.
  const parts: [string, string, string][] = [];
  const add = (path: string, type: string, xml: string) => parts.push([path, type, xml]);

  add(
    "_rels/.rels",
    "",
    rels([
      ["officeDocument", "ppt/presentation.xml"],
      ["http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties", "docProps/core.xml"],
      ["extended-properties", "docProps/app.xml"],
    ]),
  );
  add(
    "docProps/core.xml",
    "application/vnd.openxmlformats-package.core-properties+xml",
    XML_DECL +
      el("cp:coreProperties", {
        "xmlns:cp": "http://schemas.openxmlformats.org/package/2006/metadata/core-properties",
        "xmlns:dc": "http://purl.org/dc/elements/1.1/",
        "xmlns:dcterms": "http://purl.org/dc/terms/",
        "xmlns:xsi": "http://www.w3.org/2001/XMLSchema-instance",
      }),
  );
  add(
    "docProps/app.xml",
    "application/vnd.openxmlformats-officedocument.extended-properties+xml",
    XML_DECL +
      el("Properties", { xmlns: "http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" }, [
        el("Application", {}, ["Colabo"]),
        el("Slides", {}, [String(n)]),
      ]),
  );

  // presentation.xml rels: master, slides, [notes master], props, theme.
  const slideRel = (i: number) => `rId${i + 2}`;
  const after = [
    ...(hasNotes ? ([["notesMaster", "notesMasters/notesMaster1.xml"]] as [string, string][]) : []),
    ["presProps", "presProps.xml"],
    ["viewProps", "viewProps.xml"],
    ["theme", "theme/theme1.xml"],
    ["tableStyles", "tableStyles.xml"],
  ] as [string, string][];
  add(
    "ppt/presentation.xml",
    PML + "presentation.main+xml",
    XML_DECL +
      el("p:presentation", ns, [
        el("p:sldMasterIdLst", {}, [el("p:sldMasterId", { id: 2147483648, "r:id": "rId1" })]),
        hasNotes && el("p:notesMasterIdLst", {}, [el("p:notesMasterId", { "r:id": `rId${n + 2}` })]),
        el("p:sldIdLst", {}, deck.slides.map((_, i) => el("p:sldId", { id: 256 + i, "r:id": slideRel(i) }))),
        el("p:sldSz", { cx: emu(SLIDE_W), cy: emu(SLIDE_H) }),
        el("p:notesSz", { cx: 6858000, cy: 9144000 }),
      ]),
  );
  add(
    "ppt/_rels/presentation.xml.rels",
    "",
    rels([["slideMaster", "slideMasters/slideMaster1.xml"], ...deck.slides.map((_, i): [string, string] => ["slide", `slides/slide${i + 1}.xml`]), ...after]),
  );
  add("ppt/presProps.xml", PML + "presProps+xml", XML_DECL + el("p:presentationPr", ns));
  add("ppt/viewProps.xml", PML + "viewProps+xml", XML_DECL + el("p:viewPr", ns));
  add(
    "ppt/tableStyles.xml",
    PML + "tableStyles+xml",
    XML_DECL + el("a:tblStyleLst", { "xmlns:a": NS.a, def: "{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}" }),
  );
  add("ppt/theme/theme1.xml", "application/vnd.openxmlformats-officedocument.theme+xml", themeXml(deck.theme));

  add(
    "ppt/slideMasters/slideMaster1.xml",
    PML + "slideMaster+xml",
    XML_DECL +
      el("p:sldMaster", ns, [
        el("p:cSld", {}, [el("p:bg", {}, [el("p:bgRef", { idx: 1001 }, [el("a:schemeClr", { val: "bg1" })])]), emptySpTree()]),
        el("p:clrMap", CLR_MAP),
        el("p:sldLayoutIdLst", {}, [el("p:sldLayoutId", { id: 2147483649, "r:id": "rId1" })]),
        el("p:txStyles", {}, [el("p:titleStyle"), el("p:bodyStyle"), el("p:otherStyle")]),
      ]),
  );
  add(
    "ppt/slideMasters/_rels/slideMaster1.xml.rels",
    "",
    rels([
      ["slideLayout", "../slideLayouts/slideLayout1.xml"],
      ["theme", "../theme/theme1.xml"],
    ]),
  );
  add(
    "ppt/slideLayouts/slideLayout1.xml",
    PML + "slideLayout+xml",
    XML_DECL +
      el("p:sldLayout", { ...ns, type: "blank", preserve: 1 }, [
        el("p:cSld", { name: "Blank" }, [emptySpTree()]),
        el("p:clrMapOvr", {}, [el("a:masterClrMapping")]),
      ]),
  );
  add("ppt/slideLayouts/_rels/slideLayout1.xml.rels", "", rels([["slideMaster", "../slideMasters/slideMaster1.xml"]]));

  let chartN = 0;
  const morph = morphIds(deck);
  deck.slides.forEach((s, i) => {
    const k = i + 1;
    const notes = s.notes.trim() ? s.notes : "";
    const imageIds = [...new Set(walk(s.elements).flatMap(({el}) => el.type === "image" && el.assetId ? [el.assetId] : []))];
    const first = notes ? 3 : 2;
    const images = new Map(imageIds.map((id,j) => [id, `rId${j+first}`]));
    const charts = chartsOf(s.elements).map(([c, alpha]) => ({ c, alpha, n: ++chartN }));
    const chartRels = new Map(charts.map(({ c }, j) => [c.id, `rId${imageIds.length + j + first}`]));
    add(`ppt/slides/slide${k}.xml`, PML + "slide+xml", slideXml(s, deck.theme, morph[i], images, chartRels));
    add(
      `ppt/slides/_rels/slide${k}.xml.rels`,
      "",
      rels([["slideLayout", "../slideLayouts/slideLayout1.xml"], ...(notes ? [["notesSlide", `../notesSlides/notesSlide${k}.xml`] as [string, string]] : []), ...imageIds.map((id): [string,string] => ["image", `../media/${mediaNames.get(id)}`]), ...charts.map(({ n }): [string, string] => ["chart", `../charts/chart${n}.xml`])]),
    );
    for (const { c, alpha, n } of charts) {
      add(`ppt/charts/chart${n}.xml`, "application/vnd.openxmlformats-officedocument.drawingml.chart+xml", chartXml(c, deck.theme, alpha, typeof s.background === "string" ? s.background : paintColor(deck.theme, s.background)));
      add(`ppt/charts/_rels/chart${n}.xml.rels`, "", rels([["package", `../embeddings/Microsoft_Excel_Worksheet${n}.xlsx`]]));
      media[`ppt/embeddings/Microsoft_Excel_Worksheet${n}.xlsx`] = chartWorkbook(c);
    }
    if (!notes) return;
    add(`ppt/notesSlides/notesSlide${k}.xml`, PML + "notesSlide+xml", notesSlideXml(notes));
    add(
      `ppt/notesSlides/_rels/notesSlide${k}.xml.rels`,
      "",
      rels([
        ["notesMaster", "../notesMasters/notesMaster1.xml"],
        ["slide", `../slides/slide${k}.xml`],
      ]),
    );
  });

  if (hasNotes) {
    add("ppt/notesMasters/notesMaster1.xml", PML + "notesMaster+xml", notesMasterXml());
    add("ppt/notesMasters/_rels/notesMaster1.xml.rels", "", rels([["theme", "../theme/theme2.xml"]]));
    add("ppt/theme/theme2.xml", "application/vnd.openxmlformats-officedocument.theme+xml", themeXml(deck.theme));
  }

  const contentTypes =
    XML_DECL +
    el("Types", { xmlns: "http://schemas.openxmlformats.org/package/2006/content-types" }, [
      el("Default", { Extension: "rels", ContentType: "application/vnd.openxmlformats-package.relationships+xml" }),
      el("Default", { Extension: "xml", ContentType: "application/xml" }),
      ...[...mimeTypes].map(([Extension, ContentType]) => el("Default", { Extension, ContentType })),
      ...(chartN ? [el("Default", { Extension: "xlsx", ContentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" })] : []),
      ...parts.filter(([, type]) => type).map(([path, type]) => el("Override", { PartName: `/${path}`, ContentType: type })),
    ]);
  // Images and embedded workbooks are compressed already: stored, so export does not deflate them again.
  const stored: Zippable = Object.fromEntries(Object.entries(media).map(([p, bytes]) => [p, [bytes, { level: 0 }]]));
  return zipSync({ "[Content_Types].xml": strToU8(contentTypes), ...stored, ...Object.fromEntries(parts.map(([p, , xml]) => [p, strToU8(xml)])) });
}
