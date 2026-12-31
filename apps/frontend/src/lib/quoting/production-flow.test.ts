import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { production, resolveConstruction } from '@marketplace/pricing';
import { describe, expect, it } from 'vitest';
import { sampleModel } from '@/components/production3d/sample-model';
import en from '@/messages/en.json';
import ro from '@/messages/ro.json';
import { SECTIONS } from '@/app/[locale]/quoting/_components/production-rules-model';
import { questionHref } from '@/app/[locale]/quoting/rules/how-we-work/_components/use-place';
import { sampleProduction } from './production-fixture';
import { currentStation, decisionsOf, fixOf, flowFacts, ISSUE_GROUPS, isDecision, ISSUE_QUESTION, MACHINE_QUESTION, isTall, partsOfIssue, rulesHref, sheetsOfPart, solvedSince, stationsOf, topicOf, WARN_GROUPS, type WarnGroup } from './production-flow';
import { cutProject } from './cut-fixture';
import { boardNo, productionIndex, RULE_ISSUES, type Issue, type ProductionIndex } from './production-model';

// docs/23: fluxul de lucru. Datele mici sunt scrise de mana (production-fixture); proiectul mare vine din motorul adevarat.
type Dto = production.ProductionDto;
/** fara piesa care nu incape pe placa (C3-01): cand nu mai are eroarea ei, ar fi si ea de hotarat */
const allFit = (dto: Dto): Dto => {
  for (const m of dto.plan.materials) m.unplaced = [];
  return dto;
};
const only = (issues: Issue[], over: Partial<Dto> = {}): ProductionIndex => {
  const dto = allFit(sampleProduction(over));
  dto.model.issues = issues;
  return productionIndex(dto);
};
const warn = (code: string, over: Partial<Issue> = {}): Issue => ({ code, severity: 'WARN', cabinetId: 'cab-C1', cabinetNo: 'C1', message: code, ...over });
const frozen = { source: 'VERSION', versionNo: 1, rulesSource: 'VERSION' } as const;
const states = (index: ProductionIndex) => stationsOf(index).map((s) => `${s.id}:${s.state}`);
const real = (() => {
  const model = sampleModel();
  return productionIndex({ ...sampleProduction(), model, plan: production.optimizeCutting(model.parts, model.materials) });
})();
/** corpurile pe care pasii montajului le prind de perete, ca sa nu se rastoarne */
const fixedToWall = (model: production.ProductionModel, rules?: production.ProductionRules) => model.cabinets.filter((c) => production.assemblySteps(model, c.id, rules).some((s) => s.notes.includes('FIX_TO_WALL')));

