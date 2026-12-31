/* Productie: program woodWOP 4.0 (.mpr) pentru centrele HOMAG / Weeke; il citesc si multe masini de gaurit pe sase fete.
   Un fisier = o asezare a placii pe masa; fata a doua e alt fisier. woodWOP are originea in coltul din stanga jos, X spre
   dreapta, Y in sus si ZA de la fata de jos, exact ca CncProgram: cotele trec neschimbate, fara nicio oglindire.
   Se scriu doar chei din descrierea HOMAG din 2006, gasite si in programe reale de productie; o gaura = un macro.
   Randurile se termina cu CR LF: fara CR, woodWOP deschide fara nicio eroare o placa straina.
   EXPERIMENTAL: niciun fisier scris aici nu a fost deschis in woodWOP si nu a rulat pe o masina.
   Doua profiluri: STANDARD (cel obisnuit) si WEEKE (forma programelor de pe Weeke / Excitech, la sfarsitul fisierului).

   Tot aici stau numerele, textul ASCII si randurile pentru operator, comune tuturor fisierelor de masina. */
import { START_MACHINE_RULES, type MachineRules } from '../export-rules';
import { purposeWord } from './drawing-texts';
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
  /* cum sunt scrise programele masinii firmei */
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
   Forma e luata dupa programe adevarate, care merg pe o masina cu sase fete (docs/23 §11): aceleasi chei, in aceeasi ordine si cu aceleasi
   valori, doua randuri goale inaintea fiecarei operatii. Doar forma: locul, diametrul si adancimea gaurilor vin din piesa.
   - antetul, variabilele l, w, t si sistemul de coordonate „A4”, pe care nu il foloseste nicio gaura, dar il are fiecare program;
   - cum e vazuta si asezata placa spune `lieOf` (programs.ts); gaurile fetei de jos sunt <131 UfluBohr>, in acelasi program;
   - in cant se intra mereu in sensul plus al coltului ales: stanga si jos din 00, dreapta din 01, sus din 03. Niciodata XM sau YM;
   - ordinea: gaurile de sus, cele din cant (stanga, jos, dreapta, sus), cele de dedesubt.
   Canalul nu are model: ramane <109>, ca la profilul obisnuit, iar cel de pe fata de jos nu se scrie (cnc.ts opreste piesa).
   Niciun fisier scris aici nu a rulat inca pe o masina. */
const WEEKE_HEAD = {
  VERSION: '4.0 Alpha', WW: '6.0.18', HP: '1', IN: '0', GX: '1', BFS: '1', GY: '0', GXY: '0', UP: '0', FM: '1', FW: '200', ZS: '20', HS: '0', OP: '1',
  MAT: 'WEEKE', DN: 'STANDARD', INCH: '0', VIEW: 'NOMIRROR', ANZ: '1', BES: '0', ENT: '0',
};
const WEEKE_SYSTEM = { NR: 'A4', XP: '0', XF: '1.0', YP: '0', YF: '1.0', ZP: '0', ZF: '1.0', D1: '0', KI: '90', D2: '0', MI: '0' };
/* randurile de la sfarsitul fiecarei gauri; MNM = numele operatiei, cu cuvintele de pe fisa: il vede omul in woodWOP */
const weekeTail = (kat: string, h: Pick<VerticalDrill, 'purpose' | 'd'>, ko = '00'): Record<string, string> => ({
  HP: '0', SP: '0', YVE: '0', WW: '', ASG: '2', KAT: kat, MNM: asciiText(purposeWord(h.purpose, h.d, true, 'ro'), 40), ORI: '', MX: '0', MY: '0', MZ: '0', MXF: '1', MYF: '1', MZF: '1', SYA: '0', SYV: '0', KO: ko,
});
const weekeVertical = (h: VerticalDrill, lz: number, throughMm: number): string[] => ['<102 \\BohrVert\\', ...pairs({
  XA: num(h.x), YA: num(h.y), BM: h.through ? 'LSL' : 'LS', TI: num(h.through ? lz + throughMm : h.depth), DU: num(h.d), AN: '1', MI: '0', S_: '2', AB: '32', WI: '0', ZT: '0', RM: '0', VW: '0',
  ...weekeTail('Bohren vertikal', h),
})];
const weekeBelow = (h: VerticalDrill): string[] => ['<131 \\UfluBohr\\', ...pairs({
  XA: num(h.x), YA: num(h.y), DU: num(h.d), WI: '90', TI: num(h.depth), AB: '32', F_: 'STANDARD', ...weekeTail('BohrenUnten', h),
})];
/* coltul din care se masoara gaura fiecarei muchii: 01 = dreapta jos, cu X spre stanga; 03 = stanga sus, cu Y in jos */
const WEEKE_EDGES: readonly TableEdge[] = ['LEFT', 'BOTTOM', 'RIGHT', 'TOP'];
const WEEKE_CORNER: Record<TableEdge, string> = { LEFT: '00', BOTTOM: '00', RIGHT: '01', TOP: '03' };
const weekeSide = (h: SideDrill, lx: number, ly: number): string[] => ['<103 \\BohrHoriz\\', ...pairs({
  MI: '0', XA: num(h.edge === 'RIGHT' ? lx - h.x : h.x), YA: num(h.edge === 'TOP' ? ly - h.y : h.y), ZA: num(h.z), DU: num(h.d), TI: num(h.depth), ANA: '20', BM: h.edge === 'LEFT' || h.edge === 'RIGHT' ? 'XP' : 'YP',
  AN: '1', AB: '32', BM2: 'STD', ZT: '0', RM: '0', VW: '0', ...weekeTail('Horizontalbohren', h, WEEKE_CORNER[h.edge]),
})];
function weekeProgram(program: CncProgram, p: MprProfile): string {
  const { lx, ly, lz } = program, [l, w, t] = [num(lx), num(ly), num(lz)], text = (rows: readonly string[]) => rows.join(CRLF);
  const front = [
    text(['[H', ...pairs(WEEKE_HEAD), `_BSX=${l}`, `_BSY=${w}`, `_BSZ=${t}`, ...['_FNX', '_FNY', '_RNX', '_RNY', '_RNZ'].map((k) => `${k}=0.000000`), `_RX=${l}`, `_RY=${w}`]),
    text(['[001', `l="${l}"`, 'KM="length"', `w="${w}"`, 'KM="width"', `t="${t}"`, 'KM="thickness"']),
    text(['[K', '<00 \\Koordinatensystem\\', ...pairs(WEEKE_SYSTEM)]),
    text(['<100 \\WerkStck\\', ...pairs({ LA: 'l', BR: 'w', DI: 't', FNX: '0', FNY: '0', AX: '0', AY: '0' })]),
  ];
  const work = [
    ...program.drills.filter((h) => !h.below).map((h) => weekeVertical(h, lz, p.throughMm)),
    ...program.grooves.map((g) => grooveMacro(g, program, p)),
    ...WEEKE_EDGES.flatMap((edge) => program.sideDrills.filter((h) => h.edge === edge)).map((h) => weekeSide(h, lx, ly)),
    ...program.drills.filter((h) => h.below).map(weekeBelow),
  ];
  return [front.join(CRLF + CRLF), ...work.map(text), '!'].join(CRLF + CRLF + CRLF) + CRLF;
}
