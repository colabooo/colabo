// Minimal SpreadsheetML package (ECMA-376 Part 1 §18) so PowerPoint's "Edit Data" opens the chart's numbers:
// one sheet, inline strings (no sharedStrings, no styles part). A = categories, row 1 = series names.
import { strToU8, zipSync } from "fflate";
import type { ChartEl } from "../../core/model";
import { XML_DECL, el, esc } from "./xml";

const SML = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
/** 0 → A, 25 → Z, 26 → AA. */
export const column = (i: number): string => (i >= 26 ? column(Math.floor(i / 26) - 1) : "") + String.fromCharCode(65 + (i % 26));

const str = (ref: string, s: string) => el("c", { r: ref, t: "inlineStr" }, [el("is", {}, [el("t", {}, [esc(s)])])]);
const num = (ref: string, v: number) => el("c", { r: ref }, [el("v", {}, [String(v)])]);

export function chartWorkbook(c: ChartEl): Uint8Array {
  const header = el("row", { r: 1 }, c.series.map((s, j) => str(`${column(j + 1)}1`, s.name)));
  const rows = c.categories.map((cat, i) => el("row", { r: i + 2 }, [str(`A${i + 2}`, cat), ...c.series.map((s, j) => num(`${column(j + 1)}${i + 2}`, s.values[i]))]));
  const files: Record<string, string> = {
    "[Content_Types].xml": XML_DECL + el("Types", { xmlns: "http://schemas.openxmlformats.org/package/2006/content-types" }, [
      el("Default", { Extension: "rels", ContentType: "application/vnd.openxmlformats-package.relationships+xml" }),
      el("Default", { Extension: "xml", ContentType: "application/xml" }),
      el("Override", { PartName: "/xl/workbook.xml", ContentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml" }),
      el("Override", { PartName: "/xl/worksheets/sheet1.xml", ContentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml" }),
    ]),
    "_rels/.rels": XML_DECL + el("Relationships", { xmlns: "http://schemas.openxmlformats.org/package/2006/relationships" }, [
      el("Relationship", { Id: "rId1", Type: `${REL}/officeDocument`, Target: "xl/workbook.xml" }),
    ]),
    "xl/workbook.xml": XML_DECL + el("workbook", { xmlns: SML, "xmlns:r": REL }, [el("sheets", {}, [el("sheet", { name: "Sheet1", sheetId: 1, "r:id": "rId1" })])]),
    "xl/_rels/workbook.xml.rels": XML_DECL + el("Relationships", { xmlns: "http://schemas.openxmlformats.org/package/2006/relationships" }, [
      el("Relationship", { Id: "rId1", Type: `${REL}/worksheet`, Target: "worksheets/sheet1.xml" }),
    ]),
    "xl/worksheets/sheet1.xml": XML_DECL + el("worksheet", { xmlns: SML }, [el("sheetData", {}, [header, ...rows])]),
  };
  return zipSync(Object.fromEntries(Object.entries(files).map(([p, x]) => [p, strToU8(x)])));
}
