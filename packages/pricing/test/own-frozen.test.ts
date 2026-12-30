/* O versiune inghetata dupa ce firmele au primit regulile lor isi tine toate regulile scrise (docs/23 §11.1). O regula aparuta mai tarziu
   ii lipseste, deci codul care o citeste trebuie sa spuna ce inseamna lipsa ei: „ca inainte”. Fotografia din fixture e a regulilor de
   la 30 decembrie 2026. Cand testul acesta pica, s-ar schimba piesele unei oferte deja trimise: se repara codul, nu fotografia; pentru
   reguli noi se adauga alta fotografie langa ea. */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { productionLabelsHtml, productionSheetsHtml } from '../src/production/export/documents';
import { frozenProject, made, type FrozenRules } from './own-frozen';

interface Photo extends FrozenRules { frozenOn: string; cabinets: { name: string; room: string; cabinet: Record<string, unknown>; made: string[] }[] }
const photo = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'frozen-rules-2026-12-30.json'), 'utf8')) as Photo;

describe(`versiunea inghetata cu regulile de la ${photo.frozenOn}`, () => {
  const info = { projectNumber: 'OF-2026-0001', versionNo: 1, day: '2026-12-30', companyName: 'Firma de probă' };
  it.each(photo.cabinets.map((c) => [c.name, c] as const))('%s: aceleasi piese, gauri si feronerie; fisele si etichetele ies intregi', (_, c) => {
    const r = frozenProject(c.cabinet, c.room, photo);
    expect(made(r)).toEqual(c.made);
    /* o regula citita doar de fise nu se vede in piese: lipsa ei opreste desenul sau scrie „undefined” */
    for (const html of [productionSheetsHtml(r, info), productionLabelsHtml(r, info)]) expect(html).not.toMatch(/undefined|NaN/);
  });
});