describe('statiile', () => {
  it('ceva de hotarat: statia 1 cere hotararea, restul asteapta; tot ea are butonul principal', () => {
    const index = productionIndex(sampleProduction());
    expect(states(index)).toEqual(['check:DECIDE', 'order:WAIT', 'cut:WAIT', 'edge:WAIT', 'drill:WAIT', 'assemble:WAIT', 'deliver:WAIT']);
    expect(stationsOf(index).map((s) => s.no)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(currentStation(index, { station: 'cut', fingerprint: index.dto.fingerprint })).toBe('check');
  });

  it('nimic de hotarat, dar din ciorna: intai se ingheata versiunea', () => {
    const index = only([]);
    expect(new Set(stationsOf(index).map((s) => s.state))).toEqual(new Set(['DRAFT']));
    expect(currentStation(index)).toBe('check');
  });

  it('o versiune fara nimic deschis: gata de lucru, iar o parte se spune ca se face manual', () => {
    const index = only([], frozen);
    // C2-02 are o gaura pe care ultima verificare a programului nu o lasa in fisier; C3 are doar taierea: montajul lui se face pe loc
    expect(flowFacts(index)).toMatchObject({ drill: { left: 1 }, byHand: 2 });
    expect(states(index)).toEqual(['check:READY', 'order:READY', 'cut:READY', 'edge:READY', 'drill:PART', 'assemble:PART', 'deliver:READY']);
    expect(currentStation(index)).toBe('order');
    expect(currentStation(index, { station: 'drill', fingerprint: 'AB12CD34' })).toBe('drill');
    // pasul tinut minte e al altui calcul: se porneste de la inceput
    expect(currentStation(index, { station: 'drill', fingerprint: 'ALTCEVA1' })).toBe('order');
  });

  it('avertizarile cu cota stiuta nu tin pasul 1 deschis: raman si dupa ce firma a ales', () => {
    const dto = allFit(sampleProduction(frozen));
    dto.model.parts.push({ ...dto.model.parts[2], id: 'C1-05', name: 'Față/spate cutie sertar', kind: 'BOX_FRONT', length: 553, width: 350, quantity: 2, ops: [] });
    dto.model.issues = [warn('RUNNER_BOX_WIDTH', { params: { box: 553, need: 547, t: 16 } })];
    const index = productionIndex(dto);
    expect(decisionsOf(index).list).toEqual([]);
    expect(states(index)[0]).toBe('check:READY');
    expect(states(index)[2]).toBe('cut:PART');
    expect(flowFacts(index).otherwise).toBe(2);
  });

  it('nicio muchie, nicio gaura, nicio placa: statia spune ca nu e nevoie', () => {
    const dto = sampleProduction(frozen);
    dto.model.issues = [];
    dto.model.parts = dto.model.parts.map((p) => ({ ...p, ops: [], edges: { L1: '', L2: '', W1: '', W2: '' } }));
    dto.plan.materials = [];
    const index = productionIndex(dto);
    expect(states(index).slice(2, 5)).toEqual(['cut:NONE', 'edge:NONE', 'drill:NONE']);
    // „Continuă” nu duce la o statie goala
    expect(currentStation(index, { station: 'cut', fingerprint: index.dto.fingerprint })).toBe('order');
  });

  it('programele pentru placa fara cant: gaurirea vine inaintea cantului', () => {
    const index = only([], { rules: { ...production.DEFAULT_PRODUCTION_RULES, files: { ...production.DEFAULT_PRODUCTION_RULES.files, programSize: 'CUT' } } });
    expect(stationsOf(index).map((s) => s.id)).toEqual(['check', 'order', 'cut', 'drill', 'edge', 'assemble', 'deliver']);
  });

  it('numerele sunt cele din raspuns, si pe un proiect intreg', () => {
    const { model, plan } = real.dto;
    const facts = flowFacts(real);
    const metres = model.parts.reduce((s, p) => s + p.quantity * ((p.edges.L1 ? p.length : 0) + (p.edges.L2 ? p.length : 0) + (p.edges.W1 ? p.width : 0) + (p.edges.W2 ? p.width : 0)), 0) / 1000;
    expect(facts.edge.metres).toBeCloseTo(metres, 1);
    expect(facts.edge.pieces).toBe(model.parts.filter((p) => Object.values(p.edges).some(Boolean)).reduce((s, p) => s + p.quantity, 0));
    expect(facts.boards).toBe(plan.materials.reduce((s, m) => s + m.sheets.reduce((n, x) => n + x.repeat, 0), 0));
    expect(facts.cutLengthM).toBeCloseTo(plan.materials.reduce((s, m) => s + m.cutLengthM, 0), 6);
    expect(facts.drill.programs).toBe(model.parts.filter((p) => !real.blockers(p.id).length).reduce((s, p) => s + real.programsOf(p.id).length, 0));
    expect(facts).toMatchObject({ cabinets: real.totals.cabinets, rooms: 2, tall: fixedToWall(model).reduce((s, c) => s + c.quantity, 0) });
    expect(facts.tall).toBeGreaterThan(0);
    expect(facts.pieces).toBe(plan.materials.reduce((s, m) => s + m.sheets.reduce((n, x) => n + x.repeat * x.pieces.length, 0), 0));
  });

  it('corpul inalt e cel pe care il prind de perete si pasii montajului: cu soclu cu tot, oricat de ingust; un front singur sau un produs cumparat, nu', () => {
    const { model } = real.dto;
    const base = model.cabinets.find((c) => c.shape === 'standard' && c.support === 'FULL' && !c.suspended)!;
    const rowsWith = (hand?: production.HandRules) => {
      const rules = { ...real.dto.rules, ...(hand && { hand }) };
      return [[1800, 0, 180], [1420, 80, 300], [1450, 80, 600], [1410, 80, 600], [1499, 0, 600], [1500, 0, 600]].flatMap(([H, plinth, D]) =>
        [false, true].flatMap((suspended) =>
          (['FULL', 'PARTIAL', 'CUT_ONLY'] as const).map((support) => {
            const own = { ...base, H, plinth, D, suspended, support };
            const known = fixedToWall({ ...model, cabinets: model.cabinets.map((c) => (c.id === own.id ? own : c)) }, rules);
            return { what: [H, plinth, D, suspended, support].join(), page: isTall(own, rules), steps: known.includes(own) };
          }),
        ),
      );
    };
    // fara regula firmei: de la 1500 mm; cu ea, de unde spune firma, mai jos sau mai sus
    for (const [hand, wanted] of [[undefined, 8], [{ wallFixFromMm: 1490 }, 12], [{ wallFixFromMm: 1600 }, 2]] as const) {
      const rows = rowsWith(hand);
      expect(rows.filter((r) => r.page).map((r) => r.what)).toEqual(rows.filter((r) => r.steps).map((r) => r.what));
      expect(rows.filter((r) => r.steps)).toHaveLength(wanted);
    }
  });

  it('inaltimea ceruta de firma ajunge si in numaratoarea de la livrare: aceleasi corpuri ca in pasii montajului', () => {
    const { model } = real.dto;
    const own = productionIndex({ ...real.dto, rules: { ...real.dto.rules, hand: { wallFixFromMm: 700 } } });
    // biroul de 750 mm e peste inaltimea ceruta, dar are cadrul lui: nici pasii, nici pagina nu cer sa fie prins de perete
    const desk = model.cabinets.find((c) => c.shape === 'masa')!;
    expect(desk.H + desk.plinth).toBeGreaterThanOrEqual(700);
    expect([isTall(desk, own.dto.rules), fixedToWall(model, own.dto.rules).includes(desk)]).toEqual([false, false]);
    expect(flowFacts(own).tall).toBe(fixedToWall(model, own.dto.rules).reduce((s, c) => s + c.quantity, 0));
    expect(flowFacts(own).tall).toBeGreaterThan(flowFacts(real).tall);
  });

  it('la „Taie” se numara bucatile de pe placi: piesa ceruta gata facuta si cea care nu incape nu se taie', () => {
    const dto = allFit(sampleProduction(frozen));
    dto.model.issues = [];
    const [white] = dto.plan.materials;
    const before = flowFacts(productionIndex(dto));
    expect(before.pieces).toBe(white.pieceCount + dto.plan.materials[1].pieceCount);
    dto.model.materials.push({ ...dto.model.materials[0], id: 'm-sticla', name: 'Sticlă de probă 4', kind: 'sticla', thickness: 4, sheet: null } as never);
    dto.model.parts.push({ ...dto.model.parts[3], id: 'C1-05', materialId: 'm-sticla', quantity: 3 }, { ...dto.model.parts[2], id: 'C1-06', length: 2900, cutLength: 2900 });
    white.unplaced = [{ partId: 'C1-06', count: 1 }];
    const index = productionIndex(dto);
    expect(index.totals.pieces).toBe(7 + 3 + 1);
    expect(flowFacts(index)).toMatchObject({ pieces: before.pieces, readyMade: 3 });
  });
});

describe('hotararile', () => {
  it('un card pe subiect, cu locurile, placile si bucatile care asteapta', () => {
    const { list, boards, pieces } = decisionsOf(productionIndex(sampleProduction()));
    // gaura care iese din placa (C2-02) si piesa fara loc in corp (C3): doua subiecte
    expect(list.map((d) => [d.topic, d.cabinets.map((c) => c.no), d.lines.map((l) => l.code)])).toEqual([['holes', ['C2'], ['HOLE_OUTSIDE']], ['part', ['C3'], ['UNKNOWN_PIECE']]]);
    // niciuna dintre cele doua piese nu e pe planul fixture-ului; C3-01 e in doua bucati (doua corpuri)
    expect([boards, pieces]).toEqual([0, 2]);
  });

  it('placile oprite se numara cu tot cu cele repetate, o singura data', () => {
    const dto = allFit(sampleProduction());
    dto.model.issues = [
      { code: 'HOLE_OUTSIDE', severity: 'ERROR', cabinetId: 'cab-C1', cabinetNo: 'C1', partId: 'C1-01', message: 'a' },
      { code: 'HOLES_COLLIDE', severity: 'ERROR', cabinetId: 'cab-C1', cabinetNo: 'C1', partId: 'C1-02', message: 'b' },
      { code: 'SLIDING_DOOR_SIZE', severity: 'ERROR', cabinetId: 'cab-C1', cabinetNo: 'C1', partId: 'C1-04', message: 'c' },
    ];
    const d = decisionsOf(productionIndex(dto));
    expect(d.list.map((x) => [x.topic, x.boards, x.pieces])).toEqual([['holes', 3, 2], ['sliding', 1, 1]]);
    expect([d.boards, d.pieces]).toEqual([4, 3]);
    expect([...d.held]).toEqual(['C1-01', 'C1-02', 'C1-04']);
  });

  it('o eroare a corpului opreste toate piesele lui, dar legatura duce la corp', () => {
    const index = only([{ code: 'UNKNOWN_PIECE', severity: 'ERROR', cabinetId: 'cab-C1', cabinetNo: 'C1', message: 'x' }]);
    expect(decisionsOf(index).list[0].parts.map((p) => p.id)).toEqual(['C1-01', 'C1-02', 'C1-03', 'C1-04']);
    expect(partsOfIssue(index, index.dto.model.issues[0])).toEqual([]);
  });

  it('„Rezolvat” se spune doar in acelasi calcul: o alta versiune sau un corp sters nu rezolva nimic', () => {
    const before = productionIndex(sampleProduction());
    expect(solvedSince(before, only([])).map((d) => d.topic)).toEqual(['holes', 'part']);
    expect(solvedSince(before, only([], frozen))).toEqual([]);
    expect(solvedSince(before, before)).toEqual([]);
    const without = allFit(sampleProduction());
    without.model.issues = [];
    without.model.cabinets = without.model.cabinets.filter((c) => c.no !== 'C3');
    expect(solvedSince(before, productionIndex(without)).map((d) => d.topic)).toEqual(['holes']);
  });

  it('piesa care nu incape pe placa lipseste din plan si motorul nu scrie nimic: e de hotarat, un rand pe corp, cu piesele lui', () => {
    const dto = sampleProduction(frozen);
    dto.model.issues = [];
    dto.plan.materials[0].unplaced = [{ partId: 'C1-02', count: 1 }, { partId: 'C3-01', count: 1 }, { partId: 'C1-01', count: 1 }];
    const index = productionIndex(dto);
    const { list, pieces } = decisionsOf(index);
    expect(list.map((d) => [d.topic, d.cabinets.map((c) => c.no), d.lines.map((l) => [l.code, l.row.places.map((p) => p.partId)])])).toEqual([
      ['part', ['C1', 'C3'], [['PART_TOO_BIG', ['C1-02', 'C1-01']], ['PART_TOO_BIG', ['C3-01']]]],
    ]);
    expect(pieces).toBe(3);
    // nici „Gata de lucru” la fierastrau, nici „Fără probleme” in antet
    expect(states(index).slice(0, 3)).toEqual(['check:DECIDE', 'order:WAIT', 'cut:WAIT']);
    expect(index.totals).toMatchObject({ errors: 0, warnings: 3 });
    // corpul nu mai e „Fără erori”, iar piesa isi spune pe pagina ei de ce nu e pe nicio placa
    expect(index.stateOf('cab-C1')).toBe('WARN');
    expect(index.issuesOfPart('C1-02').map((i) => i.code)).toEqual(['PART_TOO_BIG']);
    expect(fixOf(index, index.tooBig[0])).toEqual({ at: 'project' });
    // corpul impartit: s-a rezolvat
    expect(solvedSince(index, only([], frozen)).map((d) => d.topic)).toEqual(['part']);
  });

  it('o piesa poate lipsi din plan si cu cote sub ale placii (marginea taiata, fibra): textele spun ca nu incape, nu ca e mai mare', () => {
    const dto = sampleProduction(frozen);
    dto.model.issues = [];
    // o laterala de 2790 pe placa de 2800 si un front lat, cu fibra pe inaltimea lui
    Object.assign(dto.model.parts.find((p) => p.id === 'C1-01')!, { cutLength: 2790 });
    Object.assign(dto.model.parts.find((p) => p.id === 'C1-04')!, { cutLength: 192, cutWidth: 2192 });
    dto.plan = production.optimizeCutting(dto.model.parts, dto.model.materials);
    expect(productionIndex(dto).tooBig.map((i) => i.partId)).toEqual(['C1-01', 'C1-04']);
    for (const { pageIssues, order, cutting } of [ro.Quoting.production, en.Quoting.production]) {
      for (const text of [pageIssues.PART_TOO_BIG, order.unplaced, cutting.unplacedHint]) expect(text).not.toMatch(/mai mar[ei]|larger/i);
    }
  });

  it('piesa care nu incape pe placa, dar oprita deja de o eroare, nu se spune de doua ori', () => {
    const index = productionIndex(sampleProduction());
    expect(index.dto.plan.materials[0].unplaced.map((u) => u.partId)).toEqual(['C3-01']);
    expect(index.tooBig).toEqual([]);
    expect(index.totals).toMatchObject({ errors: 2, warnings: 1 });
  });

  it('fasia de cornisa a camerei, mai mare decat placa: fara corp, deci fara buton spre un corp', () => {
    const dto = sampleProduction(frozen);
    dto.model.issues = [];
    dto.model.parts.push({ ...dto.model.parts[2], id: 'CAM-01', cabinetId: '', cabinetNo: 'CAM', name: 'Fâșie cornișă', kind: 'CORNICE', length: 3000, cutLength: 3000, width: 100, cutWidth: 100, ops: [] });
    dto.plan.materials[0].unplaced = [{ partId: 'CAM-01', count: 1 }];
    const index = productionIndex(dto);
    const { list } = decisionsOf(index);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ topic: 'part', cabinets: [], pieces: 1 });
    expect(list[0].lines[0].row.places).toEqual([{ cabinetId: undefined, cabinetNo: 'CAM', partId: 'CAM-01' }]);
  });
});

