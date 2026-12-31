/* Productie: propozitiile lucrului de mana (work.ts), romana si engleza la un loc, ca hartia si ecranul sa spuna acelasi lucru.
   Titlurile si locurile gaurilor nu se adreseaza nimanui; sfaturile da: `FORMAL` pe hartie („Puneți”), `INFORMAL` pe ecran
   („Pune”). Fiecare cota e scrisa ca pe desen, din randul programului ei; aici nu se calculeaza niciuna. */
import type { HoleLine } from '../hole-lines';
import { holeRuns } from '../hole-lines';
import type { WorldSide } from '../programs';
import type { ConstructionRules } from '../../v2/construction';
import type { EdgeBand, HolePurpose, ProductionPart } from '../types';
import { bandWords, type BandWork, type DrillBit, type HeadFace, type WorkNote, type WorkNoteKind, type WorkStep } from '../work';
import { mm, type HoleTableFace } from './drawing';
import { bandSize, drawingNumber, isCupDowel, isOwn, type DrawingLocale } from './drawing-texts';

export type WorkVoice = 'FORMAL' | 'INFORMAL';
/* la mai multe perechi de atat (acelasi desen in multe corpuri) codurile lor nu se mai insira: nota ar fi mai lunga decat tabelul */
const PAIRS_NAMED = 4;
/* de la atatea cote la distante egale se scrie „din 32 în 32 mm, de la … la …” */
const RUN_FROM = 5;
/* pasul grilei: doar pe el cotele scurte raman stranse; la alt pas (balamalele unei usi inalte) se scrie fiecare cota, ca nimeni sa
   nu adune din minte */
const GRID_MM = 32;

/* o insiruire: singure, sau la distante egale */
type Stretch = { values: string[] } | { step: string; from: string; to: string; all: string[]; grid: boolean };
interface WorkTexts {
  and: (items: string[]) => string;
  count: (n: number) => string;                                  // „o gaură”, „4 găuri”, „20 de găuri”
  size: (n: number, d: string, depth: string | null) => string;  // null = strapunsa
  purposes: Record<HolePurpose, [one: string, more: string] | null>;
  /* cuvintele pieselor facute dupa regulile firmei */
  own: Partial<Record<HolePurpose, [one: string, more: string]>>; cupDowel: [one: string, more: string]; ownBits: Partial<Record<HolePurpose, string>>; cupDowelBits: string;
  open: (n: number) => string; below: string;                    // locasul care iese prin capat; gaura de pe fata dinspre masa
  edge: Record<WorldSide, string>;                               // muchia din corp: „muchia din FAȚĂ”
  drawingEdge: Record<'LEFT' | 'RIGHT' | 'BOTTOM' | 'TOP', string>;   // muchia fara nume in corp: „muchia din stânga a desenului”
  inEdge: (edge: string) => string;
  from: (at: string, edge: string) => string; onLines: (at: string, edge: string) => string;
  middle: (at: string) => string; fromBelow: (at: string) => string;
  at: (values: string) => string; run: (step: string, from: string, to: string) => string; between: (from: string, to: string) => string;
  measured: (text: string, edge: string) => string; measuredFrom: (edge: string, stretches: string[]) => string; runs: (step: string, edge: string, runs: string[]) => string; step: (step: string) => string;
  cut: (size: string, voice: WorkVoice) => string; drill: (voice: WorkVoice) => string; bands: (list: string[]) => string; noBand: string; after: (size: string) => string;
  band: (mm: string) => string; bandKind: Record<Exclude<EdgeBand, ''>, [text: string, short: string]>;   // „cant de 2 mm”; fara grosime: „cant gros”, „gros”
  around: (band: string) => string; bandOn: (band: string, where: string) => string; edges: (names: string[]) => string; unnamed: (n: number, length: string) => string;
  shortAround: string; shortUnnamed: (n: number, length: string) => string; sides: Record<WorldSide, string>;
  notes: {
    stopCollar: (rows: { marks: string; left: string }[], voice: WorkVoice) => string;
    tryOnScrap: (marks: string, voice: WorkVoice) => string;
    onlyThisPart: (marks: string, parts: number, pairs: string[]) => string; onlyAt: (marks: string, parts: string, pairs: string[]) => string; twins: (pairs: string[]) => string;
    countersink: (marks: string, d: string, head: HeadFace, voice: WorkVoice, own: boolean) => string;
    scrapUnder: (voice: WorkVoice) => string; keepSquare: (voice: WorkVoice) => string;
  };
  bitWhere: Record<DrillBit['where'], string>; bitDepth: (depth: string | null) => string; bitPurposes: Record<HolePurpose, string>;
}

