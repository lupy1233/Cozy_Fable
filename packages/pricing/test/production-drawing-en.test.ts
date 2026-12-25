/* Productie: desenele in engleza. Aceeasi geometrie ca in romana, cu alte cuvinte; numele materialelor vin din catalog. */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { cutSheetSvg } from '../src/production/export/cut-drawing';
import { DRAWING_TEXTS } from '../src/production/export/drawing-texts';
import { cabinetFrontSvg, cabinetIsometricSvg } from '../src/production/export/isometric';
import { holeCoordinates, holeTable, partDrawingSvg } from '../src/production/export/drawing';
import { productionResult } from '../src/production/model';
import { programsFor } from '../src/production/programs';
import type { ProductionResult } from '../src/production/types';
import { AZI } from './harness.mjs';
import { sampleOffer } from './production-fixtures';

const catalog = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'catalog.snapshot.json'), 'utf8'));
const { model, plan } = productionResult(sampleOffer() as never, catalog as never, { azi: AZI }) as ProductionResult;
const ROMANIAN = /[ăâîșțĂÂÎȘȚ]|\b(gaur|cant|buc|fibra|rest|sus|jos)\b/i;
const texts = (svg: string): string[] => [...svg.matchAll(/>([^<>]+)</g)].map((m) => m[1]).concat([...svg.matchAll(/aria-label="([^"]*)"/g)].map((m) => m[1]));

describe('productie — desenele in engleza', () => {
  it('desenul piesei: niciun cuvant romanesc, aceleasi gauri si canale, zecimale cu punct', () => {
    let decimals = 0;
    for (const part of model.parts) {
      /* numele materialului ramane cel din catalog */
      const own = { ...part, materialName: 'BOARD' };
      for (const program of programsFor(own)) {
        const ro = partDrawingSvg(own, program, { showHoleTable: true }), en = partDrawingSvg(own, program, { showHoleTable: true, locale: 'en', partName: 'Part' });
        expect(texts(en).filter((t) => ROMANIAN.test(t)), part.id).toEqual([]);
        expect(texts(en).filter((t) => /\d,\d/.test(t)), part.id).toEqual([]);
        decimals += texts(en).filter((t) => /\d\.\d/.test(t)).length;
        for (const tag of ['<g data-hole=', '<g data-groove=', '<line data-band=']) expect(en.split(tag).length, part.id).toBe(ro.split(tag).length);
      }
    }
    expect(decimals).toBeGreaterThan(10);
  });
  it('placa de debitare si coordonatele', () => {
    for (const m of plan.materials) for (const sheet of m.sheets) {
      const en = cutSheetSvg(model, m, sheet, { showCuts: true, locale: 'en', partNames: () => 'Part' }).replace(/aria-label="[^"]*"/, '');
      expect(texts(en).filter((t) => ROMANIAN.test(t))).toEqual([]);
      expect(en.split('<g data-part=').length).toBe(sheet.pieces.length + 1);
    }
    const row = model.parts.flatMap((p) => programsFor(p)).flatMap(holeTable).find((r) => r.face !== 'SUS')!;
    expect(holeCoordinates(row)[0]).toContain('mm de fața de jos');
    expect(holeCoordinates(row, 'en')[0]).toContain('mm from the lower face');
  });
  it('vederile corpului: numele traduse intra in desen, conturul ramane acelasi', () => {
    const names = { locale: 'en', cabinetName: 'Cabinet', partNames: () => 'Part' } as const;
    for (const c of model.cabinets) {
      for (const explode of [0, 0.6]) {
        const ro = cabinetIsometricSvg(model, c.id, { explode }), en = cabinetIsometricSvg(model, c.id, { explode, ...names });
        expect(texts(en).filter((t) => ROMANIAN.test(t)), c.no).toEqual([]);
        expect(en.split('<g data-').length, c.no).toBe(ro.split('<g data-').length);
      }
      expect(texts(cabinetFrontSvg(model, c.id, names)).filter((t) => ROMANIAN.test(t)), c.no).toEqual([]);
    }
  });
  it('cele doua limbi au aceleasi chei', () => {
    const keys = (x: object): string[] => Object.entries(x).flatMap(([k, v]) => (v && typeof v === 'object' ? keys(v).map((s) => `${k}.${s}`) : [k]));
    expect(keys(DRAWING_TEXTS.en)).toEqual(keys(DRAWING_TEXTS.ro));
  });
});
