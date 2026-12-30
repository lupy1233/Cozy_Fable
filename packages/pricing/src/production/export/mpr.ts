/* Productie: program woodWOP 4.0 (.mpr) pentru centrele HOMAG / Weeke; il citesc si multe masini de gaurit pe sase fete.
   Un fisier = o asezare a placii pe masa; fata a doua e alt fisier. woodWOP are originea in coltul din stanga jos, X spre
   dreapta, Y in sus si ZA de la fata de jos, exact ca CncProgram: cotele trec neschimbate, fara nicio oglindire.
   Se scriu doar chei din descrierea HOMAG din 2006, gasite si in programe reale de productie; o gaura = un macro.
   Randurile se termina cu CR LF: fara CR, woodWOP deschide fara nicio eroare o placa straina.
   EXPERIMENTAL: niciun fisier scris aici nu a fost deschis in woodWOP si nu a rulat pe o masina.
   Doua profiluri: STANDARD (cel obisnuit) si WEEKE (dupa regulile masinii firmei, la sfarsitul fisierului).

   Tot aici stau numerele, textul ASCII si randurile pentru operator, comune tuturor fisierelor de masina. */
import { START_MACHINE_RULES, type MachineRules } from '../export-rules';
import type { CncProgram, ProgramGroove, SideDrill, TableEdge, VerticalDrill } from '../programs';

export interface CncMeta { partName: string; material: string; quantity: number; project?: string; comment?: string }

export const CRLF = '\r\n';

/* numar pentru fisierele de masina: punct zecimal, fara exponent, fara „-0”, fara zerouri la coada. O cota care nu e numar
   opreste exportul: mai bine fara fisier decat cu „NaN” in el */
export function num(value: number, digits = 3): string {
  if (!Number.isFinite(value)) throw new Error(`cota invalida in programul de masina: ${value}`);
  const f = 10 ** digits, r = Math.round(value * f) / f;
  return r === 0 ? '0' : String(r);
}

