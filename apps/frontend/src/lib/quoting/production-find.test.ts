import { production } from '@marketplace/pricing';
import { describe, expect, it } from 'vitest';
import { sampleModel } from '@/components/production3d/sample-model';
import { findByCode, findInProduction, type Found } from './production-find';
import { sampleProduction } from './production-fixture';
import { cabinetRooms, productionIndex, type Part } from './production-model';

// docs/23: „Caută piesa după cod”. Regula: un cod din alt calcul nu deschide niciodata alta piesa.
const model = sampleModel();
const index = productionIndex({ ...sampleProduction(), model, plan: production.optimizeCutting(model.parts, model.materials) });
const name = (p: Part) => `${p.name} ${index.cabinets.get(p.cabinetId)?.name ?? ''}`;
const part = (partId: string, side: 1 | 2 = 1): Found => ({ kind: 'part', partId, side });

describe('cautarea dupa cod', () => {
  it('fiecare piesa se gaseste scrisa in patru feluri', () => {
    for (const p of model.parts) {
      const [cabinet, no] = p.id.split('-');
      for (const text of [p.id, `${cabinet.toLowerCase()} ${Number(no)}`, `${cabinet.slice(1)}-${Number(no)}`, `  *${p.id}*\n`]) expect(findByCode(index, text), text).toEqual(part(p.id));
    }
  });

  it('codul de bare e numele programului: fata a doua se deschide pe partea ei', () => {
    let twoSided = 0;
    for (const p of model.parts) {
      const programs = index.programsOf(p.id);
      for (const g of programs) expect(findByCode(index, g.name), g.name).toEqual(part(p.id, g.side));
      if (programs.length === 2) twoSided += 1;
      // o singura asezare: partea a doua nu exista
      else expect(findByCode(index, `${p.id}_2`), p.id).toBeNull();
    }
    expect(twoSided).toBeGreaterThan(0);
  });

  it('corpul, randul din lista de debitare si codul din oferta', () => {
    for (const c of model.cabinets) expect(findByCode(index, c.no.toLowerCase())).toEqual({ kind: 'cabinet', cabinetId: c.id });
    for (const line of production.cutLines(model)) expect(findByCode(index, line.code)).toEqual({ kind: 'row', code: line.code, from: 'supplier', partIds: line.parts.map((p) => p.id) });
    const row = findByCode(index, 'r1');
    expect(row).toMatchObject({ kind: 'row', code: 'R1', from: 'offer' });
    expect(row?.kind === 'row' && row.partIds).toEqual(model.parts.filter((p) => p.reperId === 'R1').map((p) => p.id));
  });

  it('un cod necunoscut nu deschide nimic, nici macar ca text', () => {
    for (const text of ['C1-99', 'C999-01', 'C999', 'P9999', 'R9999', '1-99', '0-0', 'CAM-01', 'C1-01_3', 'C1-01-01-01', '742', '5940000000000']) {
      const r = findInProduction(index, text, name);
      expect([r.code, r.exact], text).toEqual([true, null]);
    }
    // un cod inceput arata si ce urmeaza, dar exact ramane doar piesa cu numarul scris
    const started = findInProduction(index, 'C1-1', name);
    expect(started.exact).toEqual(part('C1-01'));
    expect(started.more.length).toBeGreaterThan(0);
    for (const f of started.more) expect(f.kind === 'part' && f.partId).toMatch(/^C1-1\d$/);
  });

  it('cuvintele se cauta fara diacritice, in orice ordine; un numar de corp inseamna chiar corpul acela', () => {
    const found = (text: string) => findInProduction(index, text, name);
    const doors = found('usa');
    expect(doors.code).toBe(false);
    expect(doors.more.length).toBeGreaterThan(0);
    for (const f of doors.more) expect(index.parts.get(f.kind === 'part' ? f.partId : '')?.name).toMatch(/^Ușă/);
    const own = found('laterala c2').more.map((f) => f.kind === 'part' && index.parts.get(f.partId)?.cabinetNo);
    expect(new Set(own)).toEqual(new Set(['C2']));
    expect(found('c2 lat').more).toEqual(found('laterala c2').more);
    expect(found('zzz').more).toEqual([]);
    expect(found('   ')).toEqual({ code: false, exact: null, more: [] });
  });

  it('si „Caută un corp” intelege codul unei piese: arata corpul ei; numele se cauta ca inainte', () => {
    const small = productionIndex(sampleProduction());
    const rooms = (text: string) => cabinetRooms(small, text, false).flatMap((g) => g.cabinets.map((c) => c.no));
    for (const text of ['C2-01', 'c2 1', '2-1', 'C2-01_2']) expect(rooms(text), text).toEqual(['C2']);
    expect(rooms('C9-01')).toEqual([]);
    expect(rooms('suspendat')).toEqual(['C2']);
    expect(rooms('c1')).toEqual(['C1']);
  });
});
