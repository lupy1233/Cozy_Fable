/* Foaia de debitare cu 14 coloane (docs/23 §11): un corp scris de mana, rand cu rand, corpurile socotite separat de cod si ce nu
   poate ajunge in foaie. Fisierul .xls e recitit octet cu octet cu cititorul testelor (read-xls.ts). Plus regulile firmei in listele dinainte. */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import * as tipuri from '../src/legacy/tipuri-corpuri.js';
import { cncFile } from '../src/production/export/cnc';
import { CUT_FORMATS, cutFile, cutSizeNotes } from '../src/production/export/cut-files';
import {
  cutFormatsFor, decorCode, isSheet14, sheet14, sheet14Csv, sheet14FileName, sheet14Xls, SHEET14_FORMATS, SHEET14_HEADER, SHEET14_NOTES, textureCode, type Sheet14, type Sheet14Options,
} from '../src/production/export/list14';
import { START_LIST_RULES, type ListRules } from '../src/production/export-rules';
import { programsFor } from '../src/production/programs';
import type { ProductionRules } from '../src/production/rules';
import type { ProductionPart, ProductionResult } from '../src/production/types';
import { blockedParts } from '../src/production/validate';
import { constructionOfSections } from '../src/v2/construction';
import { ownCabinet } from '../src/v2/own-cabinet';
import { clona, corpDin } from './harness.mjs';
import { ownBody } from './own-bodies';
import { catalog, ownProject } from './own-construction';
import { corp, project } from './production-fixtures';
import { readXls, rowsOf } from './read-xls';

type AnyRec = Record<string, any>;
/* o placa cu fibra si spatele de 3, cu nume generice */
const cat = clona(catalog) as AnyRec;
cat.pal[1].nume = 'PAL Nuc H3700 ST10 18 mm';
cat.pfl[0].nume = 'HDF alb 3 mm';
cat.pfl[0].grosime = 3;
const WOOD = { palId: cat.pal[1].id, palFrontId: cat.pal[1].id };
const listed = (r: ProductionResult, options?: Sheet14Options): Sheet14 => sheet14(r.model, r.rules as ProductionRules & { lists: ListRules }, options);
const lines = (s: Sheet14): string[] => sheet14Csv(s).trimEnd().split('\r\n').slice(1);
const example = () => ownProject([corp('buc_baza', { latime: 450, inaltime: 720, adancime: 500, polite: 1, usi: 1, sertare: 0, ...WOOD, optiuni: { subBlat: true, soclu: 'plinta' } })], {}, 'bucatarie', cat);

const EXAMPLE = `CORP,PANOU,TEXTURA,GROSIME,LUNGIME,LATIME,CANTITATE,STRUCTURA,L1,L2,W1,W2,,BARCODE
1,PL_ST [1011],H3700_ST10,18,702,500,1,Y,22/1_PREF1,,22/1_PREF1,22/1_PREF1,,PL_ST0101
1,PL_DR [1011],H3700_ST10,18,702,500,1,Y,22/1_PREF1,,22/1_PREF1,22/1_PREF1,,PL_DR0102
1,FNA [0111],H3700_ST10,18,450,500,1,Y,,22/1_PREF1,22/1_PREF1,22/1_PREF1,,FNA__0103
1,LEG_F [0100],H3700_ST10,18,414,80,1,Y,,22/1_PREF1,,,,LEG_F0104
1,LEG_S [0100],H3700_ST10,18,414,80,1,Y,,22/1_PREF1,,,,LEG_S0105
1,PM_BP_50_5G32 [0100],H3700_ST10,18,414,498,1,Y,,22/1_PREF1,,,,
1,UA_ST [2222],H3700_ST10,18,715,445,1,Y,22/2_PREF1,22/2_PREF1,22/2_PREF1,22/2_PREF1,,UA_ST0107
1,PLINTA [1111],H3700_ST10,18,118,450,1,Y,22/1_PREF1,22/1_PREF1,22/1_PREF1,22/1_PREF1,,
1,PFL,PFL_ALB,3,717,447,1,N,,,,,,
`;

