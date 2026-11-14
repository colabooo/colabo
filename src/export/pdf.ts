// Minimal PDF 1.4 writer: one full-page JPEG (DCTDecode image XObject) per page. Pure, no DOM.
export type PdfPage = { jpeg: Uint8Array; width: number; height: number };

const latin1 = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));

export function writePdf(pages: PdfPage[], pageSize = { w: 960, h: 540 }): Uint8Array {
  const { w, h } = pageSize;
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [];
  let size = 0;
  const put = (b: Uint8Array | string) => {
    const u = typeof b === "string" ? latin1(b) : b;
    chunks.push(u);
    size += u.length;
  };
  const obj = (n: number, dict: string, stream?: Uint8Array) => {
    offsets[n] = size;
    if (!stream) return put(`${n} 0 obj\n${dict}\nendobj\n`);
    put(`${n} 0 obj\n<< ${dict ? `${dict} ` : ""}/Length ${stream.length} >>\nstream\n`);
    put(stream);
    put("\nendstream\nendobj\n");
  };

  put("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");
  const info = 3 + pages.length * 3;
  obj(1, "<< /Type /Catalog /Pages 2 0 R >>");
  obj(2, `<< /Type /Pages /Kids [${pages.map((_, i) => `${3 + i * 3} 0 R`).join(" ")}] /Count ${pages.length} >>`);
  pages.forEach((p, i) => {
    const n = 3 + i * 3;
    obj(n, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /Im0 ${n + 2} 0 R >> >> /Contents ${n + 1} 0 R >>`);
    obj(n + 1, "", latin1(`q ${w} 0 0 ${h} 0 0 cm /Im0 Do Q`));
    obj(
      n + 2,
      `/Type /XObject /Subtype /Image /Width ${p.width} /Height ${p.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode`,
      p.jpeg,
    );
  });
  obj(info, "<< /Producer (Colabo) >>");

  const xref = size;
  put(`xref\n0 ${info + 1}\n0000000000 65535 f \n`);
  for (let n = 1; n <= info; n++) put(`${String(offsets[n]).padStart(10, "0")} 00000 n \n`);
  put(`trailer\n<< /Size ${info + 1} /Root 1 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`);

  const out = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}
