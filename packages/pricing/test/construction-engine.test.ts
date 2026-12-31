/* Corpul facut dupa regulile de constructie ale firmei (docs/23 §11): cotele placilor din motor, pe exemplele scrise ale regulilor.
   Fara reguli de constructie motorul ramane cel dinainte (golden.test.ts, v2-parity.test.ts). */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { CABINET_TYPES, cutListV2, priceCabinetV2 } from '../src/index';
import { resolveLegacyCatalog } from '../src/v2/catalog-v1';
import { ownRecipes } from '../src/v2/catalog-rows';
import { applyConstruction, resolveConstruction, type ConstructionInput } from '../src/v2/construction';
import { AZI, clona } from './harness.mjs';

type AnyRec = Record<string, any>;
const catalog = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'catalog.snapshot.json'), 'utf8')) as AnyRec;
const options = (input: ConstructionInput = {}, drilling?: { grid?: string; runner?: string }, room = 'bucatarie') => {
  const resolved = resolveLegacyCatalog(clona(catalog) as never, { recipeSet: 'v2' } as never) as AnyRec;
  applyConstruction(resolved.rules, resolveConstruction(input, undefined, drilling));
  resolved.recipes = ownRecipes(resolved.recipes, undefined, resolved.rules.construction);
  return { today: AZI, resolved, roomType: room } as AnyRec;
};
const make = (tip: string, over: AnyRec = {}, opt = options()): AnyRec => {
  const { optiuni, ...rest } = over;
  return priceCabinetV2({ id: 'c1', tip, nume: tip, latime: 600, inaltime: 750, adancime: 530, ...rest, optiuni: { ...(optiuni ?? {}) } } as never, catalog as never, opt as never) as AnyRec;
};
const rows = (r: AnyRec) => r.panouri.map((p: AnyRec) => [p.nume, p.l1, p.l2, p.buc, `${p.muchii.l1 ? 1 : 0}${p.muchii.l2 ? 1 : 0}${p.muchii.w1 ? 1 : 0}${p.muchii.w2 ? 1 : 0}`]);
const row = (r: AnyRec, name: string): AnyRec[] => r.panouri.filter((p: AnyRec) => p.nume.startsWith(name));
const BASE = { polite: 1, usi: 1, sertare: 0, optiuni: { subBlat: true, soclu: 'plinta' } };

describe('corpul de 600 x 530 x 750 cu o usa si o polita', () => {
  it('piesele, cotele finite, cantul si ordinea din lista scrisa', () => {
    expect(rows(make('buc_baza', BASE))).toEqual([
      ['Laterală', 732, 530, 2, '1011'],
      ['Fund (jos)', 600, 530, 1, '1011'],
      ['Traversă sus față', 564, 80, 1, '1000'],
      ['Traversă sus spate', 564, 80, 1, '1000'],
      ['Poliță', 564, 528, 1, '1000'],
      ['Ușă', 747, 597, 1, '1111'],
      ['Plintă', 118, 600, 1, '1111'],
      ['Spate PFL', 747, 597, 1, '0000'],
    ]);
  });
  it('picioare 4, balamale 2, imbinari 4 la fund si 8 la traverse', () => {
    const r = make('buc_baza', BASE);
    expect(r.nrConectori).toBe(12);
    expect(r.yCarcasa).toBe(120);
    expect(r.constructie).toEqual({
      rost: 3, spate: 3, retragerePlinta: 70, montaj: 1558, vazut: { left: false, right: false, top: false },
      prinderi: { CONFIRMAT: 12, ECCENTRIC: 0, SEEN: 0, RAFIX: 0, DOWEL: 0 },
      /* rolurile care au primit articol: fara dibluri, firma nu le foloseste */
      roluri: ['HINGE_PLATE', 'HINGE', 'HANDLE', 'SHELF_SUPPORT', 'LEG', 'LEG_SUPPORT', 'PLINTH_CLIP', 'CONNECTOR_CONFIRMAT', 'CONNECTOR_CAP', 'WOOD_SCREW_3X16', 'WOOD_SCREW_4X16'],
    });
  });
});

