/* Productie: arhiva ZIP a fisierelor pentru utilaj si pentru oameni. Fara dependinte (merge si in browser), fara compresie:
   aceleasi fisiere dau mereu aceiasi octeti, deci data NU se ia din ceas — se da de apelant sau ramane 01.01.1980.

   Arhiva refuza (arunca eroare) in loc sa repare singura: o cale care iese din dosar sau doua fisiere cu acelasi nume ar
   insemna un program de gaurire pierdut ori pus la alta piesa. Numele venite de la oameni trec intai prin safeFileName. */

export interface ZipFile { path: string; content: string | Uint8Array }
export interface ZipOptions { date?: Date }

/* limitele formatului clasic (fara ZIP64) */
const MAX_ENTRIES = 0xffff, MAX_BYTES = 0xffffffff;

let crcTable: Uint32Array | null = null;
function table(): Uint32Array {
  if (crcTable) return crcTable;
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  crcTable = t;
  return t;
}
export function crc32(bytes: Uint8Array): number {
  const t = table();
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = t[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/* data in format DOS, din campurile UTC: aceeasi arhiva pe orice fus orar */
function dosDateTime(date?: Date): { date: number; time: number } {
  const first = { date: (1 << 5) | 1, time: 0 };
  if (!date || !Number.isFinite(date.getTime())) return first;
  const y = date.getUTCFullYear();
  if (y < 1980) return first;
  if (y > 2107) return { date: (127 << 9) | (12 << 5) | 31, time: (23 << 11) | (59 << 5) | 29 };
  return {
    date: ((y - 1980) << 9) | ((date.getUTCMonth() + 1) << 5) | date.getUTCDate(),
    time: (date.getUTCHours() << 11) | (date.getUTCMinutes() << 5) | (date.getUTCSeconds() >> 1),
  };
}

/* nume pe care Windows nu le accepta ca fisier, cu orice extensie */
const RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\.|$)/i;

/* calea din arhiva: doar relativa, cu „/”, fara „..”; altfel fisierul ar putea ajunge in afara dosarului ales */
export function assertZipPath(path: string): void {
  const bad = (why: string): never => { throw new Error(`zip: cale nepermisa (${why}): ${JSON.stringify(path)}`); };
  if (!path) bad('goala');
  if (path.startsWith('/')) bad('absoluta');
  if (path.includes('\\')) bad('bara inversa');
  if (/[\u0000-\u001f\u007f<>:"|?*]/.test(path)) bad('caractere');
  for (const part of path.split('/')) {
    if (!part) bad('dosar fara nume');
    if (part === '.' || part === '..') bad('iese din dosar');
    if (/[. ]$/.test(part)) bad('se termina cu punct sau spatiu');
    if (RESERVED.test(part)) bad('nume rezervat');
  }
}

/* taie semnele date de la coada; cu bucla, pentru ca /x+$/ e lenta pe siruri lungi */
export function trimEndChars(text: string, chars: string): string {
  let n = text.length;
  while (n > 0 && chars.includes(text[n - 1])) n -= 1;
  return text.slice(0, n);
}
/* un nume dat de om (corp, proiect) → o bucata sigura de cale: litere fara diacritice, cifre, „-”, „_”, „.” */
export function safeFileName(text: string, fallback = 'fisier', maxLength = 60): string {
  let s = String(text ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9._-]+/g, '-').replace(/-{2,}/g, '-').replace(/\.{2,}/g, '.');
  s = trimEndChars(s.replace(/^[-._]+/, '').slice(0, Math.max(1, maxLength)), '-._');
  if (!s) return fallback;
  return RESERVED.test(s) ? `_${s}` : s;
}

class Writer {
  private readonly bytes: Uint8Array;
  private at = 0;
  constructor(size: number) { this.bytes = new Uint8Array(size); }
  get offset(): number { return this.at; }
  u16(v: number): this { this.bytes[this.at++] = v & 0xff; this.bytes[this.at++] = (v >>> 8) & 0xff; return this; }
  u32(v: number): this { return this.u16(v & 0xffff).u16((v >>> 16) & 0xffff); }
  raw(b: Uint8Array): this { this.bytes.set(b, this.at); this.at += b.length; return this; }
  done(): Uint8Array {
    if (this.at !== this.bytes.length) throw new Error('zip: lungime gresita');
    return this.bytes;
  }
}

const LOCAL = 30, CENTRAL = 46, END = 22;
const VERSION = 20;               // 2.0, ca toate programele obisnuite
const UTF8_NAMES = 0x0800;        // bitul 11: numele sunt UTF-8

export function zipFiles(files: ZipFile[], options: ZipOptions = {}): Uint8Array {
  if (files.length > MAX_ENTRIES) throw new Error(`zip: prea multe fisiere (${files.length})`);
  const encoder = new TextEncoder();
  const seen = new Set<string>();
  const entries = files.map((f) => {
    assertZipPath(f.path);
    /* Windows nu deosebeste literele mari de cele mici */
    const key = f.path.normalize('NFC').toLowerCase();
    if (seen.has(key)) throw new Error(`zip: doua fisiere cu acelasi nume: ${JSON.stringify(f.path)}`);
    seen.add(key);
    const name = encoder.encode(f.path);
    if (name.length > 0xffff) throw new Error('zip: nume prea lung');
    const data = typeof f.content === 'string' ? encoder.encode(f.content) : f.content;
    return { name, data, crc: crc32(data) };
  });
  /* acelasi nume nu poate fi si fisier, si dosar („C1” langa „C1/C1-01.mpr”): la dezarhivare s-ar pierde unul */
  for (const key of seen) for (let at = key.indexOf('/'); at > 0; at = key.indexOf('/', at + 1)) {
    if (seen.has(key.slice(0, at))) throw new Error(`zip: ${JSON.stringify(key.slice(0, at))} e si fisier, si dosar`);
  }
  const when = dosDateTime(options.date);
  const body = entries.reduce((s, e) => s + LOCAL + e.name.length + e.data.length, 0);
  const directory = entries.reduce((s, e) => s + CENTRAL + e.name.length, 0);
  if (body + directory + END > MAX_BYTES) throw new Error('zip: arhiva depaseste 4 GB');

  const w = new Writer(body + directory + END);
  const offsets: number[] = [];
  for (const e of entries) {
    offsets.push(w.offset);
    w.u32(0x04034b50).u16(VERSION).u16(UTF8_NAMES).u16(0).u16(when.time).u16(when.date)
      .u32(e.crc).u32(e.data.length).u32(e.data.length).u16(e.name.length).u16(0).raw(e.name).raw(e.data);
  }
  const start = w.offset;
  entries.forEach((e, i) => {
    w.u32(0x02014b50).u16(VERSION).u16(VERSION).u16(UTF8_NAMES).u16(0).u16(when.time).u16(when.date)
      .u32(e.crc).u32(e.data.length).u32(e.data.length).u16(e.name.length).u16(0).u16(0).u16(0).u16(0).u32(0).u32(offsets[i]).raw(e.name);
  });
  const size = w.offset - start;
  w.u32(0x06054b50).u16(0).u16(0).u16(entries.length).u16(entries.length).u32(size).u32(start).u16(0);
  return w.done();
}
