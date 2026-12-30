/* Cititor mic pentru fisiere .xls (BIFF8 in fisier compus OLE2), scris dupa MS-CFB / MS-XLS, nu dupa scriitorul nostru: citeste antetul,
   lantul FAT, directorul, inregistrarile, textele (SST rupt si intre CONTINUE) si celulele. Orice abatere de la format e eroare. */
export interface ReadCell { value: string | number; format: number; font: string }
export interface ReadSheet { name: string; cells: Map<string, ReadCell>; rows: number; columns: number; widths: Map<number, number> }
export interface ReadWorkbook { streams: string[]; sheets: ReadSheet[]; records: string[] }

const FREE = 0xffffffff, END = 0xfffffffe, FAT = 0xfffffffd;
function need(ok: unknown, why: string): asserts ok { if (!ok) throw new Error(`fisier .xls stricat: ${why}`); }
const u16 = (b: Uint8Array, o: number): number => { need(o + 2 <= b.length, 'citire dupa sfarsit'); return b[o] | (b[o + 1] << 8); };
const u32 = (b: Uint8Array, o: number): number => (u16(b, o) | (u16(b, o + 2) << 16)) >>> 0;
const text = (b: Uint8Array, from: number, length: number, wide: boolean): string =>
  Array.from({ length }, (_, i) => String.fromCharCode(wide ? u16(b, from + 2 * i) : b[from + i])).join('');

/* fisierul compus: fluxurile dupa nume */
function compound(b: Uint8Array): Map<string, Uint8Array> {
  need([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1].every((x, i) => b[i] === x), 'semnatura OLE2');
  need(u16(b, 0x1a) === 3 && u16(b, 0x1c) === 0xfffe && u16(b, 0x1e) === 9 && u16(b, 0x20) === 6, 'antet: versiune / sectoare');
  need(b.length % 512 === 0, 'lungimea nu e multiplu de 512');
  need(u32(b, 0x38) === 4096 && u32(b, 0x40) === 0 && u32(b, 0x48) === 0, 'cititorul nu stie mini-flux sau DIFAT');
  const sectors = b.length / 512 - 1, sector = (i: number): Uint8Array => { need(i < sectors, `sectorul ${i} nu exista`); return b.subarray(512 * (i + 1), 512 * (i + 2)); };
  const fats = Array.from({ length: 109 }, (_, i) => u32(b, 0x4c + 4 * i)).filter((x) => x !== FREE);
  need(fats.length === u32(b, 0x2c), 'numarul de sectoare FAT');
  const table = fats.flatMap((s) => Array.from({ length: 128 }, (_, i) => u32(sector(s), 4 * i)));
  need(table.length >= sectors && table.slice(sectors).every((x) => x === FREE), 'FAT fata de lungimea fisierului');
  for (const s of fats) need(table[s] === FAT, 'sectorul FAT nu e marcat');
  const used = new Set(fats);
  const chain = (start: number): Uint8Array[] => {
    const out: Uint8Array[] = [];
    for (let s = start; s !== END; s = table[s]) { need(s < sectors && !used.has(s), `lant spre sectorul ${s}`); used.add(s); out.push(sector(s)); }
    return out;
  };
  const glue = (parts: Uint8Array[]): Uint8Array => { const out = new Uint8Array(512 * parts.length); parts.forEach((p, i) => out.set(p, 512 * i)); return out; };
  const d = glue(chain(u32(b, 0x30))), streams = new Map<string, Uint8Array>();
  const entry = (i: number) => { const at = 128 * i, n = u16(d, at + 0x40); return { name: n ? text(d, at, n / 2 - 1, true) : '', type: d[at + 0x42], child: u32(d, at + 0x4c), start: u32(d, at + 0x74), size: u32(d, at + 0x78) }; };
  const root = entry(0);
  need(root.type === 5 && root.name === 'Root Entry' && root.child === 1, 'radacina');
  for (let i = 1; i < d.length / 128; i++) {
    const e = entry(i);
    if (e.type !== 2) continue;
    need(e.size >= 4096, 'flux scurt in afara mini-fluxului');
    const parts = chain(e.start);
    need(parts.length === Math.ceil(e.size / 512), `${e.name}: ${parts.length} sectoare pentru ${e.size} octeti`);
    streams.set(e.name, glue(parts).subarray(0, e.size));
  }
  need(used.size === sectors, 'sectoare ale nimanui');
  return streams;
}

interface Rec { at: number; id: number; data: Uint8Array }
function recordsOf(s: Uint8Array): Rec[] {
  const out: Rec[] = [];
  let at = 0, depth = 0, last = 0;
  while (at + 4 <= s.length) {
    const id = u16(s, at), n = u16(s, at + 2);
    if (depth === 0 && id !== 0x0809) break;
    need(at + 4 + n <= s.length && n <= 8224, `inregistrarea ${id.toString(16)} trece de sfarsit`);
    out.push({ at, id, data: s.subarray(at + 4, at + 4 + n) });
    depth += id === 0x0809 ? 1 : id === 0x000a ? -1 : 0;
    at += 4 + n;
    if (depth === 0) last = at;
  }
  need(depth === 0, 'BOF fara EOF');
  need(s.subarray(last).every((x) => x === 0), 'dupa ultimul EOF nu sunt doar zerouri');
  return out;
}