const RO: WorkTexts = {
  and: (x) => (x.length < 2 ? x.join('') : `${x.slice(0, -1).join(x.some((v) => v.includes(',')) ? '; ' : ', ')} și ${x[x.length - 1]}`),
  count: (n) => (n === 1 ? 'o gaură' : `${n} ${n % 100 >= 1 && n % 100 <= 19 ? '' : 'de '}găuri`),
  size: (n, d, depth) => `Ø${d}, ${depth === null ? (n === 1 ? 'străpunsă' : 'străpunse') : `${n === 1 ? 'adâncă' : 'adânci'} de ${depth} mm`}`,
  purposes: {
    CAM: ['pentru excentric', 'pentru excentrice'], CAM_BOLT_EDGE: ['pentru bolțul excentricului', 'pentru bolțurile excentricelor'], CAM_BOLT_FACE: ['pentru bolțul excentricului', 'pentru bolțurile excentricelor'],
    CONFIRMAT_FACE: ['pentru confirmat', 'pentru confirmate'], CONFIRMAT_EDGE: ['pentru confirmat', 'pentru confirmate'], DOWEL_FACE: ['pentru diblu', 'pentru dibluri'], DOWEL_EDGE: ['pentru diblu', 'pentru dibluri'],
    SHELF_PIN: ['pentru suportul poliței', 'pentru suporții polițelor'], HINGE_CUP: ['pentru cupa balamalei', 'pentru cupele balamalelor'], HINGE_SCREW: ['pentru șurubul balamalei', 'pentru șuruburile balamalelor'],
    HINGE_PLATE: ['pentru plăcuța balamalei', 'pentru plăcuțele balamalelor'], RUNNER: ['pentru glisieră', 'pentru glisiere'], HANDLE: ['pentru mâner', 'pentru mânere'], RAIL: ['pentru bara de haine', 'pentru bara de haine'],
    LEG: ['pentru picior', 'pentru picioare'], LIFT: ['pentru mecanismul de ridicare', 'pentru mecanismul de ridicare'], HANGER: ['pentru colțarul de suspendare', 'pentru colțarele de suspendare'], OTHER: null,
    SEEN_CUP: ['pentru carcasa prinderii Ø25', 'pentru carcasele prinderilor Ø25'], SEEN_SCREW: ['pentru șurubul prinderii Ø25', 'pentru șuruburile prinderilor Ø25'],
    RAFIX_HOUSING: ['pentru carcasa Rafix', 'pentru carcasele Rafix'], RAFIX_BOLT: ['pentru bolțul Rafix', 'pentru bolțurile Rafix'], MARK: ['semn de poziție pentru feronerie', 'semne de poziție pentru feronerie'],
  },
  own: { CONFIRMAT_FACE: ['pentru euroșurubul 7 × 50', 'pentru euroșuruburile 7 × 50'], CONFIRMAT_EDGE: ['pentru euroșurubul 7 × 50', 'pentru euroșuruburile 7 × 50'] },
  cupDowel: ['pentru diblul cupei', 'pentru diblurile cupelor'], ownBits: { CONFIRMAT_FACE: 'euroșuruburi 7 × 50', CONFIRMAT_EDGE: 'euroșuruburi 7 × 50' }, cupDowelBits: 'diblurile cupelor',
  open: (n) => (n === 1 ? 'deschisă spre capătul plăcii' : 'deschise spre capătul plăcii'), below: 'pe fața dinspre masă',
  edge: { FRONT: 'muchia din FAȚĂ', BACK: 'muchia din SPATE', TOP: 'muchia de SUS', BOTTOM: 'muchia de JOS', LEFT: 'muchia din STÂNGA', RIGHT: 'muchia din DREAPTA' },
  drawingEdge: { LEFT: 'muchia din stânga desenului', RIGHT: 'muchia din dreapta desenului', BOTTOM: 'muchia de jos a desenului', TOP: 'muchia de sus a desenului' },
  inEdge: (edge) => `în ${edge}`,
  from: (at, edge) => `la ${at} mm de ${edge}`, onLines: (at, edge) => `pe liniile de la ${at} mm de ${edge}`,
  middle: (at) => `la mijlocul grosimii (${at} mm)`, fromBelow: (at) => `la ${at} mm de fața de jos a plăcii`,
  at: (values) => `la ${values}`, run: (step, a, b) => `din ${step} în ${step} mm, de la ${a} la ${b}`, between: (a, b) => `de la ${a} la ${b}`,
  measured: (text, edge) => `${text} mm de ${edge}`, measuredFrom: (edge, list) => `măsurând de la ${edge}: ${list.join('; ')} mm`,
  runs: (step, edge, list) => `din ${step} în ${step} mm, măsurând de la ${edge}: ${list.join('; ')} mm`, step: (step) => `pas ${step}`,
  cut: (size, v) => `${v === 'FORMAL' ? 'Tăiați' : 'Taie'} la ${size} mm`, drill: (v) => (v === 'FORMAL' ? 'găuriți' : 'găurește'), bands: (list) => list.join(' și '), noBand: 'fără cant', after: (size) => `iese ${size}`,
  band: (size) => `cant de ${size} mm`, bandKind: { '0.4': ['cant subțire', 'subțire'], '2': ['cant gros', 'gros'] },
  around: (band) => `${band} de jur împrejur`, bandOn: (band, where) => `${band} la ${where}`,
  edges: (names) => (names.length === 1 ? names[0] : `muchiile ${RO.and(names.map((x) => x.replace(/^muchia /, '')))}`),
  unnamed: (n, length) => (n === 1 ? `o latură de ${length} mm` : `${n === 2 ? 'două' : n === 3 ? 'trei' : 'patru'} laturi de ${length} mm`),
  shortAround: 'de jur împrejur', shortUnnamed: (n, length) => `${n} × latura de ${length}`, sides: { FRONT: 'FAȚĂ', BACK: 'SPATE', TOP: 'SUS', BOTTOM: 'JOS', LEFT: 'STÂNGA', RIGHT: 'DREAPTA' },
  notes: {
    stopCollar: (rows, v) => `${v === 'FORMAL' ? 'Puneți' : 'Pune'} opritor de adâncime: ${rows.map(({ marks, left }, i) => (i ? `sub ${marks} ${left} mm` : `sub ${marks} ${left === '1' ? 'rămâne' : 'rămân'} doar ${left} mm de placă`)).join(', ')}.`,
    tryOnScrap: (marks, v) => `${v === 'FORMAL' ? 'Încercați' : 'Încearcă'} întâi ${marks} pe un rest de placă.`,
    onlyThisPart: (marks, parts, pairs) => `Găurile ${marks} se dau DOAR pe ${parts > 1 ? 'piesele acestea' : 'piesa aceasta'}: ${RO.notes.twins(pairs)}.`,
    onlyAt: (marks, parts, pairs) => `Găurile ${marks} se dau DOAR pe ${parts}: ${RO.notes.twins(pairs)}.`,
    twins: (pairs) => (pairs.length > PAIRS_NAMED ? 'perechile lor în oglindă nu le au' : pairs.length > 1 ? `perechile în oglindă, ${pairs.join(', ')}, nu le au` : `perechea în oglindă, ${pairs[0]}, nu le are`),
    countersink: (marks, d, head, v, own) => `${v === 'FORMAL' ? 'Teșiți' : 'Teșește'} ${marks} de mână, la Ø${d}, ${head === 'UP' ? 'pe fața de sus' : head === 'DOWN' ? 'pe fața cealaltă, nu pe cea din desen' : 'pe fața dinspre capul șurubului, care nu e aceeași la toate'}: acolo intră capul ${own ? 'euroșurubului' : 'confirmatului'}.`,
    scrapUnder: (v) => `Găurile străpunse au cerc dublu pe desen: ${v === 'FORMAL' ? 'puneți' : 'pune'} un rest de placă dedesubt, ca să nu se rupă marginea când iese burghiul.`,
    keepSquare: (v) => `La găurile din muchie ${v === 'FORMAL' ? 'țineți' : 'ține'} burghiul drept: strâmb, iese prin fața plăcii.`,
  },
  bitWhere: { FACE: 'în placă', EDGE: 'în muchie' }, bitDepth: (depth) => (depth === null ? 'străpunge placa' : `până la ${depth} mm`),
  bitPurposes: {
    CAM: 'excentrice', CAM_BOLT_EDGE: 'bolțuri de excentric', CAM_BOLT_FACE: 'bolțuri de excentric', CONFIRMAT_FACE: 'confirmate', CONFIRMAT_EDGE: 'confirmate', DOWEL_FACE: 'dibluri', DOWEL_EDGE: 'dibluri',
    SHELF_PIN: 'suporți de poliță', HINGE_CUP: 'cupele balamalelor', HINGE_SCREW: 'șuruburile balamalelor', HINGE_PLATE: 'plăcuțe de balama', RUNNER: 'glisiere', HANDLE: 'mânere', RAIL: 'bara de haine', LEG: 'picioare',
    LIFT: 'mecanisme de ridicare', HANGER: 'colțare de suspendare', OTHER: 'altele', SEEN_CUP: 'carcasele prinderilor Ø25', SEEN_SCREW: 'șuruburile prinderilor Ø25', RAFIX_HOUSING: 'carcase Rafix', RAFIX_BOLT: 'bolțuri Rafix',
    MARK: 'semne de poziție',
  },
};