describe('fronturile', () => {
  it('doua usi: rotunjite in jos; sertarele: 744 / 741 / 738 in total', () => {
    expect(row(make('buc_baza', { ...BASE, latime: 805, usi: 2 }), 'Ușă').map((p) => [p.l1, p.l2, p.buc])).toEqual([[747, 399, 2]]);
    for (const [n, want] of [[2, [[372, 597, 2]]], [3, [[247, 597, 3]]], [4, [[185, 597, 2], [184, 597, 2]]]] as const) {
      expect(row(make('buc_sertare', { sertare: n, usi: 0, polite: 0, optiuni: { subBlat: true, soclu: 'plinta' } }), 'Front sertar').map((p) => [p.l1, p.l2, p.buc]), String(n)).toEqual(want);
    }
  });
});

describe('ce ramane la vedere', () => {
  const HUNG = { latime: 600, inaltime: 720, adancime: 320, polite: 2, usi: 1 };
  const carcass = (r: AnyRec) => rows(r).filter((x: unknown[]) => /^(Laterală|Fund|Capac)/.test(String(x[0])));
  it('suspendat cu laturile ascunse: stau pe fund, placa de sus intre ele', () => {
    expect(carcass(make('buc_suspendat', HUNG))).toEqual([['Laterală', 702, 320, 2, '1011'], ['Fund (jos)', 600, 320, 1, '1011'], ['Capac (sus)', 564, 320, 1, '1000']]);
  });
  it('latura vazuta: masca separata la pornire; „chiar laterala” acopera capatul fundului si are decorul fronturilor', () => {
    const cover = make('buc_suspendat', { ...HUNG, optiuni: { lateralaVazutaDr: true } });
    expect(carcass(cover)[0]).toEqual(['Laterală', 702, 320, 2, '1011']);
    expect(row(cover, 'Panou de capăt').map((p) => [p.nume, p.l1, p.l2, p.muchii])).toEqual([['Panou de capăt dreapta', 720, 341, { l1: '0.4', l2: '0.4', w1: '0.4', w2: '0.4' }]]);
    const side = make('buc_suspendat', { ...HUNG, palId: 'pal_alb', palFrontId: 'pal_gri_antracit', optiuni: { lateralaVazutaDr: true } }, options({ panels: { seenSide: 'SIDE' } }));
    expect(row(side, 'Laterală').map((p) => [p.side, p.l1, p.y0])).toEqual([['LEFT', 702, 18], ['RIGHT', 720, 0]]);
    expect(row(side, 'Fund')[0]).toMatchObject({ l1: 582, x0: 0, muchii: { l1: '0.4', l2: '', w1: '0.4', w2: '' } });
    expect(row(side, 'Panou de capăt')).toEqual([]);
    expect(row(side, 'Laterală')[1].mat).toBe(side.matFront.fel === 'pal' ? 'front' : 'corp');
  });
  it('comoda: amandoua laterale acopera fundul, placa de sus trece peste ele; langa perete laterala sta pe fund', () => {
    const chest = { latime: 1300, inaltime: 200, adancime: 194, polite: 0, usi: 0, sertare: 0 };
    const o = options({}, undefined, 'dormitor');
    expect(carcass(make('dor_comoda', chest, o))).toEqual([['Laterală', 182, 194, 2, '1011'], ['Fund (jos)', 1264, 194, 1, '1000'], ['Capac (sus)', 1300, 194, 1, '1011']]);
    const wall = make('dor_comoda', { ...chest, latime: 700, optiuni: { umplereSt: 50 } }, o);
    expect(row(wall, 'Laterală').map((p) => [p.side, p.l1, p.y0])).toEqual([['LEFT', 164, 18], ['RIGHT', 182, 0]]);
    expect(row(wall, 'Fund')[0]).toMatchObject({ l1: 682, x0: 0 });
    expect(row(wall, 'Umplere')[0]).toMatchObject({ l1: 200, l2: 70, muchii: { l1: '0.4', l2: '', w1: '0.4', w2: '0.4' } });
  });
  it('usa cu piston: placa de sus trece peste laterale, care scad inca o placa', () => {
    expect(carcass(make('buc_suspendat_clapeta', { latime: 600, inaltime: 360, adancime: 376 }))).toEqual([['Laterală', 324, 376, 2, '1011'], ['Fund (jos)', 600, 376, 1, '1011'], ['Capac (sus)', 600, 376, 1, '1011']]);
  });
  it('dulapul: lateralele stau pe fund, usile 6 balamale peste 2400', () => {
    const r = make('dor_dulap', { latime: 600, inaltime: 2320, adancime: 376, usi: 1, polite: 1 }, options({}, undefined, 'dormitor'));
    expect(carcass(r)).toEqual([['Laterală', 2302, 376, 2, '1011'], ['Fund (jos)', 600, 376, 1, '1011'], ['Capac (sus)', 564, 376, 1, '1000']]);
    expect(row(r, 'Poliță')[0]).toMatchObject({ l1: 564, l2: 374 });
    expect(row(r, 'Spate')[0]).toMatchObject({ l1: 2317, l2: 597 });
    expect(r.yCarcasa).toBe(80);
  });
});

