import { describe, it, expect } from "vitest";
import { newDeck, newSlide, type Element, type Slide } from "../../core/model";
import { slideXml } from "./slide";
import { firstLineShift } from "./text";

const theme = newDeck().theme;
const base = { id: "e", name: "Box", x: 10, y: 20, w: 100, h: 50 };
const one = (el: Element, extra: Partial<Slide> = {}) => slideXml({ ...newSlide(), ...extra, elements: [el] }, theme);

describe("slideXml", () => {
  it("writes the background as a solid fill", () => {
    expect(one({ ...base, type: "text", paragraphs: [] }, { background: "surface" })).toContain(
      '<p:bg><p:bgPr><a:solidFill><a:schemeClr val="lt2"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>',
    );
  });

  it("writes a line's arrowheads as headEnd (its start) and tailEnd (its end), after the fill", () => {
    const ln = (arrow?: "start" | "end" | "both") => one({ ...base, type: "shape", geometry: "line", ...(arrow && { arrow }) });
    const fill = '<a:solidFill><a:schemeClr val="dk1"/></a:solidFill>', head = '<a:headEnd type="triangle" w="lg" len="lg"/>', tail = '<a:tailEnd type="triangle" w="lg" len="lg"/>';
    expect(ln("both")).toContain(`${fill}${head}${tail}</a:ln>`);
    expect(ln("start")).toContain(`${fill}${head}</a:ln>`);
    expect(ln("end")).toContain(`${fill}${tail}</a:ln>`);
    expect(ln()).not.toMatch(/headEnd|tailEnd/);
  });

  it("maps a text element to a zero-inset text box", () => {
    const x = one({
      ...base,
      type: "text",
      rotation: 30,
      verticalAlign: "middle",
      paragraphs: [{ align: "center", runs: [{ text: "Hi", bold: true, italic: true, underline: true, size: 40, color: "accent1", font: "Inter" }] }],
    });
    expect(x).toContain('<p:cNvPr id="2" name="Box"/>');
    expect(x).toContain('<a:xfrm rot="1800000"><a:off x="95250" y="190500"/><a:ext cx="952500" cy="476250"/></a:xfrm>');
    expect(x).toContain('<a:bodyPr wrap="square" lIns="0" tIns="0" rIns="0" bIns="0" anchor="ctr">');
    expect(x).toContain('<a:pPr algn="ctr" latinLnBrk="0"><a:lnSpc><a:spcPts val="3600"/></a:lnSpc></a:pPr>');
    expect(x).toContain('<a:rPr lang="en-US" sz="3000" b="1" i="1" u="sng"><a:solidFill><a:schemeClr val="accent1"/></a:solidFill><a:latin typeface="Inter"/><a:ea typeface="Pretendard"/></a:rPr><a:t>Hi</a:t>');
    expect(x).toContain("<a:noAutofit/>");
    expect(x).not.toContain("normAutofit");
  });

  it("writes a slide-number field as a live slidenum field holding the current number", () => {
    const x = one({ ...base, type: "text", paragraphs: [{ runs: [{ text: "Page " }, { text: "3", field: "slideNumber", size: 14, color: "muted" }] }] });
    expect(x).toContain('<a:t>Page </a:t></a:r><a:fld id="{5C7A2F1E-3B4D-4E8A-9C1F-6D2B8E0A4F73}" type="slidenum"><a:rPr lang="en-US" sz="1050"><a:solidFill><a:schemeClr val="dk2"/></a:solidFill><a:latin typeface="+mn-lt"/><a:ea typeface="+mn-ea"/></a:rPr><a:t>3</a:t></a:fld>');
  });

  it("writes theme-font runs with the theme's faces: a heading's Latin and Hangul weights apart, +mj-lt when it is the major font", async () => {
    const { presetTheme } = await import("../../core/themes");
    const { themeXml } = await import("./theme");
    const run = (theme: ReturnType<typeof presetTheme>, r: object) => slideXml({ ...newSlide(), elements: [{ ...base, type: "text", paragraphs: [{ runs: [{ text: "가A", ...r }] }] } as Element] }, theme);
    // A Latin-only heading over a Hangul one at their own weights (the faces noir and stone had; now set with setTheme).
    const split = (fonts: object) => ({ ...presetTheme("noir"), fonts: { body: "Pretendard", mono: "JetBrains Mono", ...fonts } }) as ReturnType<typeof presetTheme>;
    const noir = split({ heading: "Geist", headingEa: "Pretendard", headingWeight: 600, headingEaWeight: 600 });
    expect(run(noir, { font: "heading" })).toContain('<a:latin typeface="Geist SemiBold"/><a:ea typeface="Pretendard SemiBold"/>');
    expect(run(noir, { font: "heading" })).not.toContain('b="1"');
    expect(run(split({ heading: "Inter", headingEa: "Pretendard", headingWeight: 300, headingEaWeight: 500 }), { font: "heading" })).toContain('<a:latin typeface="Inter Light"/><a:ea typeface="Pretendard Medium"/>');
    expect(run(noir, { font: "mono", weight: 500 })).toContain('<a:latin typeface="JetBrains Mono Medium"/><a:ea typeface="Pretendard Medium"/>');
    expect(run(presetTheme("ink"), { font: "heading" })).toMatch(/b="1".*<a:latin typeface="\+mj-lt"\/><a:ea typeface="\+mj-ea"\/>/);
    expect(run(presetTheme("paper"), { font: "heading" })).toContain('<a:latin typeface="MaruBuri Regular"/><a:ea typeface="MaruBuri Regular"/>');
    expect(themeXml(presetTheme("paper"))).toContain('<a:majorFont><a:latin typeface="MaruBuri"/><a:ea typeface="MaruBuri"/>');
  });

  it("writes line height as exact points, letter spacing as spc and weights as static family names", () => {
    const x = one({ ...base, type: "text", paragraphs: [
      { lineHeight: 0.95, runs: [{ text: "Big", size: 96, weight: 600, tracking: -20 }] },
      { runs: [{ text: "가", size: 40, weight: 800, font: "Inter" }, { text: "b", weight: 700 }, { text: "c", font: "Paperlogy", bold: true }] },
    ] });
    // 0.95 × 96px = 91.2px, drawn whole (91px = 68.25pt); −20/1000 em of 72pt = −1.44pt = spc −144.
    expect(x).toContain('<a:lnSpc><a:spcPts val="6825"/></a:lnSpc>');
    expect(x).toContain('<a:rPr lang="en-US" sz="7200" spc="-144"><a:solidFill><a:schemeClr val="dk1"/></a:solidFill><a:latin typeface="Pretendard SemiBold"/><a:ea typeface="Pretendard SemiBold"/></a:rPr>');
    // Inter has no 800 face: CSS draws its 700 (Inter Bold); Hangul goes to Pretendard ExtraBold.
    expect(x).toContain('<a:rPr lang="ko-KR" sz="3000" b="1"><a:solidFill><a:schemeClr val="dk1"/></a:solidFill><a:latin typeface="Inter"/><a:ea typeface="Pretendard ExtraBold"/></a:rPr>');
    // 700 on the body font keeps the theme reference and b="1", as bold: true always has.
    expect(x).toContain('<a:rPr lang="en-US" sz="1800" b="1"><a:solidFill><a:schemeClr val="dk1"/></a:solidFill><a:latin typeface="+mn-lt"/><a:ea typeface="+mn-ea"/></a:rPr><a:t>b</a:t>');
    expect(x).toContain('<a:latin typeface="Paperlogy 7 Bold"/><a:ea typeface="Paperlogy 7 Bold"/></a:rPr><a:t>c</a:t>');
    expect(x).not.toMatch(/Paperlogy 7 Bold.{0,80}b="1"|b="1".{0,80}Paperlogy 7 Bold/);
  });

  it("defaults runs to 24px, text colour and the theme body font, and tags Hangul as ko-KR", () => {
    const x = one({ ...base, type: "text", paragraphs: [{ runs: [{ text: "안녕" }] }] });
    // +mn-lt / +mn-ea point at the theme's minor font, so PowerPoint's Design → Fonts can change it.
    expect(x).toContain('<a:rPr lang="ko-KR" sz="1800"><a:solidFill><a:schemeClr val="dk1"/></a:solidFill><a:latin typeface="+mn-lt"/><a:ea typeface="+mn-ea"/></a:rPr>');
    expect(x).not.toContain("Pretendard");
    expect(x).toContain('anchor="t"');
    expect(x).toContain('algn="l"');
  });

  it("writes empty paragraphs with endParaRPr only", () => {
    const x = one({ ...base, type: "text", paragraphs: [{ runs: [{ text: "", size: 32 }] }] });
    expect(x).toContain('<a:p><a:pPr algn="l" latinLnBrk="0"><a:lnSpc><a:spcPts val="2850"/></a:lnSpc></a:pPr><a:endParaRPr lang="en-US" sz="2400"/></a:p>');
    expect(x).not.toContain("<a:r>");
  });

  it("maps shapes to preset geometry with centred text", () => {
    const x = one({ ...base, type: "shape", geometry: "ellipse", fill: "#ff0000", paragraphs: [{ runs: [{ text: "A" }] }] });
    expect(x).toContain('<a:prstGeom prst="ellipse"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="FF0000"/></a:solidFill><a:ln><a:noFill/></a:ln>');
    expect(x).toContain('anchor="ctr"');
    expect(x).toContain('algn="ctr"');
  });

  it("anchors shape text by verticalAlign (middle by default), split text boxes too, lines always middle", () => {
    const text = [{ runs: [{ text: "A" }] }];
    expect(one({ ...base, type: "shape", geometry: "rect", verticalAlign: "top", paragraphs: text })).toContain('anchor="t"');
    expect(one({ ...base, type: "shape", geometry: "roundRect", verticalAlign: "bottom", paragraphs: text })).toContain('anchor="b"');
    expect(one({ ...base, type: "shape", geometry: "ellipse", verticalAlign: "top", paragraphs: text })).toContain('anchor="t"');
    expect(one({ ...base, type: "shape", geometry: "line", verticalAlign: "top", paragraphs: text })).toContain('anchor="ctr"');
  });

  it("insets stroked boxes by half the stroke so the stroke stays inside, like CSS border-box", () => {
    const x = one({ ...base, type: "shape", geometry: "rect", stroke: { color: "text", width: 4 } });
    expect(x).toContain('<a:off x="114300" y="209550"/><a:ext cx="914400" cy="438150"/>');
    expect(x).toContain('<a:noFill/><a:ln w="38100"><a:solidFill><a:schemeClr val="dk1"/></a:solidFill></a:ln>');
  });

  it("sets the roundRect corner from radius, default 16, capped at 50000", () => {
    expect(one({ ...base, type: "shape", geometry: "roundRect" })).toContain('<a:gd name="adj" fmla="val 32000"/>');
    expect(one({ ...base, type: "shape", geometry: "roundRect", radius: 100 })).toContain('<a:gd name="adj" fmla="val 50000"/>');
  });

  it("maps a line to a connector with a 2px text-coloured default stroke", () => {
    const x = one({ ...base, type: "shape", geometry: "line" });
    expect(x).toContain("<p:cxnSp>");
    expect(x).toContain('<a:prstGeom prst="line"><a:avLst/></a:prstGeom><a:ln w="19050"><a:solidFill><a:schemeClr val="dk1"/></a:solidFill></a:ln>');
  });

  it("writes a shadow as an outer shadow: blur and offset in EMU, direction clockwise from +x in 1/60000°", () => {
    const shadow = (x: number, y: number, extra: Partial<Element> = {}) =>
      one({ ...base, type: "shape", geometry: "rect", shadow: { color: "#000000", blur: 8, x, y }, ...extra } as Element);
    // 3-4-5: dist 5px, dir atan2(4, 3) = 53.13°.
    expect(shadow(3, 4)).toContain(
      '<a:ln><a:noFill/></a:ln><a:effectLst><a:outerShdw blurRad="95250" dist="47625" dir="3187806" algn="ctr" rotWithShape="0"><a:srgbClr val="000000"/></a:outerShdw></a:effectLst></p:spPr>',
    );
    expect(shadow(-4, 0)).toContain('dist="38100" dir="10800000"');
    expect(shadow(0, -4)).toContain('dist="38100" dir="16200000"');
    expect(shadow(0, 0)).toContain('dist="0" dir="0"');
    // Element opacity and the hex alpha multiply, as for fills; tokens map to theme slots.
    expect(one({ ...base, type: "shape", geometry: "ellipse", opacity: 0.5, shadow: { color: "#00000080", blur: 0, x: 0, y: 2 } })).toContain(
      '<a:outerShdw blurRad="0" dist="19050" dir="5400000" algn="ctr" rotWithShape="0"><a:srgbClr val="000000"><a:alpha val="25098"/></a:srgbClr></a:outerShdw>',
    );
    expect(one({ ...base, type: "shape", geometry: "line", shadow: { color: "accent1", blur: 4, x: 2, y: 2 } })).toContain(
      '</a:ln><a:effectLst><a:outerShdw blurRad="47625" dist="26941" dir="2700000" algn="ctr" rotWithShape="0"><a:schemeClr val="accent1"/></a:outerShdw></a:effectLst></p:spPr></p:cxnSp>',
    );
    expect(one({ ...base, type: "shape", geometry: "rect" })).not.toContain("outerShdw");
  });

  it("approximates opacity with alpha on fill, line and text", () => {
    const x = one({ ...base, type: "shape", geometry: "rect", opacity: 0.25, fill: "accent1", stroke: { color: "text", width: 1 }, paragraphs: [{ runs: [{ text: "A" }] }] });
    expect(x.match(/<a:alpha val="25000"\/>/g)).toHaveLength(3);
  });

  it("numbers shapes from 2 in element order", () => {
    const x = slideXml(
      { ...newSlide(), elements: [{ ...base, name: "a", type: "text", paragraphs: [] }, { ...base, name: "b", type: "shape", geometry: "line" }] },
      theme,
    );
    expect(x.indexOf('id="2" name="a"')).toBeLessThan(x.indexOf('id="3" name="b"'));
  });

  it("turns newlines inside a run into line breaks", () => {
    expect(one({ ...base, type: "text", paragraphs: [{ runs: [{ text: "a\nb" }] }] })).toMatch(/<a:t>a<\/a:t><\/a:r><a:br>.*<\/a:br><a:r>.*<a:t>b<\/a:t>/);
  });

  it("clamps line spacing to ST_TextSpacingPoint 0..158400", () => {
    expect(one({ ...base, type: "text", paragraphs: [{ runs: [{ text: "x", size: 5000 }] }] })).toContain('<a:spcPts val="158400"/>');
  });

  it("keeps rect and roundRect text inside the shape", () => {
    const x = one({ ...base, type: "shape", geometry: "roundRect", paragraphs: [{ runs: [{ text: "A" }] }] });
    expect(x.match(/<p:sp>/g)).toHaveLength(1);
    expect(x).toContain("<a:t>A</a:t>");
  });

  it("insets shape text by PowerPoint's default 0.1in / 0.05in, measured from the element box (stroke included)", () => {
    const text = [{ runs: [{ text: "A" }] }];
    const ins = (x: string) => /<a:bodyPr [^>]*>/.exec(x)![0];
    expect(ins(one({ ...base, type: "shape", geometry: "rect", paragraphs: text }))).toContain('lIns="91440" tIns="45720" rIns="91440" bIns="45720"');
    // The path shrinks by half the stroke, so the inset does too: the text stays 9.6 / 4.8 px from the element's edge.
    expect(ins(one({ ...base, type: "shape", geometry: "rect", stroke: { color: "text", width: 4 }, paragraphs: text }))).toContain('lIns="72390" tIns="26670" rIns="72390" bIns="26670"');
    for (const geometry of ["ellipse", "triangle"] as const)
      expect(ins(one({ ...base, type: "shape", geometry, stroke: { color: "text", width: 4 }, paragraphs: text }))).toContain('lIns="91440" tIns="45720" rIns="91440" bIns="45720"');
    // Text boxes and a line's label (centred on a possibly flat line) have none.
    for (const e of [{ ...base, type: "text" }, { ...base, type: "shape", geometry: "line" }] as const)
      expect(ins(one({ ...e, paragraphs: text } as Element))).toContain('lIns="0" tIns="0" rIns="0" bIns="0"');
  });

  it("takes PowerPoint's roundRect corner text inset (0.29289 × corner) back off the body insets", () => {
    const text = [{ runs: [{ text: "A" }] }];
    const ins = (x: string) => /<a:bodyPr [^>]*>/.exec(x)![0];
    // 100×50, corner 16 (adj 32000): PowerPoint's text rectangle starts 4.686 px in, so 9.6 / 4.8 px become 4.914 / 0.114.
    expect(ins(one({ ...base, type: "shape", geometry: "roundRect", paragraphs: text }))).toContain('lIns="46804" tIns="1084" rIns="46804" bIns="1084"');
    // Stroke 4: path 96×46, corner 14 (adj 30435) → 4.100 px; 9.6 − 2 − 4.100 and 4.8 − 2 − 4.100, the second below zero.
    expect(ins(one({ ...base, type: "shape", geometry: "roundRect", stroke: { color: "text", width: 4 }, paragraphs: text }))).toContain('lIns="33333" tIns="-12387" rIns="33333" bIns="-12387"');
  });

  it("splits ellipse and triangle text into a text box right above the shape", () => {
    for (const geometry of ["ellipse", "triangle"] as const) {
      const x = one({ ...base, type: "shape", geometry, rotation: 10, fill: "accent1", paragraphs: [{ runs: [{ text: "A" }] }] });
      const [shape, box] = x.split("</p:sp>");
      expect(shape).toContain('<p:cNvPr id="2" name="Box"/>');
      expect(shape).toContain(`prst="${geometry}"`);
      expect(shape).not.toContain("txBody");
      expect(box).toContain('<p:cNvPr id="3" name="Box text"/>');
      expect(box).toContain('<a:xfrm rot="600000"><a:off x="95250" y="190500"/><a:ext cx="952500" cy="476250"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/>');
      expect(box).toContain('anchor="ctr"');
      expect(box).toContain('algn="ctr"');
      expect(box).toContain("<a:t>A</a:t>");
    }
    expect(one({ ...base, type: "shape", geometry: "ellipse" }).match(/<p:sp>/g)).toHaveLength(1);
  });

  it("splits a labelled line into a connector and a horizontal text box over its box", () => {
    const x = one({ ...base, type: "shape", geometry: "line", rotation: 10, paragraphs: [{ runs: [{ text: "L" }] }] });
    const [line, box] = x.split("</p:cxnSp>");
    expect(line).toContain('<p:cNvPr id="2" name="Box"/>');
    expect(line).not.toContain("txBody");
    expect(box).toContain('<p:cNvPr id="3" name="Box text"/>');
    expect(box).toContain('<a:xfrm rot="600000"><a:off x="95250" y="190500"/><a:ext cx="952500" cy="476250"/></a:xfrm><a:prstGeom prst="rect">');
    expect(box).toContain("<a:t>L</a:t>");
  });

  it("gives a flat labelled line's text box at least one line of height, centred on the line", () => {
    const x = one({ ...base, h: 0, type: "shape", geometry: "line", paragraphs: [{ runs: [{ text: "L" }, { text: "M", size: 40 }] }] });
    const box = x.split("</p:cxnSp>")[1];
    // 1.2 × 40px = 48px tall, from y 20 − 24 = −4px.
    expect(box).toContain('<a:off x="95250" y="-38100"/><a:ext cx="952500" cy="457200"/>');
  });

  it("puts the transition after clrMapOvr and before timing, declaring mc/p14/p159", () => {
    const x = slideXml(
      {
        ...newSlide(),
        elements: [{ ...base, type: "text", paragraphs: [{ runs: [{ text: "A" }] }] }],
        animations: [{ id: "a", target: "e", kind: "entrance", effect: "fade", trigger: "onClick", delay: 0, duration: 500 }],
        transition: { effect: "fade", duration: 700 },
      },
      theme,
    );
    expect(x).toMatch(/<\/p:clrMapOvr><mc:AlternateContent>.*<\/mc:AlternateContent><p:timing>.*<\/p:timing><\/p:sld>$/);
    expect(x).toContain('xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:p14="http://schemas.microsoft.com/office/powerpoint/2010/main" xmlns:p159="http://schemas.microsoft.com/office/powerpoint/2015/09/main" mc:Ignorable="p14 p159"');
    expect(x).toContain('<p:spTgt spid="2"/>');
    expect(one({ ...base, type: "text", paragraphs: [] })).not.toContain("xmlns:mc");
  });

  it("targets the animated element's shape id", () => {
    const x = slideXml(
      {
        ...newSlide(),
        elements: [{ ...base, id: "a", type: "shape", geometry: "ellipse", paragraphs: [{ runs: [{ text: "t" }] }] }, { ...base, id: "b", type: "shape", geometry: "rect" }],
        animations: [{ id: "x", target: "b", kind: "entrance", effect: "fade", trigger: "onClick", delay: 0, duration: 500 }],
      },
      theme,
    );
    expect([...x.matchAll(/spTgt spid="(\d+)"/g)].map((m) => m[1])).toEqual(["4", "4"]);
  });

  it("prefixes morph-matched elements (by id), and their text boxes, with !!", () => {
    const x = slideXml(
      {
        ...newSlide(),
        elements: [
          { ...base, id: "m1", name: "m", type: "shape", geometry: "ellipse", paragraphs: [{ runs: [{ text: "t" }] }] },
          { ...base, id: "o", name: "other", type: "text", paragraphs: [] },
        ],
      },
      theme,
      new Set(["m1"]),
    );
    expect(x).toContain('name="!!m"');
    expect(x).toContain('name="!!m text"');
    expect(x).toContain('name="other"');
    expect(x.match(/!!/g)).toHaveLength(2);
  });

  it("draws no line for a stroke width of 0 or less, else uses the stroke", () => {
    expect(one({ ...base, type: "shape", geometry: "line", stroke: { color: "accent1", width: 0 } })).toContain("<a:ln><a:noFill/></a:ln>");
    expect(one({ ...base, type: "shape", geometry: "line", stroke: { color: "accent1", width: 3 } })).toContain('<a:ln w="28575"><a:solidFill><a:schemeClr val="accent1"/>');
  });

  it("drops carriage returns", () => {
    const x = one({ ...base, type: "text", paragraphs: [{ runs: [{ text: "a\r\nb\r" }] }] });
    expect(x).not.toContain("\r");
    expect(x.match(/<a:br>/g)).toHaveLength(1);
  });

  it("writes groups as p:grpSp with child offsets equal to the box, children absolute and numbered in order", () => {
    const box = (id: string, x: number): Element => ({ id, name: id, type: "shape", geometry: "rect", x, y: 0, w: 10, h: 10, fill: "#ff0000" });
    const x = slideXml(
      {
        ...newSlide(),
        elements: [
          { id: "g", name: "cards", type: "group", x: 0, y: 0, w: 30, h: 10, opacity: 0.5, children: [box("a", 0), { id: "h", name: "inner", type: "group", x: 20, y: 0, w: 10, h: 10, children: [box("b", 20)] }] },
          box("c", 50),
        ],
        animations: [{ id: "an", target: "g", kind: "entrance", effect: "fade", trigger: "onClick", delay: 0, duration: 500 }],
      },
      theme,
    );
    const xfrm = (x: number, w: number) =>
      `<a:xfrm><a:off x="${x}" y="0"/><a:ext cx="${w}" cy="95250"/><a:chOff x="${x}" y="0"/><a:chExt cx="${w}" cy="95250"/></a:xfrm>`;
    expect(x).toContain(
      `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="2" name="cards"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr>${xfrm(0, 285750)}</p:grpSpPr>` +
        `<p:sp><p:nvSpPr><p:cNvPr id="3" name="a"/>`,
    );
    expect(x).toContain(`<p:grpSp><p:nvGrpSpPr><p:cNvPr id="4" name="inner"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr>${xfrm(190500, 95250)}</p:grpSpPr><p:sp><p:nvSpPr><p:cNvPr id="5" name="b"/>`);
    expect(x).toContain('<p:cNvPr id="6" name="c"/>');
    // The group's opacity reaches its children (a group has none of its own in DrawingML).
    expect(x).toContain('<a:srgbClr val="FF0000"><a:alpha val="50000"/></a:srgbClr>');
    expect(x).toContain('<p:spTgt spid="2"/>');
    expect(x).not.toContain("<p:bldP");
  });
});

