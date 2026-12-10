/* Procentele implicite ale manoperei B (D-OR-6) sunt rezultatul scriptului de calibrare, nu valori scrise de mana:
   testul reface calculul pe sursa (aceleasi date, acelasi algoritm) si le compara cu cele din catalog-v1.ts.
   Daca motorul sau setul de aur se schimba, se reruleaza `node scripts/calibreaza-b.mjs` si se actualizeaza constanta. */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import * as tipuri from '../src/legacy/tipuri-corpuri.js';
import * as v2 from '../src/v2/engine';
import { DEFAULT_LABOUR_B_PERCENT, NEW_FIRM_DEFAULTS, newFirmRules } from '../src/v2/catalog-v1';
import { AZI, aplicaVarianta, clona, corpDin } from './harness.mjs';
// @ts-expect-error scriptul e JS fara tipuri
import { calibreazaB } from '../scripts/calibreaza-b.mjs';

const citeste = (f: string) => JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', f), 'utf8'));

describe('calibrarea manoperei B', () => {
  const rez = calibreazaB({
    calculeazaCorp: v2.calculeazaCorp, tipuri, corpDin, clona, aplicaVarianta,
    catalog: citeste('catalog.snapshot.json'), corpuri: citeste('corpuri-extins.json'), azi: AZI
  });

  it('procentele din catalog-v1.ts = rezultatul scriptului (pasi de 5 %, nenegative)', () => {
    expect(DEFAULT_LABOUR_B_PERCENT).toEqual(rez.percent);
    for (const v of Object.values(rez.percent) as number[]) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(Math.abs(v * 20 - Math.round(v * 20))).toBeLessThan(1e-9);
    }
  });

  it('acopera setul de aur in modul „corp” si raporteaza eroarea pe total, camera si categorie', () => {
    expect(rez.cazuri).toBeGreaterThan(600);
    expect(rez.erori.TOTAL.cazuri).toBe(rez.cazuri);
    expect(Object.keys(rez.erori).some((k: string) => k.startsWith('B:'))).toBe(true);
    expect(rez.eroriMdf).not.toBeNull();
  });

  it('firmele noi primesc procentele calibrate si echipa D-OR-6', () => {
    expect(NEW_FIRM_DEFAULTS.labourBPercent).toBe(DEFAULT_LABOUR_B_PERCENT);
    const r = newFirmRules();
    expect(r.labourB.percent).toEqual(DEFAULT_LABOUR_B_PERCENT);
    expect(r.team).toEqual({ people: 2, hoursPerDay: 8, efficiency: 1 });
    expect(r.labourPricedBy).toBe('A');
  });
});
