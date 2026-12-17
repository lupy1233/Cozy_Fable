// CSV mic (RFC 4180): ghilimele, ghilimele dublate, randuri noi in campuri, BOM. Separatorul se
// detecteaza din antet: ';' (Excel in romana) sau ','. Fara dependente noi (XLSX: nefacut in OR-3).

export interface CsvTable {
  delimiter: ';' | ',';
  header: string[];
  rows: string[][];
}

export function detectDelimiter(text: string): ';' | ',' {
  const firstLine = text.split(/\r?\n/, 1)[0] ?? '';
  return (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ';' : ',';
}

export function parseCsv(input: string, maxRows = 10_000): CsvTable {
  const text = input.replace(/^\uFEFF/, '');
  const delimiter = detectDelimiter(text);
  const out: string[][] = [];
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
      if (row.some((c) => c.trim() !== '')) out.push(row);
      row = [];
      if (out.length > maxRows + 1) throw new Error(`CSV has more than ${maxRows} rows`);
    } else field += ch;
  }
  if (quoted) throw new Error('CSV has an unterminated quoted field');
  row.push(field);
  if (row.some((c) => c.trim() !== '')) out.push(row);
  const [header = [], ...rows] = out;
  return { delimiter, header: header.map((h) => h.trim()), rows };
}

const needsQuotes = /[";,\r\n]/;
const FORMULA_START = /^'*[=+\-@\t\r]/;
export function toCsv(header: string[], rows: (string | number | boolean | null | undefined)[][], delimiter: ';' | ',' = ';'): string {
  const cell = (v: string | number | boolean | null | undefined) => {
    if (v === null || v === undefined) return '';
    let s = String(v);
    // celulele care incep cu = + - @ TAB CR se deschid ca formule in Excel (CSV injection, lista OWASP). Si o valoare care
    // incepe deja cu apostrof urmat de unul din ele primeste inca unul, ca reimportul sa-i pastreze apostroful (csv-2)
    if (FORMULA_START.test(s) && !/^-?\d+(?:[.,]\d+)?$/.test(s)) s = `'${s}`;
    return needsQuotes.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return '\uFEFF' + [header, ...rows].map((r) => r.map(cell).join(delimiter)).join('\r\n') + '\r\n';
}

// apostroful pus de toCsv in fata unei celule care incepe cu = + - @ TAB CR (la reimport se scoate unul singur)
export function unguardCell(v: string): string {
  return /^'+[=+\-@\t\r]/.test(v) ? v.slice(1) : v;
}

// Numarul unei celule. Separatorul zecimal vine din separatorul fisierului (csv-1): ';' = Excel in romana
// (virgula zecimala, punctul = mii), ',' = Excel in engleza (punct zecimal, virgula = mii). Cu ambele semne, ultimul
// e cel zecimal ("1.234,56", "1,234.56"). Un singur semn de mii urmat de exact 3 cifre ("1.234" in ';', "1,234" in ',')
// poate insemna si 1234, si 1,234 → ambiguu: randul primeste o eroare, nu un pret de 1000 de ori mai mic.
// Fara separator (apel vechi): semnul unic e zecimal.
export type DecimalParse = { value: number | null; ambiguous?: boolean };

const GROUPS = (parts: string[]) => /^[1-9]\d{0,2}$/.test(parts[0]) && parts.slice(1).every((g) => /^\d{3}$/.test(g));

export function parseDecimalDetailed(raw: string, delimiter?: ';' | ','): DecimalParse {
  const s = raw.trim().replace(/[\s\u00a0\u202f]/g, '');
  if (!s) return { value: null };
  const sign = s.startsWith('-') ? '-' : '';
  const body = sign ? s.slice(1) : s;
  const num = (intPart: string, frac: string | null): DecimalParse => {
    const txt = `${sign}${intPart}${frac !== null ? `.${frac}` : ''}`;
    if (!/^-?\d+(?:\.\d+)?$/.test(txt)) return { value: null };
    const n = Number(txt);
    return { value: Number.isFinite(n) ? n : null };
  };
  const comma = body.lastIndexOf(',');
  const dot = body.lastIndexOf('.');
  if (comma >= 0 && dot >= 0) {
    const dec = comma > dot ? ',' : '.';
    const grp = dec === ',' ? '.' : ',';
    const at = body.lastIndexOf(dec);
    const intParts = body.slice(0, at).split(grp);
    if (!GROUPS(intParts)) return { value: null };
    return num(intParts.join(''), body.slice(at + 1));
  }
  const mark = comma >= 0 ? ',' : dot >= 0 ? '.' : null;
  if (!mark) return num(body, null);
  const parts = body.split(mark);
  const decimalMark = delimiter === ';' ? ',' : delimiter === ',' ? '.' : mark;
  if (mark === decimalMark) return parts.length === 2 ? num(parts[0], parts[1]) : { value: null };
  // semnul de mii al fisierului
  if (!GROUPS(parts)) return parts.length === 2 ? num(parts[0], parts[1]) : { value: null }; // "12.5" intr-un fisier ';'
  if (parts.length === 2) return { value: null, ambiguous: true };
  return num(parts.join(''), null);
}

export function parseDecimal(raw: string, delimiter?: ';' | ','): number | null {
  return parseDecimalDetailed(raw, delimiter).value;
}
