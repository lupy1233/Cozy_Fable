import { describe, expect, it } from 'vitest';
import type { QuotingDraft } from '@marketplace/shared';
import type { QuotingCatalogItem, WorkspaceCabinetView } from './types';
import {
  POSITION_OPTIONS,
  addCabinet,
  allowedOptions,
  bulkUpdate,
  dedupeCabinetIds,
  duplicateCabinet,
  frontOf,
  groupByFront,
  groupByZone,
  mainHardware,
  newCabinet,
  otherLinesSale,
  removeCabinets,
  typeDef,
  updateCabinet,
  layoutForDraft,
  viewsForDraft,
  zoneOf,
  type DraftCabinet,
} from './workspace-model';

const empty: QuotingDraft = { camere: [], corpuri: [], extra: [], ajustari: {} };

function kitchen(): QuotingDraft {
  let d = empty;
  for (const tip of ['buc_baza', 'buc_baza', 'buc_suspendat', 'buc_suspendat', 'buc_coloana', 'panou_capat']) d = addCabinet(d, tip).draft;
  return d;
}

// fara zona: grupa vine din regula de tip (zoneOf), ca pentru un rand inca necalculat
const view = (id: string, sale: number, q = 1, extra: Partial<WorkspaceCabinetView> = {}): WorkspaceCabinetView =>
  ({
    cabinetId: id,
    quantity: q,
    carcass: null,
    front: { id: 'pal_alb', name: 'PAL alb', kind: 'PAL' },
    layout: null,
    warnings: [],
    workHours: 0,
    contents: { pieces: [], hardware: [], consumables: [] },
    sale,
    ...extra,
  }) as WorkspaceCabinetView;
const opt = (x: QuotingDraft, i = 0) => (x.corpuri[i] as unknown as { optiuni: Record<string, unknown> }).optiuni;