const PLAIN: Record<string, string> = { '\u2013': '-', '\u2014': '-', '\u2019': "'", '\u00d7': 'x', '\u00d8': 'D', '\u00f8': 'd', '\u00df': 'ss', '\u00b0': ' grade' };
/* text ASCII pe un rand: fara diacritice, ghilimele si bara inversa (inchid valoarea sau incep un comentariu) */
export function asciiText(text: string, max = 80): string {
  return String(text ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7e]/g, (c) => PLAIN[c] ?? ' ').replace(/["\\]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();
}
export const partTitle = (program: CncProgram, meta: CncMeta, max = 60): string => asciiText(`${program.partId} ${meta.partName}`, max);

/* cum se aseaza placa pe masa: rand de text in toate formatele care au loc pentru text (CIX si KDT nu au) */
export const placementText = (p: CncProgram): string => `Fata ${p.faceUp} in sus; la stanga muchia ${p.edges.LEFT}, jos muchia ${p.edges.BOTTOM}`;

/* randurile pentru operator, cele care conteaza la masa intai: piesa si fata, cum se intoarce placa, observatia (poate avea mai
   multe randuri), apoi materialul si proiectul */
export function operatorLines(program: CncProgram, meta: CncMeta): string[] {
  const title = partTitle(program, meta), lines = title ? [`${title}, fata ${program.side} din ${program.sides}`] : [];
  if (program.side === 2) lines.push(program.flip === 'LONG' ? 'Se intoarce peste latura lunga, stanga ramane stanga' : 'Se intoarce stanga-dreapta, aceeasi muchie la opritor');
  const material = asciiText(meta.material, 60), project = asciiText(meta.project ?? '');
  lines.push(...(meta.comment ?? '').split(/\r?\n/).map((text) => asciiText(text)).filter(Boolean));
  if (material) lines.push(`${material}, ${num(meta.quantity, 0)} buc`);
  if (project) lines.push(project);
  return lines;
}

/* formatele fara un semn documentat pentru „pana dincolo” primesc adancimea = grosimea placii (+ depasirea din setari) */
export function throughNote(program: CncProgram, extraMm: number): string[] {
  return extraMm > 0 || !program.drills.some((h) => h.through) ? []
    : ['Găurile de trecere au adâncimea exact cât placa: verificați pe o placă de probă că ies complet pe partea cealaltă.'];
}

/* la mijlocul grosimii nu conteaza de pe ce fata masoara masina inaltimea gaurii din muchie; in rest, da */
export const offCentreSides = (program: CncProgram): boolean => program.sideDrills.some((h) => Math.abs(h.z - program.lz / 2) > 0.3);

/* canalul de la capatul mic la cel mare al axei; un capat e deschis cand iese din placa */
export interface GrooveRun { alongX: boolean; x0: number; y0: number; x1: number; y1: number; openStart: boolean; openEnd: boolean }
export function grooveRun(g: ProgramGroove, lx: number, ly: number): GrooveRun {
  const alongX = Math.abs(g.x1 - g.x0) >= Math.abs(g.y1 - g.y0);
  const keep = alongX ? g.x0 <= g.x1 : g.y0 <= g.y1;
  const [x0, y0, x1, y1] = keep ? [g.x0, g.y0, g.x1, g.y1] : [g.x1, g.y1, g.x0, g.y0];
  const EPS = 0.05;
  return { alongX, x0, y0, x1, y1, openStart: (alongX ? x0 : y0) <= EPS, openEnd: alongX ? x1 >= lx - EPS : y1 >= ly - EPS };
}

/* pentru formatele unde nu stim ce scula taie: la capatul oprit in placa, panza sau freza poate trece de cota */
export const stoppedNote = (program: CncProgram): string[] => (program.grooves.some((g) => { const r = grooveRun(g, program.lx, program.ly); return !r.openStart || !r.openEnd; })
  ? ['Canalul se oprește în placă: verificați pe o placă de probă cât trece scula dincolo de capăt.'] : []);

/* capetele mutate in lungul canalului: `out` = cat iese scula din placa la un capat deschis, `back` = cat se retrage la unul inchis
   (o freza cat latimea canalului se opreste cu jumatate din latime mai devreme, altfel ar taia dincolo de capat) */
export function grooveEnds(r: GrooveRun, out: number, back: number): GrooveRun {
  const length = Math.hypot(r.x1 - r.x0, r.y1 - r.y0) || 1, ux = (r.x1 - r.x0) / length, uy = (r.y1 - r.y0) / length;
  const a = r.openStart ? -out : back, b = r.openEnd ? out : -back;
  return { ...r, x0: r.x0 + a * ux, y0: r.y0 + a * uy, x1: r.x1 + b * ux, y1: r.y1 + b * uy };
}

/* ------------------------------ woodWOP ------------------------------ */
export interface MprProfile {
  /* numarul panzei cu care se taie canalul (cheia T_); null = o alege woodWOP */
  grooveTool: string | null;
  /* cum scrie programele masina firmei; WEEKE e neverificat pe masina */
  dialect: MachineRules['dialect'];
  /* doar la WEEKE: cu cat trece burghiul de placa la gaurile strapunse */
  throughMm: number;
}
export const DEFAULT_MPR_PROFILE: MprProfile = { grooveTool: null, dialect: 'STANDARD', throughMm: START_MACHINE_RULES.throughMm };

/* BM = incotro MERGE burghiul: „XP” intra prin muchia din stanga */
const DIRECTION: Record<TableEdge, string> = { LEFT: 'XP', RIGHT: 'XM', BOTTOM: 'YP', TOP: 'YM' };
const pairs = (values: Record<string, string>): string[] => Object.entries(values).map(([k, v]) => `${k}="${v}"`);

function verticalMacro(h: VerticalDrill, lz: number): string[] {
  /* trecerea: LSL cu TI = grosimea placii; modul iese singur prin placa */
  return ['<102 \\BohrVert\\', ...pairs({
    XA: num(h.x), YA: num(h.y), TI: num(h.through ? lz : h.depth), DU: num(h.d), BM: h.through ? 'LSL' : 'LS', S_: '2', AN: '1', AB: '0', WI: '0',
  })];
}
function sideMacro(h: SideDrill): string[] {
  return ['<103 \\BohrHoriz\\', ...pairs({ XA: num(h.x), YA: num(h.y), ZA: num(h.z), DU: num(h.d), TI: num(h.depth), BM: DIRECTION[h.edge], AN: '1', AB: '0' })];
}
function grooveMacro(g: ProgramGroove, program: CncProgram, profile: MprProfile): string[] {
  const r = grooveRun(g, program.lx, program.ly);
  /* pe linia de centru (NOWRK), ca sa nu depinda de partea corectiei. MOD0 = adancime plina la capete, panza iese din placa;
     MOD1 = canalul se opreste la capete, ultima bucata ramane mai putin adanca */
  return ['<109 \\Nuten\\', ...pairs({
    XA: num(r.x0), YA: num(r.y0), WI: '0', XE: num(r.x1), YE: num(r.y1), NB: num(g.width), RK: 'NOWRK', EM: r.openStart && r.openEnd ? 'MOD0' : 'MOD1',
    AD: '0', TI: num(g.depth), TV: '0', MV: 'GL', XY: '80', MN: 'GL', BL: '0', OP: '0', AN: '0', S_: 'STANDARD', F_: 'STANDARD',
    ...(profile.grooveTool ? { T_: asciiText(profile.grooveTool, 12) } : {}),
  })];
}

export function mprProgram(program: CncProgram, meta: CncMeta, profile: Partial<MprProfile> = {}): string {
  const p: MprProfile = { ...DEFAULT_MPR_PROFILE, ...profile };
  if (p.dialect === 'WEEKE') return weekeProgram(program, p);
  const { lx, ly, lz } = program;
  const size = [lx, ly, lz].map((v) => Number(num(v)).toFixed(6)), lines = operatorLines(program, meta);
  const blocks: string[][] = [
    ['[H', ...pairs({ VERSION: '4.0 Alpha', INCH: '0', OP: '0', FM: '1', FW: '700', VIEW: 'NOMIRROR' }), `_BSX=${size[0]}`, `_BSY=${size[1]}`, `_BSZ=${size[2]}`],
    ['<100 \\WerkStck\\', ...pairs({ LA: num(lx), BR: num(ly), DI: num(lz), FNX: '0', FNY: '0', AX: '0', AY: '0' })],
    ...(lines.length ? [['<101 \\Kommentar\\', ...lines.map((text) => `KM="${text}"`)]] : []),
    ...program.drills.map((h) => verticalMacro(h, lz)),
    ...program.sideDrills.map(sideMacro),
    ...program.grooves.map((g) => grooveMacro(g, program, p)),
  ];
  return mprText(blocks);
}
/* un rand gol intre blocuri, „!” la sfarsit */
const mprText = (blocks: readonly string[][]): string => blocks.map((b) => b.join(CRLF)).join(CRLF + CRLF) + CRLF + '!' + CRLF;

/* ce trebuie sa stie omul despre fisierul acesta (nu despre format in general) */
export function mprWarnings(program: CncProgram, _profile: Partial<MprProfile> = {}): string[] {
  const out: string[] = [];
  if (!program.grooves.length) return out;
  const runs = program.grooves.map((g) => grooveRun(g, program.lx, program.ly));
  out.push('Canalul se taie cu discul: pânza trebuie să fie cel mult cât lățimea canalului.');
  if (runs.some((r) => !r.openStart || !r.openEnd)) out.push('Canalul care se oprește în placă nu are adâncimea întreagă la capete; terminați capetele cu mâna sau cu freza.');
  if (runs.some((r) => !r.alongX)) out.push('Canalul merge pe lățimea plăcii; multe centre taie cu discul numai pe lungime.');
  return out;
}

/* ------------------------------ profilul WEEKE ------------------------------
   Dupa regulile masinii firmei (docs/23 §11): placa scrisa cu variabilele l, w, t; gaurile din capatul din DREAPTA masurate de la el,
   in sistemul 01 (originea dreapta jos, X spre stanga), deci tot „XP” si niciodata „XM”; gaura strapunsa trece de placa; gaurile fetei
   de jos (`below`) se dau de dedesubt, in acelasi program. Cheile sunt din descrierea HOMAG din 2006, regulile sunt ale firmei; fara
   niciun program-mostra de la ea: NEVERIFICAT PE MASINA. Canalul de pe fata de jos nu se scrie (cnc.ts opreste piesa). */
const WEEKE_DIRECTION: Record<TableEdge, string> = { ...DIRECTION, RIGHT: 'XP' };
function weekeVertical(h: VerticalDrill, lz: number, throughMm: number): string[] {
  return ['<102 \\BohrVert\\', ...pairs({
    XA: num(h.x), YA: num(h.y), BM: h.through ? 'LSL' : h.below ? 'LSU' : 'LS', TI: num(h.through ? lz + throughMm : h.depth), DU: num(h.d), AN: '1', MI: '0', AB: '0', WI: '0', S_: '2', KO: '00',
  })];
}
function weekeSide(h: SideDrill, lx: number): string[] {
  const right = h.edge === 'RIGHT';
  return ['<103 \\BohrHoriz\\', ...pairs({
    XA: num(right ? lx - h.x : h.x), YA: num(h.y), ZA: num(h.z), DU: num(h.d), TI: num(h.depth), BM: WEEKE_DIRECTION[h.edge], AN: '1', AB: '0', KO: right ? '01' : '00',
  })];
}
function weekeProgram(program: CncProgram, p: MprProfile): string {
  const { lx, ly, lz } = program, size = [lx, ly, lz].map((v) => Number(num(v)).toFixed(6));
  return mprText([
    ['[H', ...pairs({ VERSION: '4.0 Alpha', INCH: '0', OP: '0', FM: '1', FW: '700', MAT: 'WEEKE', VIEW: 'NOMIRROR' }), `_BSX=${size[0]}`, `_BSY=${size[1]}`, `_BSZ=${size[2]}`],
    ['[001', `l="${num(lx)}"`, 'KM="Lungimea pe X"', `w="${num(ly)}"`, 'KM="Latimea pe Y"', `t="${num(lz)}"`, 'KM="Grosimea"'],
    ['<100 \\WerkStck\\', ...pairs({ LA: 'l', BR: 'w', DI: 't', FNX: '0', FNY: '0', AX: '0', AY: '0' })],
    ...program.drills.map((h) => weekeVertical(h, lz, p.throughMm)),
    ...program.sideDrills.map((h) => weekeSide(h, lx)),
    ...program.grooves.map((g) => grooveMacro(g, program, p)),
  ]);
}
