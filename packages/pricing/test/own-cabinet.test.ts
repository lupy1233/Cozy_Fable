/* Corpul nou si cel schimbat, dupa regulile firmei (docs/23 §11): cotele, usile si cutia de sertar cu care porneste. */
import { describe, expect, it } from 'vitest';
import { priceCabinetV2 } from '../src/index';
import { CABINET_TYPE_DEFS } from '../src/v2/cabinet-types.data';
import { constructionOfSections, resolveConstruction } from '../src/v2/construction';
import { doorsForWidth } from '../src/v2/own-cabinet';
import { composePerMeter } from '../src/v2/per-meter';
import { addCabinet, bulkUpdate, disableZonesPatch, newCabinet, updateCabinet } from '../src/workspace/draft-edit';
import { AZI, clona } from './harness.mjs';
import { catalog, ownResolved } from './own-construction';
import { corp } from './production-fixtures';

const K = resolveConstruction();
const dims = (tip: string, k = K) => { const c = newCabinet(tip, 'x', k); return [c.latime, c.inaltime, c.adancime]; };
const draft = (...corpuri: unknown[]) => ({ camere: [{ id: 'r1', tip: 'bucatarie' }], corpuri }) as never;

describe('corpul nou', () => {
  it('fara regulile firmei ramane cel dinainte, la orice tip', () => {
    for (const tip of Object.keys(CABINET_TYPE_DEFS)) expect(newCabinet(tip, 'x', null), tip).toEqual(newCabinet(tip, 'x'));
    expect(dims('buc_baza', null as never)).toEqual([600, 742, 560]);
  });
  it('cotele: jos 750 x 530, suspendat 720 x 320, coloana 2158 x 560, dulap 580, cel cu usi glisante 650, modul deschis 550, baie 450, biblioteca 300', () => {
    expect(['buc_baza', 'buc_sertare', 'buc_suspendat', 'buc_coloana', 'dor_dulap', 'dor_dulap_glisant', 'dre_modul_bara', 'bai_masca', 'liv_biblioteca'].map((t) => dims(t).slice(1)))
      .toEqual([[750, 530], [750, 530], [720, 320], [2158, 560], [2200, 580], [2200, 650], [2400, 550], [600, 450], [2000, 300]]);
    expect(dims('buc_front_masina_vase').slice(0, 2)).toEqual([597, 747]);
    /* nisa de 1780 fara rostul de deasupra: usa coloanei incepe exact peste cele doua fronturi */
    expect(dims('buc_front_frigider').slice(0, 2)).toEqual([597, 1777]);
    expect(dims('buc_front_frigider', resolveConstruction({ fronts: { gapMm: 4 } })).slice(0, 2)).toEqual([596, 1776]);
    const own = resolveConstruction({ sizes: { baseH: 720, baseD: 560, dressingD: 500 }, fronts: { gapMm: 4 } });
    expect([dims('buc_baza', own), dims('dre_modul_bara', own), dims('buc_front_masina_vase', own)]).toEqual([[600, 720, 560], [1000, 2400, 500], [596, 716, 18]]);
  });
  it('o usa pana la 700, doua peste; coloanele cu usi suprapuse, glisantele si comoda TV raman ale tipului', () => {
    expect([600, 700, 701, 1400, 1401].map((w) => doorsForWidth('buc_baza', w, K))).toEqual([1, 1, 2, 2, 4]);   // de la 1000 are perete la mijloc
    expect(newCabinet('buc_baza', 'x', K).usi).toBe(1);
    expect(newCabinet('buc_chiuveta', 'x', K).usi).toBe(2);
    for (const tip of ['buc_coloana', 'dor_dulap_glisant', 'liv_comoda_tv', 'buc_jolly', 'buc_sertare']) expect(newCabinet(tip, 'x', K).usi, tip).toBe(newCabinet(tip, 'x').usi);
  });
  it('sertarele: cutia din placa a firmei; laterale de metal doar cand le face de obicei; dulapul primeste plinta', () => {
    expect(newCabinet('buc_sertare', 'x', K).optiuni!.tipSertar).toBe('bile');
    const metal = resolveConstruction({ drawers: { box: 'METAL' } });
    expect([newCabinet('buc_sertare', 'x', metal), newCabinet('dor_comoda', 'x', metal), newCabinet('buc_suspendat', 'x', metal)].map((c) => c.optiuni!.tipSertar))
      .toEqual(['tandembox', CABINET_TYPE_DEFS.dor_comoda.optiuni.includes('tipSertar') ? 'tandembox' : 'bile', 'bile']);
    expect([newCabinet('dor_dulap', 'x', K), newCabinet('dor_comoda', 'x', K), newCabinet('buc_baza', 'x', K)].map((c) => c.optiuni!.soclu)).toEqual(['plinta', 'picioare', 'plinta']);
    expect([newCabinet('dor_dulap_glisant', 'x', K).optiuni!.soclu, newCabinet('dor_dulap_glisant', 'x').optiuni!.soclu]).toEqual(['plinta', 'picioare']);
  });
});

