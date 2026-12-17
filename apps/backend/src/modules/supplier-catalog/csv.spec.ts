import { detectDelimiter, parseCsv, parseDecimal, parseDecimalDetailed, toCsv, unguardCell } from './csv';

// D-OR-10: CSV-ul catalogului (Excel in romana scrie ';' si virgula zecimala).
describe('csv (import / export catalog)', () => {
  it('detecteaza separatorul din antet', () => {
    expect(detectDelimiter('a;b;c\n1,5;2;3')).toBe(';');
    expect(detectDelimiter('a,b,c\n1;2;3')).toBe(',');
  });

  it("citeste ';' cu BOM, ghilimele, ghilimele dublate, separator si rand nou in camp", () => {
    const t = parseCsv('﻿nume;pret\r\n"Balama; ""soft""\nclose";12,5\r\n\r\nSurub;0,1\r\n');
    expect(t.delimiter).toBe(';');
    expect(t.header).toEqual(['nume', 'pret']);
    expect(t.rows).toEqual([
      ['Balama; "soft"\nclose', '12,5'],
      ['Surub', '0,1'],
    ]);
  });

  it("citeste ',' cu un camp intre ghilimele care contine virgula", () => {
    const t = parseCsv('nume,pret\n"Balama, aparenta",12.5');
    expect(t.delimiter).toBe(',');
    expect(t.rows).toEqual([['Balama, aparenta', '12.5']]);
  });

  it('refuza ghilimelele neinchise si fisierele prea lungi', () => {
    expect(() => parseCsv('a;b\n"x;1')).toThrow(/unterminated/);
    expect(() => parseCsv('a\n1\n2\n3\n4', 2)).toThrow(/more than 2 rows/);
  });

  it('numere cu virgula sau punct zecimal, si cu separator de mii', () => {
    expect(parseDecimal('12,5')).toBe(12.5);
    expect(parseDecimal('12.5')).toBe(12.5);
    expect(parseDecimal('1.234,56')).toBe(1234.56);
    expect(parseDecimal('1,234.56')).toBe(1234.56);
    expect(parseDecimal(' 7 ')).toBe(7);
    expect(parseDecimal('')).toBeNull();
    expect(parseDecimal('abc')).toBeNull();
    expect(parseDecimal('1,2,3')).toBeNull();
  });

  it('exportul: BOM, ghilimele unde trebuie, protectie la formule (CSV injection)', () => {
    const out = toCsv(['nume', 'pret', 'activ'], [
      ['=HYPERLINK("x")', -5, true],
      ['+40 7xx', '-12,5', null],
      ['Balama; mica', 3.25, false],
    ]);
    expect(out.startsWith('﻿')).toBe(true);
    const lines = out.slice(1).split('\r\n');
    expect(lines[0]).toBe('nume;pret;activ');
    expect(lines[1]).toBe(`"'=HYPERLINK(""x"")";-5;true`);
    expect(lines[2]).toBe(`'+40 7xx;"-12,5";`);
    expect(lines[3]).toBe('"Balama; mica";3.25;false');
  });

  it('exportul se citeste inapoi la fel (apostroful de protectie se scoate la import)', () => {
    const rows = [['=SUM(A1)', '12,5'], ['@cmd', '0,25'], ['Balama "push"', '1.234,5']];
    const back = parseCsv(toCsv(['nume', 'pret'], rows)).rows.map((r) => r.map(unguardCell));
    expect(back).toEqual(rows);
    expect(unguardCell("'abc")).toBe("'abc");
  });

  it('csv-1: separatorul zecimal vine din separatorul fisierului; mii ambigue → eroare, nu un pret de 1000x mai mic', () => {
    // ';' = Excel in romana: virgula zecimala, punctul = mii
    expect(parseDecimal('0,125', ';')).toBe(0.125);
    expect(parseDecimal('12,5', ';')).toBe(12.5);
    expect(parseDecimal('1.234,5', ';')).toBe(1234.5);
    expect(parseDecimal('1.234.567', ';')).toBe(1234567);
    expect(parseDecimal('12.5', ';')).toBe(12.5); // nu poate fi separator de mii
    expect(parseDecimal('0.125', ';')).toBe(0.125); // nici asta (grupul de mii nu incepe cu 0)
    expect(parseDecimalDetailed('1.234', ';')).toEqual({ value: null, ambiguous: true });
    expect(parseDecimal('1,234,5', ';')).toBeNull();
    // ',' = Excel in engleza: punct zecimal, virgula = mii
    expect(parseDecimal('0.125', ',')).toBe(0.125);
    expect(parseDecimal('1,234.5', ',')).toBe(1234.5);
    expect(parseDecimal('1,234,567', ',')).toBe(1234567);
    expect(parseDecimalDetailed('1,234', ',')).toEqual({ value: null, ambiguous: true });
    expect(parseDecimal('1 234,5', ';')).toBe(1234.5); // spatiul ca separator de mii
    expect(parseDecimal('1.23.4,5', ';')).toBeNull(); // grupuri gresite
    // exportul nostru (';', virgula zecimala, fara mii) se citeste inapoi exact
    for (const v of ['0,125', '12,5', '1234,5678', '0,0001']) expect(parseDecimal(v, ';')).toBe(Number(v.replace(',', '.')));
  });

  it('csv-2: apostroful adevarat ramane la reimport; TAB si CR la inceput sunt protejate', () => {
    const rows = [["'-20% promo", "'+40", "\tsus", "'abc", '=1+1']];
    const out = toCsv(['a', 'b', 'c', 'd', 'e'], rows);
    expect(out.slice(1).split('\r\n')[1]).toBe("''-20% promo;''+40;'\tsus;'abc;'=1+1");
    const back = parseCsv(out).rows.map((r) => r.map(unguardCell));
    expect(back).toEqual(rows);
  });
});
