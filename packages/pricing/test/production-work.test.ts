/* Productie: lucrul la o placa, in cuvinte. Proba principala: propozitiile se citesc inapoi, ca de un om, si trebuie sa dea exact
   gaurile din programul masinii: aceleasi cote, de la aceleasi muchii ca pe desen, la toate tipurile de corp, cu programe la cota
   finita si la cota de taiere, intoarse pe scurt si pe lung, in romana si in engleza. */
import { beforeAll, describe, expect, it } from 'vitest';
import { CABINET_TYPES } from '../src/index';
import { edgeWords, holeTable, mirrorPairOf, partDrawingSvg } from '../src/production/export/drawing';
import type { DrawingLocale } from '../src/production/export/drawing-texts';
import { bandShort, bandText, cutText, drillBitWords, toldNotes, workCoordinates, workNote, workNotes, workPlaces, workTitle, type WorkVoice } from '../src/production/export/work-texts';
import { programPartEdges, programsFor, type CncProgram } from '../src/production/programs';
import { resolveProductionRules, type ProductionRules, type ProductionRulesInput } from '../src/production/rules';
import type { HoleOp, ProductionPart, ProductionResult } from '../src/production/types';
import { bandWords, drillBits, GENERAL_WORK_NOTES, isGeneralNote, programWork, tableSides, workSteps, type WorkStep } from '../src/production/work';
import { corp, project, sampleOffer } from './production-fixtures';
import { productionResult } from '../src/production/model';
import fs from 'node:fs';
import path from 'node:path';
import { AZI, clona } from './harness.mjs';

const catalog = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'catalog.snapshot.json'), 'utf8'));
const LOCALES: DrawingLocale[] = ['ro', 'en'];
const RULES: [string, ProductionRulesInput][] = [
  ['implicit', {}],
  ['toate gaurile', { joinery: { dowels: 'ALL', boxJoint: 'DOWEL' }, shelves: { holes: 'ROWS' }, hinges: { screwPattern: 'P48_6' }, runners: { ball: 'BALL_45', box: 'MATRIX_BOX_S35' }, handles: { holes: 'BAR' }, rails: { holes: 'PINS32' }, legs: { holes: 'AXILO_PRESS' } }],
  ['confirmat, cu lucrul de mana', { joinery: { system: 'CONFIRMAT', boxJoint: 'CONFIRMAT', dowels: 'RAILS', confirmatEndMm: 30 }, handles: { holes: 'BAR', spacingMm: 96 }, legs: { holes: 'AXILO_PRESS', frontMm: 60, rearMm: 50, sideMm: 50 }, shelves: { rearMm: 60 }, hand: { countersinkMm: 11, backScrewStepMm: 150, worktopFromBelow: true } }],
];
const FILES: ProductionRules['files'][] = (['FINISHED', 'CUT'] as const).flatMap((programSize) => (['SHORT', 'LONG'] as const).map((flipAxis) => ({ programSize, flipAxis })));
const TYPES = Object.keys(CABINET_TYPES);

interface Case { name: string; result: ProductionResult }
let cases: Case[];
beforeAll(() => {
  const zones = corp('dor_dulap', { latime: 1800, inaltime: 2200, zones: { columns: [{ width: null, cells: [{ type: 'DOOR' }] }, { width: null, cells: [{ type: 'DRAWERS', count: 2 }, { type: 'DOOR' }] }, { width: null, cells: [{ type: 'DOOR' }] }] } });
  /* corpul ingust cu o singura usa: latura fara balamale nu are gaurile placutelor */
  const narrow = corp('buc_baza', { latime: 300, usi: 1 });
  cases = RULES.flatMap(([name, rules]) => [
    ...TYPES.map((type) => ({ name: `${name} · ${type}`, result: project([corp(type)], rules) })),
    { name: `${name} · zone si corp ingust`, result: project([zones, narrow, corp('dor_dulap', { latime: 1500, inaltime: 2300, usi: 3, polite: 4, sertare: 2, bara: true })], rules) },
    { name: `${name} · proiectul de proba`, result: productionResult(sampleOffer(), clona(catalog), { azi: AZI }, rules) },
  ]);
}, 120_000);
/* fiecare placa cu gauri, cu fiecare program al ei, in toate cele patru feluri de fisiere */
function* programs(): Generator<{ at: string; part: ProductionPart; program: CncProgram; result: ProductionResult; rules: ProductionRules; steps: WorkStep[] }> {
  for (const { name, result } of cases) for (const files of FILES) {
    const rules = { ...result.rules, files };
    for (const part of result.model.parts) if (part.ops.length) for (const program of programsFor(part, files)) {
      yield { at: `${name} · ${program.name} · ${files.programSize} ${files.flipAxis}`, part, program, result, rules, steps: programWork(part, program, result.model, rules) };
    }
  }
}