describe('foaia corpului de 450 × 500 × 720 cu o usa si o polita', () => {
  const r = example(), s = listed(r);
  it('randurile scrise de mana, exact', () => {
    expect(sheet14Csv(s)).toBe(EXAMPLE.replace(/\n/g, '\r\n'));
    expect(s.notes).toEqual([]);
    expect(s.textures.map((t) => [t.name, t.thickness, t.code, t.from])).toEqual([['PAL Nuc H3700 ST10 18 mm', 18, 'H3700_ST10', 'NAME'], ['HDF alb 3 mm', 3, 'PFL_ALB', 'RULE']]);
  });
  it('.xls: aceleasi valori, numerele ca numere si codurile ca texte; celulele goale lipsesc', () => {
    const { sheets } = readXls(sheet14Xls(s)), want = EXAMPLE.trimEnd().split('\n').map((l) => l.split(','));
    expect(sheets.map((x) => x.name)).toEqual(['Sheet1']);
    const rows = rowsOf(sheets[0]);
    expect(rows.map((row) => Array.from({ length: 14 }, (_, i) => String(row[i] ?? '')))).toEqual(want);
    const number = new Set(['CORP', 'GROSIME', 'LUNGIME', 'LATIME', 'CANTITATE']);
    for (const row of rows.slice(1)) SHEET14_HEADER.forEach((name, i) => { if ((row[i] ?? '') !== '') expect([name, typeof row[i]]).toEqual([name, number.has(name) ? 'number' : 'string']); });
  });
  it('codul de bare e numele fisierului de gaurire', () => {
    for (const { part, cells } of s.rows) {
      const [first] = programsFor(part, r.rules.files);
      expect([part.id, cells[13]]).toEqual([part.id, first ? cncFile('MPR', first, { partName: part.name, material: '', quantity: 1 }).name.replace(/\.mpr$/, '') : '']);
    }
  });
});

describe('corpurile socotite separat de cod', () => {
  interface Golden { name: string; type: string; sizes: AnyRec; parts: { code: keyof ListRules['codes']; qty: number; cut: string; bands: string | null }[] }
  const { cabinets } = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'own-rules-cabinets.json'), 'utf8')) as { cabinets: Golden[] };
  it.each(cabinets.map((g) => [g.name, g] as const))('%s', (_name, g) => {
    const own = { ...(ownCabinet(corpDin(tipuri, g.type, { latime: g.sizes.latime }, catalog) as never, g.type, constructionOfSections({ production: {} } as never)) as AnyRec), ...g.sizes };
    let front = 0;
    const want = g.parts.map((p) => {
      const code = START_LIST_RULES.codes[p.code] + (p.code === 'FRONT_DRAWER' ? `_0${++front}` : ''), bands = p.bands ?? '0000';
      return [bands === '0000' ? code : `${code} [${bands}]`, ...p.cut.split('×').map(Number), p.qty, ...[...bands].map((b) => (b === '0' ? '' : b === '1' ? '22/1_PREF1' : '22/2_PREF1'))].join(' | ');
    });
    const have = listed(ownProject([own])).rows.map(({ cells: c }) => [c[1], c[4], c[5], c[6], ...c.slice(8, 12)].join(' | '));
    expect([...have].sort()).toEqual([...want].sort());
  });
});