describe('modelul spatiului de lucru (OR-4)', () => {
  it('zonele, cu regula motorului: tipul superior → sus; tipul mai inalt de 1500 mm → coloane; panourile separat', () => {
    expect(zoneOf({ tip: 'buc_baza' })).toBe('base');
    expect(zoneOf({ tip: 'buc_suspendat' })).toBe('wall');
    expect(zoneOf({ tip: 'buc_coloana' })).toBe('tall');
    expect(zoneOf({ tip: 'panou_capat' })).toBe('panel');
    expect(zoneOf({ tip: 'buc_front_frigider' })).toBe('panel');
    // zone-grouping-differs-from-engine-zone: masca suspendata de baie (suspendat, nu superior) e jos; coloana de baie
    // de 1600 mm e coloana — ca zona din care motorul ia materialul de front
    expect(zoneOf({ tip: 'bai_masca_suspendata' })).toBe('base');
    expect(zoneOf({ tip: 'bai_coloana' })).toBe('tall');
  });

  it('zona din rezultatul calculului are prioritate in grupe', () => {
    const d = kitchen();
    const views = new Map(d.corpuri.map((c) => [c.id, view(c.id, 1, 1, { zone: 'tall' })]));
    expect(groupByZone(d, views).map((g) => [g.zone, g.ids.length])).toEqual([['tall', 6]]);
  });

  it('tip „constructor” / „toString” (schema accepta orice text): tipul custom, fara exceptie (prototype-key-tip-crash)', () => {
    for (const tip of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) {
      expect(typeDef(tip)).toBe(typeDef('custom'));
      expect(newCabinet(tip).tip).toBe('custom');
      expect(() => zoneOf({ tip })).not.toThrow();
      expect(() => allowedOptions(tip)).not.toThrow();
    }
  });

  it('corp nou: dimensiunile, bucatile si optiunile implicite ale tipului', () => {
    const c = newCabinet('buc_baza', 'x1');
    expect(c).toMatchObject({ id: 'x1', tip: 'buc_baza', latime: 600, inaltime: 742, adancime: 560, usi: 2, polite: 1, sertare: 0, cantitate: 1 });
    expect(c.optiuni).toMatchObject({ soclu: 'plinta', subBlat: true, contrablat: true, deschidere: 'balamale' });
    expect(newCabinet('tip_inexistent').tip).toBe('custom');
  });

  it('optiunile permise: tipul plus pozitia; panourile fara pozitie', () => {
    expect(allowedOptions('buc_baza')).toEqual(expect.arrayContaining(['deschidere', 'soclu', ...POSITION_OPTIONS]));
    expect(allowedOptions('panou_capat').some((o) => (POSITION_OPTIONS as readonly string[]).includes(o))).toBe(false);
  });

  it('corp adaugat fara camera: se creeaza camera tipului; al doilea corp intra in aceeasi camera', () => {
    const a = addCabinet(empty, 'buc_baza');
    expect(a.draft.camere).toHaveLength(1);
    expect(a.draft.camere[0].tip).toBe('bucatarie');
    const b = addCabinet(a.draft, 'buc_suspendat');
    expect(b.draft.camere).toHaveLength(1);
    expect(b.draft.corpuri.map((c) => c.cameraId)).toEqual([a.draft.camere[0].id, a.draft.camere[0].id]);
  });

  it('editarea in bloc schimba DOAR corpurile selectate (celelalte raman aceleasi obiecte)', () => {
    const d = kitchen();
    const sus = new Set(d.corpuri.filter((c) => zoneOf(c) === 'wall').map((c) => c.id));
    expect(sus.size).toBe(2);
    const next = bulkUpdate(d, sus, { palFrontId: 'mdf_vopsit_mat' });
    for (let i = 0; i < d.corpuri.length; i++) {
      const before = d.corpuri[i];
      const after = next.corpuri[i] as { palFrontId?: string };
      if (sus.has(before.id)) expect(after.palFrontId).toBe('mdf_vopsit_mat');
      else expect(next.corpuri[i]).toBe(before);
    }
    expect(bulkUpdate(d, new Set(), { palFrontId: 'x' })).toBe(d);
  });

  it('corpul mutat in alta camera isi pierde locul din 3D (era masurat in camera veche); altfel locul ramane', () => {
    const d = kitchen();
    const id = d.corpuri[0].id, amplasare = [{ x: 900, y: 0, z: 300, rot: 0 as const }];
    const placed = updateCabinet(d, id, { amplasare } as never);
    const room = placed.corpuri[0].cameraId;
    expect(updateCabinet(placed, id, { cameraId: room, latime: 450 }).corpuri[0]).toMatchObject({ amplasare, latime: 450 });
    expect(updateCabinet(placed, id, { cameraId: 'alta' }).corpuri[0]).not.toHaveProperty('amplasare');
    // camera noua data odata cu locul din ea: locul ramane
    expect(updateCabinet(placed, id, { cameraId: 'alta', amplasare } as never).corpuri[0]).toMatchObject({ cameraId: 'alta', amplasare });
  });

  it('optiunile se completeaza, nu se inlocuiesc; schimbarea tipului pastreaza dimensiunile', () => {
    const d = kitchen();
    const id = d.corpuri[0].id;
    const a = updateCabinet(d, id, { optiuni: { lateralaVazutaSt: true } });
    expect((a.corpuri[0] as unknown as { optiuni: Record<string, unknown> }).optiuni).toMatchObject({ lateralaVazutaSt: true, soclu: 'plinta' });
    const b = updateCabinet(a, id, { latime: 450, tip: 'buc_sertare' });
    expect(b.corpuri[0]).toMatchObject({ latime: 450, tip: 'buc_sertare' });
  });

  it('tipul schimbat: optiunile si bucatile pe care tipul nou nu le are iau valoarea tipului nou', () => {
    const d = kitchen();
    const id = d.corpuri[0].id; // buc_baza: soclu plinta, subBlat, contrablat, 2 usi, 1 polita
    const a = updateCabinet(d, id, { latime: 450, adancime: 500, optiuni: { deschidere: 'push', lateralaVazutaSt: true } });
    // jos → suspendat: fara soclu si fara blat (suspendatul nu le are); deschiderea aleasa ramane; pozitia ramane
    const wall = updateCabinet(a, id, { tip: 'buc_suspendat' });
    expect(opt(wall)).toMatchObject({ soclu: 'fara', subBlat: false, contrablat: false, deschidere: 'push', lateralaVazutaSt: true });
    // cotele schimbate de om raman; inaltimea si politele, ramase pe implicitele tipului vechi, trec pe ale tipului nou
    expect(wall.corpuri[0]).toMatchObject({ latime: 450, adancime: 500, inaltime: 720, usi: 2, polite: 2 });
    // jos cu usi → sertare: usile (camp pe care sertarele nu il au) devin 0; sertarele, lasate pe implicit, devin 3
    const drawers = updateCabinet(a, id, { tip: 'buc_sertare' });
    expect(drawers.corpuri[0]).toMatchObject({ tip: 'buc_sertare', usi: 0, polite: 0, sertare: 3 });
    // si inapoi: sertarele ramase pe implicitul lor trec pe implicitul corpului cu usi
    const back = updateCabinet(drawers, id, { tip: 'buc_baza' });
    expect(back.corpuri[0]).toMatchObject({ usi: 2, sertare: 0, polite: 1 });
    // un numar ales de om pe un camp pe care tipul nou il are ramane
    const four = updateCabinet(updateCabinet(a, id, { sertare: 2 }), id, { tip: 'buc_coloana' });
    expect(four.corpuri[0]).toMatchObject({ sertare: 2 });
  });

  it('tipul schimbat: optiunile ramase pe implicitul tipului vechi iau implicitul tipului nou (retype-keeps-old-type-default-options)', () => {
    const d = kitchen();
    const id = d.corpuri[0].id; // buc_baza
    const oven = newCabinet('buc_coloana');
    const toOven = updateCabinet(d, id, { tip: 'buc_coloana' });
    // nisa de 600 mm si usile suprapuse ale coloanei de cuptor, nu valorile implicite ale corpului de baza
    expect(opt(toOven)).toMatchObject({ nisa: 600, usiStivuite: true });
    expect(opt(toOven).nisa).toBe(oven.optiuni!.nisa);
    expect(toOven.corpuri[0]).toMatchObject({ inaltime: 2140, polite: 2, usi: 2 });
    // sertarele: sistemul de sertare al tipului
    const drawers = updateCabinet(d, id, { tip: 'buc_sertare' });
    expect(opt(drawers).tipSertar).toBe(newCabinet('buc_sertare').optiuni!.tipSertar);
    // o optiune aleasa de om (diferita de implicitul tipului vechi) ramane, daca tipul nou o are
    const nisa = updateCabinet(updateCabinet(d, id, { tip: 'buc_coloana' }), id, { optiuni: { nisa: 450 } });
    const kept = updateCabinet(nisa, id, { tip: 'buc_coloana_sertar' });
    if (allowedOptions('buc_coloana_sertar').includes('nisa')) expect(opt(kept).nisa).toBe(450);
  });

  it('tipul schimbat pe „Biblioteca”: inaltimea usilor tipului (800 mm), nu usi pe toata inaltimea (retype-inaltimeusi-undefined)', () => {
    const d = kitchen();
    const id = d.corpuri[0].id;
    const lib = updateCabinet(d, id, { tip: 'liv_biblioteca' });
    expect((lib.corpuri[0] as DraftCabinet).inaltimeUsi).toBe(800);
    // si inapoi: corpul de baza nu are campul → dispare
    const back = updateCabinet(lib, id, { tip: 'buc_baza' });
    expect('inaltimeUsi' in back.corpuri[0]).toBe(false);
    // o inaltime aleasa de om ramane la alt tip care are campul
    const custom = updateCabinet(lib, id, { inaltimeUsi: 600 });
    expect((custom.corpuri[0] as DraftCabinet).inaltimeUsi).toBe(600);
  });

  it('cuierul: agatatorile stau in polite (motorul le citeste de acolo); tipul nou ia implicitul lui', () => {
    const d = kitchen();
    const id = d.corpuri[0].id;
    const rack = updateCabinet(d, id, { tip: 'hol_cuier' });
    expect(rack.corpuri[0]).toMatchObject({ tip: 'hol_cuier', polite: Number(typeDef('hol_cuier').implicite?.polite) });
    const eight = updateCabinet(rack, id, { polite: 8 });
    // inapoi pe corpul de baza: cele 8 agatatori nu devin 8 polite
    const back = updateCabinet(eight, id, { tip: 'buc_baza' });
    expect(back.corpuri[0]).toMatchObject({ polite: 1 });
  });

  it('colt: a doua latime se poate schimba si ramane la schimbarea cotelor', () => {
    const d = addCabinet(empty, 'buc_colt');
    const id = d.id as string;
    const wide = updateCabinet(d.draft, id, { latime2: 1100 });
    expect(wide.corpuri[0]).toMatchObject({ latime: 900, latime2: 1100 });
    expect(updateCabinet(wide, id, { latime: 1000 }).corpuri[0]).toMatchObject({ latime: 1000, latime2: 1100 });
  });

  it('„Front” ales: sterge suprascrierile pe front si pe componenta (pret = eticheta), pastreaza inaltimile, cornisa, plinta', () => {
    const d = kitchen();
    const id = d.corpuri[0].id;
    const withOverrides: QuotingDraft = {
      ...d,
      corpuri: d.corpuri.map((c, i) =>
        i === 0 ? ({ ...c, frontMaterials: { DOOR: 'pal_x', DRAWER_FRONT: 'pal_y', CORNICE: 'pal_c' }, fronts: [{ kind: 'DOOR', materialId: 'pal_x', heightMm: 500 }, { kind: 'DOOR' }] } as DraftCabinet) : c,
      ),
    };
    const out = updateCabinet(withOverrides, id, { palFrontId: 'mdf_z' }).corpuri[0] as DraftCabinet;
    expect(out.palFrontId).toBe('mdf_z');
    expect(out.frontMaterials).toEqual({ CORNICE: 'pal_c' });
    expect(out.fronts).toEqual([{ kind: 'DOOR', heightMm: 500 }, { kind: 'DOOR' }]);
    // in bloc: aceeasi regula; „Ca la proiect” (gol) = fara material propriu
    const bulk = bulkUpdate(withOverrides, new Set([id]), { palFrontId: '' }).corpuri[0] as DraftCabinet;
    expect('palFrontId' in bulk).toBe(false);
    expect(bulk.frontMaterials).toEqual({ CORNICE: 'pal_c' });
  });

  it('„Deschidere” in bloc: doar pe tipurile care au optiunea; celelalte raman aceleasi obiecte (bulk-opening-writes-disallowed-option)', () => {
    let d = kitchen();
    d = addCabinet(d, 'dre_modul_polite').draft;
    const all = new Set(d.corpuri.map((c) => c.id));
    const next = bulkUpdate(d, all, { optiuni: { deschidere: 'push' } });
    d.corpuri.forEach((c, i) => {
      const allowed = allowedOptions(c.tip).includes('deschidere');
      if (allowed) expect(opt(next, i).deschidere).toBe('push');
      else expect(next.corpuri[i]).toBe(c);
    });
    expect(d.corpuri.some((c) => !allowedOptions(c.tip).includes('deschidere'))).toBe(true);
  });

  it('id-uri de corp duplicate: al doilea primeste un id nou, determinist (~2, ca serverul); fara duplicate, acelasi obiect', () => {
    const d = kitchen();
    expect(dedupeCabinetIds(d)).toBe(d);
    const dup: QuotingDraft = { ...d, corpuri: [d.corpuri[0], { ...d.corpuri[1], id: d.corpuri[0].id }, d.corpuri[2]] };
    const fixed = dedupeCabinetIds(dup);
    const ids = fixed.corpuri.map((c) => c.id);
    expect(new Set(ids).size).toBe(3);
    expect(ids[0]).toBe(d.corpuri[0].id);
    expect(ids[1]).toBe(`${d.corpuri[0].id}~2`);
    expect(fixed.corpuri[1]).toMatchObject({ tip: d.corpuri[1].tip });
    // a doua fila / al doilea membru: aceleasi id-uri
    expect(dedupeCabinetIds(dup).corpuri.map((c) => c.id)).toEqual(ids);
  });

  it('corp fara fronturi (calculul nu are piese de front): fara eticheta si grupa separata „fara front”', () => {
    const d = kitchen();
    const catalog = new Map<string, QuotingCatalogItem>();
    const v = view(d.corpuri[0].id, 10, 1, { front: null });
    expect(frontOf(d.corpuri[0] as DraftCabinet, d, v, catalog).kind).toBe('NONE');
    const views = new Map(d.corpuri.map((c, i) => [c.id, i === 0 ? v : view(c.id, 10)]));
    const g = groupByFront(d, views, catalog);
    expect(g.map((x) => [x.front?.kind, x.ids.length])).toEqual([
      ['NONE', 1],
      ['PAL', 5],
    ]);
  });

  it('duplicare si stergere', () => {
    const d = kitchen();
    const dup = duplicateCabinet(d, d.corpuri[0].id);
    expect(dup.draft.corpuri).toHaveLength(d.corpuri.length + 1);
    expect(dup.draft.corpuri[1]).toMatchObject({ tip: 'buc_baza', id: dup.id });
    expect(removeCabinets(dup.draft, new Set([dup.id!])).corpuri.map((c) => c.id)).toEqual(d.corpuri.map((c) => c.id));
  });

  it('OR-5a: copia unui corp importat nu poarta sursa (piesa din cerere ramane una singura)', () => {
    const d = kitchen();
    const src = { cheie: 'room:r1', lot: '00000000-0000-4000-8000-000000000001', parte: 'main', semne: ['decor'] };
    const withSource = { ...d, corpuri: d.corpuri.map((c, i) => (i === 0 ? ({ ...c, sursa: src } as typeof c) : c)) };
    const dup = duplicateCabinet(withSource, withSource.corpuri[0].id);
    expect((dup.draft.corpuri[0] as { sursa?: unknown }).sursa).toEqual(src);
    expect('sursa' in (dup.draft.corpuri[1] as object)).toBe(false);
  });

  it('grupe pe zone cu subtotal (vanzare × cantitate); subtotal necunoscut cand lipseste calculul', () => {
    const d = kitchen();
    const views = new Map(d.corpuri.map((c, i) => [c.id, view(c.id, 100 * (i + 1), i === 0 ? 2 : 1)]));
    const g = groupByZone(d, views);
    expect(g.map((x) => [x.zone, x.ids.length, x.subtotal])).toEqual([
      ['base', 2, 100 * 2 + 200],
      ['wall', 2, 300 + 400],
      ['tall', 1, 500],
      ['panel', 1, 600],
    ]);
    views.delete(d.corpuri[0].id);
    expect(groupByZone(d, views)[0].subtotal).toBeNull();
  });

  it('grupe pe front: PAL / MDF separat, cu subtotal', () => {
    const sus = (d: QuotingDraft) => new Set(d.corpuri.filter((c) => zoneOf(c) === 'wall').map((c) => c.id));
    let d = kitchen();
    d = { ...d, materiale: { palFrontId: 'pal_alb' } };
    d = bulkUpdate(d, sus(d), { palFrontId: 'mdf_mat' });
    const catalog = new Map<string, QuotingCatalogItem>([
      ['pal_alb', { id: 'pal_alb', group: 'SHEET', name: 'PAL alb', colorHex: '#ffffff' } as QuotingCatalogItem],
      ['mdf_mat', { id: 'mdf_mat', group: 'MDF_FINISHED', name: 'MDF mat', colorHex: '#334455' } as QuotingCatalogItem],
    ]);
    // fara frontul din calcul (randuri inca necalculate): din ciorna
    const views = new Map(d.corpuri.map((c) => [c.id, view(c.id, 10, 1, { front: undefined })]));
    const g = groupByFront(d, views, catalog);
    expect(g.map((x) => [x.front?.kind, x.front?.name, x.ids.length, x.subtotal])).toEqual([
      ['PAL', 'PAL alb', 4, 40],
      ['MDF', 'MDF mat', 2, 20],
    ]);
  });

  it('randul de final: „Produse” minus grupele (blatul, camera, placile intregi, extra); necunoscut cat lipseste un pret', () => {
    const g = (subtotal: number | null) => ({ key: 'x', ids: ['a'], subtotal });
    expect(otherLinesSale(7608, [g(4435), g(1708), g(1123)])).toBe(342);
    // la bani: subtotalurile afisate (2 zecimale) se aduna exact la total (whole-lei-rounding-breaks-subtotal-sum)
    expect(otherLinesSale(100.2, [g(100)])).toBe(0.2);
    expect(otherLinesSale(100.004, [g(100)])).toBe(0);
    expect(otherLinesSale(7608.37, [g(4435.12), g(1708.05), g(1123.2)])).toBe(342);
    expect(otherLinesSale(7608, [g(4435), g(null)])).toBeNull();
    expect(otherLinesSale(undefined, [g(1)])).toBeNull();
  });

  it('feroneria principala: balamaua inaintea altor linii', () => {
    const v = view('a', 1, 1, {
      contents: {
        pieces: [],
        consumables: [],
        hardware: [
          { name: 'Picior', code: null, role: 'LEG', count: 4, unit: 'buc', length: null },
          { name: 'Balama', code: null, role: 'HINGE', count: 4, unit: 'buc', length: null },
        ],
      },
    });
    expect(mainHardware(v)).toEqual({ name: 'Balama', count: 4 });
    expect(mainHardware(undefined)).toBeNull();
  });
});