describe('sprijin, picioare, plinta', () => {
  it('de la 1000 latime primeste perete despartitor; picioare cate doua sub fiecare perete', () => {
    const leg = (r: AnyRec) => r.liniiFeronerie.filter((l: AnyRec) => l.role === 'LEG').reduce((s: number, l: AnyRec) => s + l.buc, 0);
    const at = (W: number) => make('buc_baza', { ...BASE, latime: W, usi: 2 });
    expect([999, 1000, 1981, 1982].map((W) => at(W).compartimente)).toEqual([1, 2, 2, 3]);
    expect([900, 999, 1000, 1982].map((W) => leg(at(W)))).toEqual([4, 6, 6, 8]);
    expect(row(at(1000), 'Despărțitor')[0]).toMatchObject({ l1: 714, l2: 530, buc: 1, muchii: { l1: '0.4', l2: '', w1: '', w2: '' } });
  });
  it('plinta: peste lungimea decorului se imparte; la capatul liber se intoarce pana la perete; langa perete merge pana la el', () => {
    const o = options({}, undefined, 'dormitor');
    const free = make('dre_modul_polite', { latime: 600, inaltime: 2320, adancime: 376, optiuni: { soclu: 'plinta', lateralaVazutaSt: true } }, o);
    expect(row(free, 'Plintă').map((p) => [p.l1, p.l2])).toEqual([[78, 600]]);
    expect(row(free, 'Retur plintă').map((p) => [p.nume, p.l1, p.l2, p.side])).toEqual([['Retur plintă stânga', 78, 356, 'LEFT']]);
    const wall = make('buc_baza', { ...BASE, optiuni: { subBlat: true, soclu: 'plinta', umplereSt: 50 } });
    expect(row(wall, 'Plintă')[0]).toMatchObject({ l2: 650, x0: -50 });
    const kitchen = make('buc_baza', { ...BASE, optiuni: { subBlat: true, soclu: 'plinta', lateralaVazutaDr: true } });
    /* de la perete: 530 si inca 40, minus retragerea si plinta din fata */
    expect(row(kitchen, 'Retur plintă')[0].l2).toBe(570 - 70 - 18);
    expect(row(make('buc_baza', { ...BASE, latime: 2700, usi: 6 }, options({ plinth: { maxWoodMm: 2050, maxPlainMm: 2050 } })), 'Plintă')[0]).toMatchObject({ nume: 'Plintă (2 bucăți)', l2: 1350, buc: 2 });
  });
  it('plinta din PVC ramane articolul de feronerie, fara placa; corpul de chiuveta si cuptorul nu au spate', () => {
    expect(row(make('buc_baza', BASE, options({ plinth: { kitchen: 'PVC' } })), 'Plintă')).toEqual([]);
    expect(row(make('buc_chiuveta', { latime: 800, usi: 2, optiuni: { subBlat: true, decupaje: 1 } }), 'Spate')).toEqual([]);
    expect(row(make('buc_corp_cuptor', { sertare: 1, optiuni: { subBlat: true, nisa: 590 } }), 'Spate PFL')).toEqual([]);
    expect(row(make('buc_chiuveta', { latime: 800, usi: 2 }, options({ carcass: { sinkBack: true } })), 'Spate').length).toBe(1);
  });
});