describe('raftul fara usi', () => {
  it('isi arata spatele, deci il primeste din placa; cu usi, sau fara regulile firmei, ramane cel subtire', () => {
    const seen = (tip: string, k: typeof K | null) => newCabinet(tip, 'x', k).optiuni!.spateVazut;
    for (const tip of ['raft', 'bir_etajera']) expect([tip, newCabinet(tip, 'x', K).usi ?? 0, seen(tip, K), seen(tip, null)]).toEqual([tip, 0, true, false]);
    const start = newCabinet('liv_biblioteca', 'x', K);
    expect([(start.usi ?? 0) > 0, start.optiuni!.spateVazut]).toEqual([(start.usi ?? 0) > 0, !((start.usi ?? 0) > 0)]);
    for (const tip of ['dre_modul_polite', 'dre_modul_bara', 'buc_baza', 'liv_vitrina']) expect([tip, seen(tip, K) ?? false]).toEqual([tip, false]);
  });
  it('oferta o spune la cel pus deja, si cand corpul e impartit pe zone, toate deschise', () => {
    const cell = (type: string) => ({ type, ...(type === 'DOOR' ? { doors: 1, shelves: 1 } : { shelves: 2 }) }), zones = (...types: string[]) => ({ usi: 0, polite: 0, zones: { columns: [{ cells: types.map(cell) }] } });
    const told = (over: Record<string, unknown>, section: Record<string, unknown> | null = {}) => {
      const cabinet = corp('liv_biblioteca', { latime: 1200, inaltime: 1920, adancime: 350, ...over }), resolved = section ? ownResolved(section) : undefined;
      return (priceCabinetV2(cabinet as never, clona(catalog) as never, { today: AZI, ...(resolved ? { resolved } : {}), roomType: 'living' } as never) as unknown as { avertizari: string[] }).avertizari.some((w) => /^Raftul nu are uși/.test(w));
    };
    expect([told({ usi: 0 }), told({ usi: 2, optiuni: { deschidere: 'fara' } }), told(zones('OPEN', 'OPEN'))]).toEqual([true, true, true]);
    expect([told({ usi: 2 }), told(zones('DOOR', 'OPEN')), told({ usi: 0, optiuni: { spateVazut: true } }), told({ usi: 0 }, null)]).toEqual([false, false, false, false]);
  });
});

