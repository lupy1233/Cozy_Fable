/* Productie: modelul proiectului — legatura cu lista de debitare (acelasi numar de piese, aceleasi cote de taiere). */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import * as v2deb from '../src/v2/cut-list';
import { sampleKitchenL } from '../src/index';
import { buildProduction } from '../src/production/model';
import { AZI, OFERTE, clona, construiesteOferta } from './harness.mjs';
import * as tipuri from '../src/legacy/tipuri-corpuri.js';

const FIX = path.join(__dirname, 'fixtures');
const catalog = JSON.parse(fs.readFileSync(path.join(FIX, 'catalog.snapshot.json'), 'utf8'));
type AnyRec = Record<string, any>;

function check(label: string, offer: AnyRec) {
  const model = buildProduction(clona(offer), clona(catalog), { azi: AZI });
  const cut = v2deb.listaDebitare(clona(offer), clona(catalog), { azi: AZI }) as AnyRec;
  /* fiecare reper din lista de debitare = piesele de productie cu acelasi reper, in acelasi numar si cu aceleasi cote */
  for (const r of cut.repere) {
    const mine = model.parts.filter((p) => p.reperId === r.id);
    expect(mine.reduce((s, p) => s + p.quantity, 0), `${label} ${r.id} ${r.reper}`).toBe(r.buc);
    for (const p of mine) {
      /* fundul cutiei de sertar se taie cat cutia la exterior; cota e cea spusa pe corp */
      if (p.kind === 'BOX_BOTTOM' && p.name === 'Fund sertar PFL' && (p.length !== r.l || p.width !== r.w)) {
        expect(model.issues.some((i) => i.code === 'DRAWER_BOTTOM_SIZE' && i.cabinetId === p.cabinetId && i.severity === 'WARN' && i.params?.boxW === p.length && i.params?.boxL === p.width && i.params?.w === r.l && i.params?.l === r.w), `${label} ${p.id}`).toBe(true);
        expect([p.cutLength, p.cutWidth, p.materialId], `${label} ${p.id}`).toEqual([p.length, p.width, r.materialId]);
        continue;
      }
      /* celelalte abateri, tot cu avertizare pe corp: la colt foile se taie mai inguste decat in oferta, iar plinta mai lunga */
      const corner = p.name.startsWith('Front pliant'), less = corner ? 2 + p.thickness : 0;
      const plinth = p.name.startsWith('Plintă braț'), more = plinth ? p.length - r.l : 0;
      expect([p.length, p.width, p.cutLength, p.cutWidth, p.materialId], `${label} ${r.id}`).toEqual([r.l + more, r.w - less, r.lBrut + more, r.wBrut - less, r.materialId]);
      if (plinth) expect(Math.abs(more - 50), `${label} ${p.id}`).toBeCloseTo(p.thickness / 2, 0);
      const code = corner ? 'CORNER_DOORS_CUT' : plinth ? 'CORNER_PLINTH_CUT' : null;
      if (code) expect(model.issues.some((i) => i.code === code && i.cabinetId === p.cabinetId && i.severity === 'WARN'), `${label} ${p.id}`).toBe(true);
    }
  }
  expect(model.parts.every((p) => p.reperId), label).toBe(true);
  expect(new Set(model.parts.map((p) => p.id)).size, label).toBe(model.parts.length);
  for (const p of model.parts) if (p.cabinetNo !== 'CAM') expect(p.frames.length, p.id).toBe(p.perCabinet);
  return model;
}

describe('productie — modelul proiectului', () => {
  it('bucataria in L: aceleasi repere ca lista de debitare', () => {
    const m = check('L', sampleKitchenL() as AnyRec);
    expect(m.cabinets.length).toBeGreaterThan(8);
    if (process.env.PROD_SAMPLE) fs.writeFileSync(process.env.PROD_SAMPLE, JSON.stringify(m));
  });
  it('ofertele din setul de aur', () => {
    for (const [id, def] of Object.entries(OFERTE as AnyRec)) check(id, construiesteOferta(tipuri, def, catalog) as AnyRec);
  });
  it('fara preturi in model', () => {
    const text = JSON.stringify(buildProduction(sampleKitchenL() as AnyRec, clona(catalog), { azi: AZI }));
    expect(text).not.toMatch(/pret|cost|price|marja|adaos|manopera/i);
  });
});
