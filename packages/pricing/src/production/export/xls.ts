/* Productie: un fisier .xls adevarat (Excel 97-2003: BIFF8 intr-un fisier compus OLE2), scris octet cu octet.
   Fara dependente si fara API de Node (doar Uint8Array si DataView): merge la fel pe server si in browser.
   Aceleasi randuri dau mereu aceiasi octeti: nu se scrie nicio data si niciun nume de om.

   Celulele: numar → numar (NUMBER), text → text (LABELSST), gol → nicio celula.
   Textul nu poate deveni formula: formula e alt fel de inregistrare (FORMULA 0x0006), pe care fisierul nu o scrie niciodata.
   De aceea textul se scrie exact, FARA apostrof in fata („=1+1” ramane „=1+1”); formatul „@” il tine text si dupa F2 + Enter.
   Verificat: Excel 365 il deschide fara reparare, driverul Jet din Windows citeste aceleasi valori. Importul in Cut Rite: neincercat. */

export type XlsCell = string | number | null | undefined;
export interface XlsSheet {
  /** numele foii: 1…31 de semne */
  sheetName?: string;
  rows: readonly (readonly XlsCell[])[];
  /** latimea coloanelor, in semne; lipsa sau 0 = cea obisnuita */
  widths?: readonly number[];
}

/* ------------------------------ octeti (toti little-endian) ------------------------------ */
const bytes = (size: number, fill: (d: DataView, b: Uint8Array) => void): Uint8Array => { const b = new Uint8Array(size); fill(new DataView(b.buffer), b); return b; };
const u16s = (...v: number[]): Uint8Array => bytes(v.length * 2, (d) => v.forEach((x, i) => d.setUint16(i * 2, x, true)));
const join = (parts: readonly Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
};

/* ------------------------------ BIFF8 ------------------------------ */
const MAX_RECORD = 8224;                         // cel mult atatia octeti de date intr-o inregistrare; restul in CONTINUE
const MAX_ROWS = 65536, MAX_COLS = 256, MAX_TEXT = 32767;

/* o inregistrare: u16 id, u16 lungime, datele */
const record = (id: number, data: Uint8Array = new Uint8Array(0)): Uint8Array => {
  if (data.length > MAX_RECORD) throw new Error(`xls: inregistrarea 0x${id.toString(16)} are ${data.length} octeti`);
  return join([u16s(id, data.length), data]);
};

/* text BIFF8: [lungimea in semne: u8 sau u16] [u8 steag] [semnele]. Steagul 0 = cate un octet (semnele U+0000…U+00FF: â, î, Ø),
   1 = cate doi octeti UTF-16LE (ă, ș, ț, „). Lungimea se numara in unitati UTF-16, exact ca text.length din JS */
function unicodeText(text: string, lengthBytes: 1 | 2): Uint8Array {
  const n = text.length;
  if (n > (lengthBytes === 1 ? 255 : MAX_TEXT)) throw new Error(`xls: text prea lung (${n} semne)`);
  let wide = false;
  for (let i = 0; i < n; i++) if (text.charCodeAt(i) > 0xff) { wide = true; break; }
  return bytes(lengthBytes + 1 + n * (wide ? 2 : 1), (d) => {
    if (lengthBytes === 1) d.setUint8(0, n); else d.setUint16(0, n, true);
    d.setUint8(lengthBytes, wide ? 1 : 0);
    for (let i = 0; i < n; i++) if (wide) d.setUint16(lengthBytes + 1 + i * 2, text.charCodeAt(i), true); else d.setUint8(lengthBytes + 1 + i, text.charCodeAt(i));
  });
}

const GLOBALS = 0x0005, SHEET = 0x0010;
/* versiunea BIFF8, felul, build + anul Excel 97; steagurile: salvat pe Windows (biti 0 si 3); cea mai veche versiune care il citeste: 6 */
const bof = (kind: number): Uint8Array => record(0x0809, bytes(16, (d) => {
  d.setUint16(0, 0x0600, true); d.setUint16(2, kind, true); d.setUint16(4, 0x0dbb, true); d.setUint16(6, 0x07cc, true); d.setUint32(8, 0x00000009, true); d.setUint32(12, 0x00000006, true);
}));
const eof = (): Uint8Array => record(0x000a);