describe('runda 2 (G9, G10, partiale)', () => {
  const one = (tip: string, extra: Partial<DraftCabinet> = {}): QuotingDraft => {
    const out = addCabinet(empty, tip);
    return updateCabinet(out.draft, out.id as string, extra as never);
  };
  const first = (d: QuotingDraft) => d.corpuri[0] as DraftCabinet;

  it('G9: inaltimea usilor 0 scrisa explicit (toata inaltimea) = implicitul; la „Biblioteca” vine 800 mm', () => {
    let d = one('custom', { inaltimeUsi: 0 });
    d = updateCabinet(d, first(d).id, { tip: 'liv_biblioteca' });
    expect(first(d).inaltimeUsi).toBe(800);
    // o inaltime aleasa de om ramane
    let e = one('custom', { inaltimeUsi: 650 });
    e = updateCabinet(e, first(e).id, { tip: 'liv_biblioteca' });
    expect(first(e).inaltimeUsi).toBe(650);
  });

  it('G9: bara false scrisa explicit = implicitul; la dulap vine bara (implicitul tipului nou)', () => {
    let d = one('corp_baza', { bara: false });
    d = updateCabinet(d, first(d).id, { tip: 'dor_dulap' });
    expect(first(d).bara).toBe(true);
  });

  it('G9: un corp cu tipul schimbat dupa calcul ia zona tipului nou (nu ramane in grupa veche pana vine pretul)', () => {
    const d = kitchen();
    const priced = d;
    const retyped = updateCabinet(d, d.corpuri[0].id, { tip: 'buc_suspendat' });
    const views = viewsForDraft(d.corpuri.map((c) => ({ ...view(c.id, 10), zone: zoneOf(c) })), retyped, priced);
    expect(views.get(d.corpuri[0].id)?.zone).toBe('wall');
    expect(groupByZone(retyped, views).find((g) => g.zone === 'wall')?.ids).toContain(d.corpuri[0].id);
    // restul raman obiectele calculului
    expect(views.get(d.corpuri[1].id)?.zone).toBe('base');
  });

  it('partial: frontul ales in bloc sterge si suprascrierile panoului de capat si ale umplerii; plinta si cornisa raman', () => {
    let d = kitchen();
    const id = d.corpuri[0].id;
    d = { ...d, corpuri: d.corpuri.map((c) => (c.id === id ? { ...c, frontMaterials: { END_PANEL: 'mdf_x', FILLER: 'mdf_x', PLINTH: 'pal_p', CORNICE: 'pal_c', DOOR: 'mdf_x' } } : c)) };
    d = bulkUpdate(d, new Set([id]), { palFrontId: 'pal_alb' });
    expect(first(d).frontMaterials).toEqual({ PLINTH: 'pal_p', CORNICE: 'pal_c' });
  });

  it('G10: fara rotunjire de pret, abaterea la bani a fiecarei bucati nu face un rand „±0,01”', () => {
    // 3 corpuri × 2 bucati, vanzarea pe bucata rotunjita la bani: totalul exact difera cu 0,02
    const groups = [{ key: 'base', ids: ['a', 'b', 'c'], subtotal: 300.02, units: 6 }];
    expect(otherLinesSale(300.04, groups)).toBe(0);
    expect(otherLinesSale(300, groups)).toBe(0);
    // un rand real (blat, extra) ramane
    expect(otherLinesSale(312.5, groups)).toBe(12.48);
    // groupByZone numara bucatile
    const d = kitchen();
    const views = new Map(d.corpuri.map((c) => [c.id, view(c.id, 10, 2)]));
    expect(groupByZone(d, views).reduce((s, g) => s + (g.units ?? 0), 0)).toBe(12);
  });
});