describe('ce intra si ce nu intra in foaie', () => {
  it('pe materiale, apoi corp, apoi piesa; corpul 10 dupa corpul 2; bucatile corpului inmultite', () => {
    const small = corp('buc_baza', { latime: 400, inaltime: 750, adancime: 530, usi: 1, polite: 1 }), r = ownProject([...Array.from({ length: 9 }, () => clona(small)), { ...clona(small), cantitate: 3 }]);
    const s = listed(r), order = s.rows.map(({ part, cells }) => [r.model.materials.findIndex((m) => m.id === part.materialId), Number(cells[0]), Number(part.id.split('-')[1])]);
    expect(order).toEqual([...order].sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]));
    expect(new Set(order.map(([, c]) => c)).size).toBe(10);
    expect(s.rows.find(({ cells }) => cells[0] === 10)?.cells[6]).toBe(3);
  });
  it('spatele impartit in doua: doua randuri, fiecare cu cota lui', () => {
    const r = ownProject([corp('buc_coloana_sertar', { latime: 600, inaltime: 2100, adancime: 580 })]), backs = listed(r).rows.filter(({ part }) => part.codeKey === 'BACK_THIN');
    expect(backs.map(({ part, cells }) => [part.name, cells[1], cells[4], cells[5], cells[6]])).toEqual([['Spate PFL jos', 'PFL', 179, 597, 1], ['Spate PFL sus', 'PFL', 1299, 597, 1]]);
  });
  it('sticla si MDF-ul vopsit se comanda, deci nu au rand; celelalte piese raman', () => {
    const r = ownProject([corp('buc_suspendat', { latime: 600, inaltime: 720, adancime: 320, usi: 1, polite: 1, optiuni: { finisajFront: 'mdf_vopsit' } }), corp('dor_dulap', { latime: 900, inaltime: 2300, adancime: 600, usi: 2, polite: 2 })]);
    const sheets = new Set(r.model.materials.filter((m) => m.sheet).map((m) => m.id)), s = listed(r);
    expect(s.rows.map(({ part }) => part.id).sort()).toEqual(r.model.parts.filter((p) => p.materialId !== null && sheets.has(p.materialId)).map((p) => p.id).sort());
    const glass: ProductionResult = { ...r, model: { ...r.model, materials: r.model.materials.map((m, i) => (i === 0 ? { ...m, sheet: null } : m)) } };
    expect(listed(glass).rows.some(({ part }) => part.materialId === r.model.materials[0].id)).toBe(false);
  });
  it('polita fixa cu Rafix are codul de bare al fisierului ei', () => {
    const r = ownBody('zones'), rows = listed(r).rows.filter((x) => x.part.kind === 'FIXED_SHELF' && x.part.ops.length);
    expect(rows.length).toBeGreaterThan(0);
    for (const x of rows) expect([x.part.id, x.cells[13]]).toEqual([x.part.id, x.part.program]);
  });
  it('piesa fara corp are CORP = 0 si niciun cod de bare', () => {
    const r = example(), loose = { ...r.model.parts[7], id: 'CAM-01', cabinetId: '', cabinetNo: 'CAM', codeKey: undefined, program: undefined, ops: [] } as ProductionPart;
    const s = listed({ ...r, model: { ...r.model, parts: [...r.model.parts, loose] } });
    expect(s.rows[0].cells.slice(0, 2)).toEqual([0, 'PIESA [1111]']);
    expect(s.rows[0].cells[13]).toBe('');
  });
  it('placa dublata si piesa fara cota: fara rand inventat, dar spuse', () => {
    const r = example(), change = (i: number, over: Partial<ProductionPart>) => ({ ...r, model: { ...r.model, parts: r.model.parts.map((p, k) => (k === i ? { ...p, ...over } : p)) } });
    const double = listed(change(5, { thickness: 36 })), none = listed(change(5, { cutLength: 0 }));
    expect([double.rows.length, none.rows.length]).toEqual([8, 8]);
    expect(double.notes).toEqual([{ code: 'DOUBLED', params: { thickness: '36' }, parts: ['C1-06'], message: 'Placa de 36 mm se lipește din două: piesa nu are rând în foaie. Adăugați-o de mână, cu adaosul pe care îl lăsați la lipire.' }]);
    expect(none.notes.map((n) => [n.code, n.parts])).toEqual([['NO_SIZE', ['C1-06']]]);
  });
  it('piesa cu eroare si cea cu alta cota: foaia nu are loc de observatii, deci nu au rand; restul corpului ramane', () => {
    /* usile glisante nu au cota (eroare); fundul si spatele lateralelor de metal se iau din fisa sistemului (alta cota) */
    const metal = corp('buc_sertare', { latime: 600, inaltime: 750, adancime: 530, sertare: 3, optiuni: { subBlat: true, soclu: 'plinta', tipSertar: 'tandembox' } });
    const r = ownProject([corp('dor_dulap_glisant', { latime: 2000, inaltime: 2400, adancime: 620, usi: 2, polite: 4, bara: true }), metal]), all = r.model.parts.filter((p) => p.materialId !== null);
    const stopped = blockedParts(r.model), other = cutSizeNotes(r.model), s = listed(r), missing = (code: string) => s.notes.find((n) => n.code === code)?.parts ?? [];
    expect([stopped.size > 0, [...other.keys()].some((id) => !stopped.has(id))]).toEqual([true, true]);
    expect([...missing('STOPPED')].sort()).toEqual([...stopped].sort());
    expect([...missing('OTHER_SIZE')].sort()).toEqual([...other.keys()].filter((id) => !stopped.has(id)).sort());
    expect(s.rows.map(({ part }) => part.id).sort()).toEqual(all.map((p) => p.id).filter((id) => !stopped.has(id) && !other.has(id)).sort());
    expect(sheet14Csv(s)).not.toContain('UA_GL');
  });
  it('cotele au cel mult doua zecimale; nicio celula nu strica fisierul CSV', () => {
    const r = example(), s = listed({ ...r, model: { ...r.model, parts: r.model.parts.map((p) => ({ ...p, cutLength: p.cutLength + 1 / 3 })) } });
    expect(s.rows[0].cells[4]).toBe(702.33);
    for (const line of lines(s)) expect(line.split(',')).toHaveLength(14);
  });
});

