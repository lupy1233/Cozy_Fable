/* Productie: proiectul de proba (bucatarie + dormitor), folosit la dezvoltarea interfetei: PROD_SAMPLE=<fisier> il scrie pe disc. */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { productionResult } from '../src/production/model';
import { AZI, clona } from './harness.mjs';
import { sampleOffer } from './production-fixtures';

const catalog = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'catalog.snapshot.json'), 'utf8'));
describe('productie — proiectul de proba', () => {
  it('se calculeaza fara erori si acelasi rezultat de fiecare data', () => {
    const run = () => productionResult(sampleOffer(), clona(catalog), { azi: AZI });
    const a = run(), b = run();
    expect(a.fingerprint).toBe(b.fingerprint);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    /* doar dulapul cu usi glisante, pana cand firma scrie cota din fisa sistemului */
    expect(a.model.issues.filter((i) => i.severity === 'ERROR').map((i) => [i.code, i.cabinetNo, i.partId])).toEqual([['SLIDING_DOOR_SIZE', 'C16', 'C16-08']]);
    expect(productionResult(sampleOffer(), clona(catalog), { azi: AZI }, { sliding: { heightDeductionMm: 45 } }).model.issues.filter((i) => i.severity === 'ERROR')).toEqual([]);
    if (process.env.PROD_SAMPLE) fs.writeFileSync(process.env.PROD_SAMPLE, JSON.stringify({ ...a, source: 'DRAFT', versionNo: null, rulesSource: 'DEFAULT', projectNumber: 'OF-0001', projectTitle: 'Proiect de probă' }));
  });
});
