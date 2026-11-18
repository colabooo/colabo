// Notes master (ECMA-376 Part 1, 19.3.1.27) and notes slide (19.3.1.26). Placeholder geometry is the
// one PowerPoint writes for a 16:9 deck's portrait notes page (notesSz 6858000 × 9144000): slide image
// above, body below. Notes slides leave spPr empty and inherit it from the master.
import { CLR_MAP, NS, XML_DECL, el, esc } from "./xml";
import { groupHeader } from "./slide";
import { lang } from "./text";

const placeholder = (id: number, name: string, ph: Record<string, string | number>, spPr: string, body?: string) =>
  el("p:sp", {}, [el("p:nvSpPr", {}, [el("p:cNvPr", { id, name }), el("p:cNvSpPr"), el("p:nvPr", {}, [el("p:ph", ph)])]), spPr, body]);

const box = (x: number, y: number, cx: number, cy: number) =>
  el("p:spPr", {}, [el("a:xfrm", {}, [el("a:off", { x, y }), el("a:ext", { cx, cy })]), el("a:prstGeom", { prst: "rect" }, [el("a:avLst")])]);

const SLD_IMG = { type: "sldImg", idx: 2 };
const BODY = { type: "body", idx: 1 };
const ns = { "xmlns:a": NS.a, "xmlns:r": NS.r, "xmlns:p": NS.p };

export function notesMasterXml(): string {
  const emptyBody = el("p:txBody", {}, [el("a:bodyPr"), el("a:lstStyle"), el("a:p")]);
  return (
    XML_DECL +
    el("p:notesMaster", ns, [
      el("p:cSld", {}, [
        el("p:spTree", {}, [
          ...groupHeader(),
          placeholder(2, "Slide Image Placeholder 1", SLD_IMG, box(685800, 1143000, 5486400, 3086100)),
          placeholder(3, "Notes Placeholder 2", BODY, box(685800, 4400550, 5486400, 3600450), emptyBody),
        ]),
      ]),
      el("p:clrMap", CLR_MAP),
    ])
  );
}

export function notesSlideXml(notes: string): string {
  const paras = notes.replace(/\r/g, "").split("\n").map((line) =>
    el("a:p", {}, [line ? el("a:r", {}, [el("a:rPr", { lang: lang(line), sz: 1200 }), el("a:t", {}, [esc(line)])]) : el("a:endParaRPr", { lang: lang(line), sz: 1200 })]),
  );
  return (
    XML_DECL +
    el("p:notes", ns, [
      el("p:cSld", {}, [
        el("p:spTree", {}, [
          ...groupHeader(),
          placeholder(2, "Slide Image Placeholder 1", SLD_IMG, el("p:spPr")),
          placeholder(3, "Notes Placeholder 2", BODY, el("p:spPr"), el("p:txBody", {}, [el("a:bodyPr"), el("a:lstStyle"), ...paras])),
        ]),
      ]),
      el("p:clrMapOvr", {}, [el("a:masterClrMapping")]),
    ])
  );
}