describe('codul din TEXTURA', () => {
  it('decorul si structura se citesc din numele materialului; un nume fara ele nu da un cod inventat', () => {
    expect(['PAL Stejar Natur H1180 ST37 18,6mm', 'PAL alb 8685 PE 18mm', 'PAL gri U999-ST9 18 mm', 'PAL Pin K003_PW 18', '0164 PE antracit'].map(decorCode)).toEqual(['H1180_ST37', '8685_PE', 'U999_ST9', 'K003_PW', '0164_PE']);
    expect(['PAL alb 18 mm', 'PAL 2800 MM', 'MDF crud 18mm', '', 'H1180 ST37 sau H1181 ST37'].map(decorCode)).toEqual([null, null, null, null, null]);
  });
  const named = (...names: string[]) => { const own = clona(cat) as AnyRec; names.forEach((n, i) => { own.pal[i].nume = n; }); return own; };
  it('fara cod in nume: scrie numele curatat si spune ca trebuie schimbat; codul firmei trece inainte', () => {
    const own = named('PAL Alb Zăpadă, 18 mm'), r = ownProject([corp('buc_baza', { usi: 1, polite: 1 })], {}, 'bucatarie', own), id = own.pal[0].id as string;
    const s = listed(r), board = (x: Sheet14) => x.textures.find((t) => t.materialId === id);
    expect(board(s)).toMatchObject({ code: 'PAL_ALB_ZAPADA_18_MM', from: 'NONE' });
    expect(s.notes.map((n) => [n.code, n.params.name, n.params.texture])).toEqual([['NO_TEXTURE', 'PAL Alb Zăpadă, 18 mm', 'PAL_ALB_ZAPADA_18_MM']]);
    const fixed = listed(r, { textures: { [id]: ' w980  st2 ', strain: 'X' } });
    expect([board(fixed), fixed.notes]).toMatchObject([{ code: 'W980 ST2', from: 'FIRM' }, []]);
    expect(new Set(fixed.rows.filter(({ part }) => part.materialId === id).map(({ cells }) => cells[2]))).toEqual(new Set(['W980 ST2']));
    /* un cod care nu se poate scrie in foaie e ca si lipsa */
    expect(board(listed(r, { textures: { [id]: '=1,2' } }))?.from).toBe('NONE');
  });
  it('ce poate scrie firma', () => {
    expect(['h1180_st37', 'PFL_NEGRU', 'U999 ST9', 'W-1/2.5'].map(textureCode)).toEqual(['H1180_ST37', 'PFL_NEGRU', 'U999 ST9', 'W-1/2.5']);
    expect(['', '  ', 'A,B', 'A;B', '"A"', '-A', '=A', 'Ș', 'A'.repeat(51), null, 3].map(textureCode)).toEqual(Array(11).fill(null));
  });
  it('doua placi diferite cu acelasi cod: spus, pana cand firma schimba unul', () => {
    const own = named('PAL Stejar H1180 ST37 18 mm', 'PAL Stejar alt furnizor H1180 ST37 18 mm'), r = ownProject([corp('buc_baza', { usi: 1, polite: 1, palId: own.pal[0].id, palFrontId: own.pal[1].id })], {}, 'bucatarie', own);
    const [note] = listed(r).notes;
    expect([note.code, note.params.texture, note.parts.length]).toEqual(['SAME_TEXTURE', 'H1180_ST37', listed(r).rows.filter(({ cells }) => cells[2] === 'H1180_ST37').length]);
    expect(listed(r, { textures: { [own.pal[1].id]: 'H1180_ST37_B' } }).notes).toEqual([]);
    expect(listed(r, { textures: { [own.pal[0].id]: 'X1', [own.pal[1].id]: 'X1' } }).notes).toEqual([]);
  });
});

