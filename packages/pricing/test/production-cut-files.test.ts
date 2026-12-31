/* Productie: listele de debitare (furnizor, CutList Optimizer, OptiCut, Optimik, Cut Rite PNX / PTX) si arhiva ZIP.
   Textele asteptate sunt scrise de mana dupa documentatia fiecarui format; fisierele se recitesc cu un cititor propriu, iar la
   PTX taieturile se refac pe placa si se compara cu planul. */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { sampleKitchenL } from '../src/index';
import {
  asciiText, canonicalEdges, CUT_FORMATS, CUT_SIZE_ISSUES, cutFile, cutFileName, cutLines, cutListOptimizerCsv, cutRitePnx, cutSizeNotes, optiCutCsv, optimikCsv, ptxForPlan, supplierCsv,
  type CutFormatId,
} from '../src/production/export/cut-files';
import { assertZipPath, crc32, safeFileName, zipFiles } from '../src/production/export/zip';
import { buildProduction, productionResult } from '../src/production/model';
import type { CutMaterialPlan, CutPlacement, CutPlan, CutSheet, EdgeBands, ProductionCabinet, ProductionMaterial, ProductionModel, ProductionPart } from '../src/production/types';
import { AZI, clona } from './harness.mjs';
import { corp, project as engineProject } from './production-fixtures';

type AnyRec = Record<string, any>;
const catalog = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'catalog.snapshot.json'), 'utf8'));
const crlf = (...rows: string[]): string => rows.map((r) => `${r}\r\n`).join('');

/* ------------------------------ un proiect mic, scris de mana ------------------------------ */
const edges = (L1 = '', L2 = '', W1 = '', W2 = ''): EdgeBands => ({ L1, L2, W1, W2 }) as EdgeBands;
const material = (over: Partial<ProductionMaterial>): ProductionMaterial => ({ id: 'm1', name: 'PAL alb 18 mm', code: 'W980', supplier: '', kind: 'pal', thickness: 18, grain: false, sheet: { length: 2800, width: 2070 }, ...over });
const MATERIALS: ProductionMaterial[] = [
  material({}),
  material({ id: 'm2', name: 'PAL stejar 18 mm', code: 'H1145', grain: true }),
  material({ id: 'm3', name: 'PFL alb 3,2 mm', code: '', kind: 'pfl', thickness: 3.2 }),
  material({ id: 'm4', name: 'MDF vopsit 19 mm', code: '', kind: 'mdf', thickness: 19, sheet: null }),
];
function part(id: string, materialId: string, over: Partial<ProductionPart>): ProductionPart {
  const m = MATERIALS.find((x) => x.id === materialId) as ProductionMaterial;
  return {
    id, cabinetId: id.split('-')[0].toLowerCase(), cabinetNo: id.split('-')[0], reperId: 'R1', name: 'Laterală', kind: 'SIDE', mat: 'corp',
    materialId, materialName: m.name, materialCode: m.code, materialKind: m.kind, thickness: m.thickness,
    length: 720, width: 560, cutLength: 720, cutWidth: 560, grain: false, edges: edges(), perCabinet: 1, quantity: 1, boardKeys: ['0:0'], frames: [], ops: [], ...over,
  };
}
const cabinet = (no: string, name: string): ProductionCabinet => ({
  id: no.toLowerCase(), no, name, type: 'corp_baza', shape: 'BOX', roomId: 'r1', roomName: 'Bucătărie, parter', quantity: 1, W: 600, H: 742, D: 560, G: 18, plinth: 100,
  suspended: false, partIds: [], hardware: [], motions: [], doors: [], drawers: [], support: 'FULL',
});
const project = (parts: ProductionPart[]): ProductionModel => ({ version: 1, cabinets: [cabinet('C1', 'Corp chiuvetă'), cabinet('C2', 'Corp „colț”')], parts, materials: MATERIALS, issues: [] });
const MODEL = project([
  /* latura stanga are cantul de sus pe W1, cea dreapta pe W2: la taiere sunt aceeasi piesa */
  part('C1-01', 'm1', { cutWidth: 558, edges: edges('2', '', '0.4', ''), quantity: 2 }),
  part('C1-02', 'm1', { cutWidth: 558, edges: edges('2', '', '', '0.4'), quantity: 2 }),
  part('C1-03', 'm2', { name: 'Față sertar; „sus”', kind: 'DRAWER_FRONT', length: 182, width: 596, cutLength: 178, cutWidth: 592, grain: true, edges: edges('2', '2', '2', '2') }),
  part('C2-01', 'm1', { name: '=2+3', kind: 'SHELF', length: 564, width: 540, cutLength: 564, cutWidth: 540, edges: edges('0.4') }),
  part('C2-02', 'm3', { name: 'Spate', kind: 'BACK_PANEL', length: 742, width: 598, cutLength: 742, cutWidth: 598 }),
  part('C2-03', 'm4', { name: 'Ușă', kind: 'DOOR', length: 738, width: 596, cutLength: 738, cutWidth: 596, quantity: 2 }),
]);

describe('productie — lista de taiat', () => {
  it('aduna piesele la fel si pastreaza legatura cu piesele de productie', () => {
    const lines = cutLines(MODEL);
    expect(lines.map((l) => [l.code, l.name, l.materialId, l.length, l.width, l.cutLength, l.cutWidth, l.quantity, l.parts.map((p) => `${p.id}x${p.quantity}`).join(' '), l.fromSheet])).toEqual([
      ['P001', 'Laterală', 'm1', 720, 560, 720, 558, 4, 'C1-01x2 C1-02x2', true],
      ['P002', '=2+3', 'm1', 564, 540, 564, 540, 1, 'C2-01x1', true],
      ['P003', 'Față sertar; „sus”', 'm2', 182, 596, 178, 592, 1, 'C1-03x1', true],
      ['P004', 'Spate', 'm3', 742, 598, 742, 598, 1, 'C2-02x1', true],
      ['P005', 'Ușă', 'm4', 738, 596, 738, 596, 2, 'C2-03x2', false],
    ]);
    expect(lines.map((l) => l.nr)).toEqual([1, 2, 3, 4, 5]);
  });

  it('nu aduna piese care difera prin nume, cant, fibra, cote de taiere sau material', () => {
    const base = part('C1-01', 'm1', { edges: edges('2') });
    const variants: Partial<ProductionPart>[] = [{ name: 'Fund' }, { edges: edges('0.4') }, { edges: edges('', '', '2') }, { edges: edges('2', '2') }, { grain: true }, { cutLength: 716 }, { length: 721 }, { width: 561 }];
    for (const v of variants) expect(cutLines(project([base, { ...base, id: 'C1-02', ...v }])).length, JSON.stringify(v)).toBe(2);
    expect(cutLines(project([base, part('C1-02', 'm2', { edges: edges('2') })])).length).toBe(2);
    expect(cutLines(project([base, { ...base, id: 'C1-02' }])).length).toBe(1);
    /* niciodata lungimea cu latimea intre ele: directia fibrei ar fi alta */
    expect(cutLines(project([part('C1-01', 'm2', { length: 400, width: 300 }), part('C1-02', 'm2', { length: 300, width: 400 })])).length).toBe(2);
  });

  it('cantul: L1 / L2 si W1 / W2 se pot schimba intre ele, dar nu lungimea cu latimea', () => {
    expect(canonicalEdges(edges('', '2', '', '0.4'))).toEqual(edges('2', '', '0.4', ''));
    expect(canonicalEdges(edges('0.4', '2', '2', '0.4'))).toEqual(edges('2', '0.4', '2', '0.4'));
    expect(canonicalEdges(edges('', '', '2', ''))).toEqual(edges('', '', '2', ''));
  });

  it('proiectul real: aceleasi bucati pe fiecare material, orice cant ramane la muchia lui', () => {
    const model = buildProduction(sampleKitchenL() as AnyRec, clona(catalog), { azi: AZI });
    const lines = cutLines(model);
    const count = (rows: { materialId: string | null; quantity: number }[]) => rows.reduce<Record<string, number>>((s, r) => ({ ...s, [String(r.materialId)]: (s[String(r.materialId)] ?? 0) + r.quantity }), {});
    expect(count(lines)).toEqual(count(model.parts));
    const metres = (rows: { length: number; width: number; quantity: number; edges: EdgeBands }[], band: string) => rows.reduce((s, r) => s + r.quantity * (
      (r.edges.L1 === band ? r.length : 0) + (r.edges.L2 === band ? r.length : 0) + (r.edges.W1 === band ? r.width : 0) + (r.edges.W2 === band ? r.width : 0)), 0);
    for (const band of ['0.4', '2']) expect(metres(lines, band), band).toBe(metres(model.parts, band));
    expect(lines.flatMap((l) => l.parts.map((p) => p.id)).sort()).toEqual(model.parts.map((p) => p.id).sort());
    expect(new Set(lines.map((l) => l.code)).size).toBe(lines.length);
    expect(lines.length).toBeLessThan(model.parts.length);
    /* aceeasi lista si daca o calculezi de doua ori */
    expect(JSON.stringify(cutLines(model))).toBe(JSON.stringify(lines));
  });
});

