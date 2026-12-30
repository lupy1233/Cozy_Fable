/* Fisierul .xls scris de noi, recitit cu alt cod (read-xls.ts): aceleasi valori, acelasi fel de celula, aceiasi octeti la fiecare scriere.
   Amprenta exemplului e cea a fisierului deschis in Excel 365 si citit cu driverul Jet: daca se schimba un octet, trebuie incercat din nou. */
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { xlsFile, type XlsCell } from '../src/production/export/xls';
import { readXls, rowsOf } from './read-xls';

const HEADER = ['CORP', 'PANOU', 'TEXTURA', 'GROSIME', 'LUNGIME', 'LATIME', 'CANTITATE', 'STRUCTURA', 'L1', 'L2', 'W1', 'W2', '', 'BARCODE'];
const WIDTHS = [7, 24, 16, 10, 10, 9, 12, 13, 13, 13, 13, 13, 3, 12];
const K1 = '22/1_PREF1', K2 = '22/2_PREF1', D = 'H3700_ST10';
/* corpul de 450 × 500 × 720, cu o usa si o polita */
const EXAMPLE: XlsCell[][] = [
  [1, 'PL_ST [1011]', D, 18, 702, 500, 1, 'Y', K1, '', K1, K1, '', 'PL_ST0101'],
  [1, 'PL_DR [1011]', D, 18, 702, 500, 1, 'Y', K1, '', K1, K1, '', 'PL_DR0102'],
  [1, 'FNA [0111]', D, 18, 450, 500, 1, 'Y', '', K1, K1, K1, '', 'FNA__0103'],
  [1, 'LEG_F [0100]', D, 18, 414, 80, 1, 'Y', '', K1, '', '', '', 'LEG_F0104'],
  [1, 'LEG_S [0100]', D, 18, 414, 80, 1, 'Y', '', K1, '', '', '', 'LEG_S0105'],
  [1, 'PM_BP_50_5G32 [0100]', D, 18, 414, 498, 1, 'Y', '', K1, '', '', '', ''],
  [1, 'UA_ST [2222]', D, 18, 715, 445, 1, 'Y', K2, K2, K2, K2, '', 'UA_ST0107'],
  [1, 'PLINTA [1111]', D, 18, 118, 450, 1, 'Y', K1, K1, K1, K1, '', ''],
  [1, 'PFL', 'PFL_ALB', 3, 717, 447, 1, 'N', '', '', '', '', '', ''],
];
const LETTERS = ['ș', 'ț', 'ă', 'â', 'î', ''];
const long = (n: number): XlsCell[][] => Array.from({ length: n }, (_, i) => [
  Math.floor(i / 9) + 1, `PIESĂ_${LETTERS[i % 6]}${i} [1011]`, `DECOR${i % 40}_ST${i % 7}`, 18, 300 + (i % 2000), 80 + (i % 900), 1 + (i % 3), i % 2 ? 'Y' : 'N', K1, '', i % 4 ? K1 : '', K1, '', `P${String(i).padStart(8, '0')}`,
]);
const sheetOf = (rows: XlsCell[][]) => ({ sheetName: 'Sheet1', rows: [HEADER, ...rows], widths: WIDTHS });