describe('cutia de sertar pe glisiere ascunse', () => {
  const hidden = options({}, { runner: 'MATRIX_UM_A30' });
  const box = (r: AnyRec) => row(r, 'Laterală cutie').concat(row(r, 'Față/spate cutie'), row(r, 'Fund cutie')).map((p) => [p.nume, p.l1, p.l2, p.buc, p.sertare]);
  it('banca din hol: W 700, D 375, glisiera de 350 → 615 intre laterale, fund 615 x 349, fata cu 30 mai scunda', () => {
    const r = make('dor_comoda', { latime: 700, inaltime: 200, adancime: 375, sertare: 1, usi: 0 }, options({ drawers: { sideHeightsMm: [111] } }, { runner: 'MATRIX_UM_A30' }, 'dormitor'));
    expect(box(r)).toEqual([['Laterală cutie sertar', 350, 111, 2, [0]], ['Față/spate cutie sertar', 615, 81, 2, [0]], ['Fund cutie sertar', 615, 349, 1, [0]]]);
    expect(r.constructie.cutii).toEqual([{ sertar: 0, x0: 18, gol: 664, y: 44, h: 111, lungime: 350, loc: 132 }]);
    expect(row(r, 'Front sertar')[0]).toMatchObject({ l1: 197, l2: 697 });
  });
  it('trei fronturi de 247: 200, 200, iar sus cat e loc sub traverse (182); latimea golul - 49', () => {
    const r = make('buc_sertare', { latime: 800, sertare: 3, usi: 0, optiuni: { subBlat: true, tipSertar: 'bile' } }, hidden);
    expect(r.constructie.cutii).toEqual([[44, 200], [294, 200], [544, 182]].map(([y, h], sertar) => ({ sertar, x0: 18, gol: 764, y, h, lungime: 500, loc: y === 544 ? 182 : 201 })));
    expect(box(r)).toEqual([
      ['Laterală cutie sertar', 500, 200, 4, [0, 1]], ['Laterală cutie sertar', 500, 182, 2, [2]],
      ['Față/spate cutie sertar', 715, 170, 4, [0, 1]], ['Față/spate cutie sertar', 715, 152, 2, [2]],
      ['Fund cutie sertar', 715, 499, 2, [0, 1]], ['Fund cutie sertar', 715, 499, 1, [2]],
    ]);
  });
  it('lungimea glisierei dupa adancime: 400 → 350, 450 → 400, 530 si 560 → 500, 580 → 550', () => {
    for (const [D, L] of [[400, 350], [450, 400], [530, 500], [560, 500], [580, 550]]) expect(make('buc_sertare', { adancime: D, sertare: 2, usi: 0, optiuni: { subBlat: true, tipSertar: 'bile' } }, hidden).constructie.cutii[0].lungime, String(D)).toBe(L);
  });
  it('cutia porneste asa si fara raspuns; pe glisiere cu bile ramane cutia dinainte, laterale de metal la cerere', () => {
    const two = { sertare: 2, usi: 0, optiuni: { subBlat: true, tipSertar: 'bile' } };
    expect(make('buc_sertare', two).constructie.cutii.map((c: AnyRec) => c.h)).toEqual([200, 200]);
    const ball = make('buc_sertare', two, options({ drawers: { box: 'BALL' } }));
    expect(ball.constructie.cutii).toBeUndefined();
    /* cutia cu bile incape cu totul in corp: glisiera de 450 la 530, fata si spatele in capetele ei; fundul cat cutia pe afara */
    expect(row(ball, 'Laterală cutie')[0]).toMatchObject({ l1: 450, l2: 150 });
    expect(row(ball, 'Fund sertar PFL')[0]).toMatchObject({ l1: 538, l2: 486 });
    expect(make('buc_sertare', { ...two, optiuni: { ...two.optiuni, tipSertar: 'tandembox' } }).constructie.cutii).toBeUndefined();
  });
  it('limitele firmei: usa, sertarul si polita prea late se spun', () => {
    const warn = (r: AnyRec) => r.avertizari.filter((w: string) => /mai înalte|mai late|încovoaie|brațul/.test(w));
    expect(warn(make('buc_baza', { ...BASE, latime: 700, usi: 1 }))).toEqual([]);
    expect(warn(make('buc_baza', { ...BASE, latime: 800, usi: 1 }))).toEqual([expect.stringContaining('peste 700 mm brațul'), expect.stringContaining('764 mm — peste 700 mm se încovoaie; puneți un perete')]);
    expect(warn(make('buc_sertare', { latime: 1050, sertare: 2, usi: 0, optiuni: { subBlat: true, tipSertar: 'bile' } }, options({ carcass: { middleFromMm: 2000 } })))).toEqual([expect.stringContaining('Sertare mai late de 1000 mm')]);
    expect(warn(make('dor_dulap', { latime: 600, inaltime: 2740, adancime: 560, usi: 1, polite: 1 }, options({}, undefined, 'dormitor')))).toEqual([expect.stringContaining('Uși mai înalte de 2700 mm')]);
  });
});