const EN: WorkTexts = {
  and: (x) => (x.length < 2 ? x.join('') : `${x.slice(0, -1).join(', ')} and ${x[x.length - 1]}`),
  count: (n) => (n === 1 ? 'one hole' : `${n} holes`),
  size: (_n, d, depth) => `Ø${d}, ${depth === null ? 'through' : `${depth} mm deep`}`,
  purposes: {
    CAM: ['for the cam', 'for the cams'], CAM_BOLT_EDGE: ['for the cam bolt', 'for the cam bolts'], CAM_BOLT_FACE: ['for the cam bolt', 'for the cam bolts'],
    CONFIRMAT_FACE: ['for the confirmat screw', 'for the confirmat screws'], CONFIRMAT_EDGE: ['for the confirmat screw', 'for the confirmat screws'], DOWEL_FACE: ['for the dowel', 'for the dowels'], DOWEL_EDGE: ['for the dowel', 'for the dowels'],
    SHELF_PIN: ['for the shelf pin', 'for the shelf pins'], HINGE_CUP: ['for the hinge cup', 'for the hinge cups'], HINGE_SCREW: ['for the hinge screw', 'for the hinge screws'],
    HINGE_PLATE: ['for the hinge plate', 'for the hinge plates'], RUNNER: ['for the runner', 'for the runners'], HANDLE: ['for the handle', 'for the handles'], RAIL: ['for the wardrobe rail', 'for the wardrobe rail'],
    LEG: ['for the leg', 'for the legs'], LIFT: ['for the flap lift', 'for the flap lift'], HANGER: ['for the wall hanger', 'for the wall hangers'], OTHER: null,
    SEEN_CUP: ['for the housing of the Ø25 fitting', 'for the housings of the Ø25 fittings'], SEEN_SCREW: ['for the screw of the Ø25 fitting', 'for the screws of the Ø25 fittings'],
    RAFIX_HOUSING: ['for the Rafix housing', 'for the Rafix housings'], RAFIX_BOLT: ['for the Rafix bolt', 'for the Rafix bolts'], MARK: ['position mark for the fitting', 'position marks for the fittings'],
  },
  own: { CONFIRMAT_FACE: ['for the 7 × 50 confirmat screw', 'for the 7 × 50 confirmat screws'], CONFIRMAT_EDGE: ['for the 7 × 50 confirmat screw', 'for the 7 × 50 confirmat screws'] },
  cupDowel: ['for the hinge cup dowel', 'for the hinge cup dowels'], ownBits: { CONFIRMAT_FACE: '7 × 50 confirmat screws', CONFIRMAT_EDGE: '7 × 50 confirmat screws' }, cupDowelBits: 'hinge cup dowels',
  open: () => 'open at the end of the panel', below: 'on the face towards the table',
  edge: { FRONT: 'the FRONT edge', BACK: 'the BACK edge', TOP: 'the TOP edge', BOTTOM: 'the BOTTOM edge', LEFT: 'the LEFT edge', RIGHT: 'the RIGHT edge' },
  drawingEdge: { LEFT: 'the left edge of the drawing', RIGHT: 'the right edge of the drawing', BOTTOM: 'the bottom edge of the drawing', TOP: 'the top edge of the drawing' },
  inEdge: (edge) => `in ${edge}`,
  from: (at, edge) => `${at} mm from ${edge}`, onLines: (at, edge) => `on the lines ${at} mm from ${edge}`,
  middle: (at) => `in the middle of the thickness (${at} mm)`, fromBelow: (at) => `${at} mm from the lower face of the panel`,
  at: (values) => `at ${values}`, run: (step, a, b) => `every ${step} mm, at ${a} to ${b}`, between: (a, b) => `${a} to ${b}`,
  measured: (text, edge) => `${text} mm from ${edge}`, measuredFrom: (edge, list) => `measuring from ${edge}: ${list.join('; ')} mm`,
  runs: (step, edge, list) => `every ${step} mm, measuring from ${edge}: ${list.join('; ')} mm`, step: (step) => `step ${step}`,
  cut: (size) => `Cut to ${size} mm`, drill: () => 'drill', bands: (list) => list.join(' and '), noBand: 'no edge band', after: (size) => `it comes out at ${size}`,
  band: (size) => `${size} mm edge band`, bandKind: { '0.4': ['thin edge band', 'thin'], '2': ['thick edge band', 'thick'] },
  around: (band) => `${band} all round`, bandOn: (band, where) => `${band} on ${where}`,
  edges: (names) => (names.length === 1 ? names[0] : `the ${EN.and(names.map((x) => x.replace(/^the (.+) edge$/, '$1')))} edges`),
  unnamed: (n, length) => (n === 1 ? `one ${length} mm side` : `${n === 2 ? 'two' : n === 3 ? 'three' : 'four'} ${length} mm sides`),
  shortAround: 'all round', shortUnnamed: (n, length) => `${n} × ${length} side`, sides: { FRONT: 'FRONT', BACK: 'BACK', TOP: 'TOP', BOTTOM: 'BOTTOM', LEFT: 'LEFT', RIGHT: 'RIGHT' },
  notes: {
    stopCollar: (rows) => `Use a depth stop: ${rows.map(({ marks, left }, i) => (i ? `${left} mm under ${marks}` : `only ${left} mm of panel stays under ${marks}`)).join(', ')}.`,
    tryOnScrap: (marks) => `Try ${marks} on a piece of scrap first.`,
    onlyThisPart: (marks, parts, pairs) => `Drill ${marks} ONLY in ${parts > 1 ? 'these parts' : 'this part'}: ${EN.notes.twins(pairs)}.`,
    onlyAt: (marks, parts, pairs) => `Drill ${marks} ONLY in ${parts}: ${EN.notes.twins(pairs)}.`,
    twins: (pairs) => (pairs.length > PAIRS_NAMED ? 'their mirror twins do not have them' : pairs.length > 1 ? `the mirror twins, ${pairs.join(', ')}, do not have them` : `the mirror twin, ${pairs[0]}, does not have them`),
    countersink: (marks, d, head, _voice, own) => `Countersink ${marks} by hand to Ø${d}, ${head === 'UP' ? 'on the upper face' : head === 'DOWN' ? 'on the other face, not the one in the drawing' : 'on the face where the head goes in, which is not the same for all of them'}: that is where the ${own ? 'confirmat screw' : 'screw'} head sits.`,
    scrapUnder: () => 'Through holes have a double circle on the drawing: put a piece of scrap underneath, so the face does not chip when the bit comes out.',
    keepSquare: () => 'For holes in the edge, keep the bit straight: at an angle it comes out through the face.',
  },
  bitWhere: { FACE: 'in the face', EDGE: 'in the edge' }, bitDepth: (depth) => (depth === null ? 'through the panel' : `up to ${depth} mm`),
  bitPurposes: {
    CAM: 'cams', CAM_BOLT_EDGE: 'cam bolts', CAM_BOLT_FACE: 'cam bolts', CONFIRMAT_FACE: 'confirmat screws', CONFIRMAT_EDGE: 'confirmat screws', DOWEL_FACE: 'dowels', DOWEL_EDGE: 'dowels',
    SHELF_PIN: 'shelf pins', HINGE_CUP: 'hinge cups', HINGE_SCREW: 'hinge screws', HINGE_PLATE: 'hinge plates', RUNNER: 'runners', HANDLE: 'handles', RAIL: 'wardrobe rail', LEG: 'legs',
    LIFT: 'flap lifts', HANGER: 'wall hangers', OTHER: 'other', SEEN_CUP: 'housings of the Ø25 fittings', SEEN_SCREW: 'screws of the Ø25 fittings', RAFIX_HOUSING: 'Rafix housings', RAFIX_BOLT: 'Rafix bolts',
    MARK: 'position marks',
  },
};
const WORK_TEXTS: Record<DrawingLocale, WorkTexts> = { ro: RO, en: EN };
const numbers = (locale: DrawingLocale) => (x: number): string => drawingNumber(mm(x), locale);
const capital = (s: string): string => s[0].toUpperCase() + s.slice(1);
const EDGE_OF: Record<Exclude<HoleTableFace, 'SUS'>, 'LEFT' | 'RIGHT' | 'BOTTOM' | 'TOP'> = { STANGA: 'LEFT', DREAPTA: 'RIGHT', MUCHIE_JOS: 'BOTTOM', MUCHIE_SUS: 'TOP' };

