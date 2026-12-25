/* Productie: proiectul de proba (bucatarie + dormitor), folosit la dezvoltarea interfetei: PROD_SAMPLE=<fisier> il scrie pe disc. */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import * as tipuri from '../src/legacy/tipuri-corpuri.js';
import { sampleKitchenL } from '../src/index';
import { productionResult } from '../src/production/model';
import { AZI, clona, corpDin } from './harness.mjs';

const catalog = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'catalog.snapshot.json'), 'utf8'));
type AnyRec = Record<string, any>;
export function sampleOffer(): AnyRec {
  const offer = clona(sampleKitchenL()) as AnyRec;
  offer.camere.push({ id: 'dormitor', nume: 'Dormitor', tip: 'dormitor' });
  const add = (id: string, tip: string, supra: AnyRec) => offer.corpuri.push({ ...(corpDin(tipuri, tip, supra, catalog) as AnyRec), id, cameraId: 'dormitor' });
  add('d1', 'dor_dulap', { latime: 1500, inaltime: 2300, adancime: 600, usi: 3, polite: 4, sertare: 2, bara: true });
  add('d2', 'dor_dulap_glisant', { latime: 1800, inaltime: 2300, adancime: 650, usi: 2, polite: 3, bara: true });
  add('d3', 'dor_comoda', { latime: 1000, inaltime: 800, adancime: 450, sertare: 6 });
  add('d4', 'dor_noptiera', { latime: 450, inaltime: 500, adancime: 400, sertare: 1, usi: 1, cantitate: 2 });
  add('d5', 'bir_birou', { latime: 1400, inaltime: 750, adancime: 600 });
  add('d6', 'corp_baza', { latime: 1200, inaltime: 2000, adancime: 400, usi: 0, sertare: 0, polite: 0, zones: { columns: [
    { width: null, cells: [{ type: 'OPEN', fill: 'SHELVES', count: 3 }, { type: 'DRAWERS', count: 2, height: 400 }] },
    { width: null, cells: [{ type: 'DOOR', fill: 'SHELVES', count: 2 }, { type: 'DOOR', fill: 'SHELVES', count: 1 }] },
  ] } });
  return offer;
}

describe('productie — proiectul de proba', () => {
  it('se calculeaza fara erori si acelasi rezultat de fiecare data', () => {
    const run = () => productionResult(sampleOffer(), clona(catalog), { azi: AZI });
    const a = run(), b = run();
    expect(a.fingerprint).toBe(b.fingerprint);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(a.model.issues.filter((i) => i.severity === 'ERROR')).toEqual([]);
    if (process.env.PROD_SAMPLE) fs.writeFileSync(process.env.PROD_SAMPLE, JSON.stringify({ ...a, source: 'DRAFT', versionNo: null, rulesSource: 'DEFAULT', projectNumber: 'OF-0001', projectTitle: 'Proiect de probă' }));
  });
});