describe("PowerPoint first-line shift and ellipse light", () => {
  const p = (text: string, size: number, lineHeight: number, font?: string) => [{ lineHeight, runs: [{ text, size, ...(font && { font }) }] }];
  it("moves text set tighter than its font's line down by half the shortfall, as PowerPoint 2016 keeps the descent at the foot", () => {
    // Inter 280px at 0.9: line 252px, ascent + descent 338.8px; PowerPoint drew it 38px high (the model says 43).
    expect(firstLineShift(p("71", 280, 0.9, "Inter"), theme)).toBeCloseTo(43.4, 1);
    // Black Han Sans has a line gap: at 1.2 it is under its 1.25 line yet over ascent + descent, so it moves up.
    expect(firstLineShift(p("가나", 96, 1.2, "Black Han Sans"), theme)).toBeCloseTo(-9.5, 1);
    // A line as tall as the font's own is centred by both; fonts without vertical metrics are left alone.
    expect(firstLineShift(p("본문", 24, 1.4), theme)).toBe(0);
    expect(firstLineShift(p("x", 200, 0.9, "Paperlogy"), theme)).toBe(0);
    const x = one({ ...base, type: "text", paragraphs: p("71", 280, 0.9, "Inter") });
    expect(x).toContain(`tIns="${Math.round(43.4 * 9525)}" rIns="0" bIns="-${Math.round(43.4 * 9525)}"`);
  });
  it("writes a radial light in an ellipse as a:path shape, cutting stops past the edge to the colour there", () => {
    const x = one({ ...base, type: "shape", geometry: "ellipse", fill: { kind: "radial", stops: [{ color: "#000000", pos: 0 }, { color: "#ffffff", pos: 1 }] } });
    expect(x).toContain('<a:gs pos="0"><a:srgbClr val="000000"/></a:gs>');
    expect(x).toContain('<a:gs pos="100000"><a:srgbClr val="B4B4B4"/></a:gs></a:gsLst><a:path path="shape">');
  });
});
