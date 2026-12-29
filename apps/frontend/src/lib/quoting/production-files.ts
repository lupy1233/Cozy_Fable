import { production } from '@marketplace/pricing';
import { holeCounts, nameTellsPlace, pieceCount, shownName, type Cabinet, type Issue, type Part, type Program, type ProductionIndex } from './production-model';

// docs/23 — fisierele pentru masini, facute in browser din raspunsul de productie. Generatoarele sunt in
// @marketplace/pricing (production/export); aici se aleg piesele care au voie, se aduna in arhiva si se lucreaza pe
// bucati, ca pagina sa nu inghete.
// Regula fara exceptie: o piesa cu o eroare, sau un program care nu trece ultima verificare, NU primeste fisier; ramane in
// lista, cu motivul (fisierul CITESTE.txt si lista-programe.csv).

/* ------------------------------ lucrul pe bucati ------------------------------ */
export interface FileRun {
  onProgress?: (done: number, total: number) => void;
  signal?: AbortSignal;
}
// cat lucreaza fara sa lase pagina sa raspunda
const SLICE_MS = 14;
const pause = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
export const isStopped = (e: unknown): boolean => e instanceof DOMException && e.name === 'AbortError';
// refuzurile generatoarelor pentru o cota pe care formatul nu o poate scrie; orice alta eroare e a aplicatiei si se raporteaza
const SIZE_ERROR = /^(cut-files: numar nevalid|cota invalida in programul de masina|desen: coordonata nevalida|STEP: dimensiuni gresite|ptx: (piesa \d+ iese|o piesa iese|taieturile dau))/;
export const isSizeError = (e: unknown): boolean => e instanceof Error && SIZE_ERROR.test(e.message);