describe('politele fixe ale corpului inalt', () => {
  const shelves = (r: AnyRec) => row(r, 'Poliță').map((p) => [p.nume, p.l1, p.buc]);
  const tall = { latime: 600, inaltime: 2320, adancime: 580, usi: 1, polite: 4, bara: false, optiuni: { soclu: 'plinta' } };
  it('una la dulapul inalt, trei la coloana cu tot cu cele de la cuptor; niciuna la corpul jos', () => {
    expect(shelves(make('dor_dulap', tall, options({}, undefined, 'dormitor')))).toEqual([['Poliță', 564, 3], ['Poliță fixă', 564, 1]]);
    expect(shelves(make('dor_dulap', { ...tall, inaltime: 1500 }, options({}, undefined, 'dormitor')))).toEqual([['Poliță', 564, 4]]);
    const column = make('buc_coloana', { latime: 600, inaltime: 2158, adancime: 560, usi: 2, polite: 2, optiuni: { usiStivuite: true, nisa: 600, soclu: 'plinta' } });
    expect(shelves(column)).toEqual([['Poliță', 564, 1], ['Poliță fixă', 564, 1], ['Poliță fixă nișă', 564, 2]]);
  });
  it('raspunsul firmei le schimba, iar la compartimente fiecare primeste ale ei', () => {
    expect(shelves(make('dor_dulap', tall, options({ shelves: { fixedTall: 0 } }, undefined, 'dormitor')))).toEqual([['Poliță', 564, 4]]);
    expect(shelves(make('dor_dulap', { ...tall, latime: 1200, usi: 2 }, options({ shelves: { fixedTall: 2 } }, undefined, 'dormitor'))).map((x) => [x[0], x[2]])).toEqual([['Poliță (2 pe compartiment)', 4], ['Poliță fixă (2 pe compartiment)', 4]]);
  });
});

