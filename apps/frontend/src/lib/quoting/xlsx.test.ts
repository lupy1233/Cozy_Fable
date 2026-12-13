import { describe, expect, it } from 'vitest';
import {
  XlsxError,
  catalogCsvToRows,
  catalogRowsToCsv,
  columnName,
  crc32,
  excelSerialToIso,
  parseCsvRows,
  rowsToXlsx,
  unzip,
  xlsxToRows,
  zipStored,
} from './xlsx';

const enc = new TextEncoder();
const buf = (u: Uint8Array) => u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) as ArrayBuffer;

// un ZIP cu o intrare comprimata (metoda 8), ca fisierele salvate de Excel
async function zipDeflated(files: { name: string; text: string }[]): Promise<ArrayBuffer> {
  const entries: { name: Uint8Array; raw: Uint8Array; comp: Uint8Array }[] = [];
  for (const f of files) {
    const raw = enc.encode(f.text);
    const stream = new ReadableStream<Uint8Array>({ start: (c) => { c.enqueue(raw); c.close(); } }).pipeThrough(new CompressionStream('deflate-raw') as unknown as ReadableWritablePair<Uint8Array, Uint8Array>);
    entries.push({ name: enc.encode(f.name), raw, comp: new Uint8Array(await new Response(stream).arrayBuffer()) });
  }
  const parts: Uint8Array[] = [];
  const cen: Uint8Array[] = [];
  let off = 0;
  for (const e of entries) {
    const l = new Uint8Array(30 + e.name.length);
    const v = new DataView(l.buffer);
    v.setUint32(0, 0x04034b50, true);
    v.setUint16(8, 8, true);
    v.setUint32(14, crc32(e.raw), true);
    v.setUint32(18, e.comp.length, true);
    v.setUint32(22, e.raw.length, true);
    v.setUint16(26, e.name.length, true);
    l.set(e.name, 30);
    const c = new Uint8Array(46 + e.name.length);
    const cv = new DataView(c.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(10, 8, true);
    cv.setUint32(16, crc32(e.raw), true);
    cv.setUint32(20, e.comp.length, true);
    cv.setUint32(24, e.raw.length, true);
    cv.setUint16(28, e.name.length, true);
    cv.setUint32(42, off, true);
    c.set(e.name, 46);
    parts.push(l, e.comp);
    cen.push(c);
    off += l.length + e.comp.length;
  }
  const size = cen.reduce((n, c) => n + c.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, size, true);
  ev.setUint32(16, off, true);
  const all = [...parts, ...cen, end];
  const out = new Uint8Array(all.reduce((n, x) => n + x.length, 0));
  let at = 0;
  for (const x of all) {
    out.set(x, at);
    at += x.length;
  }
  return buf(out);
}

describe('OR-4 2c — Excel (XLSX) pentru preturile firmei', () => {
  it('crc32 si numele coloanelor', () => {
    expect(crc32(enc.encode('123456789'))).toBe(0xcbf43926);
    expect([0, 25, 26, 27, 701, 702].map(columnName)).toEqual(['A', 'Z', 'AA', 'AB', 'ZZ', 'AAA']);
  });

  it('exportul: CSV-ul serverului (;, virgula zecimala, apostroful de aparare) → foaie → aceleasi valori la citire', async () => {
    const csv = '\uFEFFsupplierName;supplierCode;nameRo;listPrice;currency;isActive\r\nFurnizor de probă;007;"Balama; aparentă";12,3456;RON;true\r\nAlt furnizor;\'=X1;Șină „Tandem”;1.234,5;EUR;false\r\n';
    const rows = catalogCsvToRows(csv);
    expect(rows[1]).toEqual(['Furnizor de probă', '007', 'Balama; aparentă', 12.3456, 'RON', 'true']);
    expect(rows[2]).toEqual(['Alt furnizor', '=X1', 'Șină „Tandem”', 1234.5, 'EUR', 'false']);
    const read = await xlsxToRows(buf(rowsToXlsx(rows)));
    expect(read).toEqual([
      ['supplierName', 'supplierCode', 'nameRo', 'listPrice', 'currency', 'isActive'],
      ['Furnizor de probă', '007', 'Balama; aparentă', '12.3456', 'RON', 'true'],
      ['Alt furnizor', '=X1', 'Șină „Tandem”', '1234.5', 'EUR', 'false'],
    ]);
    // si inapoi in CSV pentru previzualizare: `,` si punct zecimal, ghilimele unde trebuie
    expect(parseCsvRows(catalogRowsToCsv(read))).toEqual({ delimiter: ',', rows: read });
  });

  it('importul: fisier salvat de Excel (comprimat, cu texte comune, celule sarite, data ca numar)', async () => {
    const ab = await zipDeflated([
      { name: 'xl/workbook.xml', text: '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Preturi" sheetId="1" r:id="rId7"/></sheets></workbook>' },
      { name: 'xl/_rels/workbook.xml.rels', text: '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId7" Type="x" Target="worksheets/foaie.xml"/></Relationships>' },
      { name: 'xl/sharedStrings.xml', text: '<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><si><t>supplierName</t></si><si><t>supplierCode</t></si><si><t>listPrice</t></si><si><t>priceCheckedAt</t></si><si><r><t>Furnizor </t></r><r><t>de probă</t></r></si></sst>' },
      {
        name: 'xl/worksheets/foaie.xml',
        text: '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c><c r="D1" t="s"><v>3</v></c></row><row r="3"><c r="A3" t="s"><v>4</v></c><c r="C3"><v>12.345600000000001</v></c><c r="D3"><v>46000</v></c></row></sheetData></worksheet>',
      },
    ]);
    const rows = await xlsxToRows(ab);
    expect(rows).toEqual([
      ['supplierName', 'supplierCode', 'listPrice', 'priceCheckedAt'],
      ['Furnizor de probă', '', '12.345600000000001', '46000'],
    ]);
    expect(catalogRowsToCsv(rows)).toBe('supplierName,supplierCode,listPrice,priceCheckedAt\r\nFurnizor de probă,,12.3456,2025-12-09\r\n');
    expect(excelSerialToIso(45_658)).toBe('2025-01-01');
  });

  it('un fisier care nu e XLSX se refuza cu motiv', async () => {
    await expect(xlsxToRows(buf(enc.encode('supplierName;supplierCode\r\n')))).rejects.toBeInstanceOf(XlsxError);
    await expect(xlsxToRows(buf(zipStored([{ name: 'altceva.txt', data: enc.encode('x') }])))).rejects.toMatchObject({ reason: 'NO_SHEET' });
  });

  it('unzip citeste doar intrarile cerute', async () => {
    const z = zipStored([
      { name: 'a.xml', data: enc.encode('A') },
      { name: 'b.xml', data: enc.encode('B') },
    ]);
    const m = await unzip(buf(z), (n) => n === 'b.xml');
    expect([...m.keys()]).toEqual(['b.xml']);
    expect(new TextDecoder().decode(m.get('b.xml'))).toBe('B');
  });
});
