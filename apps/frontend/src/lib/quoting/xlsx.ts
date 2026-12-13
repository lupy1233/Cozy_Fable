// OR-4 2c — Excel (XLSX) pentru preturile firmei, fara biblioteca noua. Serverul vorbeste doar CSV (D-OR-10: orice
// import trece prin previzualizare → aplicare, `catalog-import.service.ts`); aici doar se schimba haina fisierului:
//  - exportul: CSV-ul serverului (`;`, virgula zecimala) → o foaie XLSX (preturile ca numere, restul text);
//  - importul: foaia XLSX → CSV cu `,` si punct zecimal (fara ambiguitatea „1.234” a fisierelor `;`), trimis la
//    previzualizarea obisnuita.
// Un XLSX e o arhiva ZIP de fisiere XML. Scrierea foloseste intrari nearhivate (metoda 0, fara compresie); citirea
// accepta si intrarile comprimate de Excel (metoda 8, „deflate”), prin DecompressionStream din browser.

export type Cell = string | number | boolean | null | undefined;

/* ------------------------------ CSV ------------------------------ */
// CSV mic (RFC 4180): ghilimele, ghilimele dublate, randuri noi in campuri, BOM; separatorul din antet (`;` sau `,`)
export function parseCsvRows(input: string): { delimiter: ';' | ','; rows: string[][] } {
  const text = input.replace(/^\uFEFF/, '');
  const first = text.split(/\r?\n/, 1)[0] ?? '';
  const delimiter: ';' | ',' = (first.match(/;/g)?.length ?? 0) > (first.match(/,/g)?.length ?? 0) ? ';' : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += ch;
      continue;
    }
    if (ch === '"' && field === '') quoted = true;
    else if (ch === delimiter) {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      field = '';
      if (row.some((c) => c.trim() !== '')) rows.push(row);
      row = [];
    } else field += ch;
  }
  row.push(field);
  if (row.some((c) => c.trim() !== '')) rows.push(row);
  return { delimiter, rows };
}