/* SST + CONTINUE; un text rupt isi repeta steagul la inceputul continuarii */
function shared(parts: Uint8Array[]): { uses: number; texts: string[] } {
  const uses = u32(parts[0], 0), unique = u32(parts[0], 4), texts: string[] = [];
  let k = 0, o = 8;
  const byte = (): number => { while (o >= parts[k].length) { k += 1; o = 0; need(k < parts.length, 'SST prea scurt'); } return parts[k][o++]; };
  for (let i = 0; i < unique; i++) {
    let left = byte() | (byte() << 8), wide = byte();
    need((wide & 0xfe) === 0, 'SST: text cu formatari');
    let out = '';
    while (left > 0) {
      if (o >= parts[k].length) { k += 1; need(k < parts.length, 'SST prea scurt'); wide = parts[k][0]; o = 1; }
      const take = Math.min(left, Math.floor((parts[k].length - o) / (wide ? 2 : 1)));
      need(take > 0, 'SST: text rupt in mijlocul unui semn');
      out += text(parts[k], o, take, !!wide); o += take * (wide ? 2 : 1); left -= take;
    }
    texts.push(out);
  }
  need(k === parts.length - 1 && o === parts[k].length, 'SST: octeti in plus');
  need(new Set(texts).size === texts.length, 'SST: acelasi text de doua ori');
  return { uses, texts };
}

const NAMES: Record<number, string> = { 0x0809: 'BOF', 0x000a: 'EOF', 0x003d: 'WINDOW1', 0x0031: 'FONT', 0x00e0: 'XF', 0x0085: 'BOUNDSHEET', 0x00fc: 'SST', 0x003c: 'CONTINUE', 0x0200: 'DIMENSIONS', 0x0203: 'NUMBER', 0x00fd: 'LABELSST', 0x0006: 'FORMULA' };

/** registrul intreg: foile cu celulele lor, dupa „rand,coloana” (de la zero) */
export function readXls(b: Uint8Array): ReadWorkbook {
  const streams = compound(b), s = streams.get('Workbook');
  need(s, 'fluxul Workbook');
  const recs = recordsOf(s), at = new Map(recs.map((r, i) => [r.at, i]));
  need(u16(recs[0].data, 0) === 0x0600 && u16(recs[0].data, 2) === 5, 'BOF: nu e BIFF8');
  const fonts: string[] = [], xfs: { font: number; format: number; style: boolean }[] = [], found: { at: number; name: string }[] = [];
  let sst = { uses: 0, texts: [] as string[] };
  for (let i = 0; recs[i].id !== 0x000a; i++) {
    const { id, data } = recs[i];
    if (id === 0x0031) fonts.push(`${text(data, 16, data[14], !!data[15])} ${u16(data, 0) / 20}${u16(data, 6) > 400 ? ' bold' : ''}`);
    else if (id === 0x00e0) xfs.push({ font: u16(data, 0), format: u16(data, 2), style: !!(u16(data, 4) & 4) });
    else if (id === 0x0085) { need(data[4] === 0 && data[5] === 0, 'foaie ascunsa sau de alt fel'); found.push({ at: u32(data, 0), name: text(data, 8, data[6], !!(data[7] & 1)) }); }
    else if (id === 0x00fc) { const parts = [data]; for (let k = i + 1; recs[k].id === 0x003c; k++) parts.push(recs[k].data); sst = shared(parts); }
  }
  /* indicele 4 nu exista la fonturi */
  const fontAt = (i: number): string => fonts[i > 4 ? i - 1 : i];
  let uses = 0;
  const sheets = found.map(({ at: from, name }): ReadSheet => {
    const start = at.get(from);
    need(start !== undefined && recs[start].id === 0x0809 && u16(recs[start].data, 2) === 0x0010, 'BOUNDSHEET nu arata spre foaie');
    const cells = new Map<string, ReadCell>(), widths = new Map<number, number>();
    let rows = -1, columns = -1;
    const put = (data: Uint8Array, value: string | number) => {
      const r = u16(data, 0), c = u16(data, 2), x = xfs[u16(data, 4)];
      need(x && !x.style && fontAt(x.font), 'celula fara format bun');
      need(!cells.has(`${r},${c}`) && r < rows && c < columns, 'celula de doua ori sau in afara DIMENSIONS');
      cells.set(`${r},${c}`, { value, format: x.format, font: fontAt(x.font) });
    };
    for (let i = start + 1; recs[i].id !== 0x000a; i++) {
      const { id, data } = recs[i];
      if (id === 0x0200) { need(u32(data, 0) === 0 && u16(data, 8) === 0, 'DIMENSIONS'); rows = u32(data, 4); columns = u16(data, 10); }
      else if (id === 0x007d) widths.set(u16(data, 0), u16(data, 4) / 256);
      else if (id === 0x0203) put(data, new DataView(data.buffer, data.byteOffset).getFloat64(6, true));
      else if (id === 0x00fd) { const t = sst.texts[u32(data, 6)]; need(t !== undefined, 'text lipsa din SST'); put(data, t); uses += 1; }
      else need(![0x0006, 0x0221, 0x04bc, 0x027e, 0x00bd, 0x0204].includes(id), `celula de alt fel: ${id.toString(16)}`);
    }
    need(rows >= 0, 'fara DIMENSIONS');
    return { name, cells, rows, columns, widths };
  });
  need(uses === sst.uses, `SST: ${sst.uses} folosiri scrise, ${uses} gasite`);
  return { streams: [...streams.keys()], sheets, records: recs.map((r) => NAMES[r.id] ?? r.id.toString(16)) };
}

/** foaia ca randuri de aceeasi lungime; golul = '' */
export function rowsOf(sheet: ReadSheet): (string | number)[][] {
  return Array.from({ length: sheet.rows }, (_, r) => Array.from({ length: sheet.columns }, (_, c) => sheet.cells.get(`${r},${c}`)?.value ?? ''));
}
