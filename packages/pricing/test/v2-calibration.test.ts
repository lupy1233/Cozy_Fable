/* Manopera B (D-OR-6): procentele implicite sunt cele alese de PO pe 2026-12-10 („cant cel mult 200 %”).
   Testul reface pe sursa:
   - fitul liber (referinta din docs/19 §9.8), ca sa se vada daca motorul sau setul de aur s-au schimbat;
   - erorile setului ales, pe aceleasi cazuri.
   Verifica doar cifrele TOTAL (fitul liber: procentele + eroarea medie; setul ales: eroare / abatere / partea in ±15 %).
   Randurile pe categorie, „Parte din B” si cifrele pe oferta din docs/19 §9.8 nu sunt verificate aici (calibreaza-b.mjs). */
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
const pr = (v: number) => Math.round(v * 1000) / 10; // procent cu o zecimala

describe('manopera B: procentele implicite', () => {
  const rez = calibreazaB({
    calculeazaCorp: v2.calculeazaCorp, tipuri, corpDin, clona, aplicaVarianta,
    catalog: citeste('catalog.snapshot.json'), corpuri: citeste('corpuri-extins.json'), azi: AZI,
    procente: DEFAULT_LABOUR_B_PERCENT
  });

  it('constanta = setul ales de PO (cantul cel mult 200 %)', () => {
    expect(DEFAULT_LABOUR_B_PERCENT).toEqual({
      CARCASS_PAL: 2.0, FRONT_PAL: 1.75, FRONT_MDF: 0.1, GLASS: 0.6, WORKTOP: 0.3, EDGE_BAND: 2.0, HARDWARE: 0.35
    });
    expect(DEFAULT_LABOUR_B_PERCENT.EDGE_BAND).toBeLessThanOrEqual(2);
  });

  it('fitul liber (referinta) se reproduce: pasi de 5 %, nenegative', () => {
    expect(rez.percent).toEqual({
      CARCASS_PAL: 1.55, FRONT_PAL: 0, FRONT_MDF: 0.15, GLASS: 0.65, WORKTOP: 0.25, EDGE_BAND: 10, HARDWARE: 0.25
    });
    for (const v of Object.values(rez.percent) as number[]) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(Math.abs(v * 20 - Math.round(v * 20))).toBeLessThan(1e-9);
    }
    expect(pr(rez.erori.TOTAL.eroareMedie)).toBe(17.4);
  });

  it('erorile setului ales, pe aceleasi cazuri (cifrele din docs/19 §9.8)', () => {
    const t = rez.ales.erori.TOTAL;
    expect(t.cazuri).toBe(rez.cazuri);
    expect({ eroare: pr(t.eroareMedie), abatere: pr(t.abatereMedie), sub15: pr(t.sub15) }).toEqual(ERORI_ALES_DOCS19);
    /* setul ales e mai departe de ore decat fitul liber (fitul minimizeaza exact aceasta eroare) */
    expect(t.eroareMedie).toBeGreaterThan(rez.erori.TOTAL.eroareMedie);
    expect(rez.ales.eroriMdf).not.toBeNull();
  });

  it('acopera setul de aur in modul „corp” si raporteaza eroarea pe total, camera si categorie', () => {
    expect(rez.cazuri).toBeGreaterThan(600);
    expect(rez.erori.TOTAL.cazuri).toBe(rez.cazuri);
    expect(Object.keys(rez.ales.erori).some((k: string) => k.startsWith('B:'))).toBe(true);
  });

  it('firmele noi primesc procentele alese si echipa D-OR-6', () => {
    expect(NEW_FIRM_DEFAULTS.labourBPercent).toBe(DEFAULT_LABOUR_B_PERCENT);
    const r = newFirmRules();
    expect(r.labourB.percent).toEqual(DEFAULT_LABOUR_B_PERCENT);
    expect(r.team).toEqual({ people: 2, hoursPerDay: 8, efficiency: 1 });
    expect(r.labourPricedBy).toBe('A');
  });
});

/* rotunjirea la o zecimala a erorilor setului ales (eroare medie, abatere medie, in ±15 %), ca in docs/19 §9.8 */
const ERORI_ALES_DOCS19 = { eroare: 25.1, abatere: -10.5, sub15: 42.9 };