/* fontul: inaltimea in 1/20 puncte (Arial 10 = 200), fara stil, culoare automata, greutate 400, familia 2 (Swiss), set ANSI */
const font = (name: string, points: number): Uint8Array => record(0x0031, join([
  bytes(14, (d) => { d.setUint16(0, points * 20, true); d.setUint16(4, 0x7fff, true); d.setUint16(6, 400, true); d.setUint8(11, 2); }), unicodeText(name, 1),
]));
/* XF: font, format de numar, steaguri + parinte, aliniere (jos), folosit, chenare, umplere (culorile automate 64 / 65) */
const xf = (fontIndex: number, format: number, flags: number, used: number): Uint8Array => record(0x00e0, bytes(20, (d) => {
  d.setUint16(0, fontIndex, true); d.setUint16(2, format, true); d.setUint16(4, flags, true); d.setUint8(6, 0x20); d.setUint8(9, used); d.setUint16(18, 0x20c0, true);
}));
const STYLE_XF = 0xfff5, CELL_XF = 0x0001;       // stil: blocat + fStyle + parinte 0xFFF; celula: blocata, parinte 0
const GENERAL = 0, TEXT = 49;                    // formatele „General” si „@” sunt din fabrica: nu cer inregistrarea FORMAT
const XF_NUMBER = 15, XF_TEXT = 21;              // indicii din lista de mai jos

/* cele 21 de XF pe care le are orice registru Excel, in ordinea lui, apoi al nostru pentru text. Sub 16 XF, Excel refuza fisierul */
const formats = (): Uint8Array[] => [
  xf(0, GENERAL, STYLE_XF, 0),
  ...[1, 1, 2, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0].map((f) => xf(f, GENERAL, STYLE_XF, 0xf4)),
  xf(0, GENERAL, CELL_XF, 0),
  ...[43, 41, 44, 42, 9].map((f) => xf(1, f, STYLE_XF, 0xf8)),
  xf(0, TEXT, CELL_XF, 0x04),
];
/* stilurile din fabrica: XF-ul, felul (0 Normal, 3 virgula, 6, 4 moneda, 7, 5 procent), nivelul 255 */
const styles = (): Uint8Array[] => [[0, 0], [16, 3], [17, 6], [18, 4], [19, 7], [20, 5]].map(([x, kind]) => record(0x0293, bytes(4, (d) => { d.setUint16(0, 0x8000 | x, true); d.setUint8(2, kind); d.setUint8(3, 0xff); })));

/* tabelul de texte: cate folosiri, cate texte diferite, apoi textele. Peste 8224 de octeti continua in CONTINUE; o continuare
   incepe mereu cu un text nou, deci niciun text nu se rupe (altfel ar trebui repetat steagul lui) */
function textTable(texts: readonly string[], uses: number): Uint8Array[] {
  const head = bytes(8, (d) => { d.setUint32(0, uses, true); d.setUint32(4, texts.length, true); });
  const out: Uint8Array[][] = [];
  let parts = [head], size = head.length;
  for (const text of texts) {
    const b = unicodeText(text, 2);
    if (b.length > MAX_RECORD) throw new Error(`xls: text prea lung pentru o inregistrare (${text.length} semne)`);
    if (size + b.length > MAX_RECORD) { out.push(parts); parts = []; size = 0; }
    parts.push(b); size += b.length;
  }
  out.push(parts);
  return out.map((p, i) => record(i === 0 ? 0x00fc : 0x003c, join(p)));
}

/* numele foii: 1…31 de semne, fara : \ / ? * [ ] si fara apostrof la capete (regulile Excel) */
function checkSheetName(name: string): void {
  if (!name || name.length > 31 || /[:\\/?*[\]\u0000-\u001f]/.test(name) || name.startsWith("'") || name.endsWith("'")) throw new Error(`xls: nume de foaie nepermis: ${JSON.stringify(name)}`);
}