describe('numarul placii', () => {
  it('e cel de pe etichete si de pe hartie, unde se numara si placile taiate la fel; asezarea ramane doar cheie', () => {
    // laterale multe si la fel, apoi piese mici: placi care se repeta, urmate de altele
    const index = cutProject([], production.DEFAULT_CUT_SETTINGS, {}, [[2100, 900, 14], [564, 540, 5], [716, 396, 4]]);
    const [plan] = index.dto.plan.materials;
    expect(plan.sheets.some((s, i) => s.repeat > 1 && i < plan.sheets.length - 1)).toBe(true);
    // etichetele, in ordinea fierastraului: numarul scris pe fiecare bucata
    const told = new Map<string, Set<number>>();
    for (const l of production.labelSequence(index.dto, 'SAW')) if (l.sheet) told.set(l.partId, (told.get(l.partId) ?? new Set()).add(l.sheet.no));
    const every = (no: string): number[] => {
      const [from, to = from] = no.split('–').map(Number);
      return Array.from({ length: to - from + 1 }, (_, i) => from + i);
    };
    expect(plan.sheets.flatMap((s) => every(boardNo(plan, s)))).toEqual(Array.from({ length: plan.sheetCount }, (_, i) => i + 1));
    for (const [id, numbers] of told) {
      const [at] = sheetsOfPart(index, id);
      expect(at.numbers.flatMap(every), id).toEqual([...numbers]);
      expect(at.boards, id).toBe(numbers.size);
      expect(at.sheets, id).toEqual(plan.sheets.filter((s) => s.pieces.some((p) => p.partId === id)).map((s) => s.index));
    }
  });
});