/* ------------------------------ gaurile ------------------------------ */
/** „4 găuri Ø5, adânci de 13 mm, pentru plăcuțele balamalelor” */
export function workTitle(step: Pick<WorkStep, 'count' | 'd' | 'depth' | 'through' | 'face' | 'edge' | 'purpose' | 'own' | 'open' | 'below'>, locale: DrawingLocale = 'ro'): string {
  const t = WORK_TEXTS[locale], n = numbers(locale), purpose = isCupDowel(step.purpose, step.d, !!step.own) ? t.cupDowel : (step.own && t.own[step.purpose]) || t.purposes[step.purpose];
  /* un maner si o placuta au cate doua gauri */
  const one = step.count === 1 || (step.count === 2 && (step.purpose === 'HANDLE' || step.purpose === 'HINGE_PLATE'));
  const where = step.face === 'SUS' ? (step.below ? t.below : '') : t.inEdge(step.edge ? t.edge[step.edge] : t.drawingEdge[EDGE_OF[step.face]]);
  return capital([`${t.count(step.count)} ${t.size(step.count, n(step.d), step.through ? null : n(step.depth))}`, step.open ? t.open(step.count) : '', where, purpose ? purpose[one ? 0 : 1] : ''].filter(Boolean).join(', '));
}

/* cotele unui rand: cele la distante egale (de la cinci in sus) stranse, celelalte insirate, in ordinea lor */
function stretches(values: readonly number[], n: (x: number) => string): Stretch[] {
  const out: Stretch[] = [];
  let at = 0;
  for (const run of holeRuns(values)) {
    const own = values.slice(at, at + run.n);
    at += run.n;
    if (run.step !== null && run.n >= RUN_FROM) { out.push({ step: n(run.step), from: n(run.from), to: n(run.to), all: own.map(n), grid: run.step === GRID_MM }); continue; }
    const last = out[out.length - 1];
    if (last && 'values' in last) last.values.push(...own.map(n)); else out.push({ values: own.map(n) });
  }
  return out;
}
function lineText(line: HoleLine, step: Pick<WorkStep, 'left' | 'bottom' | 'heights'>, t: WorkTexts, n: (x: number) => string): string {
  const from = (axis: 'X' | 'Y'): string => (axis === 'X' ? (step.left ? t.edge[step.left] : t.drawingEdge.LEFT) : step.bottom ? t.edge[step.bottom] : t.drawingEdge.BOTTOM);
  const at = t.and(line.at.map(n)), middle = line.axis === 'Z' && line.at.every((z) => step.heights.some((h) => h.middle && h.mm === z));
  const common = line.axis === 'Z' ? (middle ? t.middle(at) : t.fromBelow(at)) : line.at.length > 1 ? t.onLines(at, from(line.axis)) : t.from(at, from(line.axis));
  const list = stretches(line.values, n), edge = from(line.along), [first] = list;
  if (list.length === 1) return `${common}, ${t.measured('values' in first ? t.at(t.and(first.values)) : t.run(first.step, first.from, first.to), edge)}`;
  /* mai multe insiruiri: intai de unde se masoara, apoi fiecare; cu acelasi pas, pasul se spune o data */
  const runs = list.flatMap((x) => ('values' in x ? [] : [x]));
  if (runs.length === list.length && runs.every((r) => r.step === runs[0].step)) return `${common}, ${t.runs(runs[0].step, edge, runs.map((r) => t.between(r.from, r.to)))}`;
  return `${common}, ${t.measuredFrom(edge, list.map((x) => ('values' in x ? t.at(t.and(x.values)) : t.run(x.step, x.from, x.to))))}`;
}
/** unde vin gaurile, cate un rand pentru fiecare linie: „la 37 mm de muchia din FAȚĂ, la 86, 118, 622 și 654 mm de muchia de SUS” */
export function workPlaces(step: Pick<WorkStep, 'lines' | 'left' | 'bottom' | 'heights'>, locale: DrawingLocale = 'ro'): string[] {
  const t = WORK_TEXTS[locale], n = numbers(locale);
  return step.lines.map((line) => lineText(line, step, t, n));
}
/** aceleasi cote, scurt, cu axele desenului: „Y 37: X 86, 118, 622, 654” */
export function workCoordinates(step: Pick<WorkStep, 'lines'>, locale: DrawingLocale = 'ro'): string[] {
  const t = WORK_TEXTS[locale], n = numbers(locale), join = (list: string[]) => list.join(list.some((x) => x.includes(',')) ? '; ' : ', ');
  return step.lines.map((l) => {
    const values = stretches(l.values, n).map((x) => ('values' in x ? join(x.values) : x.grid ? `${x.from} … ${x.to} (${t.step(x.step)})` : join(x.all))).join('; ');
    return l.axis === 'Z' ? `${l.along} ${values}` : `${l.axis} ${join(l.at.map(n))}: ${l.along} ${values}`;
  });
}