describe('coloana cu aparat', () => {
  const backs = (r: AnyRec) => row(r, 'Spate').map((p) => [p.nume, p.l1, p.l2, p.y0]);
  const column = { latime: 600, inaltime: 2158, adancime: 560, usi: 2, polite: 1, optiuni: { usiStivuite: true, nisa: 600, soclu: 'plinta' } };
  it('spatele lipseste in dreptul cuptorului; bucatile se prind pe mijlocul politelor fixe', () => {
    const r = make('buc_coloana', column), whole = make('buc_coloana', column, options({ carcass: { ovenBack: true } }));
    expect(backs(whole)).toEqual([['Spate PFL', 2155, 597, undefined]]);
    const [low, high] = backs(r) as [string, number, number, number][];
    expect([low[0], low[2], low[3], high[0], high[2]]).toEqual(['Spate PFL jos', 597, 1.5, 'Spate PFL sus', 597]);
    /* golul dintre bucati = nisa si cate o jumatate din cele doua polite fixe; marginile, ca la spatele intreg */
    expect(high[3] - (low[3] + low[1])).toBeGreaterThanOrEqual(600 + 18);
    expect(high[3] - (low[3] + low[1])).toBeLessThan(600 + 19);
    expect(high[3] + high[1]).toBeGreaterThan(2158 - 1.5 - 1);
    expect(r.costuri.pfl).toBeLessThan(whole.costuri.pfl);
  });
  it('la frigider ramane doar bucata de sus; raftul deschis, spatele la vedere si corpul fara reguli raman intregi', () => {
    const fridge = { latime: 600, inaltime: 2158, adancime: 560, usi: 1, optiuni: { nisa: 1780, soclu: 'plinta' } };
    expect(backs(make('buc_coloana_frigider', fridge)).map((x) => x[0])).toEqual(['Spate PFL sus']);
    expect(backs(make('dor_dulap', { latime: 600, inaltime: 2200, adancime: 580, usi: 1, optiuni: { nisa: 600 } }, options({}, undefined, 'dormitor'))).map((x) => x[0])).toEqual(['Spate PFL']);
    expect(backs(make('buc_coloana', { ...column, optiuni: { ...column.optiuni, spateVazut: true } })).map((x) => x[0])).toEqual(['Spate PAL (văzut)']);
  });
});

describe('latura vazuta', () => {
  const seen = (vazutaCa: string | undefined, input: ConstructionInput = {}) => make('buc_baza', { ...BASE, optiuni: { ...BASE.optiuni, lateralaVazutaSt: true, ...(vazutaCa === undefined ? {} : { vazutaCa }) } }, options(input));
  const panel = (r: AnyRec) => row(r, 'Panou de capăt').map((p) => [p.l1, p.l2, p.side]);
  it('dupa regula firmei: masca separata, peste corp si usa, iese 3; sau chiar laterala, in decorul usilor', () => {
    expect(panel(seen(undefined))).toEqual([[750, 551, 'LEFT']]);
    expect(row(seen(undefined), 'Laterală')).toHaveLength(1);
    const own = seen(undefined, { panels: { seenSide: 'SIDE' } });
    expect(panel(own)).toEqual([]);
    expect(row(own, 'Laterală').map((p) => [p.side, p.mat])).toEqual([['LEFT', 'front'], ['RIGHT', 'corp']]);
    expect(own.constructie.vazut).toEqual({ left: true, right: false, top: false });
  });
  it('corpul poate cere altfel decat regula; un raspuns fara sens nu conteaza', () => {
    expect(panel(seen('laterala'))).toEqual([]);
    expect(seen('laterala').constructie.vazut.left).toBe(true);
    expect(panel(seen('masca', { panels: { seenSide: 'SIDE' } }))).toEqual([[750, 551, 'LEFT']]);
    for (const x of ['', 'constructor', 'SIDE']) expect(panel(seen(x)), x).toEqual([[750, 551, 'LEFT']]);
  });
});