// CSV pentru previzualizarea serverului: `,` si punct zecimal; ghilimele cand trebuie
export function rowsToCsv(rows: Cell[][]): string {
  const cell = (v: Cell) => {
    if (v === null || v === undefined) return '';
    const s = String(v);
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return rows.map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
}

// numarul dintr-o celula a CSV-ului serverului (virgula zecimala in fisierele `;`, punct in cele `,`)
export function csvNumber(raw: string, delimiter: ';' | ','): number | null {
  const s = raw.trim();
  if (!s) return null;
  const norm = delimiter === ';' ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  return /^-?\d+(?:\.\d+)?$/.test(norm) ? Number(norm) : null;
}

// coloanele cu numere in exportul catalogului (restul ramane text, ca sa nu-l schimbe Excel: coduri cu zerouri in fata)
export const NUMERIC_COLUMNS: ReadonlySet<string> = new Set(['listPrice']);
// apostroful de aparare pus de server in fata unei celule care incepe cu = + - @ (in XLSX celula e text, nu formula)
const unguard = (v: string) => (/^'+[=+\-@\t\r]/.test(v) ? v.slice(1) : v);

export function catalogCsvToRows(csv: string): Cell[][] {
  const { delimiter, rows } = parseCsvRows(csv);
  const [header = [], ...body] = rows;
  const numeric = header.map((h) => NUMERIC_COLUMNS.has(h.trim()));
  return [header.map((h) => h.trim()), ...body.map((r) => header.map((_, i) => {
    const v = unguard(r[i] ?? '');
    if (numeric[i]) return csvNumber(v, delimiter) ?? v;
    return v;
  }))];
}

/* ------------------------------ ZIP ------------------------------ */
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
export function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// arhiva ZIP cu intrari nearhivate (metoda 0); suficienta pentru un XLSX (Excel, LibreOffice, Numbers o deschid)
export function zipStored(files: { name: string; data: Uint8Array }[]): Uint8Array {
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name);
    const crc = crc32(f.data);
    const local = new Uint8Array(30 + name.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true); // nume in UTF-8
    lv.setUint16(8, 0, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, f.data.length, true);
    lv.setUint32(22, f.data.length, true);
    lv.setUint16(26, name.length, true);
    local.set(name, 30);
    const cen = new Uint8Array(46 + name.length);
    const cv = new DataView(cen.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, f.data.length, true);
    cv.setUint32(24, f.data.length, true);
    cv.setUint16(28, name.length, true);
    cv.setUint32(42, offset, true);
    cen.set(name, 46);
    parts.push(local, f.data);
    central.push(cen);
    offset += local.length + f.data.length;
  }
  const cenSize = central.reduce((n, c) => n + c.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, cenSize, true);
  ev.setUint32(16, offset, true);
  const all = [...parts, ...central, end];
  const out = new Uint8Array(all.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of all) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

export class XlsxError extends Error {
  constructor(public readonly reason: 'NOT_XLSX' | 'NO_SHEET' | 'UNSUPPORTED' | 'TOO_LARGE') {
    super(reason);
    this.name = 'XlsxError';
  }
}

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') throw new XlsxError('UNSUPPORTED');
  const source = new ReadableStream<Uint8Array>({ start: (c) => { c.enqueue(data); c.close(); } });
  const stream = source.pipeThrough(new DecompressionStream('deflate-raw') as unknown as ReadableWritablePair<Uint8Array, Uint8Array>);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

// limita pe fisierele dezarhivate: o foaie de 5.000 de randuri are cativa MB; o „bomba” ZIP se opreste aici
const MAX_ENTRY_BYTES = 40 * 1024 * 1024;

export async function unzip(buf: ArrayBuffer, wanted: (name: string) => boolean): Promise<Map<string, Uint8Array>> {
  const bytes = new Uint8Array(buf);
  const view = new DataView(buf);
  // sfarsitul directorului central (cautat de la coada; comentariul arhivei are cel mult 64 KB)
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 65_535); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new XlsxError('NOT_XLSX');
  const count = view.getUint16(eocd + 10, true);
  let p = view.getUint32(eocd + 16, true);
  const dec = new TextDecoder();
  const out = new Map<string, Uint8Array>();
  for (let n = 0; n < count; n++) {
    if (p + 46 > bytes.length || view.getUint32(p, true) !== 0x02014b50) throw new XlsxError('NOT_XLSX');
    const method = view.getUint16(p + 10, true);
    const compSize = view.getUint32(p + 20, true);
    const size = view.getUint32(p + 24, true);
    const nameLen = view.getUint16(p + 28, true);
    const extraLen = view.getUint16(p + 30, true);
    const commentLen = view.getUint16(p + 32, true);
    const localAt = view.getUint32(p + 42, true);
    const name = dec.decode(bytes.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + commentLen;
    if (!wanted(name)) continue;
    if (size > MAX_ENTRY_BYTES) throw new XlsxError('TOO_LARGE');
    if (localAt + 30 > bytes.length || view.getUint32(localAt, true) !== 0x04034b50) throw new XlsxError('NOT_XLSX');
    const start = localAt + 30 + view.getUint16(localAt + 26, true) + view.getUint16(localAt + 28, true);
    const raw = bytes.subarray(start, start + compSize);
    if (method === 0) out.set(name, raw);
    else if (method === 8) {
      const data = await inflateRaw(raw);
      if (data.length > MAX_ENTRY_BYTES) throw new XlsxError('TOO_LARGE');
      out.set(name, data);
    } else throw new XlsxError('UNSUPPORTED');
  }
  return out;
}

/* ------------------------------ XLSX ------------------------------ */
const xmlEsc = (s: string) =>
  s
    // caracterele de control nu sunt permise in XML 1.0 (Excel refuza fisierul)
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

export function columnName(i: number): string {
  let s = '';
  let n = i + 1;
  while (n > 0) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

export function rowsToXlsx(rows: Cell[][], sheetName = 'Catalog'): Uint8Array {
  const enc = new TextEncoder();
  const sheetRows = rows
    .map((r, ri) => {
      const cells = r
        .map((v, ci) => {
          const ref = `${columnName(ci)}${ri + 1}`;
          if (v === null || v === undefined || v === '') return '';
          if (typeof v === 'number' && Number.isFinite(v)) return `<c r="${ref}"><v>${v}</v></c>`;
          return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${xmlEsc(String(v))}</t></is></c>`;
        })
        .join('');
      return `<row r="${ri + 1}">${cells}</row>`;
    })
    .join('');
  const xml = (s: string) => enc.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n${s}`);
  return zipStored([
    {
      name: '[Content_Types].xml',
      data: xml(
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>',
      ),
    },
    {
      name: '_rels/.rels',
      data: xml('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'),
    },
    {
      name: 'xl/workbook.xml',
      data: xml(
        `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${xmlEsc(sheetName.slice(0, 31))}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
      ),
    },
    {
      name: 'xl/_rels/workbook.xml.rels',
      data: xml(
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>',
      ),
    },
    {
      name: 'xl/styles.xml',
      data: xml(
        '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="1"><fill><patternFill patternType="none"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="1"><xf/></cellXfs></styleSheet>',
      ),
    },
    { name: 'xl/worksheets/sheet1.xml', data: xml(`<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${sheetRows}</sheetData></worksheet>`) },
  ]);
}

const colIndex = (ref: string): number => {
  const letters = /^[A-Z]+/.exec(ref)?.[0] ?? '';
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
};

// textul unui element XML fara spatiul de nume (Excel scrie uneori prefixe)
const byLocal = (root: Element | Document, name: string): Element[] => Array.from(root.getElementsByTagName('*')).filter((e) => e.localName === name);
const childrenByLocal = (el: Element, name: string): Element[] => Array.from(el.children).filter((e) => e.localName === name);

// Excel tine datele ca numar de zile de la 1899-12-30; coloana datei verificarii se intoarce in AAAA-LL-ZZ
export function excelSerialToIso(n: number): string {
  const ms = Math.round((n - 25_569) * 86_400_000);
  return new Date(ms).toISOString().slice(0, 10);
}
export const DATE_COLUMNS: ReadonlySet<string> = new Set(['priceCheckedAt']);

// prima foaie a fisierului → randuri de text (celulele goale = '')
export async function xlsxToRows(buf: ArrayBuffer): Promise<string[][]> {
  const files = await unzip(buf, (n) => n === 'xl/workbook.xml' || n === 'xl/_rels/workbook.xml.rels' || n === 'xl/sharedStrings.xml' || /^xl\/worksheets\/[^/]+\.xml$/.test(n));
  const dec = new TextDecoder();
  const parse = (name: string) => {
    const data = files.get(name);
    return data ? new DOMParser().parseFromString(dec.decode(data), 'application/xml') : null;
  };
  // prima foaie din registru (ordinea din workbook.xml), altfel sheet1.xml
  let sheetPath = 'xl/worksheets/sheet1.xml';
  const wb = parse('xl/workbook.xml');
  const rels = parse('xl/_rels/workbook.xml.rels');
  const firstSheet = wb ? byLocal(wb, 'sheet')[0] : undefined;
  const rid = firstSheet ? (firstSheet.getAttribute('r:id') ?? Array.from(firstSheet.attributes).find((a) => a.localName === 'id')?.value) : null;
  if (rid && rels) {
    const target = byLocal(rels, 'Relationship').find((r) => r.getAttribute('Id') === rid)?.getAttribute('Target');
    if (target) sheetPath = target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.\//, '')}`;
  }
  const sheet = parse(sheetPath) ?? parse([...files.keys()].find((n) => n.startsWith('xl/worksheets/')) ?? '');
  if (!sheet) throw new XlsxError('NO_SHEET');
  const sst = parse('xl/sharedStrings.xml');
  const shared = sst ? byLocal(sst, 'si').map((si) => byLocal(si, 't').map((t) => t.textContent ?? '').join('')) : [];
  const out: string[][] = [];
  for (const row of byLocal(sheet, 'row')) {
    const rIdx = Number(row.getAttribute('r')) - 1;
    const at = Number.isInteger(rIdx) && rIdx >= 0 ? rIdx : out.length;
    const cells: string[] = [];
    childrenByLocal(row, 'c').forEach((c, i) => {
      const ref = c.getAttribute('r');
      const ci = ref ? colIndex(ref) : i;
      const type = c.getAttribute('t');
      const v = childrenByLocal(c, 'v')[0]?.textContent ?? '';
      let text: string;
      if (type === 's') text = shared[Number(v)] ?? '';
      else if (type === 'inlineStr') text = byLocal(c, 't').map((t) => t.textContent ?? '').join('');
      else if (type === 'b') text = v === '1' ? 'true' : 'false';
      else text = v;
      while (cells.length < ci) cells.push('');
      cells[ci] = text;
    });
    while (out.length < at) out.push([]);
    out[at] = cells;
  }
  return out.filter((r) => r.some((c) => c.trim() !== ''));
}

// foaia importata → CSV pentru previzualizare; datele scrise de Excel ca numar se intorc in AAAA-LL-ZZ
export function catalogRowsToCsv(rows: string[][]): string {
  const [header = [], ...body] = rows;
  const head = header.map((h) => h.trim());
  const isDate = head.map((h) => DATE_COLUMNS.has(h));
  const isNum = head.map((h) => NUMERIC_COLUMNS.has(h));
  const width = head.length;
  return rowsToCsv([
    head,
    ...body.map((r) =>
      Array.from({ length: width }, (_, i) => {
        const v = (r[i] ?? '').trim();
        if (isDate[i] && /^\d+(?:\.\d+)?$/.test(v)) return excelSerialToIso(Number(v));
        // Excel scrie uneori 12.345600000000001: pretul are cel mult 4 zecimale (NUMERIC(12,4))
        if (isNum[i] && /^-?\d+(?:\.\d+)?(?:[eE][-+]?\d+)?$/.test(v)) return String(Math.round(Number(v) * 10_000) / 10_000);
        return v;
      }),
    ),
  ]);
}
