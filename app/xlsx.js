"use strict";
// Writes an Excel file: a ZIP archive of small XML files. No library.

const crcTable = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
function crc32(b) { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
/** files: [[name, text]] -> bytes of a ZIP without compression. */
function zip(files) {
  const enc = new TextEncoder(), parts = [], list = [];
  let at = 0;
  const bytes = (...f) => { const o = []; for (const [v, n] of f) for (let i = 0; i < n; i++) o.push((v / 256 ** i) & 255); return Uint8Array.from(o); };
  for (const [name, text] of files) {
    const n = enc.encode(name), d = enc.encode(text), same = [[20, 2], [0x800, 2], [0, 2], [0, 2], [0x5c21, 2], [crc32(d), 4], [d.length, 4], [d.length, 4], [n.length, 2], [0, 2]];
    parts.push(bytes([0x04034b50, 4], ...same), n, d);
    list.push(bytes([0x02014b50, 4], [20, 2], ...same, [0, 2], [0, 2], [0, 2], [0, 4], [at, 4]), n);
    at += 30 + n.length + d.length;
  }
  const size = list.reduce((s, b) => s + b.length, 0), all = [...parts, ...list, bytes([0x06054b50, 4], [0, 2], [0, 2], [files.length, 2], [files.length, 2], [size, 4], [at, 4], [0, 2])];
  const out = new Uint8Array(all.reduce((s, b) => s + b.length, 0));
  all.reduce((p, b) => (out.set(b, p), p + b.length), 0);
  return out;
}
const xml = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "");
const colName = (n) => { let s = ""; for (n++; n; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; };

/** sheets: [{name, cols: [width], rows: [[cell]], freeze: [cols, rows], wide}], a cell is
 *  {v: text or number, f: formula, s: style number} or null. styles: [{fill, color, bold, center, border, size, wrap}] */
function workbook(sheets, styles) {
  const uniq = (list) => { const k = [...new Set(list)]; return [k, (v) => k.indexOf(v)]; }, hex = (c) => `FF${c.replace("#", "").toUpperCase()}`;
  const [fonts, font] = uniq([fontOf({}), ...styles.map(fontOf)]), [fills, fill] = uniq(["<fill><patternFill patternType=\"none\"/></fill>", "<fill><patternFill patternType=\"gray125\"/></fill>", ...styles.map(fillOf)]);
  function fontOf(s) { return `<font>${s.bold ? "<b/>" : ""}<sz val="${s.size || 11}"/><color rgb="${hex(s.color || "#16202e")}"/><name val="Tahoma"/></font>`; }
  function fillOf(s) { return s.fill ? `<fill><patternFill patternType="solid"><fgColor rgb="${hex(s.fill)}"/><bgColor indexed="64"/></patternFill></fill>` : "<fill><patternFill patternType=\"none\"/></fill>"; }
  const edge = ["left", "right", "top", "bottom"].map((e) => `<${e} style="thin"><color rgb="FFC5CEDB"/></${e}>`).join("");
  const xf = (s) => `<xf numFmtId="0" fontId="${font(fontOf(s))}" fillId="${fill(fillOf(s))}" borderId="${s.border ? 1 : 0}" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"${s.center ? " horizontal=\"center\"" : ""}${s.wrap ? " wrapText=\"1\"" : ""}/></xf>`;
  const styleXml = `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="${fonts.length}">${fonts.join("")}</fonts><fills count="${fills.length}">${fills.join("")}</fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border>${edge}<diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${styles.length}">${styles.map(xf).join("")}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
  const sheetXml = (s) => `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView workbookViewId="0" showGridLines="0">${s.freeze ? `<pane xSplit="${s.freeze[0]}" ySplit="${s.freeze[1]}" topLeftCell="${colName(s.freeze[0])}${s.freeze[1] + 1}" activePane="bottomRight" state="frozen"/>` : ""}</sheetView></sheetViews><cols>${s.cols.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols><sheetData>${s.rows.map((row, r) => `<row r="${r + 1}"${s.height ? ` ht="${s.height}" customHeight="1"` : ""}>${row.map((c, k) => cell(c, `${colName(k)}${r + 1}`)).join("")}</row>`).join("")}</sheetData><pageMargins left="0.3" right="0.3" top="0.4" bottom="0.4" header="0.2" footer="0.2"/><pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="${s.long ? 0 : 1}"/></worksheet>`;
  const cell = (c, at) => !c ? "" : c.f ? `<c r="${at}" s="${c.s || 0}"><f>${xml(c.f)}</f><v>${c.v ?? ""}</v></c>` : typeof c.v === "number" ? `<c r="${at}" s="${c.s || 0}"><v>${c.v}</v></c>` : c.v ? `<c r="${at}" s="${c.s || 0}" t="inlineStr"><is><t xml:space="preserve">${xml(c.v)}</t></is></c>` : `<c r="${at}" s="${c.s || 0}"/>`;
  const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n', rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships", pack = "http://schemas.openxmlformats.org/package/2006";
  const names = sheets.map((s, i) => { const n = s.name.replace(/[[\]:*?/\\']/g, " ").slice(0, 31) || `${i + 1}`; return n; });
  return zip([
    ["[Content_Types].xml", `${head}<Types xmlns="${pack}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>`],
    ["_rels/.rels", `${head}<Relationships xmlns="${pack}/relationships"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ["xl/workbook.xml", `${head}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${rel}"><sheets>${names.map((n, i) => `<sheet name="${xml(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets><calcPr calcId="0" fullCalcOnLoad="1"/></workbook>`],
    ["xl/_rels/workbook.xml.rels", `${head}<Relationships xmlns="${pack}/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${rel}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${sheets.length + 1}" Type="${rel}/styles" Target="styles.xml"/></Relationships>`],
    ["xl/styles.xml", head + styleXml],
    ...sheets.map((s, i) => [`xl/worksheets/sheet${i + 1}.xml`, head + sheetXml(s)]),
  ]);
}
if (typeof module !== "undefined") module.exports = { workbook, zip, crc32 };