describe('formatele de pe pagina', () => {
  it('foaia firmei e prima doar cand ea a ales-o; formatele dinainte raman toate', () => {
    expect(cutFormatsFor({})).toBe(CUT_FORMATS);
    expect(cutFormatsFor({ lists: { ...START_LIST_RULES, format: 'STANDARD' } })).toBe(CUT_FORMATS);
    expect(cutFormatsFor({ lists: START_LIST_RULES }).map((f) => f.id)).toEqual(['sheet14-xls', 'sheet14-csv', ...CUT_FORMATS.map((f) => f.id)]);
    expect(SHEET14_FORMATS.map((f) => [isSheet14(f.id), sheet14FileName(f.id)])).toEqual([[true, 'lista-debitare_14-coloane_cote-de-taiere.xls'], [true, 'lista-debitare_14-coloane_cote-de-taiere.csv']]);
    expect([isSheet14('cutrite-pnx'), SHEET14_NOTES.length]).toEqual([false, 6]);
  });
  it('codurile firmei: cant, spate, nume de piesa si programe cu numarul piesei', () => {
    const r = ownProject([corp('buc_baza', { usi: 1, polite: 1 })], { lists: { bandThin: '23/08_X', backTexture: 'PFL_NEGRU', codes: { SIDE_LEFT: 'LAT ST' }, programName: 'PART' } }), s = listed(r);
    expect([s.rows[0].cells[1], s.rows[0].cells[8], s.rows[0].cells[13], s.rows.at(-1)?.cells[2]]).toEqual(['LAT ST [1011]', '23/08_X', 'C1-01', 'PFL_NEGRU']);
  });
});