/* ------------------------------ ce trebuie stiut ------------------------------ */
/** un sfat si randurile (literele) la care se potriveste; `parts` = codurile pieselor, doar cand nu e valabil la toate cele de pe desen */
export interface ToldNote { note: WorkNote; marks: string[]; pairs?: string[]; parts?: string[]; /** cate piese are desenul */ of?: number }

/** sfaturile unui desen, adunate de la piesele care il au (`steps` = randurile fiecarei piese, in ordinea din `ids`): ce e valabil doar
    la unele dintre ele poarta codurile lor */
export function toldNotes(steps: readonly (readonly WorkStep[])[], ids: readonly string[]): ToldNote[] {
  return (steps[0] ?? []).flatMap((row, r) => {
    const same = new Map<string, { note: WorkNote; parts: string[]; pairs: string[] }>();
    steps.forEach((own, k) => {
      for (const note of own[r].notes) {
        const key = JSON.stringify(note.kind === 'ONLY_THIS_PART' ? note.kind : note), x = same.get(key) ?? { note, parts: [], pairs: [] };
        x.parts.push(ids[k]);
        if (note.kind === 'ONLY_THIS_PART' && !x.pairs.includes(note.pair)) x.pairs.push(note.pair);
        same.set(key, x);
      }
    });
    return [...same.values()].map(({ note, parts, pairs }): ToldNote => ({ note, marks: [row.mark], of: ids.length, ...(pairs.length ? { pairs } : {}), ...(parts.length < ids.length ? { parts } : {}) }));
  });
}
/** sfaturile unui desen, fara repetari: un fel de sfat e o singura propozitie, cu toate randurile lui */
export function workNotes(told: readonly ToldNote[], locale: DrawingLocale = 'ro', voice: WorkVoice = 'FORMAL'): string[] {
  const t = WORK_TEXTS[locale], n = numbers(locale), of = <C extends WorkNoteKind>(kind: C) => told.filter((x): x is ToldNote & { note: Extract<WorkNote, { kind: C }> } => x.note.kind === kind);
  const marks = (list: readonly ToldNote[]) => t.and([...new Set(list.flatMap((x) => x.marks))].sort((a, b) => a.length - b.length || (a < b ? -1 : 1)));
  const out: string[] = [];
  /* aceeasi pereche si aceleasi piese: o singura propozitie, cu toate literele */
  const groups = <T extends ToldNote>(list: T[], key: (x: T) => unknown): T[][] => {
    const m = new Map<string, T[]>();
    for (const x of list) { const k = JSON.stringify([x.parts ?? null, key(x)]); m.set(k, [...(m.get(k) ?? []), x]); }
    return [...m.values()];
  };
  for (const list of groups(of('ONLY_THIS_PART'), (x) => x.pairs ?? x.note.pair)) {
    const [{ parts, note, pairs = [note.pair], of: pieces = 1 }] = list;
    out.push(parts ? t.notes.onlyAt(marks(list), t.and(parts), pairs) : t.notes.onlyThisPart(marks(list), pieces, pairs));
  }
  const stops = of('STOP_COLLAR'), left = [...new Set(stops.map((x) => x.note.left))].sort((a, b) => a - b);
  if (stops.length) out.push(t.notes.stopCollar(left.map((l) => ({ marks: marks(stops.filter((x) => x.note.left === l)), left: n(l) })), voice));
  const scrap = of('TRY_ON_SCRAP');
  if (scrap.length) out.push(t.notes.tryOnScrap(marks(scrap), voice));
  for (const list of groups(of('COUNTERSINK'), (x) => [x.note.d, x.note.head, !!x.note.own])) {
    const [{ parts, note }] = list, text = t.notes.countersink(marks(list), n(note.d), note.head, voice, !!note.own);
    out.push(parts ? `${t.and(parts)}: ${text}` : text);
  }
  if (of('SCRAP_UNDER').length) out.push(t.notes.scrapUnder(voice));
  if (of('KEEP_SQUARE').length) out.push(t.notes.keepSquare(voice));
  return [...new Set(out)];
}
/** sfatul unui singur rand de pe desen, cu litera lui */
export const workNote = (step: Pick<WorkStep, 'mark'>, note: WorkNote, locale: DrawingLocale = 'ro', voice: WorkVoice = 'FORMAL'): string => workNotes([{ note, marks: [step.mark] }], locale, voice)[0] ?? '';