/* fluxul „Workbook”: intai partea comuna (globals), apoi foaia */
function workbookStream({ sheetName = 'Sheet1', rows, widths = [] }: XlsSheet): Uint8Array {
  checkSheetName(sheetName);
  if (rows.length > MAX_ROWS) throw new Error(`xls: prea multe randuri (${rows.length})`);
  const texts: string[] = [], indexOf = new Map<string, number>(), cells: { first: number; last: number; own: Uint8Array[] }[] = [];
  let uses = 0, columns = 0;
  rows.forEach((row, r) => {
    if (row.length > MAX_COLS) throw new Error(`xls: prea multe coloane (${row.length})`);
    const own: Uint8Array[] = [];
    let first = -1, last = -1;
    row.forEach((v, c) => {
      if (v === null || v === undefined || v === '') return;
      if (first < 0) first = c;
      last = c;
      if (typeof v === 'number') {
        if (!Number.isFinite(v)) throw new Error(`xls: numar nevalid la randul ${r + 1}, coloana ${c + 1}`);
        own.push(record(0x0203, bytes(14, (d) => { d.setUint16(0, r, true); d.setUint16(2, c, true); d.setUint16(4, XF_NUMBER, true); d.setFloat64(6, v === 0 ? 0 : v, true); })));
        return;
      }
      if (typeof v !== 'string') throw new Error(`xls: celula nu e nici numar, nici text la randul ${r + 1}, coloana ${c + 1}`);
      const known = indexOf.get(v), i = known ?? texts.length;
      if (known === undefined) { texts.push(v); indexOf.set(v, i); }
      uses += 1;
      own.push(record(0x00fd, bytes(10, (d) => { d.setUint16(0, r, true); d.setUint16(2, c, true); d.setUint16(4, XF_TEXT, true); d.setUint32(6, i, true); })));
    });
    columns = Math.max(columns, last + 1);
    cells.push({ first: Math.max(0, first), last: last + 1, own });
  });

  const globals = (sheetAt: number): Uint8Array[] => [
    bof(GLOBALS),
    record(0x0042, u16s(1200)),                                                   // CODEPAGE: UTF-16
    record(0x003d, u16s(0, 0, 0x4000, 0x2000, 0x0038, 0, 0, 1, 600)),             // WINDOW1: fara ea Excel refuza fisierul
    record(0x0022, u16s(0)),                                                      // DATE1904: nu
    font('Arial', 10), font('Arial', 10), font('Arial', 10), font('Arial', 10),   // fonturile 0…3; indicele 4 nu exista in BIFF
    ...formats(), ...styles(),
    record(0x0085, join([bytes(6, (d) => d.setUint32(0, sheetAt, true)), unicodeText(sheetName, 1)])),   // BOUNDSHEET: locul foii in flux, vizibila, foaie de calcul
    ...textTable(texts, uses),
    eof(),
  ];
  /* locul foii depinde doar de lungimea partii comune, iar ea nu depinde de el: doua treceri */
  const sheetAt = globals(0).reduce((s, b) => s + b.length, 0);

  const sheet = [
    bof(SHEET),
    record(0x0225, u16s(0, 255)),                                                 // DEFAULTROWHEIGHT: 12,75 puncte
    record(0x0055, u16s(8)),                                                      // DEFCOLWIDTH
    ...widths.flatMap((w, c) => (w ? [record(0x007d, u16s(c, c, Math.round(w * 256), 15, 2, 0))] : [])),   // COLINFO: latimea in 1/256 de semn
    record(0x0200, bytes(14, (d) => { d.setUint32(4, rows.length, true); d.setUint16(10, columns, true); })),   // DIMENSIONS: primul rand, ultimul + 1, prima coloana, ultima + 1
    /* Excel scrie randurile in calupuri de 32: intai randurile, apoi celulele lor */
    ...Array.from({ length: Math.ceil(cells.length / 32) }, (_, k) => cells.slice(k * 32, k * 32 + 32)).flatMap((block, k) => [
      ...block.map((x, i) => record(0x0208, u16s(k * 32 + i, x.first, x.last, 255, 0, 0, 0x0100, XF_NUMBER))),
      ...block.flatMap((x) => x.own),
    ]),
    record(0x023e, bytes(18, (d) => { d.setUint16(0, 0x06b6, true); d.setUint16(6, 0x40, true); })),   // WINDOW2: grila, antete, foaia aleasa
    record(0x001d, bytes(15, (d) => { d.setUint8(0, 3); d.setUint16(7, 1, true); })),                  // SELECTION: A1
    eof(),
  ];
  return join([...globals(sheetAt), ...sheet]);
}