/* ------------------------------ citirea inapoi a propozitiilor ------------------------------ */
const N = { ro: '\\d+(?:,\\d+)?', en: '\\d+(?:\\.\\d+)?' };
const value = (s: string): number => Number(s.replace(',', '.'));
const numbersIn = (s: string, locale: DrawingLocale): number[] => [...s.matchAll(new RegExp(N[locale], 'g'))].map((m) => value(m[0]));
/* „din 32 în 32 mm, … de la a la b; de la c la d” / „every 32 mm, … a to b; c to d” → toate valorile, apoi cele insirate */
const RUN = {
  ro: new RegExp(`din (${N.ro}) în \\1 mm,(?: măsurând de la [^:0-9]+:)?((?: de la ${N.ro} la ${N.ro};?)+)`, 'g'), en: new RegExp(`every (${N.en}) mm,(?: measuring from [^:0-9]+:| at)((?: ${N.en} to ${N.en};?)+)`, 'g'),
};
const SPAN = { ro: new RegExp(`de la (${N.ro}) la (${N.ro})`, 'g'), en: new RegExp(`(${N.en}) to (${N.en})`, 'g') };
const REST = { ro: /, (?=la |din |măsurând )/, en: /, (?=at |every |measuring )/ };
function read(sentence: string, locale: DrawingLocale): { at: number[]; values: number[] } {
  const cut = sentence.search(REST[locale]);
  expect(cut, sentence).toBeGreaterThan(0);
  const values: number[] = [];
  const left = sentence.slice(cut + 1).replace(RUN[locale], (_, step: string, spans: string) => {
    for (const [, from, to] of spans.matchAll(SPAN[locale])) for (let x = value(from), i = 0; x <= value(to) + 0.01; i += 1, x = value(from) + i * value(step)) values.push(Math.round(x * 100) / 100);
    return '';
  });
  return { at: numbersIn(sentence.slice(0, cut), locale), values: [...values, ...numbersIn(left, locale)] };
}
/* gaurile programului pe care le descrie un rand, luate direct din program, nu din tabelul lui */
const EDGE = { STANGA: 'LEFT', DREAPTA: 'RIGHT', MUCHIE_JOS: 'BOTTOM', MUCHIE_SUS: 'TOP' } as const;
const r2 = (x: number): number => Math.round(x * 100) / 100 + 0;
function holesOf(program: CncProgram, s: WorkStep): string[] {
  const own = (h: { purpose: string; d: number; depth: number }) => h.purpose === s.purpose && h.d === s.d && h.depth === s.depth;
  if (s.face === 'SUS') return program.drills.filter((h) => own(h) && h.through === s.through).map((h) => `${r2(h.x)} ${r2(h.y)}`).sort();
  const edge = EDGE[s.face];
  return program.sideDrills.filter((h) => own(h) && h.edge === edge).map((h) => `${r2(edge === 'LEFT' || edge === 'RIGHT' ? h.y : h.x)} z${r2(h.z)}`).sort();
}
const WORDS = {
  ro: { LEFT: 'muchia din stânga desenului', BOTTOM: 'muchia de jos a desenului', edge: /muchia (?:din|de) (FAȚĂ|SPATE|SUS|JOS|STÂNGA|DREAPTA)/g },
  en: { LEFT: 'the left edge of the drawing', BOTTOM: 'the bottom edge of the drawing', edge: /the (FRONT|BACK|TOP|BOTTOM|LEFT|RIGHT) edge/g },
};