async function inSlices<T>(items: readonly T[], run: FileRun, work: (item: T) => void): Promise<void> {
  let started = performance.now();
  run.onProgress?.(0, items.length);
  await pause();
  for (let i = 0; i < items.length; i++) {
    if (run.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    work(items[i]);
    if (performance.now() - started < SLICE_MS) continue;
    run.onProgress?.(i + 1, items.length);
    await pause();
    started = performance.now();
  }
  if (run.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
  run.onProgress?.(items.length, items.length);
}

/* ------------------------------ ce primeste program si ce nu ------------------------------ */
export interface LeftOut {
  part: Part;
  issues: Issue[];
  /** motivele ultimei verificari a programului (texte din motor) */
  problems: string[];
}
export interface ProgramPlan {
  ready: { part: Part; programs: Program[] }[];
  left: LeftOut[];
  programs: number;
  pieces: number;
}

/** piesele cu gauri: cele care pot primi fisier si cele oprite de o eroare */
export function programPlan(index: ProductionIndex): ProgramPlan {
  const plan: ProgramPlan = { ready: [], left: [], programs: 0, pieces: 0 };
  for (const part of index.dto.model.parts) {
    const issues = index.blockers(part.id);
    const programs = index.programsOf(part.id);
    if (!programs.length && !(issues.length && part.ops.length)) continue;
    const problems = issues.length ? [] : programs.flatMap((p) => production.programProblems(p));
    if (issues.length || problems.length) {
      plan.left.push({ part, issues, problems });
      continue;
    }
    plan.ready.push({ part, programs });
    plan.programs += programs.length;
    plan.pieces += part.quantity;
  }
  return plan;
}

/* ------------------------------ textele fisierelor ------------------------------ */
const EOL = '\r\n';
const BOM = '\ufeff';
const comma = (n: number): string => String(Math.round(n * 100) / 100).replace('.', ',');
const decimals = (s: string): string => s.replace(/(\d)\.(\d)/g, '$1,$2');
// celula citita ca formula primeste un apostrof (numele vin de la oameni)
const cell = (v: string | number): string => {
  const s = typeof v === 'number' ? comma(v) : /^[=+\-@\t\r\n]/.test(v) ? `'${v}` : v;
  return /[";\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

const reasonsOf = (l: LeftOut): string[] => [...new Set([...l.issues.map((i) => i.message), ...l.problems])].map(decimals);
const POSITIONS: Partial<Record<production.BoardPosition, string>> = { LEFT: 'stânga', RIGHT: 'dreapta', FRONT: 'față', BACK: 'spate', ARM_1: 'brațul 1', ARM_2: 'brațul 2' };
const partTitle = (p: Part): string => {
  const position = p.position ? POSITIONS[p.position] : undefined;
  const name = shownName(p.name);
  return position && !nameTellsPlace(name, position) ? `${name}, ${position}` : name;
};

interface ProgramRow { part: Part; program: Program; file: string; warnings: string[] }

// codul din fisier si cuvantul de pe desen: „L2 (dreapta)”, „B (fața exterioară)”
const edgeCell = (part: Part, g: Program, edge: 'LEFT' | 'BOTTOM' | 'TOP'): string => {
  const word = production.edgeWords(part, g)[edge];
  return word ? `${g.edges[edge]} (${word.toLocaleLowerCase('ro')})` : g.edges[edge];
};
const faceCell = (part: Part, g: Program): string => `${g.faceUp} (${production.faceUpLabel(part, g.faceUp)})`;

function programsCsv(index: ProductionIndex, rows: ProgramRow[], left: LeftOut[]): string {
  const header = [
    'Program', 'Piesă', 'Denumire', 'Corp', 'Bucăți', 'Partea', 'Fața de sus', 'X pe masă (mm)', 'Y pe masă (mm)', 'Grosime (mm)', 'Material',
    'Găuri de sus', 'Găuri din muchii', 'Canale', 'Muchia din stânga', 'Muchia de jos', 'Muchia de sus', 'Observații',
  ];
  const done = rows.map(({ part, program: g, file, warnings }) => [
    file, part.id, partTitle(part), part.cabinetNo, part.quantity, `${g.side} din ${g.sides}`, faceCell(part, g), g.lx, g.ly, g.lz, part.materialName,
    g.drills.length, g.sideDrills.length, g.grooves.length, edgeCell(part, g, 'LEFT'), edgeCell(part, g, 'BOTTOM'), edgeCell(part, g, 'TOP'), [...warnings.map(decimals), ...(index.otherSizes.get(part.id) ?? [])].join(' '),
  ]);
  const skipped = left.map((l) => {
    const n = holeCounts(l.part);
    return ['FĂRĂ PROGRAM', l.part.id, partTitle(l.part), l.part.cabinetNo, l.part.quantity, '', '', l.part.length, l.part.width, l.part.thickness, l.part.materialName, n.face, n.edge, n.grooves, '', '', '', reasonsOf(l).join(' ')];
  });
  return BOM + [header, ...done, ...skipped].map((r) => r.map(cell).join(';')).join(EOL) + EOL;
}

// pe foile tiparite codul se numeste „amprenta calculului”
const markLines = (index: ProductionIndex): string[] => [
  `Codul calculului (amprenta): ${index.dto.fingerprint}`,
  'Desenele, etichetele și fișierele din același calcul au același cod. Dacă diferă, sunt din calcule diferite: nu le amestecați.',
];
const calculatedFrom = (index: ProductionIndex): string => `Calculat din: ${index.dto.versionNo === null ? 'ciorna proiectului (se poate schimba)' : `versiunea ${index.dto.versionNo}`}`;
// titlurile listelor numara randurile (coduri); bucatile fiecaruia sunt pe randul lui. „1 cod”, „2 coduri”, „20 de coduri”
const counted = (n: number, one: string, many: string): string => (n === 1 ? `1 ${one}` : `${n} ${n % 100 === 0 || n % 100 >= 20 ? 'de ' : ''}${many}`);
const codes = (list: readonly unknown[]): string => counted(list.length, 'cod', 'coduri');
const leftLines = (left: LeftOut[]): string[] => left.map((l) => `- ${l.part.id} ${partTitle(l.part)} (${l.part.quantity} buc.): ${reasonsOf(l).join(' ')}`);

const diameters = (holes: { d: number }[]): string => [...new Set(holes.map((h) => h.d))].sort((a, b) => a - b).map((d) => `Ø${comma(d)}`).join(', ') || 'niciunul';
// dosarul poarta proiectul si amprenta: codurile pieselor (si codurile de bare) incep de la C1-01 in fiecare proiect
const programsFolder = (index: ProductionIndex, format: CncFormat): string => `${format.id}_${baseName(index)}`;
const routerFolder = (index: ProductionIndex): string => `ROUTER-DXF_${baseName(index)}`;

// ce spune motorul despre gaurile pe care nu le pune in program: sabloanele si cele facute la montaj
const BY_HAND = new Set(['HINGE_GLASS', 'HANDLE_BOX_FRONT', 'DRAWER_BOX_JOINT']);
const isByHand = (i: Issue): boolean => i.severity === 'INFO' && (i.code.endsWith('_TEMPLATE') || BY_HAND.has(i.code));
/** acelasi text o singura data, cu locurile lui (piesa sau corpul) */
function groupedLines(title: string, issues: readonly Issue[], placeOf: (i: Issue) => string | undefined): string[] {
  if (!issues.length) return [];
  const texts = new Map<string, Set<string>>();
  for (const i of issues) texts.set(i.message, (texts.get(i.message) ?? new Set()).add(placeOf(i) ?? ''));
  return ['', title, ...[...texts].map(([text, places]) => { const at = [...places].filter(Boolean).join(', '); return `- ${at ? `${at}: ` : ''}${decimals(text)}`; })];
}
const byHandLines = (index: ProductionIndex): string[] => groupedLines('GĂURI CARE NU SUNT ÎN PROGRAM', index.dto.model.issues.filter(isByHand), (i) => i.cabinetNo);
const projectWarnings = (index: ProductionIndex): string[] => groupedLines('AVERTIZĂRILE PROIECTULUI', index.dto.model.issues.filter((i) => i.severity === 'WARN'), (i) => i.partId ?? i.cabinetNo);

function readMe(index: ProductionIndex, format: CncFormat, rows: ProgramRow[], left: LeftOut[], pieces: number, machine: MachineChoices): string {
  const { dto } = index;
  const files = dto.rules.files;
  const two = rows.some((r) => r.program.sides === 2);
  // Biesse si masinile SCM cu originea in spate masoara Y de la muchia dinspre spatele mesei
  const fromRear = format.id === 'CIX' || (format.id === 'XXL' && machine.xxlOrigin === 'REAR');
  const plain = dto.model.parts.filter((p) => !p.ops.length);
  const lines = [
    `PROGRAME DE GĂURIRE — ${dto.projectNumber}`,
    '',
    ...markLines(index),
    calculatedFrom(index),
    `Format: ${format.label}`,
    ...machineLines(format.id, machine),
    '',
    'ÎNAINTE DE PRIMA PLACĂ',
    '1. Faceți întâi o probă pe un panou de test și comparați-o cu fișa piesei.',
    `2. ${decimals(format.notes)}`,
    '3. Fișierele sunt scrise după documentația formatului; nu au fost încercate pe utilajul dumneavoastră.',
    '',
    'CE ESTE ÎN ARHIVĂ',
    `- dosarul „${programsFolder(index, format)}”: ${rows.length} programe pentru ${pieces} bucăți, câte un fișier pentru fiecare așezare a plăcii pe masă;`,
    '- lista-programe.csv: ce piesă, câte bucăți și cum se așază placa (se deschide în Excel);',
    '- acest fișier.',
    'Țineți programele fiecărui proiect în dosarul lui: codurile încep de la C1-01 în fiecare proiect, iar codul de bare de pe etichetă are doar codul piesei.',
    `Burghie necesare: de sus ${diameters(rows.flatMap((r) => r.program.drills))}; din muchie ${diameters(rows.flatMap((r) => r.program.sideDrills))}. Dacă mașina nu are unul dintre ele, nu porniți programele care îl folosesc.`,
    '',
    'CUM STĂ PLACA',
    'Numele fișierului este codul piesei de pe etichetă și de pe fișă (C1-05 = corpul 1, piesa 5).',
    'Puneți placa cu fața din coloana „Fața de sus” în sus și priviți-o de sus: „Muchia din stânga” este în stânga, „Muchia de jos” este spre operator, „Muchia de sus” este spre spatele mesei.',
    'La opritoare stă muchia dinspre ele. Dacă opritoarele sunt în spatele mesei, aceea este „Muchia de sus”.',
    fromRear
      ? 'În fișier, originea este în colțul din stânga sus al plăcii (spre spatele mesei), X spre dreapta, Y spre operator.'
      : 'În fișier, originea este în colțul din stânga jos al plăcii (spre operator), X spre dreapta, Y spre spatele mesei.',
    ...(format.id === 'KDT' ? ['Muchia de aliniere scrisă în fișier (AlignmentFace) este cea de sus.'] : []),
    'Fața A este cea dinspre interiorul corpului (la fronturi, spatele; la polițe, fața de dedesubt). Fața B este cea opusă ei.',
    'L1 este muchia din față (la uși, cea cu balamale), L2 este cea opusă ei, iar W1 și W2 sunt capetele. La piesele mai late decât lungi, L1 și L2 sunt muchiile scurte.',
    files.programSize === 'CUT'
      ? 'Găurirea se face ÎNAINTE de cant: dimensiunile din programe sunt cele de tăiere.'
      : 'Găurirea se face DUPĂ cant: dimensiunile din programe sunt cele finite.',
    ...(two
      ? [`Piesele cu „_2” în nume se găuresc pe ambele fețe: după partea 1 placa se întoarce peste latura ${files.flipAxis === 'LONG' ? 'lungă' : 'scurtă (stânga ajunge în dreapta)'}.`]
      : []),
    'Nu folosiți oglindirea din programul mașinii: stânga și dreapta au fișiere diferite.',
    '',
  ];
  lines.push(left.length ? `PIESE CU GĂURI, FĂRĂ PROGRAM (${codes(left)})` : 'PIESE CU GĂURI, FĂRĂ PROGRAM: niciuna');
  lines.push(...leftLines(left));
  if (plain.length) lines.push(`Fără nicio gaură în calcul, deci fără program (${codes(plain)}): ${plain.map((p) => p.id).join(', ')}. Dacă au nevoie de găuri, se fac pe loc.`);
  lines.push(...byHandLines(index));
  /* aceeasi observatie la mai multe programe se scrie o singura data */
  const notes = new Map<string, string[]>();
  for (const r of rows) for (const w of r.warnings) notes.set(w, [...(notes.get(w) ?? []), r.program.name]);
  if (notes.size) {
    lines.push('', 'DE VERIFICAT');
    for (const [text, names] of notes) lines.push(`- ${decimals(text)} (${names.length > 12 ? `${names.slice(0, 12).join(', ')} și încă ${names.length - 12}` : names.join(', ')})`);
  }
  lines.push(...projectWarnings(index));
  return BOM + lines.join(EOL) + EOL;
}

/* ------------------------------ fisierele ------------------------------ */
export interface MadeFile { name: string; blob: Blob }
export type CncFormat = (typeof production.CNC_FORMATS)[number];
export type CncFormatId = production.CncFormatId;
export type CutFormat = production.CutFormat;
export type CutFormatId = production.CutFormatId;
export type SizeBasis = production.SizeBasis;
export const CNC_FORMATS: readonly CncFormat[] = production.CNC_FORMATS;
export const CUT_FORMATS: readonly CutFormat[] = production.CUT_FORMATS;

// numarul proiectului si amprenta; niciodata titlul (poate avea numele clientului, D-OR-37)
const baseName = (index: ProductionIndex): string => `${production.safeFileName(index.dto.projectNumber, 'proiect')}_${index.dto.fingerprint}`;
// ora din arhiva e cea a locului, iar generatorul scrie campurile UTC: altfel fisierele par facute cu doua ore mai devreme
const zipBlob = (files: production.ZipFile[], date: Date): Blob => new Blob([production.zipFiles(files, { date: new Date(date.getTime() - date.getTimezoneOffset() * 60_000) }) as BlobPart], { type: 'application/zip' });

/* ------------------------------ ce se alege dupa masina ------------------------------ */
export interface MachineChoices {
  xxlOrigin?: 'FRONT' | 'REAR';
  xxlDepth?: 'POSITIVE' | 'NEGATIVE';
  /** cat trece burghiul sub placa, la gaurile de trecere (mm) */
  throughExtra?: number;
}
export const THROUGH_LIMITS = { min: 0, max: 5 } as const;
/** la MPR si DXF adancimea gaurilor de trecere o pune programul masinii */
export const takesThroughExtra = (id: CncFormatId): boolean => id === 'CIX' || id === 'XXL' || id === 'TCN' || id === 'KDT';
/** alegerile din stocare, curatate: o valoare necunoscuta e ca si lipsa */
export const machineChoices = (c: FileChoices): MachineChoices => ({
  ...(c.xxlOrigin === 'FRONT' || c.xxlOrigin === 'REAR' ? { xxlOrigin: c.xxlOrigin } : {}),
  ...(c.xxlDepth === 'POSITIVE' || c.xxlDepth === 'NEGATIVE' ? { xxlDepth: c.xxlDepth } : {}),
  ...(typeof c.throughExtra === 'number' && c.throughExtra > THROUGH_LIMITS.min && c.throughExtra <= THROUGH_LIMITS.max ? { throughExtra: c.throughExtra } : {}),
});
/** SCM: originea si semnul adancimii nu se presupun niciodata; cu originea gresita, placa iese oglindita */
export const machineMissing = (id: CncFormatId, m: MachineChoices): boolean => id === 'XXL' && (!m.xxlOrigin || !m.xxlDepth);

function cncOptions(id: CncFormatId, m: MachineChoices): production.CncOptions {
  if (machineMissing(id, m)) throw new Error('xxl: originea si semnul adancimii nu sunt alese');
  const extra = { throughExtraMm: m.throughExtra ?? 0 };
  switch (id) {
    case 'CIX': return { cix: extra };
    case 'XXL': return { xxl: { ...extra, origin: m.xxlOrigin, zSign: m.xxlDepth === 'NEGATIVE' ? -1 : 1 } };
    case 'TCN': return { tcn: extra };
    case 'KDT': return { kdt: extra };
    default: return {};
  }
}
const machineLines = (id: CncFormatId, m: MachineChoices): string[] => [
  ...(id === 'XXL' ? [`Mașina aleasă: originea în ${m.xxlOrigin === 'REAR' ? 'spate' : 'față'}, adâncimea ${m.xxlDepth === 'NEGATIVE' ? 'negativă' : 'pozitivă'}. Pe o mașină cu altă origine, placa iese oglindită.`] : []),
  ...(takesThroughExtra(id) && m.throughExtra ? [`Găurile de trecere coboară ${comma(m.throughExtra)} mm sub placă.`] : []),
];

export interface ProgramBundle extends MadeFile {
  programs: number;
  left: LeftOut[];
  warnings: number;
}

interface ProgramEntries { files: production.ZipFile[]; programs: number; left: LeftOut[]; warnings: number }

/** <FORMAT>_<proiect>_<amprenta>/<piesa>.<ext>, lista-programe.csv, CITESTE.txt: aceleasi in arhiva lor si in pachet */
async function programEntries(index: ProductionIndex, formatId: CncFormatId, run: FileRun & { machine?: MachineChoices }): Promise<ProgramEntries> {
  const format = CNC_FORMATS.find((f) => f.id === formatId);
  if (!format) throw new Error(`format: ${formatId}`);
  const machine = run.machine ?? {};
  const options = cncOptions(formatId, machine);
  const plan = programPlan(index);
  const left = [...plan.left];
  const files: production.ZipFile[] = [];
  const rows: ProgramRow[] = [];
  let pieces = 0;
  await inSlices(plan.ready, run, ({ part, programs }) => {
    /* toate fetele piesei sau niciuna: o singura fata gaurita e tot o placa stricata */
    const made: ProgramRow[] = [];
    try {
      for (const program of programs) {
        const f = production.cncFile(formatId, program, { partName: partTitle(part), material: part.materialName, quantity: part.quantity, project: `${index.dto.projectNumber} ${index.dto.fingerprint}` }, options);
        made.push({ part, program, file: f.name, warnings: f.warnings });
        files.push({ path: `${programsFolder(index, format)}/${f.name}`, content: f.content });
      }
    } catch (e) {
      files.splice(files.length - made.length, made.length);
      left.push({ part, issues: [], problems: [e instanceof Error ? e.message : String(e)] });
      return;
    }
    rows.push(...made);
    pieces += part.quantity;
  });
  files.unshift(
    { path: 'CITESTE.txt', content: readMe(index, format, rows, left, pieces, machine) },
    { path: 'lista-programe.csv', content: programsCsv(index, rows, left) },
  );
  return { files, programs: rows.length, left, warnings: new Set(rows.flatMap((r) => r.warnings)).size };
}

/** arhiva programelor de gaurire */
export async function programBundle(index: ProductionIndex, formatId: CncFormatId, run: FileRun & { date: Date; machine?: MachineChoices }): Promise<ProgramBundle> {
  const { files, ...rest } = await programEntries(index, formatId, run);
  return { name: `${baseName(index)}_gaurire-${formatId}.zip`, blob: zipBlob(files, run.date), ...rest };
}

/* ------------------------------ placi intregi pentru router ------------------------------ */
export const DEFAULT_CUTTER_MM = production.DEFAULT_CUTTER_MM;
export const CUTTER_LIMITS = { min: 3, max: 25 } as const;
export interface RouterBundle extends MadeFile {
  sheets: number;
  left: LeftOut[];
  warnings: string[];
}

/** piesele din desene care au conturul din lista, dar se taie la alta cota */
function otherSizeLines(index: ProductionIndex, parts: readonly Part[]): string[] {
  const own = parts.filter((p) => index.otherSizes.has(p.id));
  if (!own.length) return [];
  return ['', `PIESE CARE SE TAIE LA ALTĂ COTĂ DECÂT ÎN DESEN (${codes(own)}): scoateți-le din program sau schimbați-le conturul înainte de tăiere.`,
    ...own.map((p) => `- ${p.id} ${partTitle(p)} (${p.quantity} buc.): ${(index.otherSizes.get(p.id) ?? []).join('. ')}`)];
}

/** cate un DXF pe placa intreaga, cu piesele la locul lor. Planul se reface cu diametrul frezei intre piese, FARA piesele cu
    erori: generatorul le-ar scrie conturul, iar o piesa cu eroare nu are voie in niciun fisier de masina */
export async function routerBundle(index: ProductionIndex, cutterMm: number, run: FileRun & { date: Date }): Promise<RouterBundle> {
  const { model, plan, rules, projectNumber } = index.dto;
  const flipAxis = rules.files.flipAxis;
  const fromSheet = new Set(model.materials.filter((m) => m.sheet).map((m) => m.id));
  const left: LeftOut[] = [];
  const parts: Part[] = [];
  // sticla, MDF vopsit: materialul nu are format de placa, deci piesa nu are cum sa fie pe un desen
  const noSheet: Part[] = [];
  for (const part of model.parts) {
    if (!part.materialId || !fromSheet.has(part.materialId)) {
      noSheet.push(part);
      continue;
    }
    const issues = index.blockers(part.id);
    // pe router placa se gaureste inainte de cant: programul e la cota de taiere
    const problems = issues.length ? [] : production.programsFor(part, { flipAxis, programSize: 'CUT' }).flatMap((p) => production.programProblems(p));
    if (issues.length || problems.length) left.push({ part, issues, problems });
    else parts.push(part);
  }
  const settings = { ...plan.settings, kerfMm: cutterMm };
  const materials: production.CutMaterialPlan[] = [];
  await inSlices(model.materials.filter((m) => m.sheet), run, (m) => {
    const own = production.optimizeMaterial(parts, m, settings);
    if (own) materials.push(own);
  });
  // erorile sunt deja scoase, deci modelul trimis nu le mai are
  const result = production.routerFiles({ ...model, parts, issues: [] }, { version: 1, settings, materials }, { cutterMm, flipAxis });
  const names = new Map(model.materials.map((m) => [m.id, m.name]));
  const rows = result.files.map((f) => {
    const sheet = result.plan.materials.find((m) => m.materialId === f.materialId)?.sheets.find((s) => s.index === f.sheet);
    const pieces = new Map<string, number>();
    for (const p of sheet?.pieces ?? []) pieces.set(p.partId, (pieces.get(p.partId) ?? 0) + 1);
    return [f.name, names.get(f.materialId) ?? '', f.sheet, f.repeat, f.pieces, sheet?.length ?? '', sheet?.width ?? '', [...pieces].map(([id, n]) => (n > 1 ? `${id} (${n})` : id)).join(', ')];
  });
  const list = BOM + [['Fișier', 'Material', 'Placa', 'De tăiat la fel (buc.)', 'Piese pe placă', 'Lungime (mm)', 'Lățime (mm)', 'Piesele'], ...rows].map((r) => r.map(cell).join(';')).join(EOL) + EOL;
  const sheets = result.files.reduce((s, f) => s + f.repeat, 0);
  const about = [
    `PLĂCI ÎNTREGI PENTRU FREZA CNC (NESTING, DXF) — ${projectNumber}`,
    '',
    ...markLines(index),
    calculatedFrom(index),
    `Între piese: ${comma(cutterMm)} mm. Planul e refăcut pentru freza aceasta: nu este cel din fila „Debitare”.`,
    '',
    'ÎNAINTE DE PRIMA PLACĂ',
    '1. Faceți întâi o probă pe un panou de test și comparați-o cu fișa piesei.',
    '2. Legați o dată fiecare strat din desen de scula lui, în programul CAM.',
    '3. Fișierele sunt scrise după documentația formatului; nu au fost încercate pe utilajul dumneavoastră.',
    '',
    'CE ESTE ÎN ARHIVĂ',
    `- dosarul „${routerFolder(index)}”: ${result.files.length} desene pentru ${sheets} plăci („x2” în nume = se taie de două ori la fel);`,
    '- lista-placi.csv: ce piese sunt pe fiecare placă;',
    '- acest fișier.',
    'Colțul din stânga jos al plăcii este originea (0, 0), iar lungimea plăcii, direcția fibrei, este pe X. Contururile sunt la cota de tăiere.',
    '',
    'DE ȘTIUT',
    ...result.warnings.map((w) => `- ${decimals(w)}`),
    '',
    left.length ? `PIESE LĂSATE PE DINAFARĂ, FIINDCĂ AU ERORI (${codes(left)})` : 'PIESE CU ERORI: niciuna',
    ...leftLines(left),
    ...(noSheet.length
      ? ['', `PIESE CARE NU SUNT ÎN DESENE (${codes(noSheet)}): materialul lor nu are format de placă în catalog (de exemplu sticlă sau MDF vopsit). Se comandă sau se taie separat.`,
        ...noSheet.map((p) => `- ${p.id} ${partTitle(p)} (${p.quantity} buc.), ${p.materialName}`)]
      : []),
    ...otherSizeLines(index, parts),
    ...projectWarnings(index),
  ];
  const warnings = noSheet.length ? [`${pieceCount(noSheet) === 1 ? 'O piesă nu este' : `${counted(pieceCount(noSheet), 'piesă', 'piese')} nu sunt`} în desene: materialul nu are format de placă în catalog. CITESTE.txt le numește.`, ...result.warnings] : result.warnings;
  const files: production.ZipFile[] = [
    { path: 'CITESTE.txt', content: BOM + about.join(EOL) + EOL },
    { path: 'lista-placi.csv', content: list },
    ...result.files.map((f) => ({ path: `${routerFolder(index)}/${f.name}`, content: f.content })),
  ];
  return { name: `${baseName(index)}_router-DXF.zip`, blob: zipBlob(files, run.date), sheets, left, warnings };
}

interface MadeText { name: string; text: string }
/** lista de debitare; formatele cu plan (PTX) au nevoie de placi in planul de debitare */
function cutListText(index: ProductionIndex, formatId: CutFormatId, size: SizeBasis): MadeText {
  const { model, plan, projectNumber, fingerprint } = index.dto;
  if (formatId === 'cutrite-ptx') {
    // fierastraiele refuza numele mai lungi de 8 semne: ramane coada numarului; titlul are cel mult 25, deci amprenta sta prima
    const name = production.cutFileName(formatId, { base: projectNumber, short: true });
    return { name, text: production.cutFile(formatId, model, { size, plan, title: `${fingerprint} ${projectNumber}`, jobName: name.replace(/\.\w+$/, '') }) };
  }
  return {
    name: `${production.safeFileName(projectNumber, 'proiect')}_${fingerprint}_${production.cutFileName(formatId, { size })}`,
    text: production.cutFile(formatId, model, { size, plan, title: projectNumber, jobName: projectNumber }),
  };
}
export function cutListFile(index: ProductionIndex, formatId: CutFormatId, size: SizeBasis): MadeFile {
  const { name, text } = cutListText(index, formatId, size);
  return { name, blob: new Blob([text], { type: 'text/plain;charset=utf-8' }) };
}
export const hasCutPlan = (index: ProductionIndex): boolean => index.dto.plan.materials.some((m) => m.sheets.length > 0);

/** corpurile cu cel putin o placa asezata: un STEP fara solide nu se deschide nicaieri */
export function solidCabinets(index: ProductionIndex): Cabinet[] {
  const solid = new Set(index.dto.model.parts.filter((p) => p.frames.length > 0).map((p) => p.cabinetId));
  return index.dto.model.cabinets.filter((c) => solid.has(c.id));
}

/** modelul 3D al unui corp */
export function stepCabinetFile(index: ProductionIndex, cabinetId: string, colors: Record<string, string>): MadeFile {
  const c = index.cabinets.get(cabinetId);
  if (!c) throw new Error(`corp: ${cabinetId}`);
  const text = production.stepForCabinet(index.dto.model, cabinetId, { colors });
  return { name: `${baseName(index)}_${c.no}.step`, blob: new Blob([text], { type: 'application/step' }) };
}

/** tot proiectul intr-un singur ansamblu; se face dintr-o bucata, deci pagina asteapta (o clipa la proiecte obisnuite) */
export async function stepProjectFile(index: ProductionIndex, colors: Record<string, string>, run: FileRun): Promise<MadeFile> {
  run.onProgress?.(0, 1);
  // doua pauze: starea „se pregatesc” ajunge pe ecran inainte de calcul
  await pause();
  await pause();
  if (run.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
  const { name, text } = stepProjectText(index, colors);
  run.onProgress?.(1, 1);
  return { name, blob: new Blob([text], { type: 'application/step' }) };
}
const stepProjectText = (index: ProductionIndex, colors: Record<string, string>): MadeText => ({ name: `${baseName(index)}_proiect.step`, text: production.stepForProject(index.dto.model, { title: index.dto.projectNumber, colors }) });

async function stepEntries(index: ProductionIndex, colors: Record<string, string>, run: FileRun): Promise<production.ZipFile[]> {
  const files: production.ZipFile[] = [];
  await inSlices(solidCabinets(index), run, (c) => {
    files.push({ path: `${c.no}_${production.safeFileName(c.name, 'corp', 40)}.step`, content: production.stepForCabinet(index.dto.model, c.id, { colors }) });
  });
  return files;
}
/** cate un fisier STEP pe corp, intr-o arhiva */
export async function stepCabinetsZip(index: ProductionIndex, colors: Record<string, string>, run: FileRun & { date: Date }): Promise<MadeFile> {
  return { name: `${baseName(index)}_corpuri-STEP.zip`, blob: zipBlob(await stepEntries(index, colors, run), run.date) };
}

/* ------------------------------ pachetul de productie ------------------------------ */
// O singura arhiva cu fisierele de mai sus, neschimbate, in dosare pe statii. PDF-urile le face serverul, dintr-o versiune
// inghetata: raman separate, iar CITESTE le numeste. Ce nu se poate face (masina nealeasa, planul cu piese oprite) nu opreste
// restul: lipseste din arhiva si e scris, cu motivul, si in CITESTE si pe pagina.
export const PACK_PARTS = ['cut', 'drill', 'step'] as const;
export type PackPart = (typeof PACK_PARTS)[number];
export type PackSkip = 'OFF' | 'NO_PLAN' | 'ERRORS' | 'NO_MACHINE' | 'NO_HOLES' | 'NO_MODEL';
export const PACK_FOLDERS: Readonly<Record<PackPart, string>> = { cut: '1-debitare', drill: '2-gaurire', step: '3-modele-3D' };
export interface PackChoice {
  parts: readonly PackPart[];
  cut: CutFormatId;
  size: SizeBasis;
  cnc: CncFormatId;
  machine: MachineChoices;
  colors: Record<string, string>;
}
export const packName = (index: ProductionIndex): string => `${baseName(index)}_pachet-productie.zip`;

/** de ce lipseste o parte din pachet; null = intra */
export function packSkip(index: ProductionIndex, part: PackPart, choice: Pick<PackChoice, 'parts' | 'cut' | 'cnc' | 'machine'>): PackSkip | null {
  if (!choice.parts.includes(part)) return 'OFF';
  if (part === 'cut') {
    if (!CUT_FORMATS.find((f) => f.id === choice.cut)?.needsPlan) return null;
    if (!hasCutPlan(index)) return 'NO_PLAN';
    return index.dto.model.parts.some((p) => index.blockers(p.id).length > 0) ? 'ERRORS' : null;
  }
  if (part === 'drill') return !programPlan(index).programs ? 'NO_HOLES' : machineMissing(choice.cnc, choice.machine) ? 'NO_MACHINE' : null;
  return solidCabinets(index).length ? null : 'NO_MODEL';
}
const PACK_TITLES: Readonly<Record<PackPart, string>> = { cut: 'lista de debitare', drill: 'programele de găurire', step: 'modelele 3D' };
const PACK_WHY: Readonly<Record<PackSkip, string>> = {
  OFF: 'dosarul nu a fost bifat la descărcare.',
  NO_PLAN: 'formatul ales are nevoie de planul de debitare, care nu este gata.',
  ERRORS: 'formatul ales nu se scrie cât timp planul are piese cu erori.',
  NO_MACHINE: 'originea mașinii și semnul adâncimii nu sunt alese.',
  NO_HOLES: 'nicio piesă nu are găuri în program.',
  NO_MODEL: 'niciun corp nu are plăci așezate în 3D.',
};

/** ordinea lucrului, ca in fila „Flux”; cantul trece dupa gaurire cand programele sunt pentru placi fara cant. Un dosar care nu e
    in arhiva nu se numeste: lucrul acela se face dupa fise. Fara nicio gaura de facut, gaurirea lipseste */
function orderOfWork(index: ProductionIndex, inside: readonly PackPart[]): string[] {
  const cut = inside.includes('cut') ? `dosarul „${PACK_FOLDERS.cut}”` : 'după planul din fișele de producție (lista nu este în arhivă)';
  const edge = 'Puneți cantul: lista este în fila „Flux”, la „Cantuiește”.';
  const drill = inside.includes('drill') ? `Găuriți: dosarul „${PACK_FOLDERS.drill}”.` : programPlan(index).programs ? 'Găuriți: după desenele din fișele de producție (programele nu sunt în arhivă).' : '';
  const steps = [
    'Citiți verificările din fila „Verificări” și hotărâți ce este de hotărât.',
    ...(index.dto.versionNo === null ? ['Înghețați versiunea și descărcați pachetul din nou, din ea.'] : []),
    'Cumpărați materialele: lista se face din fila „Flux”, la „Cumpără materiale”.',
    `Tăiați: ${cut}. Lipiți eticheta pe fiecare piesă, înainte de cant și de găurire.`,
    ...(index.dto.rules.files.programSize === 'CUT' ? [drill, edge] : [edge, drill]).filter(Boolean),
    `Montați: fișele de producție${inside.includes('step') ? ' și modelele 3D' : ''}.`,
    'Livrați: lista este în fila „Flux”, la „Livrează”.',
  ];
  return steps.map((s, i) => `${i + 1}. ${s}`);
}

export interface PackBundle extends MadeFile {
  /** ce a intrat si ce nu, cu motivul */
  inside: PackPart[];
  skipped: { part: PackPart; why: PackSkip }[];
  left: LeftOut[];
}

function packReadMe(index: ProductionIndex, choice: PackChoice, inside: readonly PackPart[], skipped: PackBundle['skipped'], left: readonly LeftOut[]): string {
  const cut = CUT_FORMATS.find((f) => f.id === choice.cut);
  const cnc = CNC_FORMATS.find((f) => f.id === choice.cnc);
  // cota scrisa chiar in fisier: un format fara coloane de cant nu are cote finite, orice s-ar fi ales inainte
  const size = cut && !cut.sizes.includes(choice.size) ? cut.size : choice.size;
  const about: Record<PackPart, string> = {
    cut: `lista de debitare, ${cut?.label ?? choice.cut}, ${size === 'CUT' ? 'cote de tăiere (cantul gros este scăzut)' : 'cote finite (cu cantul inclus)'}.`,
    drill: `programele de găurire, ${cnc?.label ?? choice.cnc}. Citiți întâi fișierul CITESTE.txt din dosar.`,
    step: 'modelul 3D al proiectului și câte un model pentru fiecare corp (STEP).',
  };
  const stopped = index.dto.model.parts.filter((p) => index.blockers(p.id).length > 0);
  const missing = left.filter((l) => !stopped.includes(l.part));
  const otherwise = index.dto.model.parts.filter((p) => index.otherSizes.has(p.id) && !stopped.includes(p));
  // listele pentru programele de debitare au doar codul randului (P001), deci piesa se numeste si cu el; planul pentru fierastrau
  // are codurile pieselor
  const rowOf = new Map(inside.includes('cut') && !cut?.needsPlan ? production.cutLines(index.dto.model).filter((l) => l.fromSheet).flatMap((l) => l.parts.map((p) => [p.id, l.code] as const)) : []);
  const pieces = (p: Part): string => `(${p.quantity} buc.${rowOf.has(p.id) ? `, rândul ${rowOf.get(p.id)} din listă` : ''})`;
  const lines = [
    `PACHETUL DE PRODUCȚIE: ${index.dto.projectNumber}`,
    '',
    ...markLines(index),
    calculatedFrom(index),
    ...(index.dto.versionNo === null ? ['', 'CIORNĂ, NU PENTRU PRODUCȚIE', 'Versiunea nu este înghețată: proiectul se poate schimba. Înghețați versiunea și descărcați pachetul din nou înainte să tăiați.'] : []),
    '',
    'ORDINEA LUCRULUI',
    ...orderOfWork(index, inside),
    'Înainte de prima placă faceți o probă pe un panou de test.',
    '',
    'CE ESTE ÎN ARHIVĂ',
    ...inside.map((p) => `- ${PACK_FOLDERS[p]}: ${about[p]}`),
    'Fișierele sunt aceleași cu cele descărcate separat.',
    '',
    'CE NU ESTE ÎN ARHIVĂ',
    ...skipped.map((s) => `- ${PACK_TITLES[s.part]}: ${PACK_WHY[s.why]}`),
    '- fișele de producție și etichetele (PDF): se fac dintr-o versiune înghețată, în fila „Fișiere”, la „De tipărit”.',
    '- „Necesarul pe furnizor” (articolele cu codurile lor): se face din fila „Flux”, la „Cumpără materiale”.',
  ];
  if (stopped.length) {
    lines.push('', `PIESE CU ERORI (${codes(stopped)}): nu le tăiați încă. ${inside.includes('cut') ? 'Sunt în lista de debitare, dar nu au' : 'Nu au'} fișier pentru mașină.`);
    lines.push(...stopped.map((p) => `- ${p.id} ${partTitle(p)} ${pieces(p)}: ${reasonsOf({ part: p, issues: index.blockers(p.id), problems: [] }).join(' ')}`));
  }
  const big = index.tooBig.flatMap((i) => (i.partId && index.parts.get(i.partId)) || []);
  if (big.length) {
    lines.push('', `PIESE CARE NU ÎNCAP PE PLACĂ (${codes(big)}): lipsesc din planul de debitare. Împărțiți corpul sau alegeți altă placă.`);
    lines.push(...big.map((p) => `- ${p.id} ${partTitle(p)} ${pieces(p)}: ${comma(p.cutLength)} × ${comma(p.cutWidth)} mm`));
  }
  if (missing.length) lines.push('', `PIESE CU GĂURI, FĂRĂ PROGRAM (${codes(missing)})`, ...leftLines(missing));
  if (otherwise.length) {
    lines.push('', `PIESE CARE SE TAIE LA ALTĂ COTĂ DECÂT ÎN LISTĂ (${codes(otherwise)})`);
    lines.push(...otherwise.map((p) => `- ${p.id} ${partTitle(p)} ${pieces(p)}: ${(index.otherSizes.get(p.id) ?? []).join('. ')}`));
  }
  lines.push(...byHandLines(index), ...projectWarnings(index));
  return BOM + lines.join(EOL) + EOL;
}

export async function packageBundle(index: ProductionIndex, choice: PackChoice, run: FileRun & { date: Date }): Promise<PackBundle> {
  const skipped: PackBundle['skipped'] = [];
  const inside: PackPart[] = [];
  for (const part of PACK_PARTS) {
    const why = packSkip(index, part, choice);
    if (why) skipped.push({ part, why });
    else inside.push(part);
  }
  if (!inside.length) throw new Error('pachet: nimic de pus in arhiva');
  // un singur mers inainte: piesele cu program, apoi corpurile
  const programs = inside.includes('drill') ? programPlan(index).ready.length : 0;
  const cabinets = inside.includes('step') ? solidCabinets(index).length : 0;
  const total = 1 + programs + cabinets;
  const from = (done: number): FileRun => ({ signal: run.signal, onProgress: (n) => run.onProgress?.(done + n, total) });
  const files: production.ZipFile[] = [];
  const put = (part: PackPart, own: readonly production.ZipFile[]) => files.push(...own.map((f) => ({ path: `${PACK_FOLDERS[part]}/${f.path}`, content: f.content })));
  let left: LeftOut[] = [];
  if (inside.includes('cut')) {
    const { name, text } = cutListText(index, choice.cut, choice.size);
    put('cut', [{ path: name, content: text }]);
  }
  if (inside.includes('drill')) {
    const made = await programEntries(index, choice.cnc, { ...from(0), machine: choice.machine });
    left = made.left;
    put('drill', made.files);
  }
  if (inside.includes('step')) {
    put('step', await stepEntries(index, choice.colors, from(programs)));
    await pause();
    if (run.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    const { name, text } = stepProjectText(index, choice.colors);
    put('step', [{ path: name, content: text }]);
  }
  files.unshift({ path: 'CITESTE.txt', content: packReadMe(index, choice, inside, skipped, left) });
  run.onProgress?.(total, total);
  return { name: packName(index), blob: zipBlob(files, run.date), inside, skipped, left };
}

/* ------------------------------ formatul ales ramane data viitoare ------------------------------ */
const STORE = 'mm_production_files';
export interface FileChoices { cnc?: string; cut?: string; size?: string; cutter?: number; xxlOrigin?: string; xxlDepth?: string; throughExtra?: number; /** ce NU intra in pachet, ales de om */ packWithout?: readonly string[] }
/** partile alese pentru pachet; o valoare necunoscuta din stocare nu scoate nimic */
export const packParts = (c: FileChoices): PackPart[] => PACK_PARTS.filter((p) => !(Array.isArray(c.packWithout) && c.packWithout.includes(p)));
export function readFileChoices(): FileChoices {
  try {
    const v = JSON.parse(window.localStorage.getItem(STORE) ?? '{}') as unknown;
    return v && typeof v === 'object' ? (v as FileChoices) : {};
  } catch {
    return {};
  }
}
export function saveFileChoices(change: FileChoices): void {
  try {
    window.localStorage.setItem(STORE, JSON.stringify({ ...readFileChoices(), ...change }));
  } catch {
    // stocare oprita sau plina: alegerea ramane doar pana la inchiderea paginii
  }
}