describe('fisierul .xls', () => {
  it('exemplul: aceleasi valori, numerele numere si textele texte, golul fara celula, Arial 10; octetii incercati in Excel', () => {
    const file = xlsFile(sheetOf(EXAMPLE)), book = readXls(file), [sheet] = book.sheets;
    expect(book.streams).toEqual(['Workbook']);
    expect([book.sheets.length, sheet.name, sheet.rows, sheet.columns]).toEqual([1, 'Sheet1', 10, 14]);
    expect(rowsOf(sheet)).toEqual([HEADER, ...EXAMPLE]);
    expect([...sheet.cells.values()].filter((c) => typeof c.value === 'number').length).toBe(45);
    expect(sheet.cells.size).toBe(111);
    for (const c of sheet.cells.values()) expect([c.font, c.format]).toEqual(['Arial 10', typeof c.value === 'number' ? 0 : 49]);
    /* coloana a treisprezecea ramane goala, si in antet */
    expect([...sheet.cells.keys()].filter((k) => k.endsWith(',12'))).toEqual([]);
    expect([...sheet.widths.values()]).toEqual(WIDTHS);
    expect(file.length).toBe(5632);
    expect(createHash('sha256').update(file).digest('hex')).toBe('6e8de8622a024b652a51e159f7ffd8ae2367f4cb09576d3cf602778fa36ae833');
    expect(Buffer.from(xlsFile(sheetOf(EXAMPLE))).equals(Buffer.from(file))).toBe(true);
  });

  it('textul care incepe ca o formula ramane text, exact; literele romanesti, semnele speciale si zero fara semn', () => {
    const rows: XlsCell[][] = [
      ['=1+1', '+A1', '-5', '@SUM(1;2)', "'apostrof", '=HYPERLINK("http://x")', '\t=1+1', '=cmd|x!A1'],
      ['șurub', 'ț', 'ăâî ȘȚĂÂÎ', 'âî', 'Ø35 × 13', '„ghilimele”', '€', '\u{1f600}'],
      ['007', '1E5', '12/3', 'TRUE', '', ' spatii ', 'rand\nnou', '1,5'],
      [0, -0, -5, 3.2, 1e-7, 123456789012, 0.1, -2.5],
    ];
    const book = readXls(xlsFile({ sheetName: 'Sheet1', rows })), got = rowsOf(book.sheets[0]);
    expect(got.slice(0, 3)).toEqual(rows.slice(0, 3));
    expect(got[3]).toEqual([0, 0, -5, 3.2, 1e-7, 123456789012, 0.1, -2.5]);
    expect(Object.is(got[3][1], 0)).toBe(true);
    expect(book.records).not.toContain('FORMULA');
    /* null si undefined = gol */
    expect([...readXls(xlsFile({ rows: [[null, 'a', undefined, 1]] })).sheets[0].cells.keys()]).toEqual(['0,1', '0,3']);
  });

  it('lista mare (texte rupte pe mai multe inregistrari), pragul de 4096 de octeti si foaia goala', () => {
    const big = long(2000), book = readXls(xlsFile(sheetOf(big)));
    expect(book.records.filter((r) => r === 'CONTINUE').length).toBeGreaterThan(5);
    expect(rowsOf(book.sheets[0])).toEqual([HEADER, ...big]);
    const sizes = new Set<number>();
    for (let n = 0; n <= 14; n++) {
      const file = xlsFile(sheetOf(long(n)));
      sizes.add(file.length);
      expect(rowsOf(readXls(file).sheets[0]), `${n} randuri`).toEqual([HEADER, ...long(n)]);
    }
    expect([...sizes][0]).toBe(5632);
    expect(sizes.size).toBeGreaterThan(2);
    expect(readXls(xlsFile({ rows: [] })).sheets[0].cells.size).toBe(0);
  });

  it('depasirile se opresc cu motivul lor, nu cu un fisier rupt', () => {
    const row = (v: unknown) => ({ rows: [['a'], [1, v as XlsCell]] });
    expect(() => xlsFile(row(NaN))).toThrow('xls: numar nevalid la randul 2, coloana 2');
    expect(() => xlsFile(row(Infinity))).toThrow(/numar nevalid/);
    expect(() => xlsFile(row(true))).toThrow('xls: celula nu e nici numar, nici text la randul 2, coloana 2');
    expect(() => xlsFile({ rows: Array.from({ length: 65537 }, () => []) })).toThrow('xls: prea multe randuri (65537)');
    expect(() => xlsFile({ rows: [Array.from({ length: 257 }, () => 1)] })).toThrow('xls: prea multe coloane (257)');
    expect(() => xlsFile({ rows: [['x'.repeat(32768)]] })).toThrow(/text prea lung/);
    expect(() => xlsFile({ rows: [['x'.repeat(9000)]] })).toThrow(/text prea lung pentru o inregistrare/);
    for (const sheetName of ['', 'x'.repeat(32), 'a/b', 'a[1]', "'a"]) expect(() => xlsFile({ sheetName, rows: [] }), sheetName).toThrow(/nume de foaie nepermis/);
    /* 7 MB: 60.000 de randuri a cate 10 numere */
    const wide = Array.from({ length: 10 }, (_, c) => c + 0.5);
    expect(() => xlsFile({ rows: Array.from({ length: 60_000 }, () => wide) })).toThrow('xls: fisierul depaseste 7 MB');
  });

  it('cititorul chiar prinde un fisier stricat', () => {
    const good = xlsFile(sheetOf(EXAMPLE)), stream = 512 * 3;
    const find = (id: number): number => { for (let at = stream; ;) { const own = good[at] | (good[at + 1] << 8); if (own === id) return at; at += 4 + (good[at + 2] | (good[at + 3] << 8)); } };
    const broken = (edit: (b: Uint8Array) => void) => () => { const b = good.slice(); edit(b); readXls(b); };
    expect(broken((b) => { b[find(0x0085) + 4] += 7; })).toThrow(/BOUNDSHEET/);
    expect(broken((b) => { b[find(0x0085) + 2] = 0xa0; b[find(0x0085) + 3] = 0x0f; })).toThrow(/stricat/);
    expect(broken((b) => { b[find(0x00fc) + 8] = 0xff; })).toThrow(/SST/);
    expect(broken((b) => { b[512 + 4 * 4 + 3] = 0x7f; })).toThrow(/lant spre sectorul/);
    expect(broken((b) => { b[0] = 0; })).toThrow(/semnatura/);
    expect(() => readXls(good.slice(0, 5000))).toThrow(/multiplu de 512/);
  });
});