describe('fiecare numar din cuvinte e cel din program', () => {
  it('randurile, titlurile si locurile gaurilor, la toate tipurile de corp', () => {
    let seen = 0, runs = 0;
    for (const { at, part, program, steps } of programs()) {
      const rows = holeTable(program), told = steps.flatMap((s) => holesOf(program, s));
      /* aceleasi randuri si aceleasi litere ca in tabelul desenului; nicio gaura lipsa, niciuna de doua ori */
      expect(steps.map((s) => [s.program, s.side, s.mark, s.count]), at).toEqual(rows.map((r) => [program.name, program.side, r.mark, r.points.length]));
      expect(told.length, at).toBe(program.drills.length + program.sideDrills.length);
      for (const locale of LOCALES) {
        const words = edgeWords(part, program, locale);
        for (const s of steps) {
          seen += 1;
          const title = workTitle(s, locale), where = `${at} ${s.mark} ${locale}`;
          expect(numbersIn(title, locale), `${where}: ${title}`).toEqual([...(s.count === 1 ? [] : [s.count]), r2(s.d), ...(s.through ? [] : [r2(s.depth)])]);
          const places = workPlaces(s, locale), grey = workCoordinates(s, locale), points: string[] = [];
          expect(places.length, where).toBe(s.lines.length);
          places.forEach((sentence, i) => {
            const line = s.lines[i], { at: across, values } = read(sentence, locale);
            if (/în \d.* mm|every/.test(sentence)) runs += 1;
            for (const a of across) for (const v of values) points.push(line.axis === 'Z' ? `${r2(v)} z${r2(a)}` : line.axis === 'X' ? `${r2(a)} ${r2(v)}` : `${r2(v)} ${r2(a)}`);
            /* de la ce muchie se masoara: cuvantul de pe marginea desenului, X de la cea din stanga, Y de la cea de jos */
            const edge = (axis: 'X' | 'Y') => (axis === 'X' ? words.LEFT ?? WORDS[locale].LEFT : words.BOTTOM ?? WORDS[locale].BOTTOM);
            const names = [...sentence.matchAll(new RegExp(`${WORDS[locale].edge.source}|${WORDS[locale].LEFT}|${WORDS[locale].BOTTOM}`, 'g'))].map((m) => m[1] ?? m[0]);
            expect(names, `${where}: ${sentence}`).toEqual(line.axis === 'Z' ? [edge(line.along)] : [edge(line.axis), edge(line.along)]);
            /* cotele scurte, cu axele desenului: aceleasi numere */
            const short = grey[i].replace(/(\d+(?:[.,]\d+)?) … (\d+(?:[.,]\d+)?) \((?:pas|step) (\d+(?:[.,]\d+)?)\)/g, (_, a: string, b: string, step: string) => { const all: string[] = []; for (let x = value(a); x <= value(b) + 0.01; x += value(step)) all.push(String(r2(x)).replace('.', locale === 'ro' ? ',' : '.')); return all.join('; '); });
            expect(numbersIn(short, locale).sort((a, b) => a - b), `${where}: ${grey[i]}`).toEqual([...(line.axis === 'Z' ? [] : across), ...values].map(r2).sort((a, b) => a - b));
          });
          expect(points.sort(), where).toEqual(holesOf(program, s));
          expect(s.edge === null ? undefined : words[EDGE[s.face as keyof typeof EDGE]] !== undefined, where).toBe(s.edge === null ? undefined : true);
          for (const h of s.heights) expect(h.middle, where).toBe(Math.abs(h.mm - program.lz / 2) < 0.05);
        }
      }
    }
    expect(seen).toBeGreaterThan(5000);
    expect(runs).toBeGreaterThan(50);
  }, 120_000);

  it('numele muchiilor sunt cele de pe marginile desenului; taierea, cantul si cota care iese sunt ale piesei', () => {
    for (const { at, part, program, rules } of programs()) {
      const sides = tableSides(part, program), cut = program.lx === (program.rotated ? part.cutWidth : part.cutLength) && program.ly === (program.rotated ? part.cutLength : part.cutWidth);
      for (const locale of LOCALES) {
        const words = edgeWords(part, program, locale);
        expect(Object.keys(sides).sort(), at).toEqual(Object.keys(words).sort());
        const text = cutText(part, rules.files.programSize, locale), grows = part.cutLength !== part.length || part.cutWidth !== part.width;
        const head = [part.cutLength, part.cutWidth], tail = grows ? [part.length, part.width] : [], all = numbersIn(text, locale);
        expect(all.slice(0, 2), `${at}: ${text}`).toEqual(head.map(r2));
        if (grows) expect(all.slice(-2), text).toEqual(tail.map(r2));
        /* laturile cu cant de pe desen, cu numele lor, sunt exact cele din propozitie */
        const bands = programPartEdges(program, part.edges), named = [...new Set((Object.keys(bands) as (keyof typeof bands)[]).flatMap((e) => (bands[e] && words[e] ? [words[e]] : [])))];
        const around = Object.values(part.edges).every((b) => b && b === part.edges.L1);
        for (const word of named) if (!around) expect(bandText(part, locale), `${at} ${word}`).toMatch(new RegExp(`(^|[ ,])${word}([ ,]|$)`));
        expect(/de jur împrejur|all round/.test(text), at).toBe(around);
        expect(/găuriți|drill/.test(text), at).toBe(rules.files.programSize === 'CUT' && Object.values(part.edges).some(Boolean));
        if (rules.files.programSize === 'CUT') expect(cut, at).toBe(true);
      }
    }
  }, 120_000);
});