/* cititor CSV propriu: ghilimele dublate, separator la alegere, randuri CRLF */
function readCsv(text: string, separator: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c !== '"') cell += c; else if (text[i + 1] === '"') { cell += '"'; i += 1; } else quoted = false; continue; }
    if (c === '"') quoted = true;
    else if (c === separator) { row.push(cell); cell = ''; }
    else if (c === '\r' && text[i + 1] === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; i += 1; }
    else cell += c;
  }
  expect(cell, 'fisierul se termina cu rand nou').toBe('');
  return rows;
}
const PLAIN = /^[\x20-\x7e\r\n]*$/;                      // doar ASCII tiparibil si CRLF
function machineFile(text: string): void {
  expect(text).toMatch(PLAIN);
  expect(text.replace(/\r\n/g, '')).not.toMatch(/[\r\n]/);
  expect(text).not.toContain('"');
  /* numere fara exponent, fara „-0”, fara zerouri la coada */
  expect(text).not.toMatch(/\de[+-]?\d/i);
  expect(text).not.toMatch(/(^|[;,\n])-0([;,\r]|\.0*[;,\r])/);
  expect(text).not.toMatch(/(^|[;,\n])\d+\.\d*0([;,\r])/);
}

describe('productie — fisierele de debitare', () => {
  const lines = cutLines(MODEL);

  it('lista pentru furnizor: BOM, „;”, virgula la zecimale, cote finite, formulele neutralizate', () => {
    const text = supplierCsv(lines);
    expect(text).toBe('\ufeff' + crlf(
      'Nr.;Cod;Denumire piesă;Material;Cod material;Grosime (mm);Lungime finită (mm);Lățime finită (mm);Bucăți;Fibră (DA = nu se rotește);Cant față, pe lungime (mm);Cant spate, pe lungime (mm);Cant stânga, pe lățime (mm);Cant dreapta, pe lățime (mm);Corpuri;Piese;Observații',
      '1;P001;Laterală;PAL alb 18 mm;W980;18;720;560;4;NU;2;;0,4;;C1;C1-01 (2), C1-02 (2);',
      "2;P002;'=2+3;PAL alb 18 mm;W980;18;564;540;1;NU;0,4;;;;C2;C2-01;",
      '3;P003;"Față sertar; „sus”";PAL stejar 18 mm;H1145;18;182;596;1;DA;2;2;2;2;C1;C1-03;',
      '4;P004;Spate;PFL alb 3,2 mm;;3,2;742;598;1;NU;;;;;C2;C2-02;',
      '5;P005;Ușă;MDF vopsit 19 mm;;19;738;596;2;NU;;;;;C2;C2-03 (2);Nu se taie din placă: se comandă',
    ));
    /* aceleasi piese cu cote de taiere: antetul spune ce cote sunt */
    const cut = readCsv(supplierCsv(lines, { size: 'CUT' }).slice(1), ';');
    expect(cut[0].slice(6, 8)).toEqual(['Lungime de tăiere (mm)', 'Lățime de tăiere (mm)']);
    expect(cut.slice(1).map((r) => r.slice(6, 8))).toEqual([['720', '558'], ['564', '540'], ['178', '592'], ['742', '598'], ['738', '596']]);
  });

  it('formulele, ghilimelele si randurile noi din nume nu strica foaia de calcul', () => {
    for (const [name, want] of [
      ['=HYPERLINK("http://x";"y")', `"'=HYPERLINK(""http://x"";""y"")"`], ['+40', "'+40"], ['-1', "'-1"], ['@SUM(A1)', "'@SUM(A1)"], ['\tcmd', "'\tcmd"],
      ['\r=1', `"'\r=1"`], ['＝1', "'＝1"], ['a "b"', '"a ""b"""'], ['a\nb', '"a\nb"'], ['Poliță = 2', 'Poliță = 2'],
    ]) {
      const text = supplierCsv(cutLines(project([part('C1-01', 'm1', { name })])));
      expect(text.split('\r\n').slice(1).join('\r\n'), name).toContain(`1;P001;${want};PAL alb 18 mm`);
      const back = readCsv(text.slice(1), ';')[1];
      expect(back.length, name).toBe(17);
      expect(back[2].replace(/^'/, ''), name).toBe(name);
      expect(back[2]).not.toMatch(/^[=+\-@\t\r]/);
    }
  });

  it('CutList Optimizer: antetul cunoscut de program, fibra „v”, muchiile lungi = Left / Right', () => {
    const text = cutListOptimizerCsv(lines);
    expect(text).toBe(crlf(
      'Length,Width,Qty,Material,Label,Enabled,Grain direction,Top band,Left band,Bottom band,Right band',
      '720,558,4,PAL alb 18 mm,P001 Laterala,true,,,ABS 2,ABS 0.4,',
      '564,540,1,PAL alb 18 mm,P002 =2+3,true,,,ABS 0.4,,',
      '178,592,1,PAL stejar 18 mm,P003 Fata sertar; sus,true,v,ABS 2,ABS 2,ABS 2,ABS 2',
      '742,598,1,PFL alb 3.2 mm,P004 Spate,true,,,,,',
    ));
    machineFile(text);
    expect(readCsv(cutListOptimizerCsv(lines, { size: 'FINISHED' }), ',').slice(1).map((r) => r.slice(0, 2))).toEqual([['720', '560'], ['564', '540'], ['182', '596'], ['742', '598']]);
  });

  it('OptiCut: Material;Quantity;Reference;Height;Width;Grain, fibra pe latura scurta = 2', () => {
    const text = optiCutCsv(lines);
    expect(text).toBe(crlf(
      'PAL alb 18 mm;4;P001 Laterala;720;558;0',
      'PAL alb 18 mm;1;P002 =2+3;564;540;0',
      'PAL stejar 18 mm;1;P003 Fata sertar sus;178;592;2',
      'PFL alb 3.2 mm;1;P004 Spate;742;598;0',
    ));
    machineFile(text);
    expect(optiCutCsv(lines, { header: true }).split('\r\n')[0]).toBe('Material;Quantity;Reference;Height;Width;Grain');
    const tall = cutLines(project([part('C1-01', 'm2', { name: 'Ușă', grain: true, length: 738, width: 396, cutLength: 734, cutWidth: 392 })]));
    expect(optiCutCsv(tall)).toBe('PAL stejar 18 mm;1;P001 Usa;734;392;1\r\n');
  });

  it('Optimik 4: codurile din manual, ambele cote, programul nu mai scade cantul', () => {
    const text = optimikCsv(lines);
    expect(text).toBe(crlf(
      'Code;Name;Count;Length;Width;Thickness;CutLength;CutWidth;Grain;MaterialCode;MaterialName;EdgeNameT;EdgeNameR;EdgeNameB;EdgeNameL;EdgeThickT;EdgeThickR;EdgeThickB;EdgeThickL;EdgeChangeDim',
      'P001;Laterala;4;720;560;18;720;558;N;W980;PAL alb 18 mm;;;ABS 2;ABS 0.4;;;2;0.4;N',
      "P002;'=2+3;1;564;540;18;564;540;N;W980;PAL alb 18 mm;;;ABS 0.4;;;;0.4;;N",
      'P003;Fata sertar sus;1;182;596;18;178;592;Y;H1145;PAL stejar 18 mm;ABS 2;ABS 2;ABS 2;ABS 2;2;2;2;2;N',
      'P004;Spate;1;742;598;3.2;742;598;N;PFL-ALB-3-2-MM;PFL alb 3.2 mm;;;;;;;;;N',
    ));
    machineFile(text);
  });

  it('Cut Rite PNX: Cod,Material,Lungime,Latime,Bucati,peste,sub,Fibra', () => {
    const text = cutRitePnx(lines);
    expect(text).toBe(crlf(
      'P001-LATERALA,W980,720,558,4,,,0',
      'P002-2-3,W980,564,540,1,,,0',
      'P003-FATA-SERTAR-SUS,H1145,178,592,1,,,1',
      'P004-SPATE,PFL-ALB-3-2-MM,742,598,1,,,0',
    ));
    machineFile(text);
    /* randul din ghidul producatorului: WU05WD-WHITE-DOOR,WHITE-LAM-1MM,495.0,750.0,40,,,Y */
    const vendor = cutRitePnx(cutLines(project([part('C1-01', 'm2', { name: 'White door', grain: true, cutLength: 495, cutWidth: 750, quantity: 40 })])), { grainCode: 'LETTER', oneDecimal: true, title: 'Bucătărie, parter' });
    expect(vendor).toBe(crlf('Bucatarie parter', 'P001-WHITE-DOOR,H1145,495.0,750.0,40,,,Y'));
    expect(cutRitePnx(lines, { grainCode: 'LETTER' }).split('\r\n').map((r) => r.split(',')[7])).toEqual(['N', 'N', 'Y', 'N', undefined]);
  });

  it('un singur material, proiect gol, piese fara placa', () => {
    expect(readCsv(cutListOptimizerCsv(lines, { materialId: 'm2' }), ',').length).toBe(2);
    expect(optiCutCsv(lines, { materialId: 'm4' })).toBe('');
    expect(cutRitePnx(cutLines(project([])))).toBe('');
    expect(readCsv(supplierCsv(cutLines(project([]))).slice(1), ';').length).toBe(1);
    expect(readCsv(supplierCsv(lines, { materialId: 'm4' }).slice(1), ';')[1][1]).toBe('P005');
  });

  it('materialele cu acelasi cod dupa curatare raman deosebite', () => {
    const twins = [material({ id: 'a', name: 'PAL alb', code: 'ALB 18' }), material({ id: 'b', name: 'PAL  alb', code: 'ALB-18' }), material({ id: 'c', name: 'Pal Alb', code: 'alb/18' })];
    const model: ProductionModel = { ...MODEL, materials: twins, parts: twins.map((m, i) => ({ ...part(`C1-0${i + 1}`, 'm1', {}), materialId: m.id, materialName: m.name, materialCode: m.code })) };
    const l = cutLines(model);
    expect(l.length).toBe(3);
    expect(readCsv(cutRitePnx(l), ',').map((r) => r[1])).toEqual(['ALB-18', 'ALB-18-2', 'ALB-18-3']);
    expect(new Set(readCsv(optiCutCsv(l), ';').map((r) => r[0].toLowerCase())).size).toBe(3);
  });

  it('piesele care se taie la alta cota: scrie la „Observații”, cu numele piesei cand nu e tot randul; restul formatelor raman la fel', () => {
    const front = { name: 'Față/spate cutie sertar', kind: 'BOX_FRONT', length: 553, width: 150, cutLength: 553, cutWidth: 150, quantity: 2 } as const;
    const parts = [part('C1-04', 'm1', front), part('C2-04', 'm1', front), part('C2-05', 'm4', { name: 'Ușă', kind: 'DOOR' })];
    const warned: ProductionModel = { ...project(parts), issues: [
      { code: 'RUNNER_BOX_WIDTH', severity: 'WARN', cabinetId: 'c1', cabinetNo: 'C1', params: { box: 553, need: 547 }, message: '…' },
      { code: 'PART_NO_SIZE', severity: 'ERROR', cabinetId: 'c2', cabinetNo: 'C2', partId: 'C2-05', params: {}, message: '…' },
      { code: 'HANDLE_TEMPLATE', severity: 'INFO', cabinetId: 'c1', cabinetNo: 'C1', params: {}, message: '…' },
    ] };
    const plain = cutLines(project(parts)), noted = cutLines(warned);
    /* randurile (gruparea, codurile, cotele, bucatile) nu depind de avertizari */
    expect(noted.map((l) => ({ ...l, notes: [] }))).toEqual(plain);
    const seen = (rows: ReturnType<typeof cutLines>) => readCsv(supplierCsv(rows).slice(1), ';').slice(1);
    expect(seen(noted).map((r) => r[16])).toEqual([
      'C1-04: Se taie la 547 mm lungime finită, nu la cota din listă: așa cere glisiera',
      'Nu se taie din placă: se comandă. Nu se poate tăia: verificați cotele corpului',
    ]);
    expect(seen(noted).map((r) => r.slice(0, 16))).toEqual(seen(plain).map((r) => r.slice(0, 16)));
    /* cand tot randul are avertizarea, nu se mai insira piesele */
    warned.issues.push({ ...warned.issues[0], cabinetId: 'c2', cabinetNo: 'C2' });
    expect(seen(cutLines(warned))[0][16]).toBe('Se taie la 547 mm lungime finită, nu la cota din listă: așa cere glisiera');
    /* piesa ceruta mai mare decat locul ei din plan: se spune, altfel s-ar taia prea mica */
    const larger: ProductionModel = { ...project(parts), issues: [{ code: 'RUNNER_BOX_WIDTH', severity: 'WARN', cabinetId: 'c1', cabinetNo: 'C1', params: { box: 553, need: 559 }, message: '…' }] };
    expect(cutSizeNotes(larger).get('C1-04')).toEqual(['Se taie la 559 mm lungime finită, nu la cota din listă: așa cere glisiera. E mai mare decât în plan: îi trebuie alt loc pe placă']);
    /* alta coloana, cu 1 mm mai lata: nu e piesa ei */
    expect(cutSizeNotes({ ...larger, issues: [{ ...larger.issues[0], params: { box: 552, need: 559 } }] }).size).toBe(0);
    for (const write of [cutListOptimizerCsv, optiCutCsv, optimikCsv, cutRitePnx]) expect(write(cutLines(warned)), write.name).toBe(write(plain));
  });

  it('motorul adevarat: dulapul cu usi glisante si cutiile de sertar ating exact placile despre care vorbeste avertizarea', () => {
    const noted = (model: ProductionModel) => {
      const notes = cutSizeNotes(model);
      return model.parts.filter((p) => notes.has(p.id)).map((p) => [p.kind, notes.get(p.id)?.join(' | ')]);
    };
    const kinds = (rows: unknown[][]) => [...new Set(rows.map((r) => r[0]))].sort();
    const sliding = engineProject([corp('dor_dulap_glisant')]).model;
    const told = sliding.issues.map((i) => i.code);
    expect(told).toEqual(expect.arrayContaining(['SLIDING_DOOR_SIZE', 'SLIDING_SHELF_DEPTH']));
    const rows = noted(sliding);
    expect(kinds(rows)).toEqual([...new Set(['SHELF', 'SLIDING_DOOR', ...(told.includes('SLIDING_DIVIDER_DEPTH') ? ['DIVIDER'] : [])])].sort());
    const max = sliding.issues.find((i) => i.code === 'SLIDING_SHELF_DEPTH')?.params?.max;
    expect(rows.find((r) => r[0] === 'SHELF')?.[1]).toBe(`Lățimea finită e de cel mult ${max} mm: la cota din listă atinge șinele ușilor glisante`);
    /* sertarele cu laterale metalice: fundul si spatele, niciodata laterala corpului */
    const metal = engineProject([corp('buc_sertare')], { runners: { box: 'TANDEMBOX_30' } }).model;
    expect(kinds(noted(metal))).toEqual(['BOX_BACK', 'BOX_BOTTOM']);
    expect(noted(metal).map((r) => r[1])).toEqual(expect.arrayContaining(['Se taie la 489 × 476 mm finit, nu la cota din listă (sertar TANDEMBOX)', 'Se taie la 477 mm lungime finită, nu la cota din listă (sertar TANDEMBOX)']));
    /* cutia din placa: glisiera de sub sertar cere alta latime, alta adancime si laterale mai subtiri */
    const box = engineProject([corp('dor_comoda')], { runners: { ball: 'TANDEM_560H' } }).model;
    expect(kinds(noted(box))).toEqual(['BOX_BACK', 'BOX_FRONT', 'BOX_SIDE']);
    /* cutia prea adanca pentru corp: se spune pe laterale si pe fund; glisiera care cere una mai scurta, si incape, nu o mai spune */
    const tooDeep = engineProject([corp('dor_comoda', { adancime: 580 })], { runners: { ball: 'BALL_45' } }).model;
    expect(noted(tooDeep).filter((r) => /nu încape în corpul de 580 mm/.test(String(r[1]))).map((r) => r[0]).sort()).toEqual(['BOX_BOTTOM', 'BOX_SIDE']);
    expect(engineProject([corp('dor_comoda', { adancime: 480 })], { runners: { ball: 'TANDEM_560H' } }).model.issues.map((i) => i.code)).not.toContain('DRAWER_BOX_DEEP');
    /* sertarul din spatele usilor glisante: nici cutia nu se taie pana nu se schimba corpul */
    const behind = engineProject([corp('dor_dulap_glisant', { zones: { columns: [{ width: null, cells: [{ type: 'DRAWERS', count: 2 }, { type: 'DOOR' }] }, { width: null, cells: [{ type: 'DOOR' }] }] } })]).model;
    expect(behind.issues.map((i) => i.code)).toContain('SLIDING_DRAWERS');
    for (const p of behind.parts.filter((x) => x.kind.startsWith('BOX_'))) expect(cutSizeNotes(behind).get(p.id)?.join(' '), p.id).toContain('Nu se taie încă');
    /* fundul are deja in lista cota cutiei cerute de glisiera */
    const wide = box.issues.find((i) => i.code === 'RUNNER_BOX_WIDTH')!.params!, deep = box.issues.find((i) => i.code === 'RUNNER_BOX_DEPTH')!.params!;
    const bottom = box.parts.find((p) => p.kind === 'BOX_BOTTOM')!;
    expect([bottom.length, bottom.width]).toEqual([wide.need, Number(deep.side) + 2 * box.parts.find((p) => p.kind === 'BOX_FRONT')!.thickness]);
  });

  it('fiecare cod al motorului care vorbeste despre taiere are hotararea lui: scrie in lista sau e lasat afara cu buna stiinta', () => {
    const dir = path.join(__dirname, '..', 'src', 'production'), codes = new Set<string>(), cutting = new Set<string>();
    for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.ts'))) for (const line of fs.readFileSync(path.join(dir, file), 'utf8').split('\n')) {
      const code = (/^\s+([A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+): (?:\(|\{ severity)/.exec(line) ?? /\bcode: '([A-Z0-9_]+)'/.exec(line))?.[1];
      if (!code) continue;
      codes.add(code);
      if (/t[aă]i(ați|at|ere|ate)|\btaie|faceți cutia|încape/i.test(line)) cutting.add(code);
    }
    expect(codes.size).toBeGreaterThan(40);
    for (const code of Object.keys(CUT_SIZE_ISSUES)) expect(codes.has(code), `${code} nu mai exista in motor`).toBe(true);
    /* nu schimba cota din lista: lista are deja cota buna, sau avertizarea e despre gauri, despre loc ori despre corpurile fara program */
    const known = ['SLIDING_DOOR_CUT', 'CORNER_DOORS_CUT', 'CORNER_PLINTH_CUT', 'DRAWER_BOTTOM_SIZE', 'UNKNOWN_PIECE', 'FURNITURE_CUT_ONLY', 'PANEL_CUT_ONLY', 'DRAWER_BOX_JOINT', 'PART_BAND_SMALL', 'PART_DRILL_BIG', 'HOLE_DEPTH_CUT'];
    expect([...cutting].filter((c) => !Object.hasOwn(CUT_SIZE_ISSUES, c) && !known.includes(c))).toEqual([]);
  });

  it('textul pentru utilaje: diacriticele si semnele tipografice devin ASCII', () => {
    expect(asciiText('Șină „față” – 2×18 mm, Ø35…')).toBe('Sina "fata" - 2x18 mm, D35...');
    expect(asciiText('ăâîșțĂÂÎȘȚ şţŞŢ')).toBe('aaistAAIST stST');
    expect(asciiText('a\u0000b\tc\r\nd 木 🪚')).toBe('a b c d _ _');
    expect(asciiText('constructor')).toBe('constructor');
  });

  it('proiectul real: fiecare fisier se reciteste cu aceleasi piese, cote si bucati', () => {
    const model = buildProduction(sampleKitchenL() as AnyRec, clona(catalog), { azi: AZI });
    const all = cutLines(model), l = all.filter((x) => x.fromSheet);
    expect(l.length).toBeGreaterThan(20);
    const want = (size: 'FINISHED' | 'CUT', rows = l) => rows.map((x) => (size === 'CUT' ? [x.cutLength, x.cutWidth, x.quantity] : [x.length, x.width, x.quantity]).map(String));
    const cols = (rows: string[][], ...at: number[]) => rows.map((r) => at.map((i) => r[i].replace(',', '.')));
    for (const size of ['FINISHED', 'CUT'] as const) {
      expect(cols(readCsv(supplierCsv(all, { size }).slice(1), ';').slice(1), 6, 7, 8)).toEqual(want(size, all));
      expect(cols(readCsv(cutListOptimizerCsv(all, { size }), ',').slice(1), 0, 1, 2)).toEqual(want(size));
      expect(cols(readCsv(optiCutCsv(all, { size }), ';'), 3, 4, 1)).toEqual(want(size));
      expect(cols(readCsv(optimikCsv(all, { size }), ';').slice(1), 3, 4, 2)).toEqual(want(size));
      expect(cols(readCsv(cutRitePnx(all, { size }), ','), 2, 3, 4)).toEqual(want(size));
    }
    expect(cols(readCsv(optimikCsv(all), ';').slice(1), 6, 7, 2)).toEqual(want('CUT'));
    const pnx = readCsv(cutRitePnx(all), ',');
    expect(new Set(pnx.map((r) => r[0])).size).toBe(pnx.length);
    expect(Math.max(...pnx.map((r) => r[0].length))).toBeLessThanOrEqual(25);
    for (const r of pnx) { expect(r[0]).toMatch(/^[A-Z0-9_-]+$/); expect(r[1]).toMatch(/^[A-Z0-9_-]{1,50}$/); expect(r.length).toBe(8); }
    /* un cod de material = un singur material */
    expect(new Set(pnx.map((r) => r[1])).size).toBe(new Set(l.map((x) => x.materialId)).size);
    for (const text of [cutListOptimizerCsv(all), optiCutCsv(all), optimikCsv(all), cutRitePnx(all)]) machineFile(text);
  });

  it('registrul: fiecare format spune ce cote scrie si daca e incercat', () => {
    expect(CUT_FORMATS.map((f) => [f.id, f.ext, f.size, f.needsPlan, f.experimental])).toEqual([
      ['supplier-csv', 'csv', 'FINISHED', false, false], ['cutlist-optimizer', 'csv', 'CUT', false, true], ['opticut', 'csv', 'CUT', false, true],
      ['optimik', 'csv', 'FINISHED', false, true], ['cutrite-pnx', 'pnx', 'CUT', false, true], ['cutrite-ptx', 'ptx', 'CUT', true, true],
    ]);
    const writers: Record<string, string> = { 'supplier-csv': supplierCsv(lines), 'cutlist-optimizer': cutListOptimizerCsv(lines), opticut: optiCutCsv(lines), optimik: optimikCsv(lines), 'cutrite-pnx': cutRitePnx(lines) };
    for (const f of CUT_FORMATS) {
      expect(f.sizes).toContain(f.size);
      expect(f.label.length).toBeGreaterThan(5);
      expect(f.notes.length).toBeGreaterThan(40);
      expect(`${f.label} ${f.notes}`).not.toMatch(/atelier/i);
      if (!f.needsPlan) expect(cutFile(f.id, MODEL)).toBe(writers[f.id]);
    }
    expect(() => cutFile('cutrite-ptx', MODEL)).toThrow(/planul/);
    expect(cutFileName('supplier-csv')).toBe('lista-debitare_cote-finite.csv');
    expect(cutFileName('supplier-csv', { size: 'CUT' })).toBe('lista-debitare_cote-de-taiere.csv');
    expect(cutFileName('cutrite-pnx', { base: 'OF-0001' })).toBe('OF-0001_cote-de-taiere.pnx');
    expect(cutFileName('cutrite-ptx', { size: 'FINISHED' })).toBe('plan-debitare_cote-de-taiere.ptx');
    /* nume scurt, pentru fierastraie: cel mult 8 litere si cifre, altul la fiecare proiect */
    const short = (base?: string) => cutFileName('cutrite-ptx', { base, short: true });
    expect(['OF-2026-0001', 'OF-2026-0002', 'OF-0007', 'Bucătărie țară 12', '--- ăâ_', '', undefined].map(short)).toEqual(['20260001.ptx', '20260002.ptx', 'OF0007.ptx', 'IETARA12.ptx', 'AA.ptx', 'PLAN.ptx', 'PLAN.ptx']);
    for (const base of ['OF-2026-0001', '../../x', '<script>"&', 'x'.repeat(300)]) expect(short(base)).toMatch(/^[A-Z0-9]{1,8}\.ptx$/);
    expect(() => cutFileName('xyz' as CutFormatId)).toThrow();
  });

  it('cota finita se ofera doar unde fisierul spune si pe ce laturi e cantul; unde nu, raman cotele de taiere, si in nume', () => {
    expect(CUT_FORMATS.filter((f) => f.sizes.includes('FINISHED')).map((f) => f.id)).toEqual(['supplier-csv', 'cutlist-optimizer', 'optimik']);
    /* doua piese care difera doar prin cant: unde fisierul e acelasi, din cota finita nu se mai poate afla cea de taiere */
    const one = project([part('C1-01', 'm1', { cutWidth: 558, edges: edges('2') })]), bare = project([{ ...one.parts[0], edges: edges() }]);
    for (const f of CUT_FORMATS.filter((x) => !x.needsPlan)) {
      const finished = { size: 'FINISHED' as const };
      expect(cutFile(f.id, one, finished) !== cutFile(f.id, bare, finished), f.id).toBe(f.sizes.includes('FINISHED'));
      if (f.sizes.includes('FINISHED')) continue;
      /* o alegere veche, ramasa pe „finite”: si fisierul, si numele lui raman pe cotele de taiere */
      expect(cutFile(f.id, MODEL, finished), f.id).toBe(cutFile(f.id, MODEL, { size: 'CUT' }));
      expect(cutFileName(f.id, finished), f.id).toBe(cutFileName(f.id, { size: 'CUT' }));
    }
  });
});

/* ------------------------------ PTX ------------------------------ */
interface Box { x: number; y: number; l: number; w: number }
interface ReadSheet { material: string; board: Box; run: number; pieces: (Box & { part: string })[]; quantities: Map<string, number> }
/* cititor PTX propriu: ia taieturile pe rand, ca fierastraul, si spune unde cade fiecare piesa (panza dupa fiecare taietura) */
function readPtx(text: string): { rows: string[][]; sheets: ReadSheet[]; parts: Map<string, string[]> } {
  machineFile(text);
  const rows = text.split('\r\n').slice(0, -1).map((r) => r.split(','));
  const of = (token: string) => rows.filter((r) => r[0] === token);
  expect(rows[0][0]).toBe('HEADER');
  expect(rows[0][2].length).toBeLessThanOrEqual(25);
  /* ordinea din exemplul producatorului: antet, lucrare, piese, date de eticheta, placi, materiale, tipare cu taieturile lor */
  const order = ['HEADER', 'JOBS', 'PARTS_REQ', 'PARTS_INF', 'BOARDS', 'MATERIALS', 'PATTERNS'];
  const firsts = order.map((t) => rows.findIndex((r) => r[0] === t));
  expect(firsts).toEqual([...firsts].sort((a, b) => a - b));
  const width: Record<string, number> = { HEADER: 6, JOBS: 12, PARTS_REQ: 15, PARTS_INF: 29, BOARDS: 15, MATERIALS: 22, PATTERNS: 11 };
  for (const r of rows) if (width[r[0]]) expect(r.length, r[0]).toBe(width[r[0]]);
  for (const t of ['PARTS_REQ', 'PARTS_INF', 'BOARDS', 'MATERIALS', 'PATTERNS']) of(t).forEach((r, i) => expect(r[2], t).toBe(String(i + 1)));
  const parts = new Map(of('PARTS_REQ').map((r) => [r[2], r]));
  const boards = new Map(of('BOARDS').map((r) => [r[2], r])), materials = new Map(of('MATERIALS').map((r) => [r[2], r]));
  const sheets = of('PATTERNS').map((p): ReadSheet => {
    expect(p[4], 'TYPE 0').toBe('0');
    const board = boards.get(p[3]) as string[], kerf = Number((materials.get(board[4]) as string[])[7]);
    let cuts = of('CUTS').filter((c) => c[2] === p[2]);
    cuts.forEach((c, i) => expect(c[3]).toBe(String(i + 1)));
    if (cuts[0][5] === '0') { expect(cuts[0].slice(6)).toEqual([board[5], '0', '0', '0', 'MAIN']); cuts = cuts.slice(1); }
    const sheet: ReadSheet = { material: board[4], board: { x: 0, y: 0, l: Number(board[5]), w: Number(board[6]) }, run: Number(p[5]), pieces: [], quantities: new Map() };
    let next = 0, sequence = 1;
    const level = (c: string[]) => Number(c[5]) % 90;
    const walk = (phase: number, box: Box): void => {
      const rip = phase % 2 === 1;
      let at = rip ? box.y : box.x, first = true;
      const end = at + (rip ? box.w : box.l);
      while (next < cuts.length && level(cuts[next]) === phase) {
        const c = cuts[next++], size = Number(c[6]), repeat = Number(c[7]);
        if (repeat) { expect(c[4], 'ordinea taieturilor').toBe(String(sequence)); sequence += repeat; } else expect(c[4]).toBe('0');
        for (let k = 0; k < Math.max(1, repeat); k++) {
          if (!first) at += kerf;
          first = false;
          const own: Box = rip ? { x: box.x, y: at, l: box.l, w: size } : { x: at, y: box.y, l: size, w: box.w };
          at += size;
          if (c[8] !== '0') sheet.pieces.push({ part: c[8], ...own });
          else if (next < cuts.length && level(cuts[next]) > phase) { expect(level(cuts[next])).toBe(phase + 1); walk(phase + 1, own); }
        }
        if (c[8] !== '0') sheet.quantities.set(c[8], (sheet.quantities.get(c[8]) ?? 0) + Number(c[9]));
      }
      expect(at, `faza ${phase}: taieturile umplu exact placa`).toBeCloseTo(end, 6);
    };
    walk(1, sheet.board);
    expect(next).toBe(cuts.length);
    return sheet;
  });
  return { rows, sheets, parts };
}
const round = (x: number) => Math.round(x * 10) / 10;
const pose = (x: Box & { part: string }) => `${x.part} ${round(x.x)} ${round(x.y)} ${round(x.l)} ${round(x.w)}`;
/* fisierul, taiat pe hartie, da exact planul: aceeasi piesa in acelasi loc */
function samePlan(model: ProductionModel, plan: CutPlan, text: string): void {
  const { sheets, parts, rows } = readPtx(text);
  const inf = rows.filter((r) => r[0] === 'PARTS_INF');
  const idOf = (index: string) => inf[Number(index) - 1][28];
  const wanted = plan.materials.flatMap((m) => m.sheets.map((s) => ({ m, s })));
  expect(sheets.length).toBe(wanted.length);
  const made = new Map<string, number>();
  sheets.forEach((sheet, i) => {
    const { m, s } = wanted[i];
    expect([sheet.board.l, sheet.board.w, sheet.run]).toEqual([s.length, s.width, s.repeat]);
    expect(Number(sheet.material)).toBe(plan.materials.indexOf(m) + 1);
    expect(sheet.pieces.map((p) => pose({ ...p, part: idOf(p.part) })).sort()).toEqual(s.pieces.map((p) => pose({ part: p.partId, x: p.x, y: p.y, l: p.l, w: p.w })).sort());
    for (const [k, n] of sheet.quantities) made.set(k, (made.get(k) ?? 0) + n);
  });
  for (const [index, r] of parts) {
    const p = model.parts.find((x) => x.id === idOf(index)) as ProductionPart;
    expect([r[5], r[6], r[10]].map(Number), p.id).toEqual([p.cutLength, p.cutWidth, p.grain ? 1 : 0]);
    expect([r[7], r[11]].map(Number), p.id).toEqual([made.get(index), made.get(index)]);
    const label = inf[Number(index) - 1];
    expect([label[4], label[5], label[6]].map(Number), p.id).toEqual([1, p.length, p.width]);
    expect(label[20], 'programul de gaurire pe locul lui (20 = DRAWING)').toBe(p.ops.length ? p.id : '');
  }
}
const sheet = (pieces: CutPlacement[], over: Partial<CutSheet> = {}): CutSheet => ({ index: 1, length: 2800, width: 2070, repeat: 1, pieces, offcuts: [], cuts: [], usage: 0, ...over });
const planOf = (materials: { materialId: string; sheets: CutSheet[] }[], over: Partial<CutPlan['settings']> = {}): CutPlan => ({
  version: 1, settings: { kerfMm: 4, marginMm: 10, minOffcutMm: 250, ...over },
  materials: materials.map((m): CutMaterialPlan => ({ ...m, sheetCount: 0, pieceCount: 0, usage: 0, cutLengthM: 0, unplaced: [] })),
});
const at = (partId: string, x: number, y: number, l: number, w: number, rotated = false): CutPlacement => ({ partId, x, y, l, w, rotated });

describe('productie — PTX', () => {
  const small = (over: Partial<ProductionPart>[] = []) => project([
    part('C1-01', 'm1', { cutWidth: 558, edges: edges('2', '', '0.4', ''), quantity: 2, ops: [{ kind: 'HOLE', face: 'A', p: 9, q: 60, d: 8, depth: 12, purpose: 'DOWEL_FACE' }] }),
    part('C1-02', 'm1', { name: 'Fund', length: 564, width: 560, cutLength: 564, cutWidth: 558, edges: edges('2'), quantity: 2 }),
    part('C2-01', 'm1', { name: 'Poliță, sus', length: 600, width: 300, cutLength: 600, cutWidth: 300 }),
    part('C2-02', 'm1', { name: 'Traversă', length: 500, width: 200, cutLength: 500, cutWidth: 200 }),
  ].map((p, i) => ({ ...p, ...over[i] })));
  const layout = [at('C1-01', 10, 10, 720, 558), at('C1-01', 734, 10, 720, 558), at('C1-02', 1458, 10, 564, 558), at('C1-02', 2026, 10, 564, 558), at('C2-01', 10, 572, 600, 300), at('C2-02', 614, 572, 500, 200)];

  it('exemplul calculat de mana: antet, piese, etichete, placi, material, taieturi', () => {
    const plan = planOf([{ materialId: 'm1', sheets: [sheet(layout, { repeat: 3 })] }]);
    const text = ptxForPlan(small([{ quantity: 6 }, { quantity: 6 }, { quantity: 3 }, { quantity: 3 }]), plan, { jobName: 'CMD0001', title: 'Bucătărie, parter — ușile și corpurile' });
    expect(text).toBe(crlf(
      'HEADER,1.14,Bucatarie parter - usile,0,0,1',
      'JOBS,1,CMD0001,,,,,1,,,0,0',
      'PARTS_REQ,1,1,C1-01-LATERALA,1,720,558,6,0,0,0,6,0,0,0',
      'PARTS_REQ,1,2,C1-02-FUND,1,564,558,6,0,0,0,6,0,0,0',
      'PARTS_REQ,1,3,C2-01-POLITA-SUS,1,600,300,3,0,0,0,3,0,0,0',
      'PARTS_REQ,1,4,C2-02-TRAVERSA,1,500,200,3,0,0,0,3,0,0,0',
      'PARTS_INF,1,1,Laterala C1-01,1,720,560,CMD0001,ABS_2,,ABS_04,,,,,,,,,,C1-01,C1,Corp chiuveta,600,742,560,,Bucatarie parter,C1-01',
      'PARTS_INF,1,2,Fund C1-02,1,564,560,CMD0001,ABS_2,,,,,,,,,,,,,C1,Corp chiuveta,600,742,560,,Bucatarie parter,C1-02',
      'PARTS_INF,1,3,Polita sus C2-01,1,600,300,CMD0001,,,,,,,,,,,,,,C2,Corp colt,600,742,560,,Bucatarie parter,C2-01',
      'PARTS_INF,1,4,Traversa C2-02,1,500,200,CMD0001,,,,,,,,,,,,,,C2,Corp colt,600,742,560,,Bucatarie parter,C2-02',
      'BOARDS,1,1,W980/01,1,2800,2070,3,3,0,0,,,0,0',
      'MATERIALS,1,1,W980,PAL alb 18 mm,18,1,4,4,10,10,10,10,0,0,0,3,0,0,0,,0',
      'PATTERNS,1,1,1,0,3,3,1,,0,0',
      'CUTS,1,1,1,1,91,6,1,0,0',            // tivirea: 10 mm, din care 4 panza
      'CUTS,1,1,2,2,1,558,1,0,0',           // prima fasie
      'CUTS,1,1,3,3,92,6,1,0,0',
      'CUTS,1,1,4,4,2,720,2,1,6',           // doua laterale pe placa x 3 placi
      'CUTS,1,1,5,6,2,564,2,2,6',
      'CUTS,1,1,6,0,92,206,0,0,0',          // 2800 - (6 + 2x720 + 2x564 + 5 panze de 4)
      'CUTS,1,1,7,8,1,300,1,0,0',           // a doua fasie
      'CUTS,1,1,8,9,92,6,1,0,0',
      'CUTS,1,1,9,10,2,600,1,3,3',
      'CUTS,1,1,10,11,2,500,1,0,0',
      'CUTS,1,1,11,12,3,200,1,4,3',         // retaiere
      'CUTS,1,1,12,0,93,96,0,0,0',
      'CUTS,1,1,13,0,92,1682,0,0,0',
      'CUTS,1,1,14,0,91,1194,0,0,0',
    ));
    samePlan(small([{ quantity: 6 }, { quantity: 6 }, { quantity: 3 }, { quantity: 3 }]), plan, text);
    /* optiunile: randul MAIN si cotele cu o zecimala, ca in fisierul de proba al producatorului */
    const vendor = ptxForPlan(small(), planOf([{ materialId: 'm1', sheets: [sheet(layout)] }]), { mainRecord: true, oneDecimal: true });
    expect(vendor).toContain('\r\nCUTS,1,1,1,0,0,2800.0,0,0,0,MAIN\r\nCUTS,1,1,2,1,91,6.0,1,0,0\r\n');
    expect(vendor).toContain('\r\nPARTS_REQ,1,1,C1-01-LATERALA,1,720.0,558.0,2,');
  });

  it('potrivire exacta, rest mai mic decat panza, panza cu zecimale, fara tivire', () => {
    const exact = planOf([{ materialId: 'm1', sheets: [sheet([at('C1-01', 0, 0, 720, 558), at('C1-01', 724, 0, 720, 558)], { length: 1444, width: 558 })] }], { marginMm: 0 });
    const model = project([part('C1-01', 'm1', { cutWidth: 558 })]);
    const text = ptxForPlan(model, exact);
    /* fasia e toata placa si ultima bucata nu are taietura ei: repetare 0, cota ramane */
    expect(text.split('\r\n').filter((r) => r.startsWith('CUTS'))).toEqual(['CUTS,1,1,1,0,1,558,0,0,0', 'CUTS,1,1,2,1,2,720,1,1,1', 'CUTS,1,1,3,0,2,720,0,1,1']);
    samePlan(model, exact, text);
    const thin = planOf([{ materialId: 'm1', sheets: [sheet([at('C1-01', 10, 10, 720, 558), at('C1-01', 734.4, 10, 720, 558)], { length: 1456, width: 600 })] }], { kerfMm: 4.4 });
    const thinText = ptxForPlan(model, thin);
    expect(thinText).toContain('CUTS,1,1,1,1,91,5.6,1,0,0');
    expect(thinText).toContain(',92,-2.8,0,0,0');            // 1456 - 1454,4 = 1,6 mm: mai putin decat panza
    samePlan(model, thin, thinText);
  });

  it('mai multe materiale, piese rotite, placi de marimi diferite, un singur material la cerere', () => {
    const model = project([
      part('C1-01', 'm1', { cutLength: 720, cutWidth: 558 }), part('C1-02', 'm1', { cutLength: 900, cutWidth: 300 }),
      part('C2-01', 'm2', { name: 'Ușă', grain: true, cutLength: 700, cutWidth: 392 }), part('C2-02', 'm2', { name: 'Front', grain: true, cutLength: 178, cutWidth: 592 }),
    ]);
    const plan = planOf([
      { materialId: 'm2', sheets: [sheet([at('C2-01', 10, 10, 700, 392), at('C2-02', 714, 10, 178, 592)], { length: 2800, width: 2070 })] },
      { materialId: 'm1', sheets: [sheet([at('C1-01', 10, 10, 558, 720, true), at('C1-02', 572, 10, 300, 900, true)]), sheet([at('C1-02', 10, 10, 900, 300)], { length: 1200, width: 500 })] },
    ]);
    const text = ptxForPlan(model, plan);
    samePlan(model, plan, text);
    const { rows } = readPtx(text);
    expect(rows.filter((r) => r[0] === 'BOARDS').map((r) => [r[3], r[4], r[5], r[6], r[13]])).toEqual([['H1145/01', '1', '2800', '2070', '1'], ['W980/01', '2', '2800', '2070', '0'], ['W980/02', '2', '1200', '500', '0']]);
    const one = readPtx(ptxForPlan(model, plan, { materialId: 'm1' }));
    expect(one.sheets.length).toBe(2);
    expect(one.rows.filter((r) => r[0] === 'MATERIALS').map((r) => r[3])).toEqual(['W980']);
    expect(one.rows.filter((r) => r[0] === 'PARTS_REQ').map((r) => r[3])).toEqual(['C1-01-LATERALA', 'C1-02-LATERALA']);
  });

  it('refuza un plan care nu se poate taia, in loc sa scrie un fisier gresit', () => {
    const model = small(), run = (pieces: CutPlacement[], over: Partial<CutSheet> = {}) => () => ptxForPlan(model, planOf([{ materialId: 'm1', sheets: [sheet(pieces, over)] }]));
    const square = project([part('C1-01', 'm1', { cutLength: 400, cutWidth: 200 })]);
    /* morisca: patru piese in jurul unui gol — nicio taietura completa nu trece */
    const windmill = [at('C1-01', 10, 10, 400, 200), at('C1-01', 414, 10, 200, 400, true), at('C1-01', 214, 414, 400, 200), at('C1-01', 10, 214, 200, 400, true)];
    expect(() => ptxForPlan(square, planOf([{ materialId: 'm1', sheets: [sheet(windmill)] }]))).toThrow(/taieturi complete/);
    expect(run([at('C1-01', 10, 10, 721, 558)])).toThrow(/iese 721/);
    expect(run([at('C1-01', 10, 10, 720, 558), at('C1-01', 732, 10, 720, 558)])).toThrow();      // 2 mm intre piese, panza de 4
    expect(run([at('C1-01', 2090, 10, 720, 558)])).toThrow(/iese din placa/);
    expect(run([at('C9-99', 10, 10, 720, 558)])).toThrow(/nu e in model/);
    expect(() => ptxForPlan(model, planOf([{ materialId: 'm2', sheets: [sheet(layout)] }]))).toThrow(/altui material/);
    expect(() => ptxForPlan(model, planOf([]))).toThrow(/nu are placi/);
    const grained = small([{ grain: true }]);
    expect(() => ptxForPlan(grained, planOf([{ materialId: 'm1', sheets: [sheet([at('C1-01', 10, 10, 558, 720, true)])] }]))).toThrow(/fibra/);
  });

  it('300 de placi impartite la intamplare (aceleasi de fiecare data): fisierul reda exact planul', () => {
    let seed = 20261225;
    const random = () => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
    const pick = (a: number, b: number) => Math.round(a + random() * (b - a));
    for (let round = 0; round < 300; round++) {
      const kerf = [3, 3.2, 4, 4.4, 5][round % 5], margin = [0, 5, 10, 12][round % 4], pieces: Box[] = [];
      /* imparte dreptunghiul cu taieturi complete, pana la bucati de vreo 200 mm */
      const split = (b: Box, depth: number): void => {
        const rip = depth % 2 === 0, size = rip ? b.w : b.l;
        if (depth >= 5 || size < 420 || (depth > 1 && random() < 0.35)) { if (random() < 0.92) pieces.push({ ...b, l: b.l - (random() < 0.3 ? pick(0, 30) : 0), w: b.w - (random() < 0.3 ? pick(0, 30) : 0) }); return; }
        let from = 0;
        while (size - from > 200) {
          const own = size - from < 420 ? size - from : pick(180, Math.min(900, size - from));
          split(rip ? { x: b.x, y: b.y + from, l: b.l, w: own } : { x: b.x + from, y: b.y, l: own, w: b.w }, depth + 1);
          from = Math.round((from + own + kerf) * 10) / 10;
        }
      };
      split({ x: margin, y: margin, l: 2800 - 2 * margin, w: 2070 - 2 * margin }, 0);
      if (!pieces.length) continue;
      const clean1 = (x: number) => Math.round(x * 10) / 10;
      const parts = pieces.map((p, i) => part(`C1-${String(i + 1).padStart(2, '0')}`, 'm1', { cutLength: clean1(p.l), cutWidth: clean1(p.w), length: clean1(p.l), width: clean1(p.w) }));
      const plan = planOf([{ materialId: 'm1', sheets: [sheet(pieces.map((p, i) => at(parts[i].id, clean1(p.x), clean1(p.y), clean1(p.l), clean1(p.w))), { repeat: 1 + (round % 3) })] }], { kerfMm: kerf, marginMm: margin });
      const model = project(parts);
      samePlan(model, plan, ptxForPlan(model, plan));
    }
  });

  it('planul optimizatorului din aplicatie (cand exista) se scrie si se reciteste la fel', () => {
    const { model, plan } = productionResult(sampleKitchenL() as AnyRec, clona(catalog), { azi: AZI });
    if (!plan.materials.some((m) => m.sheets.length)) return;
    samePlan(model, { ...plan, materials: plan.materials.filter((m) => m.sheets.length) }, ptxForPlan(model, plan));
  });
});

/* ------------------------------ arhiva ------------------------------ */
interface ZipEntry { name: string; data: Uint8Array; flags: number; method: number; time: number; date: number }
/* cititor ZIP propriu, dupa APPNOTE: de la coada (EOCD) la director, apoi la fiecare fisier; verifica si antetul local */
function readZip(bytes: Uint8Array): ZipEntry[] {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), end = bytes.length - 22;
  expect(v.getUint32(end, true)).toBe(0x06054b50);
  expect(v.getUint16(end + 20, true)).toBe(0);
  const count = v.getUint16(end + 10, true), size = v.getUint32(end + 12, true), start = v.getUint32(end + 16, true);
  expect(v.getUint16(end + 8, true)).toBe(count);
  expect(start + size).toBe(end);
  const out: ZipEntry[] = [];
  let p = start, expected = 0;
  for (let i = 0; i < count; i++) {
    expect(v.getUint32(p, true)).toBe(0x02014b50);
    const flags = v.getUint16(p + 8, true), method = v.getUint16(p + 10, true), time = v.getUint16(p + 12, true), date = v.getUint16(p + 14, true);
    const crc = v.getUint32(p + 16, true), packed = v.getUint32(p + 20, true), full = v.getUint32(p + 24, true), nameLength = v.getUint16(p + 28, true), offset = v.getUint32(p + 42, true);
    expect([v.getUint16(p + 30, true), v.getUint16(p + 32, true)]).toEqual([0, 0]);
    const name = new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(p + 46, p + 46 + nameLength));
    expect(offset).toBe(expected);
    expect(v.getUint32(offset, true)).toBe(0x04034b50);
    expect([v.getUint16(offset + 6, true), v.getUint16(offset + 8, true), v.getUint16(offset + 10, true), v.getUint16(offset + 12, true), v.getUint32(offset + 14, true), v.getUint32(offset + 18, true), v.getUint32(offset + 22, true), v.getUint16(offset + 26, true), v.getUint16(offset + 28, true)])
      .toEqual([flags, method, time, date, crc, packed, full, nameLength, 0]);
    const from = offset + 30 + nameLength, data = bytes.subarray(from, from + packed);
    expect(packed).toBe(full);
    expect(zlib.crc32(data)).toBe(crc);
    out.push({ name, data, flags, method, time, date });
    expected = from + packed;
    p += 46 + nameLength;
  }
  expect(expected).toBe(start);
  return out;
}

describe('productie — arhiva ZIP', () => {
  const files = [
    { path: 'CITESTE.txt', content: 'Fișiere pentru utilaj: ăâîșț „—”\r\n' },
    { path: 'gauri/C1/C1-01.mpr', content: '[H\r\nVERSION="4.0"\r\n' },
    { path: 'gauri/C1/gol.txt', content: '' },
    { path: 'desene/Bucătărie – ușă.svg', content: new Uint8Array([0, 1, 2, 253, 254, 255]) },
  ];

  it('suma de control: valoarea de referinta', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
    expect(crc32(new Uint8Array())).toBe(0);
  });

  it('un fisier, octet cu octet', () => {
    const hex = Buffer.from(zipFiles([{ path: 'a.txt', content: 'abc' }])).toString('hex');
    expect(hex).toBe([
      '504b0304', '1400', '0008', '0000', '0000', '2100', 'c2412435', '03000000', '03000000', '0500', '0000', '612e747874', '616263',
      '504b0102', '1400', '1400', '0008', '0000', '0000', '2100', 'c2412435', '03000000', '03000000', '0500', '0000', '0000', '0000', '0000', '00000000', '00000000', '612e747874',
      '504b0506', '0000', '0000', '0100', '0100', '33000000', '26000000', '0000',
    ].join(''));
  });

  it('se reciteste la fel: nume UTF-8, continut, fara compresie', () => {
    const back = readZip(zipFiles(files));
    expect(back.map((e) => e.name)).toEqual(files.map((f) => f.path));
    back.forEach((e, i) => {
      const want = files[i].content;
      expect(Buffer.from(e.data).equals(Buffer.from(typeof want === 'string' ? new TextEncoder().encode(want) : want))).toBe(true);
      expect([e.flags & 0x0800, e.method, e.time, e.date]).toEqual([0x0800, 0, 0, 0x21]);
    });
    expect(readZip(zipFiles([]))).toEqual([]);
  });

  it('data se da din afara; fara ea arhiva e aceeasi de fiecare data', () => {
    expect(Buffer.from(zipFiles(files)).equals(Buffer.from(zipFiles(files)))).toBe(true);
    const [e] = readZip(zipFiles(files, { date: new Date('2026-12-25T13:46:58Z') }));
    expect([(e.date >> 9) + 1980, (e.date >> 5) & 15, e.date & 31, e.time >> 11, (e.time >> 5) & 63, (e.time & 31) * 2]).toEqual([2026, 12, 25, 13, 46, 58]);
    expect(readZip(zipFiles(files, { date: new Date(NaN) }))[0].date).toBe(0x21);
    expect(readZip(zipFiles(files, { date: new Date('1970-01-01T00:00:00Z') }))[0].date).toBe(0x21);
  });

  it('refuza caile care ies din dosar si numele dublate', () => {
    for (const p of ['', '/a', '../a', 'a/../b', 'a//b', './a', 'a/', 'C:/a', 'a\\b', 'a\u0000b', 'a.', 'a ', 'con', 'gauri/NUL.txt', 'a:b', 'a?b']) {
      expect(() => assertZipPath(p), JSON.stringify(p)).toThrow(/cale nepermisa/);
      expect(() => zipFiles([{ path: p, content: 'x' }]), JSON.stringify(p)).toThrow();
    }
    for (const p of ['a', 'a/b/c.txt', '.gitignore', 'a b.txt', 'conac.txt', 'ușă.svg']) expect(() => assertZipPath(p), p).not.toThrow();
    const both = (a: string, b: string) => () => zipFiles([{ path: a, content: '1' }, { path: b, content: '2' }]);
    expect(both('a.txt', 'a.txt')).toThrow(/acelasi nume/);
    expect(both('gauri/A.mpr', 'gauri/a.MPR')).toThrow(/acelasi nume/);
    expect(both('C1', 'C1/a.mpr')).toThrow(/dosar/);
    expect(both('c1/x/a.mpr', 'C1/X')).toThrow(/dosar/);
    expect(both('C1/a.mpr', 'C10/a.mpr')).not.toThrow();
  });

  it('numele date de oameni devin bucati sigure de cale', () => {
    expect(safeFileName('Corp chiuvetă – „colț” 60/72')).toBe('Corp-chiuveta-colt-60-72');
    for (const [text, want] of [['../../etc/passwd', 'etc-passwd'], ['...', 'fisier'], ['', 'fisier'], ['con', '_con'], ['LPT1.txt', '_LPT1.txt'], ['a..b', 'a.b'], ['x'.repeat(99), 'x'.repeat(60)], ['木', 'fisier']]) {
      expect(safeFileName(text), text).toBe(want);
      expect(() => assertZipPath(safeFileName(text))).not.toThrow();
    }
  });

  /* programe de dezarhivare adevarate. tar din Windows si unzip: doar nume ASCII (tar sare peste „ușă.svg” si intr-o arhiva
     facuta de .NET), de aceea bucatile de cale trec prin safeFileName; Expand-Archive si Windows citesc si numele romanesti */
  const windows = process.platform === 'win32', tar = 'C:/Windows/System32/tar.exe';
  const unzip = ['/usr/bin/unzip', '/bin/unzip'].find((p) => fs.existsSync(p));
  const extract = (list: typeof files, run: (zip: string, out: string) => void): void => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zip-productie-')), zip = path.join(dir, 'a.zip'), out = path.join(dir, 'out');
    try {
      fs.writeFileSync(zip, zipFiles(list, { date: new Date('2026-12-25T10:00:00Z') }));
      fs.mkdirSync(out);
      run(zip, out);
      const found = (fs.readdirSync(out, { recursive: true }) as string[]).filter((f) => fs.statSync(path.join(out, f)).isFile()).map((f) => f.split(path.sep).join('/')).sort();
      expect(found).toEqual(list.map((f) => f.path).sort());
      for (const f of list) expect(fs.readFileSync(path.join(out, f.path)).equals(Buffer.from(typeof f.content === 'string' ? new TextEncoder().encode(f.content) : f.content)), f.path).toBe(true);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  };
  it.skipIf(windows ? !fs.existsSync(tar) : !unzip)('se dezarhiveaza cu tar / unzip', () => {
    extract(files.filter((f) => /^[\x20-\x7e]+$/.test(f.path)), (zip, out) => {
      if (windows) execFileSync(tar, ['-xf', zip, '-C', out]); else execFileSync(unzip as string, ['-q', zip, '-d', out]);
    });
  });
  it.skipIf(!windows)('se dezarhiveaza cu Expand-Archive, cu numele romanesti', () => {
    extract(files, (zip, out) => { execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', 'Expand-Archive -LiteralPath $env:ZIP_IN -DestinationPath $env:ZIP_OUT'], { env: { ...process.env, ZIP_IN: zip, ZIP_OUT: out } }); });
  });
});