/* ------------------------------ fisierul compus OLE2 (MS-CFB, versiunea 3, sectoare de 512) ------------------------------ */
const SECTOR = 512, MINI_LIMIT = 4096, PER_FAT = SECTOR / 4, HEADER_FATS = 109;
const FREE = 0xffffffff, END = 0xfffffffe, FAT_SECTOR = 0xfffffffd, NONE = 0xffffffff;
/* identificatorul „Microsoft Excel 97-2003 Worksheet”, {00020820-0000-0000-C000-000000000046} */
const EXCEL_CLSID = [0x20, 0x08, 0x02, 0, 0, 0, 0, 0, 0xc0, 0, 0, 0, 0, 0, 0, 0x46];

function compoundFile(stream: Uint8Array, name = 'Workbook'): Uint8Array {
  /* un flux sub 4096 de octeti ar trebui tinut in „mini-flux”: il umplem cu zerouri dupa ultimul EOF; lungimea scrisa e cea umpluta */
  const size = Math.max(MINI_LIMIT, stream.length), dataSectors = Math.ceil(size / SECTOR);
  let fatSectors = 1;
  while (Math.ceil((fatSectors + 1 + dataSectors) / PER_FAT) > fatSectors) fatSectors += 1;
  if (fatSectors > HEADER_FATS) throw new Error('xls: fisierul depaseste 7 MB');
  /* ordinea: sectoarele FAT, directorul, fluxul */
  const directoryAt = fatSectors, dataAt = fatSectors + 1, sectors = dataAt + dataSectors;

  return bytes(SECTOR * (1 + sectors), (d, out) => {
    out.set([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1], 0);
    d.setUint16(0x18, 0x003e, true); d.setUint16(0x1a, 3, true); d.setUint16(0x1c, 0xfffe, true);   // versiunea 3.62, ordinea octetilor
    d.setUint16(0x1e, 9, true); d.setUint16(0x20, 6, true);                                         // sectoare de 2^9, mini-sectoare de 2^6
    d.setUint32(0x2c, fatSectors, true); d.setUint32(0x30, directoryAt, true); d.setUint32(0x38, MINI_LIMIT, true);
    d.setUint32(0x3c, END, true); d.setUint32(0x44, END, true);                                     // fara mini-FAT, fara DIFAT
    for (let i = 0; i < HEADER_FATS; i++) d.setUint32(0x4c + i * 4, i < fatSectors ? i : FREE, true);

    const fatAt = SECTOR;                                                                           // sectorul 0 incepe dupa antet
    for (let s = 0; s < fatSectors * PER_FAT; s++) {
      const next = s < fatSectors ? FAT_SECTOR : s === directoryAt || s === sectors - 1 ? END : s < sectors ? s + 1 : FREE;
      d.setUint32(fatAt + s * 4, next, true);
    }

    const entry = (i: number, text: string, type: 0 | 2 | 5, child: number, start: number, length: number): void => {
      const at = SECTOR * (1 + directoryAt) + i * 128;
      for (let k = 0; k < text.length; k++) d.setUint16(at + k * 2, text.charCodeAt(k), true);
      d.setUint16(at + 0x40, text ? text.length * 2 + 2 : 0, true);
      d.setUint8(at + 0x42, type); d.setUint8(at + 0x43, type ? 1 : 0);                             // negru: arbore de un singur nod
      d.setUint32(at + 0x44, NONE, true); d.setUint32(at + 0x48, NONE, true); d.setUint32(at + 0x4c, child, true);
      if (type === 5) out.set(EXCEL_CLSID, at + 0x50);
      d.setUint32(at + 0x74, start, true); d.setUint32(at + 0x78, length, true);
    };
    entry(0, 'Root Entry', 5, 1, END, 0);
    entry(1, name, 2, NONE, dataAt, size);
    entry(2, '', 0, NONE, 0, 0);
    entry(3, '', 0, NONE, 0, 0);
    out.set(stream, SECTOR * (1 + dataAt));
  });
}

/** foaia de calcul .xls, gata de scris pe disc. Se opreste cu eroare la: numar nevalid, celula care nu e numar sau text, peste
 *  65.536 de randuri, peste 256 de coloane, text prea lung, nume de foaie nepermis, fisier peste 7 MB. Numerele se rotunjesc inainte */
export const xlsFile = (sheet: XlsSheet): Uint8Array => compoundFile(workbookStream(sheet));