describe('sfaturile: fiecare doar unde e adevarat', () => {
  it('opritorul la cel mult 6 mm ramasi, proba pe rest la cupe, un rest dedesubt la strapunse, burghiul drept la muchie', () => {
    let stops = 0, cups = 0;
    for (const { at, program, steps } of programs()) for (const s of steps) {
      const kinds = s.notes.map((x) => x.kind), left = r2(program.lz - s.depth), inEdge = s.face !== 'SUS';
      expect(new Set(kinds).size, at).toBe(kinds.length);
      expect(kinds.includes('STOP_COLLAR'), `${at} ${s.mark}`).toBe(!inEdge && !s.through && left <= 6);
      const stop = s.notes.find((x) => x.kind === 'STOP_COLLAR');
      if (stop?.kind === 'STOP_COLLAR') { stops += 1; expect(stop.left, at).toBe(left); }
      expect(kinds.includes('TRY_ON_SCRAP'), at).toBe(s.purpose === 'HINGE_CUP' || s.d >= 26);
      if (kinds.includes('TRY_ON_SCRAP')) cups += 1;
      expect(kinds.includes('SCRAP_UNDER'), at).toBe(s.through);
      expect(kinds.includes('KEEP_SQUARE'), at).toBe(inEdge);
    }
    expect(Math.min(stops, cups)).toBeGreaterThan(100);
  }, 120_000);

  it('exact la 6 mm si sub: o zecime in plus nu mai cere opritor', () => {
    const r = project([corp('buc_baza')]), part = r.model.parts.find((p) => p.kind === 'SIDE')!;
    const at = (depth: number, over: Partial<HoleOp> = {}) => workSteps({ ...part, ops: [{ kind: 'HOLE', face: 'A', p: 100, q: 100, d: 5, depth, purpose: 'OTHER', ...over }] }, r.model, r.rules)[0].notes.filter((x) => x.kind === 'STOP_COLLAR');
    expect(part.thickness).toBe(18);
    expect(at(12)).toEqual([{ kind: 'STOP_COLLAR', left: 6 }]);
    expect(at(13.5)).toEqual([{ kind: 'STOP_COLLAR', left: 4.5 }]);
    expect(at(11.9)).toEqual([]);
    expect(at(18, { through: true })).toEqual([]);
    expect(at(30, { face: 'L1', q: 9 })).toEqual([]);
  });

  it('„doar pe piesa aceasta” apare exact cand perechea in oglinda nu are gauri cu rostul acela', () => {
    let only = 0, both = 0;
    for (const { at, part, result, steps } of programs()) {
      const pair = mirrorPairOf(result.model, part), theirs = new Set(pair?.ops.flatMap((o) => (o.kind === 'HOLE' ? [o.purpose] : [])));
      for (const s of steps) {
        const note = s.notes.find((x) => x.kind === 'ONLY_THIS_PART');
        expect(!!note, `${at} ${s.mark}`).toBe(!!pair && !theirs.has(s.purpose));
        if (note?.kind === 'ONLY_THIS_PART') { only += 1; expect(note.pair, at).toBe(pair!.id); } else if (pair) both += 1;
      }
    }
    expect(only).toBeGreaterThan(20);
    expect(both).toBeGreaterThan(1000);
    /* corpul de 300 cu o usa: doar latura cu balamale are gaurile placutelor */
    const r = project([corp('buc_baza', { latime: 300, usi: 1 })]), sides = r.model.parts.filter((p) => p.kind === 'SIDE');
    const texts = sides.map((p) => { const steps = workSteps(p, r.model, r.rules); return workNotes(toldNotes([steps], [p.id])).filter((t) => t.includes('DOAR')); });
    expect(texts.flat()).toEqual([`Găurile D se dau DOAR pe piesa aceasta: perechea în oglindă, ${sides[1].id}, nu le are.`]);
  }, 120_000);

  it('tesirea: doar cu regula firmei, doar la gaurile confirmatului, pe fata in care intra capul', () => {
    let up = 0, down = 0;
    for (const { at, part, program, rules, steps } of programs()) for (const s of steps) {
      const note = s.notes.find((x) => x.kind === 'COUNTERSINK');
      expect(!!note, at).toBe(rules.hand?.countersinkMm !== undefined && s.purpose === 'CONFIRMAT_FACE');
      if (note?.kind !== 'COUNTERSINK') continue;
      expect(note.d).toBe(11);
      const faces = new Set(part.ops.flatMap((o) => (o.kind === 'HOLE' && o.purpose === 'CONFIRMAT_FACE' ? [o.face] : [])));
      expect(note.head, at).toBe(faces.size > 1 ? 'BOTH' : faces.has(program.faceUp) ? 'UP' : 'DOWN');
      if (note.head === 'UP') up += 1; else if (note.head === 'DOWN') down += 1;
    }
    expect(down).toBeGreaterThan(20);
    /* capul e pe fata din exterior: pe laterale, desenate cu interiorul in sus, e dedesubt; pe desen cu exteriorul in sus, e deasupra */
    const r = project([corp('buc_baza')], { joinery: { system: 'CONFIRMAT' }, hand: { countersinkMm: 11 } }), side = r.model.parts.find((p) => p.kind === 'SIDE')!;
    const step = workSteps(side, r.model, r.rules).find((s) => s.purpose === 'CONFIRMAT_FACE')!, note = step.notes.find((x) => x.kind === 'COUNTERSINK')!;
    expect(workNote(step, note)).toBe(`Teșiți ${step.mark} de mână, la Ø11, pe fața cealaltă, nu pe cea din desen: acolo intră capul confirmatului.`);
    expect(workNote(step, { kind: 'COUNTERSINK', d: 11, head: 'UP' }, 'ro', 'INFORMAL')).toBe(`Teșește ${step.mark} de mână, la Ø11, pe fața de sus: acolo intră capul confirmatului.`);
    expect(up + down).toBeGreaterThan(20);
  }, 120_000);

  it('nicio propozitie goala, repetata sau rupta; doar semnele fontului; hartia vorbeste politicos, ecranul nu', () => {
    const inFont = (c: number) => c <= 0xff || (c >= 0x100 && c <= 0x2ff) || (c >= 0x1e00 && c <= 0x1eff) || (c >= 0x2000 && c <= 0x206f) || [0x20ac, 0x2122, 0x2191, 0x2193, 0x2212, 0x2215].includes(c);
    const all = new Set<string>(), formal = new Set<string>(), informal = new Set<string>();
    for (const { at, part, rules, steps } of programs()) for (const locale of LOCALES) for (const voice of ['FORMAL', 'INFORMAL'] as WorkVoice[]) {
      const notes = workNotes(toldNotes([steps], [part.id]), locale, voice);
      expect(new Set(notes).size, at).toBe(notes.length);
      expect(notes.length, at).toBeGreaterThanOrEqual(new Set(steps.flatMap((s) => s.notes.map((x) => x.kind))).size);
      const rows = steps.map((s) => [workTitle(s, locale), ...workPlaces(s, locale)]);
      for (const row of rows) expect(new Set(row).size, `${at}: ${row.join(' | ')}`).toBe(row.length);
      for (const text of [...notes, cutText(part, rules.files.programSize, locale, voice)]) { expect(text, at).toMatch(/^[A-ZȘȚĂÎÂ].*[^.]\.$/); if (locale === 'ro') (voice === 'FORMAL' ? formal : informal).add(text); all.add(text); }
      for (const text of [...rows.flat(), ...bandShort(part, locale), ...workCoordinates(steps[0], locale)]) all.add(text);
    }
    expect(all.size).toBeGreaterThan(500);
    for (const text of all) {
      expect(text.trim(), text).toBe(text);
      expect(text, text).not.toMatch(/^$|undefined|null|NaN|Infinity|\[object| {2}|[ ,;:][,;:.]|[,;:]$|\(\)|—|!|atelier|workshop/i);
      expect([...text].every((c) => inFont(c.codePointAt(0) as number)), text).toBe(true);
    }
    for (const text of formal) expect(text).not.toMatch(/\b(Pune|Încearcă|Teșește|Taie|găurește|ține|pune) /);
    for (const text of informal) expect(text).not.toMatch(/(Puneți|Încercați|Teșiți|Tăiați|găuriți|țineți|puneți)/);
  }, 120_000);
});

describe('tonul de pe fise', () => {
  const r = () => project([corp('buc_baza', { latime: 300, usi: 1, inaltime: 742 })]);
  it('laterala: cate gauri, cat de adanc, pentru ce si de la ce muchie', () => {
    const { model, rules } = r(), side = model.parts.find((p) => p.kind === 'SIDE')!, steps = workSteps(side, model, rules), plates = steps.find((s) => s.purpose === 'HINGE_PLATE')!, pins = steps.find((s) => s.purpose === 'SHELF_PIN')!;
    expect([workTitle(plates), ...workPlaces(plates), ...workCoordinates(plates)]).toEqual(['4 găuri Ø5, adânci de 13 mm, pentru plăcuțele balamalelor', 'la 37 mm de muchia din FAȚĂ, la 86, 118, 624 și 656 mm de muchia de SUS', 'Y 37: X 86, 118, 624, 656']);
    expect([workTitle(plates, 'en'), ...workPlaces(plates, 'en')]).toEqual(['4 holes Ø5, 13 mm deep, for the hinge plates', '37 mm from the FRONT edge, at 86, 118, 624 and 656 mm from the TOP edge']);
    /* cinci cote la acelasi pas se strang */
    expect([workTitle(pins), ...workPlaces(pins)]).toEqual(['10 găuri Ø5, adânci de 12 mm, pentru suporții polițelor', 'pe liniile de la 69 și 517 mm de muchia din FAȚĂ, din 32 în 32 mm, de la 318,5 la 446,5 mm de muchia de SUS']);
    expect(workPlaces(pins, 'en')).toEqual(['on the lines 69 and 517 mm from the FRONT edge, every 32 mm, at 318.5 to 446.5 mm from the TOP edge']);
    expect(workNotes(toldNotes([steps], [side.id])).filter((t) => t.startsWith('Puneți'))).toEqual(['Puneți opritor de adâncime: sub A și D rămân doar 5 mm de placă, sub B și C 6 mm.']);
    expect(workNotes(toldNotes([steps], [side.id]), 'en').filter((t) => t.startsWith('Use'))).toEqual(['Use a depth stop: only 5 mm of panel stays under A and D, 6 mm under B and C.']);
  });
  it('usa si fundul: cantul, cota care iese, mijlocul grosimii', () => {
    const { model, rules } = r(), door = model.parts.find((p) => p.kind === 'DOOR')!, bottom = model.parts.find((p) => p.kind === 'BOTTOM')!;
    expect(cutText(door, 'FINISHED')).toBe('Tăiați la 734 × 292 mm; cant de 2 mm de jur împrejur; iese 738 × 296.');
    expect(cutText(door, 'CUT')).toBe('Tăiați la 734 × 292 mm; găuriți; cant de 2 mm de jur împrejur; iese 738 × 296.');
    expect(cutText(door, 'FINISHED', 'en')).toBe('Cut to 734 × 292 mm; 2 mm edge band all round; it comes out at 738 × 296.');
    expect(cutText(bottom, 'FINISHED')).toBe('Tăiați la 264 × 560 mm; cant de 0,4 mm la muchia din FAȚĂ.');
    expect([bandShort(door), bandShort(bottom)]).toEqual([['2: de jur împrejur'], ['0,4: FAȚĂ']]);
    const edge = workSteps(bottom, model, rules).find((s) => s.face !== 'SUS')!;
    expect(workTitle(edge)).toMatch(/^2 găuri Ø8, adânci de 34 mm, în muchia din (STÂNGA|DREAPTA), pentru bolțurile excentricelor$/);
    expect(workPlaces(edge)).toEqual([expect.stringMatching(/^la mijlocul grosimii \(9 mm\), la .+ mm de muchia din (FAȚĂ|SPATE)$/)]);
    /* spatele nu are cant: se spune */
    expect(cutText(model.parts.find((p) => p.kind === 'BACK_PANEL')!, 'FINISHED')).toMatch(/; fără cant\.$/);
    expect(cutText(model.parts.find((p) => p.kind === 'BACK_PANEL')!, 'CUT')).not.toContain('găuriți');
  });
  it('cantul: laturile numite in ordinea lor, cel gros intai; piesa asezata in mai multe feluri isi spune laturile dupa lungime', () => {
    const base = { length: 720, width: 320 }, side = r().model.parts.find((p) => p.kind === 'SIDE')!;
    const part = (edges: ProductionPart['edges'], frames = side.frames) => ({ ...base, edges, frames });
    expect(bandText(part({ L1: '2', L2: '', W1: '0.4', W2: '0.4' }))).toBe('cant de 2 mm la muchia din FAȚĂ, cant de 0,4 mm la muchiile de SUS și de JOS');
    expect(bandText(part({ L1: '2', L2: '', W1: '0.4', W2: '0.4' }), 'en')).toBe('2 mm edge band on the FRONT edge, 0.4 mm edge band on the TOP and BOTTOM edges');
    expect(bandText(part({ L1: '', L2: '', W1: '', W2: '' }))).toBe('fără cant');
    const turned = side.frames.concat(side.frames.map((f) => ({ ...f, u: '+Y' as const, v: '+Z' as const })));
    expect(bandWords(part({ L1: '0.4', L2: '', W1: '0.4', W2: '0.4' }, turned))[0].edges.map((e) => [e.side, e.mm])).toEqual([[null, 720], [null, 320], [null, 320]]);
    expect(bandText(part({ L1: '0.4', L2: '', W1: '0.4', W2: '0.4' }, turned))).toBe('cant de 0,4 mm la o latură de 720 mm și două laturi de 320 mm');
    expect(bandShort(part({ L1: '0.4', L2: '', W1: '0.4', W2: '0.4' }, turned))).toEqual(['0,4: 1 × latura de 720, 2 × latura de 320']);
  });
  it('un desen al mai multor piese: sfatul valabil doar la unele le poarta codurile, iar perechile multe nu se insira', () => {
    const { model, rules } = r(), side = model.parts.find((p) => p.kind === 'SIDE')!, steps = workSteps(side, model, rules);
    const without = steps.map((s) => ({ ...s, notes: s.notes.filter((x) => x.kind !== 'ONLY_THIS_PART') })), only = (list: WorkStep[][], ids: string[]) => workNotes(toldNotes(list, ids)).filter((t) => t.includes('DOAR'));
    const pair = (id: string) => steps.map((s) => ({ ...s, notes: s.notes.map((x) => (x.kind === 'ONLY_THIS_PART' ? { ...x, pair: id } : x)) }));
    expect(only([steps, without], ['C1-01', 'C2-01'])).toEqual(['Găurile D se dau DOAR pe C1-01: perechea în oglindă, C1-02, nu le are.']);
    expect(only([steps, pair('C2-02')], ['C1-01', 'C2-01'])).toEqual(['Găurile D se dau DOAR pe piesele acestea: perechile în oglindă, C1-02, C2-02, nu le au.']);
    expect(only(['a', 'b', 'c', 'd', 'e'].map(pair), ['1', '2', '3', '4', '5'])).toEqual(['Găurile D se dau DOAR pe piesele acestea: perechile lor în oglindă nu le au.']);
    /* restul sfaturilor sunt aceleasi la amandoua, deci se spun o data, fara coduri */
    expect(workNotes(toldNotes([steps, without], ['C1-01', 'C2-01'])).filter((t) => t.includes('opritor'))).toEqual(['Puneți opritor de adâncime: sub A și D rămân doar 5 mm de placă, sub B și C 6 mm.']);
  });
});

describe('burghiele', () => {
  it('fiecare gaura a proiectului e la un burghiu; adancimea e cea mai mare din programe', () => {
    for (const { name, result } of cases) for (const files of FILES) {
      const bits = drillBits(result.model, files), holes = result.model.parts.reduce((s, p) => s + p.quantity * p.ops.filter((o) => o.kind === 'HOLE').length, 0);
      expect(bits.reduce((s, b) => s + b.holes, 0), name).toBe(holes);
      expect(new Set(bits.map((b) => `${b.where} ${b.d} ${b.through}`)).size, name).toBe(bits.length);
      const order = bits.map((b) => (b.where === 'EDGE' ? 1e6 : 0) + b.d * 10 + Number(b.through));
      expect(order, name).toEqual([...order].sort((a, b) => a - b));
      const depth = new Map<string, number>();
      for (const p of result.model.parts) for (const program of programsFor(p, files)) for (const h of [...program.drills, ...program.sideDrills.map((x) => ({ ...x, through: false, side: true }))]) { const key = `${'side' in h ? 'EDGE' : 'FACE'} ${h.d} ${h.through}`; depth.set(key, Math.max(depth.get(key) ?? 0, h.depth)); }
      for (const b of bits) expect(b.depth, name).toBe(depth.get(`${b.where} ${b.d} ${b.through}`));
    }
  }, 120_000);
  it('in cuvinte, in ordinea in care se pregatesc', () => {
    const { model, rules } = project([corp('buc_baza', { latime: 300, usi: 1 })]);
    expect(drillBits(model, rules.files).map((b) => Object.values(drillBitWords(b)).join(' | '))).toEqual([
      'Ø5 | în placă | până la 13 mm | 32 | bolțuri de excentric, suporți de poliță, plăcuțe de balama', 'Ø8 | în placă | până la 12 mm | 4 | dibluri', 'Ø15 | în placă | până la 13,5 mm | 8 | excentrice',
      'Ø35 | în placă | până la 13 mm | 2 | cupele balamalelor', 'Ø8 | în muchie | până la 34 mm | 12 | bolțuri de excentric, dibluri',
    ]);
    expect(Object.values(drillBitWords({ d: 7, where: 'FACE', through: true, depth: 18, holes: 8, purposes: ['CONFIRMAT_FACE'] }, 'en'))).toEqual(['Ø7', 'in the face', 'through the panel', 8, 'confirmat screws']);
    /* o piesa cu cote gresite nu opreste lista */
    const bad = { parts: model.parts.map((p, i) => (i ? p : ({ ...p, frames: null, ops: null } as unknown as ProductionPart))) };
    expect(drillBits(bad, rules.files).length).toBeGreaterThan(0);
  });
});

describe('regulile lipsa nu lasa urme', () => {
  it('fara regula tesirii nu apare niciun sfat de tesire, iar sfaturile generale sunt cele spuse o data', () => {
    const rules = resolveProductionRules({}), r = project([corp('buc_baza')], { joinery: { system: 'CONFIRMAT' } });
    expect(rules.hand).toBeUndefined();
    expect(r.model.parts.flatMap((p) => workSteps(p, r.model, r.rules)).flatMap((s) => s.notes.map((x) => x.kind))).not.toContain('COUNTERSINK');
    expect(GENERAL_WORK_NOTES.every(isGeneralNote)).toBe(true);
    expect((['STOP_COLLAR', 'TRY_ON_SCRAP', 'ONLY_THIS_PART', 'COUNTERSINK'] as const).some(isGeneralNote)).toBe(false);
  });
  /* placa si literele de pe un desen, px */
  const read = (svg: string) => {
    const [x, y, w, h] = /data-board="1" x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"/.exec(svg)!.slice(1).map(Number);
    return { x, y, w, h, tags: [...svg.matchAll(/data-tag="([A-Z]{1,2})"[^>]*><text x="([\d.]+)" y="([\d.]+)" font-size="9"/g)].map((m) => ({ mark: m[1], x: Number(m[2]), y: Number(m[3]) - 9 * 0.35 })) };
  };
  it('pe hartie fiecare rand isi are litera pe desen: la gaurile din muchie afara, in dreptul lor; desenul obisnuit nu scrie afara', () => {
    let beside = 0;
    for (const { name, result } of cases.filter((c) => /buc_baza|dor_dulap$|corp ingust/.test(c.name))) for (const part of result.model.parts) for (const program of part.ops.length ? programsFor(part, result.rules.files) : []) {
      const o = { theme: 'print', widthPx: 360, maxBoardPx: 300, showHoleTable: false } as const, at = `${name} ${program.name}`;
      const paper = read(partDrawingSvg(part, program, { ...o, everyMark: true })), plain = read(partDrawingSvg(part, program, o)), k = paper.w / program.lx;
      const inside = (b: typeof paper, t: (typeof paper)['tags'][number]) => t.x > b.x && t.x < b.x + b.w && t.y > b.y && t.y < b.y + b.h;
      expect(plain.tags.every((t) => inside(plain, t)), at).toBe(true);
      for (const row of holeTable(program)) {
        const own = paper.tags.filter((t) => t.mark === row.mark);
        expect(own.length, `${at} ${row.mark}`).toBeGreaterThan(0);
        if (row.face === 'SUS') { expect(own.every((t) => inside(paper, t)), `${at} ${row.mark}`).toBe(true); continue; }
        /* litera de afara e pe linia gaurii ei, la muchia in care intra burghiul; niciodata pe linia altui rand */
        for (const t of own.filter((x) => !inside(paper, x))) {
          const side = t.x < paper.x ? 'STANGA' : t.x > paper.x + paper.w ? 'DREAPTA' : t.y < paper.y ? 'MUCHIE_SUS' : 'MUCHIE_JOS', flat = side === 'STANGA' || side === 'DREAPTA';
          expect(row.face, `${at} ${row.mark}`).toBe(side);
          expect(Math.min(...row.points.map((p) => Math.abs(flat ? paper.y + paper.h - p.y * k - t.y : paper.x + p.x * k - t.x))), `${at} ${row.mark}`).toBeLessThan(3);
          beside += 1;
        }
      }
    }
    expect(beside).toBeGreaterThan(100);
    /* traversa din spate, ingusta si cu doua gauri in fiecare capat: patru litere, toate afara */
    const r = project([corp('buc_baza', { latime: 800, usi: 2 })]), rail = r.model.parts.find((p) => p.name === 'Traversă sus spate')!, [program] = programsFor(rail, r.rules.files);
    const svg = read(partDrawingSvg(rail, program, { theme: 'print', widthPx: 360, maxBoardPx: 300, showHoleTable: false, everyMark: true })), edge = holeTable(program).filter((x) => x.face !== 'SUS').map((x) => x.mark);
    expect(edge.length).toBe(4);
    expect(svg.tags.filter((t) => t.x < svg.x || t.x > svg.x + svg.w).map((t) => t.mark).sort()).toEqual(edge);
  });
});
