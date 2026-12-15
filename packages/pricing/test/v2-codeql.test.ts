import { describe, expect, it } from 'vitest';
import { hasMoneyAmount, resolvedFromSnapshot } from '../src/index';

/* regula dinainte de PR #41 (patratica pe siruri lungi de cifre): hasMoneyAmount trebuie sa dea acelasi raspuns */
const VECHE = /\d[\d.,\s]*\s*(lei|ron|eur|%)/i;

describe('hasMoneyAmount', () => {
  it('da acelasi raspuns ca expresia veche', () => {
    const texte = ['', 'lei', '12 lei', '1.250,50 RON', '3EUR', '19 %', '5 lei', '12 mm, 3 usi', 'PAL 18 mm: 40 de lei', '7 x lei', 'Euro 5', '12 leu', '9 le', '4 4 euro'];
    const alfabet = ['1', '0', ' ', '.', ',', '\t', 'x', 'lei', 'Ron', 'eur', '%', 'l', 'e', 'İ'];
    let r = 7;
    for (let i = 0; i < 20_000; i++) {
      let t = '';
      for (let j = 0; j < 8; j++) { r = (r * 1103515245 + 12345) % 2147483648; t += alfabet[Math.floor(r / 65536) % alfabet.length]; }
      texte.push(t);
    }
    expect(texte.filter(t => hasMoneyAmount(t) !== VECHE.test(t))).toEqual([]);
  });

  it('ramane rapida pe un sir foarte lung de cifre', () => {
    const start = performance.now();
    expect(hasMoneyAmount('0'.repeat(300_000))).toBe(false);
    expect(performance.now() - start).toBeLessThan(1_000);
  });
});

describe('resolvedFromSnapshot', () => {
  it('reface NaN la caile cunoscute si nu atinge Object.prototype la o cale rau intentionata', () => {
    const snap = JSON.parse('{"catalog":{"a":[null,1]},"rules":{"labourRate":null,"eurRate":null},"nanPaths":[["catalog","a",0],["rules","labourRate"],["__proto__","stricat"],["constructor","prototype","stricat"]]}');
    const din = resolvedFromSnapshot(snap) as any;
    expect(din.catalog.a).toEqual([NaN, 1]);
    expect(din.resolved.rules.labourRate).toBeNaN();
    expect(din.resolved.rules.eurRate).toBeNull();
    expect(({} as any).stricat).toBeUndefined();
  });
});