describe('felul fiecarui mesaj', () => {
  const texts = ro.Quoting.production.issues as Record<string, string>;
  const roTitles = ro.Quoting.production.issueTitles as Record<string, string>;
  const enTitles = en.Quoting.production.issueTitles as Record<string, string>;
  // ce gravitate are fiecare cod se citeste din sursa motorului, din orice fisier (un cod nou, neclasificat, cade aici)
  const folder = join(__dirname, '../../../../../packages/pricing/src/production');
  const engine = readdirSync(folder, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts')).map((f) => readFileSync(join(folder, f), 'utf8')).join('\n');
  const severityOf = new Map<string, string>();
  for (const m of engine.matchAll(/^\s+([A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+): \{ severity: '(ERROR|WARN|INFO)'/gm)) severityOf.set(m[1], m[2]);
  for (const m of engine.matchAll(/code: '([A-Z][A-Z0-9_]+)',\s*severity: '(ERROR|WARN|INFO)'/g)) severityOf.set(m[1], m[2]);
  // tabelul scurt din assembly.ts: COD: 'WARN'
  for (const m of engine.matchAll(/\b([A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+): '(ERROR|WARN|INFO)'/g)) severityOf.set(m[1], m[2]);
  const grouped = WARN_GROUPS.flatMap((g) => ISSUE_GROUPS[g]);
  // singurele stiri (INFO) cu titlu si grupa: firma a cerut o cota, iar motorul a ales alta
  const moved: Record<string, WarnGroup> = { LEG_MOVED: 'fit', SHELF_ROW_MOVED: 'fit', HOLE_DEPTH_CUT: 'drill' };

  it('fiecare avertizare e intr-o singura grupa si are titlu scurt; erorile au titlu si nu sunt in nicio grupa', () => {
    expect(new Set(grouped).size).toBe(grouped.length);
    expect(grouped.filter((c) => !texts[c])).toEqual([]);
    expect(Object.keys(roTitles).sort()).toEqual(Object.keys(enTitles).sort());
    const errors = Object.keys(roTitles).filter((c) => !grouped.includes(c));
    expect(grouped.filter((c) => !roTitles[c])).toEqual([]);
    // un titlu e o fraza scurta despre mobila, nu un cod si nu „Eroare…”
    for (const [code, title] of [...Object.entries(roTitles), ...Object.entries(enTitles)]) {
      expect(title.length, code).toBeLessThanOrEqual(50);
      expect(title, code).not.toMatch(/^(Eroare|Error)/);
    }
    for (const [code, severity] of severityOf) {
      if (severity === 'ERROR') expect(errors, code).toContain(code);
      else if (severity === 'WARN' || moved[code]) expect(grouped, code).toContain(code);
      else expect(roTitles[code], code).toBeUndefined();
      if (moved[code]) expect([severity, ISSUE_GROUPS[moved[code]].includes(code)], code).toEqual(['INFO', true]);
    }
    expect(severityOf.size).toBeGreaterThan(60);
    expect(severityOf.get('SHELVES_NO_ROOM')).toBe('WARN');
    expect(Object.keys(moved).filter((c) => !severityOf.has(c))).toEqual([]);
  });

  it('„de hotarat” + „altfel decat in plan” = avertizarile de cota ale motorului', () => {
    const source = readFileSync(join(__dirname, '../../../../../packages/pricing/src/production/export/cut-files.ts'), 'utf8');
    const table = source.slice(source.indexOf('export const CUT_SIZE_ISSUES'), source.indexOf('piesa → ce scrie la „Observații”'));
    const codes = [...table.matchAll(/^ {2}([A-Z][A-Z0-9_]+): \{/gm)].map((m) => m[1]);
    expect(codes.length).toBeGreaterThanOrEqual(14);
    expect(codes.filter((c) => grouped.includes(c)).sort()).toEqual([...ISSUE_GROUPS.decide, ...ISSUE_GROUPS.size].sort());
  });

  it('butonul duce la o grupa de reguli care exista; regula pretului o spune', () => {
    const groups = new Set(SECTIONS.map((s) => s.key));
    const index = productionIndex(sampleProduction());
    for (const code of RULE_ISSUES) {
      const fix = fixOf(index, warn(code));
      expect(fix.at, code).toBe('rules');
      if (fix.at !== 'rules') continue;
      if (code === 'SLIDING_DIVIDER_DEPTH') expect(rulesHref(fix)).toBe('/quoting/rules?tab=advanced');
      else expect(groups.has(fix.group as string), code).toBe(true);
    }
    expect(rulesHref(fixOf(index, warn('SLIDING_DOOR_SIZE')) as never)).toBe('/quoting/rules?tab=production&group=sliding');
    expect(fixOf(index, warn('HINGE_NO_PANEL'))).toEqual({ at: 'hinges' });
    // corpul fara usi batante nu are ce alege aici
    expect(fixOf(index, warn('HINGE_NO_PANEL', { cabinetId: 'cab-C3' }))).toEqual({ at: 'project' });
    expect(fixOf(index, warn('BOARDS_OVERLAP'))).toEqual({ at: 'project' });
    // gaura prea adanca: grupa dupa rostul gaurii
    expect(fixOf(index, { code: 'HOLE_TOO_DEEP', severity: 'ERROR', cabinetId: 'cab-C1', partId: 'C1-04', params: { d: 35, depth: 13 }, message: '' })).toMatchObject({ group: 'hinges' });
  });

  it('cu regulile firmei, butonul duce chiar la intrebarea care rezolva mesajul; intrebarea exista', () => {
    const dto = sampleProduction();
    const before = Object.keys(ISSUE_QUESTION).map((code) => fixOf(productionIndex(dto), warn(code)));
    // latimea cutiei: fara regulile firmei se corecteaza in proiect, ca pana acum
    expect(Object.keys(ISSUE_QUESTION).filter((code) => !RULE_ISSUES.has(code))).toEqual(['RUNNER_BOX_WIDTH']);
    dto.construction = resolveConstruction();
    for (const [i, [code, id]] of Object.entries(ISSUE_QUESTION).entries()) {
      if (RULE_ISSUES.has(code)) expect(rulesHref(before[i] as never), code).toMatch(/^\/quoting\/rules\?tab=production&group=\w+$/);
      else expect(before[i], code).toEqual({ at: 'project' });
      expect(rulesHref(fixOf(productionIndex(dto), warn(code)) as never), code).toBe(questionHref(id));
      expect(production.questionById(id)?.id, code).toBe(id);
    }
  });

  it('limita masinii pusa de noi trimite la intrebarea despre masina; cea spusa de firma nu are ce raspuns sa ceara', () => {
    const index = productionIndex(sampleProduction());
    for (const [code, id] of Object.entries(MACHINE_QUESTION)) {
      expect(rulesHref(fixOf(index, warn(code, { params: { reason: 'ASSUMED' } })) as never), code).toBe(questionHref(id));
      expect(production.questionById(id)?.id, code).toBe(id);
      expect(fixOf(index, warn(code)), code).toEqual({ at: 'project' });
    }
  });

  it('subiectul unui cod necunoscut nu lipseste', () => {
    expect(['SLIDING_DRAWERS', 'RUNNER_BOX_SIDES', 'HINGE_BROKEN', 'HOLES_COLLIDE', 'JOINT_BROKEN', 'CONFIRMAT_LOOSE', 'PART_NO_SIZE', 'CEVA_NOU'].map(topicOf)).toEqual(['sliding', 'drawers', 'holes', 'holes', 'holes', 'holes', 'part', 'part']);
  });
});

describe('piesele de care vorbeste un mesaj', () => {
  it('piesa, usa dupa numarul ei, piesele cu alta cota sau felul placii', () => {
    const dto = sampleProduction();
    dto.model.cabinets[0].motions = [{ key: 'door-0', type: 'ROTATE_Y', instances: [{ partId: 'C1-04', frame: 0 }] }];
    dto.model.parts.push({ ...dto.model.parts[2], id: 'C1-05', name: 'Fund sertar', kind: 'BOX_BOTTOM', ops: [] });
    const index = productionIndex(dto);
    const ids = (i: Issue) => partsOfIssue(index, i).map((p) => p.id);
    expect(ids(warn('HOLES_CLOSE', { partId: 'C1-02' }))).toEqual(['C1-02']);
    expect(ids(warn('HINGE_NO_PANEL', { params: { door: 1 } }))).toEqual(['C1-04']);
    expect(ids(warn('DRAWER_BOTTOM_SIZE'))).toEqual(['C1-05']);
    expect(ids(warn('NICHE_AT_TOP'))).toEqual([]);
    expect(ids(warn('NICHE_AT_TOP', { cabinetId: undefined }))).toEqual([]);
  });

  it('un proiect intreg cu avertizari, dar fara nimic de hotarat, trece de pasul 1; fiecare avertizare stie de ce piese vorbeste', () => {
    const warnings = real.dto.model.issues.filter((i) => i.severity === 'WARN');
    expect(warnings.length).toBeGreaterThan(5);
    expect(decisionsOf(real).list).toEqual([]);
    expect(stationsOf(real)[0].state).toBe('DRAFT');
    for (const i of warnings) expect(partsOfIssue(real, i).length, `${i.code} ${i.cabinetNo}`).toBeGreaterThan(0);
  });

  it('o eroare pe o piesa din planul adevarat opreste placile pe care sta', () => {
    const part = real.dto.model.parts.find((p) => p.kind === 'SLIDING_DOOR')!;
    const issue: Issue = { code: 'SLIDING_DOOR_SIZE', severity: 'ERROR', cabinetId: part.cabinetId, cabinetNo: part.cabinetNo, partId: part.id, message: '' };
    const index = productionIndex({ ...real.dto, model: { ...real.dto.model, issues: [...real.dto.model.issues, issue] } });
    const sheets = index.dto.plan.materials.flatMap((m) => m.sheets.filter((s) => s.pieces.some((x) => x.partId === part.id)));
    expect(decisionsOf(index)).toMatchObject({ pieces: part.quantity, boards: sheets.reduce((s, x) => s + x.repeat, 0) });
    const own = index.dto.plan.materials.find((m) => m.materialId === part.materialId)!;
    expect(sheetsOfPart(index, part.id)).toEqual([{ materialId: part.materialId, sheets: sheets.map((s) => s.index), numbers: sheets.map((s) => boardNo(own, s)), boards: sheets.reduce((s, x) => s + x.repeat, 0) }]);
    expect(index.dto.model.issues.filter(isDecision)).toEqual([issue]);
  });
});
