/* Productie: proiectul de proba al testelor (bucatarie in L + dormitor), pe catalogul anonimizat. */
import fs from 'node:fs';
import path from 'node:path';
import * as tipuri from '../src/legacy/tipuri-corpuri.js';
import { sampleKitchenL } from '../src/index';
import { productionResult } from '../src/production/model';
import type { ProductionRulesInput } from '../src/production/rules';
import type { CutSettings, ProductionResult } from '../src/production/types';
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
/* un proiect mic, facut din corpurile date */
export const corp = (tip: string, supra: AnyRec = {}): AnyRec => corpDin(tipuri, tip, clona(supra), catalog) as AnyRec;
export const offerOf = (corpuri: AnyRec[]): AnyRec => ({ camere: [{ id: 'cam', nume: 'Camera', tip: 'dormitor' }], corpuri: corpuri.map((c, i) => ({ ...c, id: `k${i + 1}`, cameraId: 'cam' })), extra: [], ajustari: {} });
export const project = (corpuri: AnyRec[], rules?: ProductionRulesInput, cut?: Partial<CutSettings>, cat: AnyRec = catalog): ProductionResult => productionResult(offerOf(corpuri), clona(cat) as AnyRec, { azi: AZI }, rules, cut);