describe('zonele urmeaza aceleasi reguli', () => {
  it('o zona cu usa si una cu sertare: rosturi de 3, fronturi intregi, polite retrase', () => {
    const r = make('buc_baza', { latime: 1200, zones: { columns: [{ cells: [{ type: 'DOOR', fill: 'SHELVES', count: 1 }] }, { cells: [{ type: 'DRAWERS', count: 4 }] }] }, optiuni: { subBlat: true, soclu: 'plinta', tipSertar: 'bile' } }, options({}, { runner: 'MATRIX_UM_A30' }));
    expect(row(r, 'Ușă').map((p) => [p.l1, p.l2])).toEqual([[747, 597]]);
    expect(row(r, 'Front sertar').map((p) => [p.l1, p.l2, p.buc])).toEqual([[185, 597, 2], [184, 597, 2]]);
    expect(row(r, 'Poliță')[0]).toMatchObject({ l1: 573, l2: 528 });
    expect(r.constructie.cutii.map((c: AnyRec) => [c.sertar, c.y])).toEqual([[0, 44], [1, 232], [2, 420], [3, 607]]);
    expect(r.nrConectori).toBe(4 + 8 + 4);
  });
});

describe('toate tipurile, cotele de pornire si marginile', () => {
  it('nicio piesa fara cota, nicio cota fractionara, cantul de pe lista = cantul din pret', () => {
    const o = options({}, { runner: 'MATRIX_UM_A30' }, undefined as never);
    for (const [tip, def] of Object.entries(CABINET_TYPES as Record<string, AnyRec>)) {
      if (def.forma === 'produs') continue;
      for (const W of [def.dims.latime, def.dims.latime + 401]) {
        const r = make(tip, { latime: W, inaltime: def.dims.inaltime, adancime: def.dims.adancime, ...def.implicite, optiuni: { ...def.implicite, lateralaVazutaSt: true, umplereDr: 45 } }, { ...o, roomType: def.camera ?? undefined });
        for (const p of r.panouri) {
          expect(p.l1 > 0 && p.l2 > 0, `${tip} ${W} ${p.nume} ${p.l1} x ${p.l2}`).toBe(true);
          if (r.constructie && !['colt', 'masa', 'front', 'panou', 'pat', 'masa_libera', 'banca', 'taburet', 'oglinda'].includes(r.forma)) expect([p.l1, p.l2].every((v) => Number.isInteger(v)), `${tip} ${W} ${p.nume} ${p.l1} x ${p.l2}`).toBe(true);
        }
        const ml = (v: string) => r.panouri.reduce((s: number, p: AnyRec) => s + (p.mat === 'corp' || p.mat === 'front' ? ((p.muchii.l1 === v ? p.l1 : 0) + (p.muchii.l2 === v ? p.l1 : 0) + (p.muchii.w1 === v ? p.l2 : 0) + (p.muchii.w2 === v ? p.l2 : 0)) * p.buc : 0), 0) / 1000;
        expect(r.cant04, `${tip} subtire`).toBeCloseTo(ml('0.4'), 6);
        expect(r.cant2, `${tip} gros`).toBeCloseTo(ml('2'), 6);
      }
    }
  });
  it('lista de debitare: usa de 747 x 597 se taie 745 x 595, laterala la cota finita', () => {
    const o = options();
    const list = cutListV2({ corpuri: [{ id: 'c1', tip: 'buc_baza', nume: 'B', latime: 600, inaltime: 750, adancime: 530, polite: 1, usi: 1, palFrontId: 'pal_alb', palId: 'pal_alb', optiuni: { subBlat: true, soclu: 'plinta' } }], camere: [] } as never, catalog as never, o as never) as AnyRec;
    const at = (name: string) => list.repere.filter((x: AnyRec) => x.reper.startsWith(name)).map((x: AnyRec) => [x.l, x.w, x.lBrut, x.wBrut]);
    expect(at('Ușă')).toEqual([[747, 597, 745, 595]]);
    expect(at('Laterală')).toEqual([[732, 530, 732, 530]]);
    expect(at('Plintă')).toEqual([[118, 600, 118, 600]]);
  });
});