describe('regulile firmei in listele dinainte', () => {
  const r = example(), own = { construction: r.construction, rules: r.rules, plan: r.plan };
  const cells = (text: string, i: number, sep: string): Set<string> => new Set(text.trimEnd().split('\r\n').slice(1).map((l) => l.split(sep)[i]));
  it('grosimea adevarata a cantului: 1 si 2 mm, nu 0,4', () => {
    expect(cells(cutFile('supplier-csv', r.model, own), 10, ';')).toEqual(new Set(['1', '2', '']));
    expect(cutFile('cutlist-optimizer', r.model, own)).toMatch(/ABS 1/);
    expect(cutFile('optimik', r.model, own)).toMatch(/;ABS 1;/);
    expect(cutFile('cutrite-ptx', r.model, own)).toMatch(/,ABS_1,/);
    for (const f of CUT_FORMATS) expect(cutFile(f.id, r.model, own), f.id).not.toMatch(/ABS[ _]0/);
    /* fara regulile firmei: exact ca pana acum */
    expect(cells(cutFile('supplier-csv', r.model), 10, ';')).toEqual(new Set(['0,4', '2', '']));
  });
  it('planul pentru fierastrau: programul de gaurire are numele fisierului, iar piesa oprita nu are niciunul', () => {
    const info = (text: string) => text.split('\r\n').filter((l) => l.startsWith('PARTS_INF')).map((l) => l.split(',')).map((c) => [c.at(-1), c[20]]);
    expect(info(cutFile('cutrite-ptx', r.model, own)).slice(0, 3)).toEqual([['C1-01', 'PL_ST0101'], ['C1-02', 'PL_DR0102'], ['C1-03', 'FNA__0103']]);
    expect(info(cutFile('cutrite-ptx', r.model, { plan: r.plan })).slice(0, 2)).toEqual([['C1-01', 'C1-01'], ['C1-02', 'C1-02']]);
    const narrow = ownProject([corp('buc_baza', { latime: 180, usi: 1, polite: 1 })], { machine: { minLengthMm: 150, minWidthMm: 60 } }), rail = narrow.model.parts.find((p) => p.codeKey === 'RAIL_FRONT') as ProductionPart;
    expect(info(cutFile('cutrite-ptx', narrow.model, { plan: narrow.plan, rules: narrow.rules })).find(([id]) => id === rail.id)).toEqual([rail.id, '']);
  });
  it('proiectul fara regulile firmei nu are foaia si nici alte cote de cant', () => {
    const old = project([corp('buc_baza', { usi: 1, polite: 1 })]);
    expect([old.rules.lists, old.rules.machine, cutFormatsFor(old.rules)]).toEqual([undefined, undefined, CUT_FORMATS]);
    for (const f of CUT_FORMATS) expect(cutFile(f.id, old.model, { plan: old.plan, construction: old.construction, rules: old.rules }), f.id).toBe(cutFile(f.id, old.model, { plan: old.plan }));
  });
  it('piesa prea mica pentru cantuitoare: aceeasi cota, cu observatia ei pe rand; foaia firmei nu primeste nimic in plus', () => {
    const cabinets = [corp('buc_baza', { usi: 1, polite: 1 })], small = ownProject(cabinets, { machine: { bandWidthMm: 100, maxWidthMm: 500 } }), usual = ownProject(cabinets);
    expect(small.model.issues.map((i) => i.code)).toEqual(expect.arrayContaining(['PART_BAND_SMALL', 'PART_DRILL_BIG']));
    /* nu e „alta cota”: planul, comanda si etichetele raman cum erau */
    expect([...cutSizeNotes(small.model).keys()]).toEqual([]);
    const rows = (r: ProductionResult) => cutFile('supplier-csv', r.model, { construction: r.construction }).trimEnd().split('\r\n').slice(1).map((l) => l.split(';'));
    const [with_, without] = [rows(small), rows(usual)];
    expect(with_.map((c) => c.slice(0, -1))).toEqual(without.map((c) => c.slice(0, -1)));
    expect(with_.filter((c) => /^Traversă/.test(c[2])).map((c) => c.at(-1))).toEqual(['Se cantuiește pe o bucată mai mare, apoi se taie la cotă', 'Se cantuiește pe o bucată mai mare, apoi se taie la cotă']);
    expect([with_.filter((c) => c.at(-1)).length, without.filter((c) => c.at(-1)).length]).toEqual([2, 0]);
    expect(sheet14Csv(listed(small)).split('\r\n').map((l) => l.split(',').slice(0, 13))).toEqual(sheet14Csv(listed(usual)).split('\r\n').map((l) => l.split(',').slice(0, 13)));
  });
});