describe('runda 2 — desenul cat asteapta pretul', () => {
  const layout = {
    width: 650,
    height: 720,
    base: 100,
    depth: 560,
    approximate: false,
    panels: [
      { role: 'SIDE', name: 'L', component: null, kind: 'corp', materialId: null, x: -316.5, y: 460, z: 0, w: 18, h: 720, d: 560, normal: 'x', hinge: null },
      { role: 'DOOR', name: 'U', component: 'DOOR', kind: 'front', materialId: null, x: 0, y: 460, z: 290, w: 646, h: 716, d: 18, normal: 'z', hinge: 'LEFT' },
      { role: 'PLINTH', name: 'P', component: 'PLINTH', kind: 'front', materialId: null, x: 0, y: 50, z: 250, w: 650, h: 100, d: 18, normal: 'z', hinge: null },
    ],
  };
  const cab = (extra: Partial<DraftCabinet> = {}) => ({ id: 'a', tip: 'buc_baza', latime: 650, inaltime: 720, adancime: 560, usi: 1, ...extra }) as DraftCabinet;

  it('latimea schimbata (650 → 660) cat asteapta calculul: desenul arata 660, marcat aproximativ; soclul ramane', () => {
    const out = layoutForDraft(layout, cab({ latime: 660 }), cab());
    expect(out.stale).toBe(true);
    expect(out.layout?.width).toBe(660);
    expect(out.layout?.approximate).toBe(true);
    const door = out.layout!.panels.find((p) => p.role === 'DOOR')!;
    expect(door.w).toBeCloseTo((646 * 660) / 650);
    const plinth = out.layout!.panels.find((p) => p.role === 'PLINTH')!;
    expect([plinth.y, plinth.h]).toEqual([50, 100]);
  });

  it('inaltimea carcasei: piesele de deasupra soclului se intind de la soclu in sus', () => {
    const out = layoutForDraft(layout, cab({ inaltime: 900 }), cab());
    const side = out.layout!.panels.find((p) => p.role === 'SIDE')!;
    expect(side.h).toBeCloseTo(900);
    expect(side.y - side.h / 2).toBeCloseTo(100);
    expect(out.layout?.height).toBe(900);
  });

  it('aceleasi cote: desenul calculului, neschimbat; alt tip: fara desen pana la calcul', () => {
    expect(layoutForDraft(layout, cab(), cab())).toEqual({ layout, stale: false });
    expect(layoutForDraft(layout, cab({ tip: 'buc_suspendat' }), cab())).toEqual({ layout: null, stale: true });
  });

  // runda 3 (R3-7, drawing-count-change-shown-as-exact): ca in docs/19 — numarul de usi / sertare / polite asteapta
  // calculul („Se calculează desenul…”); orice alta schimbare → desenul vechi, marcat „Desen aproximativ”
  it('alt numar de usi, sertare sau polite (cu sau fara cote schimbate): fara desen vechi pana la calcul', () => {
    for (const extra of [{ usi: 2 }, { sertare: 3 }, { polite: 2 }, { usi: 2, latime: 900 }]) {
      expect(layoutForDraft(layout, cab(extra), cab())).toEqual({ layout: null, stale: true });
    }
  });

  it('optiunile schimbate cu aceleasi cote (balamale pe dreapta, sticla, inaltimea usilor, fronturi): desenul vechi, marcat aproximativ', () => {
    const opts = (o: Record<string, unknown>) => cab({ optiuni: o } as Partial<DraftCabinet>);
    const before = opts({ deschidere: 'balamale', balamaleDreapta: false });
    for (const after of [
      opts({ deschidere: 'balamale', balamaleDreapta: true }),
      opts({ deschidere: 'balamale', balamaleDreapta: false, sticla: true }),
      opts({ deschidere: 'balamale', balamaleDreapta: false, inaltimeUsi: 500 }),
      { ...before, fronts: [{ kind: 'DOOR', materialId: 'mdf_alb' }] } as DraftCabinet,
    ]) {
      const out = layoutForDraft(layout, after, before);
      expect(out.stale).toBe(true);
      expect(out.layout?.approximate).toBe(true);
      expect(out.layout?.panels).toEqual(layout.panels);
    }
  });

  it('doar cantitatea sau numele schimbate: desenul ramane exact', () => {
    expect(layoutForDraft(layout, cab({ cantitate: 3 }), cab())).toEqual({ layout, stale: false });
    expect(layoutForDraft(layout, cab({ nume: 'Altul' } as Partial<DraftCabinet>), cab())).toEqual({ layout, stale: false });
  });
});

describe('etapa 2a — docs/19 „Probleme cunoscute dupa OR-4, punctul 1”', () => {
  // 2: plinth-fronts-entry-cleared-contradicts-keep-rule — o ciorna venita prin API / sablon cu plinta in fronts[]
  it('frontul nou sterge materialul fronturilor corpului din fronts[], dar nu al plintei si al cornisei', () => {
    let d = kitchen();
    const id = d.corpuri[0].id;
    const fronts = [
      { kind: 'DOOR', materialId: 'mdf_x', heightMm: 700 },
      { kind: 'PLINTH', materialId: 'pal_p' },
      { kind: 'CORNICE', materialId: 'pal_c' },
    ];
    d = { ...d, corpuri: d.corpuri.map((c) => (c.id === id ? { ...c, fronts } : c)) };
    d = updateCabinet(d, id, { palFrontId: 'pal_alb' });
    expect((d.corpuri[0] as DraftCabinet).fronts).toEqual([{ kind: 'DOOR', heightMm: 700 }, { kind: 'PLINTH', materialId: 'pal_p' }, { kind: 'CORNICE', materialId: 'pal_c' }]);
  });
});