/* ------------------------------ taierea si cantul ------------------------------ */
const bandPlace = (b: BandWork, t: WorkTexts, n: (x: number) => string): string => {
  const named = b.edges.flatMap((e) => (e.side ? [t.edge[e.side]] : [])), bare = new Map<number, number>();
  for (const e of b.edges) if (!e.side) bare.set(e.mm, (bare.get(e.mm) ?? 0) + 1);
  return t.bands([...(named.length ? [t.edges(named)] : []), ...[...bare].map(([length, count]) => t.unnamed(count, n(length)))]);
};
type BandedPart = Pick<ProductionPart, 'edges' | 'frames' | 'length' | 'width' | 'codeKey'>;
/** „cant de 2 mm de jur împrejur”, „cant de 0,4 mm la muchia din FAȚĂ”; fara cant: „fără cant”. Grosimea adevarata vine din regulile
    firmei (`construction`); o piesa facuta dupa ele, fara regulile la indemana, isi spune doar felul cantului */
export function bandText(part: BandedPart, locale: DrawingLocale = 'ro', construction?: ConstructionRules | null): string {
  const t = WORK_TEXTS[locale], n = numbers(locale), bands = bandWords(part);
  const name = (b: BandWork): string => { const size = bandSize(b.band, isOwn(part), construction); return size === null ? t.bandKind[b.band][0] : t.band(n(size)); };
  return bands.length ? bands.map((b) => (b.around ? t.around(name(b)) : t.bandOn(name(b), bandPlace(b, t, n)))).join(', ') : t.noBand;
}
/** pe scurt, pentru un tabel cu „Cant (mm)” in capul coloanei: „2: de jur împrejur”, „0,4: FAȚĂ, SUS” */
export function bandShort(part: BandedPart, locale: DrawingLocale = 'ro', construction?: ConstructionRules | null): string[] {
  const t = WORK_TEXTS[locale], n = numbers(locale);
  const name = (b: BandWork): string => { const size = bandSize(b.band, isOwn(part), construction); return size === null ? t.bandKind[b.band][1] : n(size); };
  return bandWords(part).map((b) => {
    const bare = new Map<number, number>();
    for (const e of b.edges) if (!e.side) bare.set(e.mm, (bare.get(e.mm) ?? 0) + 1);
    return `${name(b)}: ${b.around ? t.shortAround : [...b.edges.flatMap((e) => (e.side ? [t.sides[e.side]] : [])), ...[...bare].map(([length, count]) => t.shortUnnamed(count, n(length)))].join(', ')}`;
  });
}
/** taierea, cantul si cota care iese, in ordinea in care se lucreaza: cu gaurirea la mijloc cand programele au cotele de taiere */
export function cutText(part: BandedPart & Pick<ProductionPart, 'cutLength' | 'cutWidth'>, programSize: 'FINISHED' | 'CUT', locale: DrawingLocale = 'ro', voice: WorkVoice = 'FORMAL', construction?: ConstructionRules | null): string {
  const t = WORK_TEXTS[locale], n = numbers(locale), size = (a: number, b: number) => `${n(a)} × ${n(b)}`;
  const grows = part.cutLength !== part.length || part.cutWidth !== part.width, banded = bandWords(part).length > 0;
  return `${[t.cut(size(part.cutLength, part.cutWidth), voice), programSize === 'CUT' && banded ? t.drill(voice) : '', bandText(part, locale, construction), grows ? t.after(size(part.length, part.width)) : ''].filter(Boolean).join('; ')}.`;
}

/* ------------------------------ burghiele ------------------------------ */
export interface DrillBitWords { d: string; where: string; depth: string; holes: number; purposes: string }
export function drillBitWords(bit: DrillBit, locale: DrawingLocale = 'ro'): DrillBitWords {
  const t = WORK_TEXTS[locale], n = numbers(locale);
  return { d: `Ø${n(bit.d)}`, where: t.bitWhere[bit.where], depth: t.bitDepth(bit.through ? null : n(bit.depth)), holes: bit.holes, purposes: [...new Set(bit.purposes.map((p) => (isCupDowel(p, bit.d, !!bit.own) ? t.cupDowelBits : (bit.own && t.ownBits[p]) || t.bitPurposes[p])))].join(', ') };
}