describe('corpul schimbat', () => {
  it('latimea noua schimba numarul de usi doar cat timp e cel dat de regula', () => {
    const d = draft({ ...newCabinet('buc_baza', 'a', K), cameraId: 'r1' });
    const usi = (x: ReturnType<typeof updateCabinet>) => x.corpuri[0].usi;
    expect(usi(updateCabinet(d, 'a', { latime: 800 }, K))).toBe(2);
    expect(usi(updateCabinet(updateCabinet(d, 'a', { latime: 800 }, K), 'a', { latime: 600 }, K))).toBe(1);
    expect(usi(updateCabinet(updateCabinet(d, 'a', { usi: 2 }, K), 'a', { latime: 650 }, K))).toBe(2);          // ales de om
    expect(usi(updateCabinet(d, 'a', { latime: 800, usi: 1 }, K))).toBe(1);
    expect(usi(updateCabinet(d, 'a', { latime: 800 }))).toBe(1);                                                 // fara reguli: ca pana acum
    expect(bulkUpdate(d, new Set(['a']), { latime: 900 }, K).corpuri[0].usi).toBe(2);
    const slide = draft({ ...newCabinet('dor_dulap', 'a', K), usi: 2, latime: 1200, optiuni: { deschidere: 'glisante' }, cameraId: 'r1' });
    expect(usi(updateCabinet(slide, 'a', { latime: 600 }, K))).toBe(2);
  });
  it('alt tip: ce era de la inceput ia cotele noului tip, ce a schimbat omul ramane', () => {
    const d = draft({ ...newCabinet('buc_baza', 'a', K), cameraId: 'r1' });
    const tall = updateCabinet(d, 'a', { tip: 'buc_coloana' }, K).corpuri[0];
    expect([tall.inaltime, tall.adancime, tall.usi, tall.optiuni!.nisa]).toEqual([2158, 560, 2, 590]);
    const wall = updateCabinet(updateCabinet(d, 'a', { adancime: 600 }, K), 'a', { tip: 'buc_suspendat' }, K).corpuri[0];
    expect([wall.inaltime, wall.adancime, wall.usi]).toEqual([720, 600, 1]);
    /* corpul pus inainte de reguli, la cotele tipului */
    const old = updateCabinet(draft({ ...newCabinet('buc_baza', 'a'), cameraId: 'r1' }), 'a', { tip: 'buc_suspendat' }, K).corpuri[0];
    expect([old.inaltime, old.adancime]).toEqual([720, 320]);
  });
  it('adaugarea si intoarcerea de la zone', () => {
    const out = addCabinet(draft(), 'buc_sertare', 'r1', K);
    expect(out.draft.corpuri[0]).toMatchObject({ inaltime: 750, adancime: 530, sertare: 3, optiuni: { tipSertar: 'bile' } });
    expect(disableZonesPatch({ ...newCabinet('buc_baza', 'a', K), latime: 900 }, K).usi).toBe(2);
    expect(disableZonesPatch({ ...newCabinet('buc_baza', 'a'), latime: 900 }).usi).toBe(newCabinet('buc_baza', 'a').usi);
  });
});

describe('estimarea pe metru si regulile din sectiuni', () => {
  it('estimarea pe metru: aceleasi corpuri si latimi, cotele firmei; fara reguli, ca pana acum', () => {
    const plain = composePerMeter('bucatarie', 3), own = composePerMeter('bucatarie', 3, K);
    if (!plain.ok || !own.ok) throw new Error('estimarea');
    expect(own.cabinets.map((c) => [c.tip, c.latime])).toEqual(plain.cabinets.map((c) => [c.tip, c.latime]));
    expect(own.builtMetres).toBe(plain.builtMetres);
    expect(new Set(own.cabinets.map((c) => `${c.tip} ${c.inaltime} ${c.adancime}`))).toEqual(new Set(['buc_baza 750 530', 'buc_sertare 750 530', 'buc_suspendat 720 320']));
    expect(new Set(plain.cabinets.map((c) => `${c.inaltime} ${c.adancime}`))).toEqual(new Set(['742 560', '720 320']));
    const wardrobe = composePerMeter('dormitor', 3, K);
    expect(wardrobe.ok && wardrobe.cabinets.map((c) => c.usi)).toEqual([2, 2, 2]);
  });
  it('regulile din sectiunile salvate: aceeasi compunere pentru motor si pagini', () => {
    expect(constructionOfSections(null)).toEqual(K);
    expect(constructionOfSections({ production: { construction: { fronts: { gapMm: 2 } }, runners: { ball: 'BALL_45' } }, advanced: { joinery: 'demontabil' } }))
      .toEqual(resolveConstruction({ fronts: { gapMm: 2 } }, { joinery: 'demontabil' }, { runner: 'BALL_45' }));
  });
});
