/* Productie: documentele tiparite (HTML pentru PDF), construite in workerul motorului. Fara preturi si fara client.
   Reguli: orice text venit din proiect trece prin `esc`; doar caractere din fontul documentelor (fara sageti, ≤, ≥, ✓);
   marimea colii vine din `@page`, iar culorile raman citibile pe o imprimanta alb-negru. */
import { PricingInputError } from '../../errors';
import { labelSequence, type LabelOrder, type LabelPlace } from '../label-order';
import { firstPlacement, programPartEdges, programsFor, type CncProgram, type TableEdge } from '../programs';
import type { ProductionRules } from '../rules';
import { assemblySteps, TALL_MM, type AssemblyJoin, type AssemblyNote, type AssemblyTitle } from '../steps';
import type {
  CutMaterialPlan, CutPlan, CutSheet, EdgeBand, EdgeBands, HardwareItem, HardwareKind, HolePurpose, ProductionCabinet, ProductionIssue, ProductionMaterial, ProductionModel, ProductionPart, ProductionResult, SupportLevel,
} from '../types';
import { blockedParts } from '../validate';
import { drillBits, GENERAL_WORK_NOTES, isGeneralNote, programWork, type GeneralWorkNote } from '../work';
import { cutSheetSvg } from './cut-drawing';
import { CUT_SIZE_ISSUE_CODES, cutLines, cutSizeNotes } from './cut-files';
import { edgeWords, faceUpLabel, holeSymbolSvg, holeTable, mirrorPairOf, mm, partDrawingSvg, textWidth, wrapText } from './drawing';
import { DRAWING_TEXTS } from './drawing-texts';
import { assemblyStepSvgs, cabinetFrontSvg, cabinetIsometricSvg, partNumber } from './isometric';
import { bandShort, bandText, cutText, drillBitWords, toldNotes, workCoordinates, workNotes, workPlaces, workTitle } from './work-texts';

/* doar numarul proiectului, niciodata titlul: poate avea numele clientului, iar fisele ajung si la alte firme (debitarea) */
export interface ProductionDocumentInfo {
  projectNumber: string;
  versionNo: number | null;
  day: string;                    // AAAA-LL-ZZ, ziua versiunii la Bucuresti
  companyName: string;
  logoDataUri?: string | null;
}

const esc = (v: unknown): string => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
/* textul din subsolul paginii sta intr-un sir CSS: doar litere, cifre si cateva semne */
const cssText = (s: string): string => s.replace(/[^\p{L}\p{N} .,_/-]/gu, '').slice(0, 60);
const day = (iso: string): string => iso.slice(0, 10).split('-').reverse().join('.');
const percent = (x: number): string => `${Math.round(x * 100)} %`;
/* „12 piese”, dar „24 de piese” */
const many = (n: number, one: string, few: string): string => (n === 1 ? `1 ${one}` : `${n} ${n === 0 || (n % 100 >= 1 && n % 100 <= 19) ? '' : 'de '}${few}`);
const thousands = (n: number): string => String(Math.round(n)).replace(/\B(?=(\d{3})+$)/g, '.');
const list = (codes: string[], max = 24): string => (codes.length > max ? `${codes.slice(0, max).join(', ')} și încă ${codes.length - max}` : codes.join(', '));
const versionText = (info: ProductionDocumentInfo): string => (info.versionNo === null ? 'ciornă' : `versiunea ${info.versionNo}`);
/* logo-ul intra doar ca imagine incorporata: pagina nu cere nimic de pe retea */
const logo = (info: ProductionDocumentInfo): string => (info.logoDataUri && /^data:image\/(png|jpeg|webp|svg\+xml);base64,[A-Za-z0-9+/=]+$/.test(info.logoDataUri) ? `<img class="logo" src="${info.logoDataUri}" alt="">` : '');

/* piesa cu cantul fiecarei laturi; linia groasa = cant de 2 mm, linia subtire = 0,4 mm. In tabele: lungimea pe orizontala si
   muchia L1 jos; pe eticheta: exact cum sta placa pe masa la primul program */
const byLength = (e: EdgeBands): Record<TableEdge, EdgeBand> => ({ BOTTOM: e.L1, TOP: e.L2, LEFT: e.W1, RIGHT: e.W2 });
function edgeIcon(bands: Record<TableEdge, EdgeBand>, width: number, words?: Partial<Record<TableEdge, string>>, stop?: [string, string]): string {
  const h = width * (words ? 0.52 : 0.62), pad = words ? width * 0.13 : 2.5, x0 = pad, y0 = pad, x1 = width - pad, y1 = h - pad, thick = width > 60 ? 3.4 : 2.4, thin = width > 60 ? 1.3 : 1;
  const side = (band: string, a: number, b: number, c: number, d: number) => (band ? `<path d="M${a} ${b}L${c} ${d}" stroke="#000" stroke-width="${band === '2' ? thick : thin}"/>` : '');
  const word = (t: string | undefined, x: number, y: number, turn = false) => (t ? `<text x="${x}" y="${y}" font-size="${width * 0.085}" text-anchor="middle" dominant-baseline="central"${turn ? ` transform="rotate(-90 ${x} ${y})"` : ''}>${esc(t)}</text>` : '');
  return `<svg class="edges" width="${width}" height="${h}" viewBox="0 0 ${width} ${h}"><rect x="${x0}" y="${y0}" width="${x1 - x0}" height="${y1 - y0}" fill="#fff" stroke="#9a9a9a" stroke-width="0.6"/>`
    + side(bands.TOP, x0, y0, x1, y0) + side(bands.BOTTOM, x0, y1, x1, y1) + side(bands.LEFT, x0, y0, x0, y1) + side(bands.RIGHT, x1, y0, x1, y1)
    + (words ? word(words.TOP, width / 2, pad * 0.45) + word(words.BOTTOM, width / 2, h - pad * 0.45) + word(words.LEFT, pad * 0.45, h / 2, true) + word(words.RIGHT, width - pad * 0.45, h / 2, true) : '')
    + (stop ? `<rect x="${x0 + 5}" y="${y0 + 2.6}" width="${x1 - x0 - 10}" height="${y1 - y0 - 5.2}" fill="#000"/>${stop.map((t, i) => `<text x="${width / 2}" y="${h / 2 + (i ? 4.6 : -4.6)}" font-size="8.2" font-weight="600" fill="#fff" text-anchor="middle" dominant-baseline="central">${esc(t)}</text>`).join('')}` : '')
    + '</svg>';
}

const BASE_CSS = `
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; background: #fff; }
body { font-family: Inter, Arial, Helvetica, sans-serif; font-size: 9.5pt; line-height: 1.4; color: #111; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
h1 { font-size: 20pt; margin: 0 0 1mm; font-weight: 600; letter-spacing: -0.01em; }
h2 { font-size: 13pt; margin: 0 0 2mm; font-weight: 600; }
h3 { font-size: 10.5pt; margin: 5mm 0 1.5mm; font-weight: 600; break-after: avoid; }
p { margin: 0 0 2mm; }
svg { display: block; }
table { width: 100%; border-collapse: collapse; font-size: 8.5pt; }
th, td { padding: 1.2mm 1.6mm; text-align: left; vertical-align: middle; border-bottom: 0.25mm solid #cfcac2; }
th { font-weight: 600; background: #f3efe8; }
thead { display: table-header-group; }
tr { break-inside: avoid; }
.n { text-align: right; white-space: nowrap; }
.nw { white-space: nowrap; }
.soft { color: #555; }
b, .b { font-weight: 600; }`;

/* ------------------------------ fisele de productie ------------------------------ */
const SUPPORT: Record<SupportLevel, string> = { FULL: 'complet', PARTIAL: 'parțial', CUT_ONLY: 'doar debitare' };
const HARDWARE: Record<HardwareKind, string> = {
  CAM: 'Excentric', CAM_BOLT: 'Bolț de excentric', CONFIRMAT: 'Șurub confirmat', DOWEL: 'Diblu', SHELF_PIN: 'Suport de poliță', HINGE: 'Balama', HINGE_PLATE: 'Plăcuță de balama',
  RUNNER: 'Glisieră', HANDLE: 'Mâner', LEG: 'Picior', RAIL: 'Bară de haine', LIFT: 'Mecanism de ridicare', HANGER: 'Agățătoare',
};
const VARIANT: Record<string, string> = { FULL: 'aplicată', HALF: 'semiaplicată', INSET: 'încastrată' };

/* cat incape pe coala A4 din `@page`, px */
const FULL_PX = 718, PAGE_PX = 1031;
const SHEETS_CSS = `
.page { break-before: page; }
.top { display: flex; justify-content: space-between; align-items: flex-start; gap: 8mm; border-bottom: 0.5mm solid #111; padding-bottom: 4mm; margin-bottom: 5mm; }
.logo { max-height: 16mm; max-width: 55mm; }
.company { font-size: 11pt; font-weight: 600; text-align: right; }
.note { border: 0.35mm solid #111; padding: 2.5mm 3.5mm; margin: 0 0 5mm; font-size: 9pt; }
.tiles { display: flex; gap: 3mm; margin: 0 0 5mm; }
.tiles div { flex: 1; background: #f3efe8; padding: 2.5mm 3mm; font-size: 8pt; }
.tiles b { display: block; font-size: 15pt; line-height: 1.2; }
.issue { padding: 1.2mm 0 1.2mm 3mm; border-left: 0.9mm solid #bbb; margin: 0 0 1.5mm; break-inside: avoid; font-size: 8.8pt; }
.issue.ERROR { border-color: #b3261e; } .issue.WARN { border-color: #c77700; }
.head { display: flex; justify-content: space-between; align-items: baseline; gap: 6mm; border-bottom: 0.35mm solid #111; padding-bottom: 1.5mm; margin-bottom: 3mm; }
.head h2 { margin: 0; }
.board svg { width: 100%; height: auto; }
.pieces { columns: 2; column-gap: 8mm; margin-top: 3mm; font-size: 8.3pt; }
.pieces div { display: flex; gap: 2mm; align-items: center; break-inside: avoid; border-bottom: 0.2mm solid #d9d4cb; padding: 0.7mm 0; }
.pieces .code { font-weight: 600; min-width: 14mm; } .pieces .name { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.views { display: flex; gap: 4mm; align-items: flex-end; justify-content: space-between; margin-bottom: 3mm; break-inside: avoid; }
.cols { display: flex; gap: 8mm; break-inside: avoid; } .cols > div { flex: 1; }
.pair, .full { break-inside: avoid; margin: 0 0 6mm; }
.pair { display: grid; grid-template-columns: 1fr 1fr; column-gap: 5mm; }
/* un desen mai inalt decat pagina se micsoreaza cat sa ramana intreg pe ea (sub randul cu codul lui) */
.draw svg { width: 100%; height: auto; max-height: 258mm; }
.draw .tag { display: flex; gap: 3mm; align-items: baseline; font-size: 8.5pt; border-top: 0.35mm solid #111; padding-top: 1.5mm; margin-bottom: 1mm; }
.draw .tag b { font-size: 11pt; }
.work { margin-top: 1mm; font-size: 8.3pt; line-height: 1.32; }
.work p { margin: 0 0 0.8mm; } .work .cut { font-size: 8.8pt; } .work .must { font-weight: 600; margin: 1mm 0 0; }
.work table { font-size: 8.3pt; border-top: 0.25mm solid #111; }
.work td { padding: 0.7mm 0 0.8mm; vertical-align: top; } .work .mark { width: 11.5mm; font-size: 9pt; font-weight: 600; white-space: nowrap; }
.work .mark .sign { display: inline-block; width: 6.2mm; height: 4.8mm; margin-left: 0.8mm; vertical-align: -1.1mm; }
.work .xy { color: #666; font-size: 7.3pt; }
.keep { break-inside: avoid; } .keep h3 { margin-top: 4mm; } .keep td, .keep th { padding: 0.6mm 1.6mm; }
.parts td, .parts th { padding: 1.1mm; } .parts th:nth-child(2) { width: 17%; } .parts .mat { font-size: 7.8pt; }
.bands { display: flex; align-items: center; gap: 1.1mm; font-size: 7.2pt; line-height: 1.15; } .bands svg { flex: none; }
.steps { display: grid; grid-template-columns: repeat(3, 1fr); gap: 5mm 6mm; }
.step { break-inside: avoid; border-top: 0.25mm solid #cfcac2; padding-top: 1.5mm; }
.step svg { width: 100%; height: auto; max-height: var(--picture, none); }
.step h4 { margin: 1mm 0 0.8mm; font-size: 9.2pt; font-weight: 600; line-height: 1.25; } .step p { margin: 0 0 0.8mm; font-size: 8.2pt; line-height: 1.3; }`;

/* ------------------------------ montajul pas cu pas ------------------------------ */
/* aceiasi pasi ca in pagina (steps.ts), cu textele hartiei: aici se vorbeste cu „dumneavoastra” */
const STEP_TITLES: Record<AssemblyTitle, string> = {
  PREPARE: 'Pregătiți plăcile pe masă', FRAME: 'Începeți carcasa pe laterala din stânga', FRAME_DESK: 'Prindeți traversa între picioare', CLOSE: 'Închideți carcasa cu laterala din dreapta',
  CLOSE_DESK: 'Prindeți blatul de picioare', BACK: 'Puneți spatele', FEET: 'Puneți picioarele și plinta', FEET_LEGS: 'Puneți picioarele', FEET_PLINTH: 'Puneți plinta',
  INSIDE: 'Puneți polițele', INSIDE_RAIL: 'Puneți bara de haine', INSIDE_BOTH: 'Puneți polițele și bara de haine', DRAWERS: 'Montați cutiile sertarelor', DRAWER_FRONTS: 'Prindeți fronturile sertarelor',
  DOORS: 'Puneți ușile', DOORS_FLAP: 'Puneți clapeta', FINISH: 'Puneți restul pieselor', FINISH_HANDLES: 'Puneți mânerele', LOOSE: 'Piesele, la locul lor',
};
/* {mm} = cota din params */
const STEP_NOTES: Record<AssemblyNote, string> = {
  MIRRORED_SIDES: 'Laterala din stânga și cea din dreapta sunt în oglindă: nu le încurcați.', DIVIDER_FIRST: 'Prindeți întâi despărțitorul de plăcile de sus și de jos, abia apoi laterala.',
  SHELF_BETWEEN_DIVIDERS: 'Prindeți întâi polița fixă dintre despărțitori, apoi plăcile de sus și de jos, abia apoi laterala.',
  TOP_FACE_DOWN: 'Lucrați cu blatul întors, cu fața în jos.',
  DOWELS_DRY: 'Diblurile se pun fără adeziv, ca să se poată desface corpul.', DOWELS_GLUE: 'Puneți adeziv la dibluri: îmbinarea nu se mai desface.',
  JOINTS_BY_HAND: 'O parte din îmbinări nu sunt în program: se fac pe loc.', TIGHTEN_CAMS: 'Strângeți excentricele abia acum, când toate plăcile stau la locul lor.',
  CHECK_DIAGONALS: 'Măsurați ambele diagonale înainte să fixați spatele. Dacă diferă cu peste 1 mm, împingeți pe cea lungă până sunt egale.', HANG_ON_WALL: 'Agățați corpul pe perete înainte să puneți polițele și ușile.',
  FIX_TO_WALL: 'Corp înalt: prindeți-l de perete, ca să nu se răstoarne.', SHELVES_BY_HAND: 'Polițele nu au suporți în program: potriviți-le la montaj.',
  BOX_JOINT_BY_HAND: 'Cutiile au doar plăcile tăiate: îmbinarea lor nu e în program.', BOX_SYSTEM_SHEET: 'Lateralele metalice țin de sistemul ales: urmați fișa lui.',
  EVEN_GAPS: 'Potriviți rosturile înainte să strângeți fronturile.', SLIDING_TRACKS: 'Șinele nu sunt în desen: montați-le după fișa sistemului.', CORNER_DOORS: 'Ușile pliante ale colțului se potrivesc la montaj.',
  HINGE_NO_PLATE: 'Unele balamale nu au placă în dreptul lor: vedeți avertizările corpului.', LIFT_TEMPLATE: 'Ridicătorul clapetei se pune după șablonul producătorului.',
  ADJUST_HINGES: 'Reglați balamalele la sfârșit, până sunt rosturile egale.', END_PANELS_LAST: 'Panourile de capăt se pun la urmă: ascund capetele confirmatelor.',
  TEMPLATE: 'O parte din feronerie nu are găuri în program: se pune după șablon.', NO_JOINTS: 'Îmbinările acestui mobilier nu sunt în program: le alege firma.',
  PLATES_FLUSH: 'Muchiile din față la nivel, plăcile în cleme, abia apoi șuruburile.', SCREWS_FLUSH: 'Confirmatele: turație mică, opriți când capul e la nivel. Strânse prea tare, crapă placa.',
  BACK_CORNERS_FIRST: 'Fixați întâi spatele la cele patru colțuri, apoi restul.', FEET_HEIGHT: 'Reglați toate picioarele la {mm} mm.', PLINTH_AFTER_FEET: 'Plinta se pune după ce corpul stă drept pe picioare.',
  PINS_LEVEL: 'Suporții unei polițe stau toți la aceeași înălțime; polița trebuie să se sprijine pe fiecare.',
  FIX_BEFORE_DOORS: 'Corp îngust: prindeți-l de perete sau de corpul vecin înainte de uși. Cu ușa deschisă se poate răsturna.', TOP_HINGE_FIRST: 'Prindeți întâi balamaua de sus, apoi pe celelalte.',
  BACK_SCREW_STEP: 'Puneți șuruburile spatelui din {mm} în {mm} mm, cam {n} de jur împrejur.', WORKTOP_FROM_BELOW: 'Blatul se prinde de dedesubt, prin traversele de sus.', COUNTERSINK: 'Teșiți găurile confirmatelor la Ø{mm}, pe fața în care intră capul.',
};
/* un corp care nu e inalt ajunge aici doar prin regula firmei (hand.wallFixFromMm) */
const LOW_TO_WALL = 'Prindeți corpul de perete, ca să nu se răstoarne.';
const STEP_HARDWARE: Record<HardwareKind, [string, string]> = {
  CAM: ['excentric', 'excentrice'], CAM_BOLT: ['bolț de excentric', 'bolțuri de excentric'], CONFIRMAT: ['confirmat', 'confirmate'], DOWEL: ['diblu', 'dibluri'], SHELF_PIN: ['suport de poliță', 'suporți de poliță'],
  HINGE: ['balama', 'balamale'], HINGE_PLATE: ['plăcuță de balama', 'plăcuțe de balama'], RUNNER: ['pereche de glisiere', 'perechi de glisiere'], HANDLE: ['mâner', 'mânere'], LEG: ['picior', 'picioare'],
  RAIL: ['bară de haine', 'bare de haine'], LIFT: ['ridicător', 'ridicătoare'], HANGER: ['agățător de perete', 'agățători de perete'],
};
/* cine cu cine se prinde: „2 confirmate prin 01 în 03”, „câte 1 excentric prinde 04 și 05 de 01, cu câte 1 diblu alături”. Perechile
   prinse la fel se spun o singura data */
function joinsText(joins: readonly AssemblyJoin[]): string {
  const pairs = new Map<string, { from: string; into: string; main?: AssemblyJoin; dowels: number }>();
  for (const j of joins) {
    const key = `${j.from}|${j.into}`, p = pairs.get(key) ?? { from: partNumber(j.from), into: partNumber(j.into), dowels: 0 };
    if (j.kind === 'DOWEL') p.dowels += j.count; else p.main = j;
    pairs.set(key, p);
  }
  /* intai aceeasi placa de pornire, apoi aceleasi placi de sosire */
  interface Group { kind: AssemblyJoin['kind']; count: number; dowels: number; from: string[]; into: string[] }
  const join = (list: Group[], key: (g: Group) => string, add: (a: Group, b: Group) => void): Group[] => {
    const out = new Map<string, Group>();
    for (const g of list) { const k = [g.kind, g.count, g.dowels, key(g)].join('|'), same = out.get(k); if (same) add(same, g); else out.set(k, g); }
    return [...out.values()];
  };
  const single = [...pairs.values()].map(({ from, into, main, dowels }): Group => ({ kind: main?.kind ?? 'DOWEL', count: main?.count ?? dowels, dowels: main ? dowels : 0, from: [from], into: [into] }));
  const groups = join(join(single, (g) => g.from.join(), (a, b) => { a.into.push(...b.into); }), (g) => g.into.join(), (a, b) => { a.from.push(...b.from); });
  const and = (x: string[], word = ''): string => (x.length < 2 ? x.join('') : `${x.slice(0, -1).join(`, ${word}`)} și ${word}${x[x.length - 1]}`);
  return groups.map(({ kind, count, dowels, from, into }) => {
    const more = from.length * into.length > 1 ? 'câte ' : '', what = `${more}${many(count, ...STEP_HARDWARE[kind])}`, beside = dowels ? `, cu ${more}${many(dowels, ...STEP_HARDWARE.DOWEL)} alături` : '';
    return (kind === 'CONFIRMAT' ? `${what} prin ${and(from, 'prin ')} în ${and(into, 'în ')}` : kind === 'CAM' ? `${what} ${count === 1 ? 'prinde' : 'prind'} ${and(into)} de ${and(from, 'de ')}` : `${what} din ${and(from, 'din ')} în ${and(into, 'în ')}`) + beside;
  }).join('; ');
}
/* o pagina in plus la fiecare corp: la proiectele mari documentul ar iesi prea incet, deci acolo montajul ramane pe ecran */
export const STEP_PAGES_MAX = 60;

function stepsHtml(model: ProductionModel, c: ProductionCabinet, rules: ProductionRules): string {
  const steps = assemblySteps(model, c.id, rules);
  /* un singur pas (piese fara imbinari in program) nu are ce arata in plus fata de pagina corpului */
  if (steps.length < 2) return '';
  const pictures = attempt(() => assemblyStepSvgs(model, c.id, steps, { widthPx: 230, heightPx: 170 }));
  if (!pictures) return '';
  /* pasii multi stau cate patru pe rand; desenele lor se micsoreaza doar cat cere textul, ca montajul sa incapa pe o singura coala */
  const columns = steps.length > 9 ? 4 : 3, columnPx = (FULL_PX - 23 * (columns - 1)) / columns, textPx: number[] = [];
  /* textWidth e acoperitor: pe coloane inguste, cu literele adevarate intra cam a douazecea parte in plus */
  const lines = (text: string, size: number): number => wrapText(text, size, columnPx * 1.05).length;
  const parts = model.parts.filter((p) => p.cabinetId === c.id), carrier = new Map(parts.flatMap((p) => p.boardKeys.map((key) => [key, p.id] as const)));
  /* cate suruburi intra in jurul spatelui la pasul firmei: pe fiecare latura cate intervale, colturile o singura data */
  const backScrews = (step: number): number => parts.filter((p) => p.kind === 'BACK_PANEL').reduce((n, p) => n + p.perCabinet * 2 * (Math.ceil(p.length / step) + Math.ceil(p.width / step)), 0);
  const cell = (s: (typeof steps)[number], i: number): string => {
    /* la pregatire: placile in care se pune feroneria */
    const keys = new Set(s.kind === 'PREPARE' ? s.hardwareItems.map((h) => c.hardware[h].boardKey) : []), ids = s.boards.length ? s.boards.map((b) => b.partId) : [...keys].flatMap((k) => (k && carrier.get(k)) || []);
    const own = new Map<string, number>();
    for (const id of ids) { const no = partNumber(id); own.set(no, (own.get(no) ?? 0) + 1); }
    const pieces = [...own].sort((a, b) => a[0].localeCompare(b[0], 'en', { numeric: true })).map(([no, n]) => `<span class="nw">${esc(no)}${n > 1 ? ` × ${n}` : ''}</span>`);
    const hardware = s.hardware.map((h) => many(h.kind === 'RUNNER' ? Math.ceil(h.count / 2) : h.count, ...STEP_HARDWARE[h.kind])).join(', ');
    const what = [pieces.length ? `${ids.length === 1 ? 'Piesa' : 'Piesele'} ${pieces.join(', ')}` : '', esc(hardware)].filter(Boolean).join(' · '), title = `${i + 1}. ${STEP_TITLES[s.title]}`;
    const joins = s.joins ? joinsText(s.joins) : '', notes = s.notes.map((n) => (n === 'FIX_TO_WALL' && c.H + c.plinth < TALL_MM ? LOW_TO_WALL : STEP_NOTES[n]).replaceAll('{mm}', mm(s.params?.[n]?.mm ?? 0)).replace('{n}', () => many(backScrews(s.params?.[n]?.mm ?? 1), 'bucată', 'bucăți')));
    const text = [what.replace(/<[^>]+>/g, ''), joins, ...notes].filter(Boolean), row = Math.floor(i / columns);
    textPx[row] = Math.max(textPx[row] ?? 0, 14 + 15.4 * lines(title, 12.3) + text.reduce((sum, t) => sum + 3.1 + 14.3 * lines(t, 11), 0));
    return `<div class="step">${pictures[i]}<h4>${title}</h4>${what ? `<p class="soft">${what}</p>` : ''}${joins ? `<p class="soft">${esc(joins)}</p>` : ''}${notes.map((t) => `<p>${t}</p>`).join('')}</div>`;
  };
  const cells = steps.map(cell).join(''), room = Math.floor((PAGE_PX - 80 - textPx.reduce((s, x) => s + x + 19, 0)) / textPx.length);
  const style = [columns === 4 ? 'grid-template-columns:repeat(4,1fr)' : '', room < (columnPx * 170) / 230 ? `--picture:${Math.max(60, room)}px` : ''].filter(Boolean).join(';');
  return `<section class="page"><div class="head"><h2>${esc(c.no)} · Montajul pas cu pas</h2><span class="nw">${esc(c.name)} · ${many(steps.length, 'pas', 'pași')}</span></div>
<p class="soft">Mai închis: ce se pune la pasul acela. Numerele pieselor sunt cele de pe etichete, fără codul corpului.</p><div class="steps"${style ? ` style="${style}"` : ''}>${cells}</div></section>`;
}

interface Drawing { no: string; svg: string; work: string; /** inaltimea randurilor scrise sub desen, estimata, px */ textPx: number; /** sfaturile generale de care are nevoie */ general: GeneralWorkNote[]; wide: boolean; names: string[]; pieces: number }
/* peste atatea gauri desenul ia toata latimea colii; la fel placa de peste zece ori mai lunga decat lata, unde pe jumatate de coala
   literele randurilor nu mai au loc. Celelalte stau cate doua pe rand (coloana lor are 92,5 mm) */
const WIDE_HOLES = 14, WIDE_SHAPE = 10, HALF_PX = 360, HALF_COLUMN_PX = 349;
const isWide = (p: CncProgram): boolean => p.drills.length + p.sideDrills.length > WIDE_HOLES || Math.max(p.lx, p.ly) > WIDE_SHAPE * Math.min(p.lx, p.ly);
/* pe prima coala cu desene, cat iau capul ei si regulile generale */
const FIRST_HEAD_PX = 170;

/* desenele la fel (aceeasi placa, aceleasi gauri, aceeasi asezare) apar o data, cu toate codurile */
/* un desen care nu iese nu opreste toata hartia: lipseste doar el */
const attempt = <T>(make: () => T): T | null => { try { return make(); } catch { return null; } };

/* sub desen, in cuvinte: taierea si cantul, apoi fiecare rand de gauri (aceleasi litere si aceleasi cote ca pe desen), apoi ce nu
   trebuie uitat la placa aceasta. `own` = piesele cu acelasi desen, fiecare cu programul ei */
function workHtml(own: { part: ProductionPart; program: CncProgram }[], model: ProductionModel, rules: ProductionRules, wide: boolean, remarks: ReadonlyMap<string, string[]>): Pick<Drawing, 'work' | 'textPx' | 'general'> {
  const [{ part, program }] = own, steps = own.map((x) => programWork(x.part, x.program, model, rules)), ids = own.map((x) => x.part.id);
  const width = wide ? FULL_PX : HALF_COLUMN_PX, inRow = width - 44;
  let textPx = 14;
  const lines = (text: string, size: number, room: number, height: number): string => { textPx += rowsOf(text, size, room) * height; return text; };
  /* cota de taiat se spune doar cand e cea din plan: ce se comanda gata facut si ce are o observatie in lista de debitare, nu */
  const cut: string[] = [], sheeted = !!model.materials.find((m) => m.id === part.materialId)?.sheet, other = ids.filter((id) => remarks.has(id));
  if (program.side === 1) {
    if (!sheeted) cut.push(`Se comandă la cota finită, ${mm(part.length)} × ${mm(part.width)} mm.`);
    else if (other.length < ids.length) cut.push(cutText(part, rules.files.programSize));
    else { const band = bandText(part); cut.push(`${band[0].toUpperCase()}${band.slice(1)}.`); }
    if (sheeted) for (const text of new Set(other.flatMap((id) => remarks.get(id) ?? []))) cut.push(`${list(other.filter((id) => remarks.get(id)?.includes(text)))}: ${text.replace(/\.$/, '')}.`);
  }
  const row = (mark: string, sign: string, title: string, places: string[], coordinates: string[]): string => {
    textPx += 7;
    return `<tr><td class="mark">${mark}${sign}</td><td><b>${tied(lines(title, 11.6, inRow, 14.7))}</b>${places.map((text, i) => `<div>${tied(text)}${coordinates[i] ? ` <span class="xy">${tied(coordinates[i])}</span>` : ''}</div>`).join('')}</td></tr>`;
  };
  const t = DRAWING_TEXTS.ro;
  const holes = steps[0].map((s) => {
    const places = workPlaces(s), coordinates = workCoordinates(s);
    places.forEach((text, i) => lines(`${text} ${coordinates[i]}`, 10.8, inRow, 14.7));
    return row(s.mark, holeSymbolSvg(s, 'print'), workTitle(s), places, coordinates);
  });
  const grooves = program.grooves.map((g) => row('', holeSymbolSvg('GROOVE', 'print'), `${t.grooves[g.purpose]}: ${t.groove(mm(g.width), mm(g.depth))}`, [lines(t.axisFrom(mm(g.x0), mm(g.y0), mm(g.x1), mm(g.y1)), 10.8, inRow, 14.7)], []));
  const must = workNotes(toldNotes(steps, ids).filter((x) => !isGeneralNote(x.note.kind)));
  const work = `<div class="work">${cut.map((text) => `<p class="cut">${tied(lines(text, 11.8, width, 18.5))}</p>`).join('')}<table><tbody>${holes.join('')}${grooves.join('')}</tbody></table>${must.map((text) => `<p class="must">${tied(lines(text, 11.4, width, 18.5))}</p>`).join('')}</div>`;
  return { work, textPx, general: GENERAL_WORK_NOTES.filter((kind) => steps[0].some((s) => s.notes.some((x) => x.kind === kind))) };
}

/* desenul se micsoreaza cat sa incapa pe coala impreuna cu randurile de sub el; altfel tabelul lui ar trece pe pagina urmatoare */
function fitted(d: Drawing, room: number): string {
  const [, w, h] = d.svg.match(/viewBox="0 0 (\d+) (\d+)"/) ?? [], width = d.wide ? FULL_PX : HALF_COLUMN_PX;
  const tag = 14 + 21 * wrapText(`${d.no} ${list(d.names)} ${d.pieces} de piese`, 11.4, width - 30).length, left = Math.floor(room - tag - d.textPx);
  return (Number(h) * width) / Number(w) <= left ? d.svg : d.svg.replace('<svg ', `<svg style="max-height:${Math.max(200, left)}px" `);
}

/* `failed` = piesele al caror desen nu a iesit: se scriu langa cele cu erori */
function drawingsOf(model: ProductionModel, rules: ProductionRules, skip: ReadonlySet<string>, remarks: ReadonlyMap<string, string[]>): { drawings: Drawing[]; of: Map<string, string[]>; failed: string[] } {
  const { parts } = model;
  const byLook = new Map<string, Drawing & { own: { part: ProductionPart; program: CncProgram }[] }>(), of = new Map<string, string[]>(), failed: string[] = [];
  const draw = (part: ProductionPart, program: CncProgram, wide: boolean, more: { pairId?: string; showHoleTable?: boolean; everyMark?: boolean } = {}) =>
    partDrawingSvg(part, program, { theme: 'print', widthPx: wide ? FULL_PX : HALF_PX, maxBoardPx: wide ? 420 : 300, ...more });
  for (const part of parts) {
    if (!part.ops.length || skip.has(part.id)) continue;
    /* desenul fara cod, fara numar de bucati si fara numerele imbinarilor (nu se vad pe hartie) = cum arata placa; cu tabelul lui, ca
       doua placi cu alte gauri sa nu para la fel */
    const looks = attempt(() => programsFor(part, rules.files).map((program) => {
      const wide = isWide(program);
      return { program, wide, look: draw({ ...part, id: '#', quantity: 1 }, program, wide).replace(/ data-joint="[^"]*"/g, '') };
    }));
    if (!looks) { failed.push(part.id); continue; }
    for (const { program, wide, look } of looks) {
      let d = byLook.get(look);
      if (!d) byLook.set(look, (d = { no: `D${byLook.size + 1}`, svg: '', work: '', textPx: 0, general: [], wide, names: [], pieces: 0, own: [] }));
      d.own.push({ part, program });
      d.names.push(program.name);
      d.pieces += part.quantity;
      of.set(part.id, [...(of.get(part.id) ?? []), d.no]);
    }
  }
  /* un desen mic ramas fara pereche pe randul lui ia toata latimea: jumatatea de langa el ar fi goala */
  const ordered = [...byLook.values()];
  for (let i = 0; i < ordered.length; i++) {
    if (ordered[i].wide) continue;
    if (ordered[i + 1]?.wide === false) i++;
    else ordered[i].wide = true;
  }
  /* perechea in oglinda se numeste doar cand desenul e al unei singure piese; altfel ramane observatia generala. Tabelul gaurilor e
     scris sub desen, in cuvinte */
  const drawings = ordered.map(({ own, ...d }): Drawing => {
    const [{ part, program }] = own, pairId = own.length === 1 ? mirrorPairOf({ parts }, part)?.id : undefined;
    return { ...d, svg: draw({ ...part, quantity: d.pieces }, program, d.wide, { showHoleTable: false, everyMark: true, ...(pairId ? { pairId } : {}) }), ...workHtml(own, model, rules, d.wide, remarks) };
  });
  return { drawings, of, failed };
}

function issuesHtml(issues: ProductionIssue[]): string {
  const groups = new Map<string, { issue: ProductionIssue; cabinets: string[] }>();
  for (const i of issues) {
    const key = `${i.severity}|${i.code}|${i.message}`, g = groups.get(key) ?? { issue: i, cabinets: [] };
    if (i.cabinetNo && !g.cabinets.includes(i.cabinetNo)) g.cabinets.push(i.cabinetNo);
    groups.set(key, g);
  }
  const order = { ERROR: 0, WARN: 1, INFO: 2 };
  return [...groups.values()].sort((a, b) => order[a.issue.severity] - order[b.issue.severity])
    .map(({ issue, cabinets }) => `<div class="issue ${issue.severity}">${issue.severity === 'ERROR' ? '<b>EROARE.</b> ' : ''}${cabinets.length ? `<b>${esc(list(cabinets))}:</b> ` : ''}${esc(issue.message)}</div>`).join('');
}

/* „736 × 296”, „32 mm”, „Y 50”: cota ramane intreaga pe rand. Textul ramane cu spatii obisnuite; doar masuratoarea randurilor le leaga */
const WHOLE = /(?:\b(?:X|Y|pas) )?[\d,]*\d(?: [×…] [\d,]*\d)*(?: mm\b)?/g;
const tied = (text: string): string => esc(text).replace(WHOLE, (m) => (m.includes(' ') ? `<span class="nw">${m}</span>` : m));
const rowsOf = (text: string, size: number, width: number): number => wrapText(text.replace(WHOLE, (m) => m.replaceAll(' ', '\u00a0')), size, width).length;

/* regulile de gaurire si burghiele care ies din ele, impreuna pe aceeasi coala */
const drillingHtml = (model: ProductionModel, rules: ProductionRules): string => {
  const bits = drillBits(model, rules.files).map((b) => drillBitWords(b)), row = (d: string, where: string, depth: string, holes: number, purposes: string): string =>
    `<tr><td class="nw b">${d}</td><td class="nw">${where}</td><td class="nw">${depth}</td><td class="n">${thousands(holes)}</td><td>${esc(purposes)}</td></tr>`;
  /* tesirea nu e o gaura din program: gaurile ei sunt deja numarate mai sus, la burghiul confirmatului */
  const sink = rules.hand?.countersinkMm, sunk = sink === undefined ? 0 : model.parts.reduce((n, p) => n + p.quantity * p.ops.filter((o) => o.kind === 'HOLE' && o.purpose === 'CONFIRMAT_FACE').length, 0);
  return `<div class="keep"><h3>Regulile de găurire folosite</h3>${rulesHtml(rules, model.parts.some((p) => p.kind === 'SLIDING_DOOR'))}`
    + (bits.length ? `<h3>Burghiele de pregătit</h3><table><thead><tr><th>Burghiu</th><th>Unde</th><th>Adâncime</th><th class="n">Găuri</th><th>Pentru</th></tr></thead><tbody>${bits.map((b) => row(b.d, b.where, b.depth, b.holes, b.purposes)).join('')}${sink !== undefined && sunk ? row(`Teșitor Ø${mm(sink)}`, 'în față', 'cât capul', sunk, 'capul confirmatelor, de mână') : ''}</tbody></table>` : '') + '</div>';
};
function rulesHtml(r: ProductionRules, sliding: boolean): string {
  const j = r.joinery, h = r.hinges, s = r.shelves, { frontMm, rearMm, sideMm } = r.legs, hand = r.hand, bySheet = 'după șablon';
  const legs = [frontMm === undefined ? '' : `rândul din față la ${mm(frontMm)} mm de fața carcasei`, rearMm === undefined ? '' : frontMm === undefined ? `rândul din spate la ${mm(rearMm)} mm de spatele carcasei` : `cel din spate la ${mm(rearMm)} mm de spatele ei`, sideMm === undefined ? '' : `la ${mm(sideMm)} mm de fața din afară a lateralelor`].filter(Boolean).join(', ');
  /* cotele cerute nu sunt o promisiune: unde nu au loc, piciorul sta altundeva (LEG_MOVED). Fara gauri in program fundul nu il arata */
  const elsewhere = r.legs.holes === 'NONE' ? '; unde nu au loc acolo, locul bun e scris pe pagina corpului' : '; unde acolo sunt plinta sau găurile îmbinărilor, locul bun e cel din desenul fundului';
  const byHand = hand ? [hand.countersinkMm === undefined ? '' : `teșire la Ø${mm(hand.countersinkMm)} pentru capul confirmatelor`, hand.backScrewStepMm === undefined ? '' : `șuruburile spatelui din ${mm(hand.backScrewStepMm)} în ${mm(hand.backScrewStepMm)} mm`,
    hand.wallFixFromMm === undefined ? '' : `corpurile de la ${mm(hand.wallFixFromMm)} mm în sus se prind de perete`, hand.worktopFromBelow ? 'blatul se prinde de dedesubt' : ''].filter(Boolean).join('; ') : '';
  const joint = j.system === 'CONFIRMAT' ? 'confirmat' : j.system === 'ECCENTRIC' ? 'excentric cu bolț' : 'ca în ofertă';
  const rows: [string, string][] = [
    ['Îmbinarea carcasei', `${joint}; excentric Ø${mm(j.camDiameterMm)} la ${mm(j.camDistanceMm)} mm de capăt, bolț Ø${mm(j.boltFaceDiameterMm)} × ${mm(j.boltFaceDepthMm)} mm în placă; confirmat Ø${mm(j.confirmatFaceDiameterMm)} / Ø${mm(j.confirmatEdgeDiameterMm)} × ${mm(j.confirmatEdgeDepthMm)} mm; prima îmbinare la ${mm(j.frontMm)} mm de față`],
    ['Dibluri', j.dowels === 'NONE' ? 'fără' : `${j.dowels === 'ALL' ? 'la toate îmbinările' : 'doar la traverse'}, Ø${mm(j.dowelDiameterMm)} × ${mm(j.dowelFaceDepthMm)} mm în placă, ${mm(j.dowelEdgeDepthMm)} mm în muchie`],
    ['Suporți de poliță', s.holes === 'NONE' ? 'fără găuri' : `Ø${mm(s.diameterMm)} × ${mm(s.depthMm)} mm, la ${mm(s.frontMm)} mm de față${s.rearMm === undefined ? '' : ` și la ${mm(s.rearMm)} mm de spate, unde are loc`}; ${s.holes === 'ROWS' ? 'rânduri la 32 mm pe toată înălțimea' : s.holes === 'EXACT' ? 'doar la înălțimea poliței' : `încă ${s.extraPositions} poziții în sus și în jos, la 32 mm`}`],
    ['Balamale', `cupa Ø${mm(h.cupDiameterMm)}, cu marginea la ${mm(h.cupEdgeMm)} mm de muchie, prima la ${mm(h.endMm)} mm de capăt; plăcuța ${h.plate === 'NONE' ? bySheet : `Ø${mm(h.plateDiameterMm)} × ${mm(h.plateDepthMm)} mm, la ${mm(h.plateSetbackMm)} mm de față`}`],
    ...(sliding ? [['Uși glisante', `${r.sliding.heightDeductionMm === null ? 'nu e scris cu cât e ușa mai scundă decât golul' : `ușa e cu ${mm(r.sliding.heightDeductionMm)} mm mai scundă decât golul`}; șinele ocupă ${mm(r.sliding.trackDepthMm)} mm din adâncime`] as [string, string]] : []),
    ['Glisiere', [r.runners.ball === 'TEMPLATE' ? `simple: ${bySheet}` : `simple: ${r.runners.ball.replace(/_/g, ' ')}`, r.runners.box === 'TEMPLATE' ? `sertare metalice: ${bySheet}` : `sertare metalice: ${r.runners.box.replace(/_/g, ' ')}`].join('; ')],
    ['Mânere', r.handles.holes === 'NONE' ? 'fără găuri în program' : r.handles.holes === 'KNOB' ? `buton, Ø${mm(r.handles.diameterMm)} mm` : `distanța ${mm(r.handles.spacingMm)} mm, Ø${mm(r.handles.diameterMm)} mm`],
    ...(legs ? [['Picioare', legs + elsewhere] as [string, string]] : []),
    ...(byHand ? [['Lucru de mână', byHand] as [string, string]] : []),
    ['Fața a doua', `placa se întoarce peste latura ${r.files.flipAxis === 'SHORT' ? 'scurtă' : 'lungă'}`],
    ['Cotele programelor', r.files.programSize === 'FINISHED' ? 'finite: se găurește după aplicarea cantului' : 'de tăiere: se găurește înainte de cant'],
  ];
  return `<table><tbody>${rows.map(([a, b]) => `<tr><td class="nw b">${a}</td><td>${esc(b)}</td></tr>`).join('')}</tbody></table>`;
}

const headerHtml = (result: ProductionResult, info: ProductionDocumentInfo, title: string): string =>
  `<header class="top"><div><h1>${title}</h1><div class="b">${esc(info.projectNumber)}</div><div class="soft">${versionText(info)} din ${day(info.day)} · amprenta calculului <b>${esc(result.fingerprint)}</b></div></div><div class="company">${logo(info)}${esc(info.companyName)}</div></header>`;
const stepsLimitHtml = (model: ProductionModel): string => (model.cabinets.length > STEP_PAGES_MAX ? `<p class="soft" style="margin-top:1.5mm">Paginile „Montajul pas cu pas” se tipăresc la proiectele de cel mult ${STEP_PAGES_MAX} de corpuri; la acesta montajul se vede pe ecran, la fiecare corp, cu butonul „Montaj”.</p>` : '');
function lostHtml(plan: CutPlan): string {
  const lost = plan.materials.flatMap((m) => m.unplaced.map((u) => `${u.partId} (${u.count} buc.)`));
  return lost.length ? `<div class="issue ERROR" style="margin-top:2mm"><b>Nu încap pe placă:</b> ${esc(list(lost))}.</div>` : '';
}
function cabinetsHtml(model: ProductionModel): string {
  const boards = new Map<string, number>();      // placile unui corp, nu felurile de piese
  for (const p of model.parts) boards.set(p.cabinetId, (boards.get(p.cabinetId) ?? 0) + p.perCabinet);
  return `<h3>Corpuri</h3><table><thead><tr><th>Nr.</th><th>Corp</th><th>Camera</th><th>L × Î × A (mm)</th><th class="n">Buc.</th><th class="n">Piese</th><th>Găurire</th></tr></thead><tbody>${model.cabinets.map((c) => `<tr><td class="b">${esc(c.no)}</td><td>${esc(c.name)}</td><td>${esc(c.roomName)}</td><td class="nw">${mm(c.W)} × ${mm(c.H)} × ${mm(c.D)}</td><td class="n">${c.quantity}</td><td class="n">${boards.get(c.id) ?? 0}</td><td>${SUPPORT[c.support]}</td></tr>`).join('')}</tbody></table>`;
}

function summaryHtml(result: ProductionResult, info: ProductionDocumentInfo, route = ''): string {
  const { model, plan } = result, planOf = new Map(plan.materials.map((m) => [m.materialId, m]));
  const pieces = model.parts.reduce((s, p) => s + p.quantity, 0), holes = model.parts.reduce((s, p) => s + p.quantity * p.ops.filter((o) => o.kind === 'HOLE').length, 0);
  const sheets = plan.materials.reduce((s, m) => s + m.sheetCount, 0), cut = plan.materials.reduce((s, m) => s + m.cutLengthM, 0), cabinets = model.cabinets.reduce((s, c) => s + c.quantity, 0);
  const material = (m: ProductionMaterial): string => {
    const own = model.parts.filter((p) => p.materialId === m.id), n = own.reduce((s, p) => s + p.quantity, 0), p = planOf.get(m.id);
    const area = own.reduce((s, x) => s + (x.quantity * x.length * x.width) / 1e6, 0);
    const how = !m.sheet ? '<td colspan="3" class="soft">nu se taie din plăci întregi</td>' : `<td class="n b">${p?.sheetCount ?? 0}</td><td class="n">${p ? percent(p.usage) : '–'}</td><td class="n">${p ? mm(p.cutLengthM) : '–'}</td>`;
    return `<tr><td>${esc(m.name)}${m.code ? ` <span class="soft">${esc(m.code)}</span>` : ''}</td><td class="nw">${m.sheet ? `${mm(m.sheet.length)} × ${mm(m.sheet.width)}` : '–'} × ${mm(m.thickness)}</td><td class="n">${n}</td><td class="n">${mm(area)}</td>${how}</tr>`;
  };
  return `${headerHtml(result, info, 'Fișe de producție')}${route}
<div class="note"><b>Înainte de prima piesă:</b> faceți proba pe un panou de test. Verificați cotele, fața de sus și sensul în care se întoarce placa, abia apoi tăiați și găuriți tot proiectul. Amprenta calculului, de mai sus, e scrisă și pe etichete și în numele dosarului cu programe: dacă diferă, hârtiile și fișierele vin din calcule diferite.</div>
<div class="tiles"><div><b>${thousands(cabinets)}</b>corpuri</div><div><b>${thousands(pieces)}</b>piese</div><div><b>${thousands(sheets)}</b>plăci întregi</div><div><b>${thousands(cut)}</b>metri de tăietură</div><div><b>${thousands(holes)}</b>găuri</div></div>
<h3>Materiale</h3><table><thead><tr><th>Material</th><th>Placa (mm)</th><th class="n">Piese</th><th class="n">m²</th><th class="n">Plăci</th><th class="n">Folosit</th><th class="n">Tăietură (m)</th></tr></thead><tbody>${model.materials.map(material).join('')}</tbody></table>
${lostHtml(plan)}
${cabinetsHtml(model)}
${stepsLimitHtml(model)}
${model.issues.length ? `<h3>De verificat</h3>${issuesHtml(model.issues)}` : ''}
${drillingHtml(model, result.rules)}`;
}

/* piesa → ce scrie la „Observații” in lista de debitare: nu se taie la cota din lista (fundul de sertar, polita de langa sine) */
function remarksOf(model: ProductionModel): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const { notes } of cutLines(model)) for (const { text, parts } of notes) for (const id of parts) out.set(id, [...(out.get(id) ?? []), text]);
  return out;
}
/* mai multe observatii diferite ar impinge desenul pe alta coala: restul raman in lista de debitare */
const REMARKS_MAX = 8;
function remarksHtml(ids: string[], remarks: ReadonlyMap<string, string[]>): string {
  const same = new Map<string, string[]>();
  for (const id of ids) for (const text of remarks.get(id) ?? []) same.set(text, [...(same.get(text) ?? []), id]);
  const rows = [...same], rest = [...new Set(rows.slice(REMARKS_MAX).flatMap(([, own]) => own))];
  return rows.slice(0, REMARKS_MAX).map(([text, own]) => `<div class="issue WARN"><b>${esc(list(own))}:</b> ${esc(text.replace(/\.$/, ''))}.</div>`).join('')
    + (rest.length ? `<div class="issue WARN"><b>${esc(list(rest))}:</b> ${rest.length === 1 ? 'are' : 'au'} alte observații; citiți-le în „Listă de debitare” din fila Fișiere, coloana „Observații”.</div>` : '');
}

function sheetHtml(result: ProductionResult, plan: CutMaterialPlan, sheet: CutSheet, before: number, material: ProductionMaterial | undefined, wrong: ReadonlySet<string>, remarks: ReadonlyMap<string, string[]>): string {
  const parts = new Map(result.model.parts.map((p) => [p.id, p])), rows = new Map<string, { n: number; l: number; w: number; id: string }>();
  for (const p of sheet.pieces) { const r = rows.get(p.partId); if (r) r.n += 1; else { const own = parts.get(p.partId); rows.set(p.partId, { n: 1, id: p.partId, l: own?.cutLength ?? p.l, w: own?.cutWidth ?? p.w }); } }
  /* planul e hartia de langa fierastrau: piesa cu cota gresita (ex. usa glisanta fara loc pentru sine) se spune chiar aici */
  const held = [...rows.keys()].filter((id) => wrong.has(id));
  const stop = held.length ? `<div class="issue ERROR"><b>Nu tăiați încă ${esc(list(held))}:</b> ${held.length === 1 ? 'piesa are o eroare' : 'piesele au erori'}; vedeți „De verificat”.</div>` : '';
  const other = [...rows.keys()].filter((id) => !wrong.has(id) && remarks.has(id)), marked = held.length + other.length > 0;
  const which = sheet.repeat > 1 ? `Plăcile ${before + 1}–${before + sheet.repeat}` : `Placa ${before + 1}`;
  const line = (r: { n: number; l: number; w: number; id: string }): string => {
    const p = parts.get(r.id);
    return `<div><span class="code">${esc(r.id)}${wrong.has(r.id) || remarks.has(r.id) ? ' !' : ''}</span><span class="nw">${mm(r.l)} × ${mm(r.w)}</span><span class="name soft">${esc(p?.name ?? '')}</span>${p ? edgeIcon(byLength(p.edges), 24) : ''}<span class="nw">${r.n} buc.</span></div>`;
  };
  return `<section class="page"><div class="head"><h2>${which} din ${plan.sheetCount} · ${esc(material?.name ?? '')}</h2><span class="nw">${sheet.repeat > 1 ? `<b>se taie de ${sheet.repeat} ori</b> · ` : ''}folosită ${percent(sheet.usage)}</span></div>
${stop}${remarksHtml(other, remarks)}<div class="board">${cutSheetSvg(result.model, plan, sheet, { theme: 'print', widthPx: 718, showCuts: true })}</div><p class="soft" style="margin:2mm 0 0">Cotele sunt de tăiere, fără cantul de 2 mm. Numerele roșii sunt ordinea tăieturilor; cele întrerupte îndreaptă marginea.${sheet.offcuts.length ? ` Rest de păstrat: ${sheet.offcuts.map((o) => `${mm(o.l)} × ${mm(o.w)}`).join(', ')} mm.` : ''}${marked ? ' <b>! = citiți întâi observația de deasupra desenului.</b>' : ''}</p>
<div class="pieces">${[...rows.values()].map(line).join('')}</div></section>`;
}

/* gaurile fiecarui fel de feronerie, asa cum sunt in programele placilor corpului */
const HOLES_OF: Record<HardwareKind, HolePurpose[]> = {
  CAM: ['CAM'], CAM_BOLT: ['CAM_BOLT_FACE', 'CAM_BOLT_EDGE'], CONFIRMAT: ['CONFIRMAT_FACE', 'CONFIRMAT_EDGE'], DOWEL: ['DOWEL_FACE', 'DOWEL_EDGE'], SHELF_PIN: ['SHELF_PIN'], HINGE: ['HINGE_CUP', 'HINGE_SCREW'], HINGE_PLATE: ['HINGE_PLATE'],
  RUNNER: ['RUNNER'], HANDLE: ['HANDLE'], LEG: ['LEG'], RAIL: ['RAIL'], LIFT: ['LIFT'], HANGER: ['HANGER'],
};
interface HardwareRow { text: string; n: number; holes: string }
function hardwareRows(items: HardwareItem[], parts: ProductionPart[], rules: ProductionRules): HardwareRow[] {
  const rows = new Map<string, { text: string; kind: HardwareKind; n: number; drilled: boolean }>(), sizes = new Map<HolePurpose, Set<string>>();
  for (const row of parts.flatMap((p) => attempt(() => programsFor(p, rules.files).flatMap(holeTable)) ?? [])) sizes.set(row.purpose, (sizes.get(row.purpose) ?? new Set()).add(row.through ? `Ø${mm(row.d)} străpunse` : `Ø${mm(row.d)} × ${mm(row.depth)} mm`));
  /* doar marimile adevarate: lungimea glisierei, a barei si a confirmatului, inaltimea piciorului, distanta dintre gaurile manerului.
     Boltul e lung cat gaura lui din reguli, de la capatul placii la excentric. Diblul din model are 30 mm: se scrie doar cand cele doua
     gauri il cuprind si nu sunt facute pentru urmatoarea lungime */
  const shallow = (purpose: HolePurpose): number => Math.min(...parts.flatMap((p) => p.ops.flatMap((o) => (o.kind === 'HOLE' && o.purpose === purpose ? [o.depth] : [])))), dowelRoom = shallow('DOWEL_FACE') + shallow('DOWEL_EDGE');
  const length = (h: HardwareItem): number => (h.kind === 'CAM_BOLT' ? rules.joinery.camDistanceMm : h.kind === 'DOWEL' && (dowelRoom < (h.size ?? 0) || dowelRoom >= (h.size ?? 0) + 5) ? 0 : h.size ?? 0);
  const WITH_LENGTH: readonly HardwareKind[] = ['RUNNER', 'RAIL', 'CONFIRMAT', 'LEG', 'CAM_BOLT', 'DOWEL'];
  const size = (h: HardwareItem): string => (!length(h) ? '' : WITH_LENGTH.includes(h.kind) ? `${mm(length(h))} mm` : h.kind === 'HANDLE' && h.variant === 'BAR' && h.drilled !== false ? `cu găurile la ${mm(length(h))} mm` : '');
  for (const h of items) {
    const text = [HARDWARE[h.kind], h.variant ? VARIANT[h.variant] ?? '' : '', size(h)].filter(Boolean).join(' '), key = `${text}|${h.drilled !== false}`;
    const r = rows.get(key);
    if (r) r.n += 1; else rows.set(key, { text, kind: h.kind, n: 1, drilled: h.drilled !== false });
  }
  const holes = (kind: HardwareKind): string => { const own = [...new Set(HOLES_OF[kind].flatMap((p) => [...(sizes.get(p) ?? [])]))]; return own.length ? own.join(', ') : 'găurile sunt în program'; };
  return [...rows.values()].map(({ text, kind, n, drilled }) => ({ text, n, holes: drilled ? holes(kind) : 'după șablon' }));
}
const hardwareHtml = (rows: HardwareRow[]): string => (rows.length ? `<div><h3>Feroneria unui corp și găurile ei</h3><table><tbody>${rows.map((r) => `<tr><td>${esc(r.text)}</td><td class="n b">${r.n} buc.</td><td class="soft">${tied(r.holes)}</td></tr>`).join('')}</tbody></table></div>` : '');

/* numele materialului ramane pe un rand cat timp nu ingusteaza numele piesei; cel mai lung se rupe */
const MATERIAL_PX = 232;
function cabinetHtml(result: ProductionResult, c: ProductionCabinet, drawings: Map<string, string[]>): string {
  const { model } = result, own = model.parts.filter((p) => p.cabinetId === c.id), issues = model.issues.filter((i) => i.cabinetId === c.id), hardware = hardwareRows(c.hardware, own, result.rules);
  const sideOf = (p: ProductionPart): string => (p.hinge === 'LEFT' ? ' (balamale stânga)' : p.hinge === 'RIGHT' ? ' (balamale dreapta)' : p.position === 'LEFT' ? ' (stânga)' : p.position === 'RIGHT' ? ' (dreapta)' : '');
  const row = (p: ProductionPart): string => {
    const cutSame = p.cutLength === p.length && p.cutWidth === p.width, side = sideOf(p);
    return `<tr><td class="b nw">${esc(p.id)}</td><td>${esc(p.name)}${side ? ` <span class="soft">${side.trim()}</span>` : ''}</td><td class="soft mat${textWidth(p.materialName, 10.4) <= MATERIAL_PX ? ' nw' : ''}">${esc(p.materialName)}</td><td class="nw b">${mm(p.length)} × ${mm(p.width)} × ${mm(p.thickness)}</td><td class="nw">${cutSame ? '<span class="soft">la fel</span>' : `${mm(p.cutLength)} × ${mm(p.cutWidth)}`}</td><td class="n">${p.perCabinet}</td><td><div class="bands">${edgeIcon(byLength(p.edges), 26)}<div>${bandShort(p).map((text) => `<div>${esc(text)}</div>`).join('')}</div></div></td><td class="nw">${drawings.get(p.id)?.join(', ') ?? '–'}</td></tr>`;
  };
  const draw = (tall: number): string[] | null => (own.some((p) => p.frames.length)
    ? attempt(() => [cabinetIsometricSvg(model, c.id, { theme: 'print', widthPx: 410, maxHeightPx: Math.min(330, tall), hideFronts: true }), cabinetFrontSvg(model, c.id, { theme: 'print', widthPx: 270, maxHeightPx: Math.min(300, tall) })]) : null);
  /* cand ar ramane doar cateva randuri pe coala urmatoare, se micsoreaza cele doua desene; cand nu ajunge, feroneria trece intreaga
     pe coala a doua (.cols). Inaltimea textului e estimata in plus */
  const line = (text: string, size: number, width: number): number => wrapText(text, size, width).length, half = (FULL_PX - 30) / 2;
  const table = own.reduce((s, p) => s + 9.5 + Math.max(15.9 * line(p.name + sideOf(p), 11.3, 113), 14.6 * line(p.materialName, 10.4, MATERIAL_PX), 11.1 * bandShort(p).reduce((n, text) => n + line(text, 9.6, 42), 0)), 26);
  const beside = [hardware.reduce((s, r) => s + 10 + 15.9 * Math.max(line(r.text, 11.3, 130), line(r.holes, 11.3, 120)), 45), issues.reduce((s, i) => s + 14.8 + 16.4 * line(i.message, 11.7, half - 15), issues.length ? 41 : 0)];
  const most = PAGE_PX - 57 - table - 22 - Math.max(...beside), height = (svgs: string[]): number => Math.max(...svgs.map((s) => Number(s.match(/height="(\d+)"/)?.[1] ?? 0)));
  let views = draw(330);
  /* se porneste de la cat lipseste la primul desen, nu din treapta in treapta: un desen e scump */
  if (most >= 190 && views && height(views) > most) for (let tall = 310 - 20 * Math.floor((height(views) - most) / 20); tall >= 110 && views && height(views) > most; tall -= 20) views = draw(tall);
  return `<section class="page"><div class="head"><h2>${esc(c.no)} · ${esc(c.name)}</h2><span class="nw">${esc(c.roomName)}${c.roomName ? ' · ' : ''}${mm(c.W)} × ${mm(c.H)} × ${mm(c.D)} mm · <b>${c.quantity} buc.</b></span></div>
${views ? `<div class="views">${views.join('')}</div>` : ''}
<table class="parts"><thead><tr><th>Cod</th><th>Piesa</th><th>Material</th><th>Cotă finită</th><th>De tăiat</th><th class="n">Buc.</th><th class="nw">Cant (mm)</th><th>Desen</th></tr></thead><tbody>${own.map(row).join('')}</tbody></table>
<p class="soft" style="margin:1.5mm 0 0;font-size:8pt;break-before:avoid">Cantul: linia groasă e de 2 mm, cea subțire de 0,4 mm; jos e muchia din față (la uși, cea cu balamale). „Buc.” = pe un corp.</p>
<div class="cols">${hardwareHtml(hardware)}${issues.length ? `<div><h3>De verificat la acest corp</h3>${issuesHtml(issues.map((i) => ({ ...i, cabinetNo: undefined })))}</div>` : ''}</div></section>`;
}

/* ------------------------------ hartia pe statii ------------------------------ */
export const PRODUCTION_SECTIONS = ['SUMMARY', 'SAW', 'CABINETS', 'DRILLING'] as const;
export type ProductionSection = (typeof PRODUCTION_SECTIONS)[number];
const SECTION_TITLES: Record<ProductionSection, string> = { SUMMARY: 'Totaluri și reguli', SAW: 'Debitare', CABINETS: 'Corpuri și montaj', DRILLING: 'Găurire' };
const STATIONS: Partial<Record<ProductionSection, string>> = { SAW: 'Debitare', CABINETS: 'Montaj', DRILLING: 'Găurire' };
const STATIONS_CSS = `
.route { display: flex; gap: 1.5mm; margin: 0 0 2mm; font-size: 8.5pt; } .route span { border: 0.3mm solid #111; padding: 0.8mm 3mm; } .route .now { background: #111; color: #fff; font-weight: 600; }
.first { font-size: 11pt; font-weight: 600; margin: 0 0 4mm; }`;

/* drumul piesei si ce se face intai, cantul sau gaurirea: tine de cotele programelor, deci scrie pe fiecare parte a hartiei */
function routeHtml(rules: ProductionRules, section: ProductionSection): string {
  const finished = rules.files.programSize === 'FINISHED', stops = finished ? ['Debitare', 'Cant', 'Găurire', 'Montaj'] : ['Debitare', 'Găurire', 'Cant', 'Montaj'];
  return `<div class="route">${stops.map((s, i) => `<span${s === STATIONS[section] ? ' class="now"' : ''}>${i + 1} ${s}</span>`).join('')}</div>`
    + `<p class="first">${finished ? 'Întâi cantul, apoi găurirea: programele au cotele finite.' : 'Întâi găurirea, apoi cantul: programele au cotele de tăiere.'}</p>`;
}

/* foaia de deschidere a unei parti tiparite singura: ce proiect e, ce se pregateste si ce se citeste inainte de prima piesa */
function openingHtml(result: ProductionResult, info: ProductionDocumentInfo, section: 'SAW' | 'CABINETS' | 'DRILLING', wrong: ReadonlySet<string>, remarks: ReadonlyMap<string, string[]>): string {
  const { model, plan, rules } = result, top = headerHtml(result, info, SECTION_TITLES[section]) + routeHtml(rules, section);
  const check = (keep: (i: ProductionIssue) => boolean): string => { const issues = model.issues.filter(keep); return issues.length ? `<h3>De verificat</h3>${issuesHtml(issues)}` : ''; };
  /* observatiile unui corp sunt si pe pagina lui; desenele de gaurire nu le au, deci acolo se scriu toate */
  if (section === 'CABINETS') return `${top}${cabinetsHtml(model)}${stepsLimitHtml(model)}<p class="soft" style="margin-top:1.5mm">Observațiile fiecărui corp sunt pe pagina lui.</p>${check((i) => i.severity === 'ERROR' || !i.cabinetId)}`;
  if (section === 'DRILLING') {
    return `${top}<div class="note"><b>Înainte de prima piesă:</b> faceți proba pe un panou de test. Verificați cotele, fața de sus și sensul în care se întoarce placa.</div>
${drillingHtml(model, rules)}${check(() => true)}`;
  }
  const row = (p: CutMaterialPlan): string => {
    const m = model.materials.find((x) => x.id === p.materialId), pieces = p.sheets.reduce((s, x) => s + x.repeat * x.pieces.length, 0);
    return m?.sheet ? `<tr><td>${esc(m.name)}${m.code ? ` <span class="soft">${esc(m.code)}</span>` : ''}</td><td class="nw">${mm(m.sheet.length)} × ${mm(m.sheet.width)} × ${mm(m.thickness)}</td><td class="n b">${p.sheetCount}</td><td class="n">${pieces}</td><td>${m.grain ? 'pe lungimea plăcii' : 'fără'}</td><td class="n">${percent(p.usage)}</td><td class="n">${mm(p.cutLengthM)}</td></tr>` : '';
  };
  const cut = new Set(plan.materials.flatMap((m) => m.sheets.flatMap((s) => s.pieces.map((p) => p.partId)))), held = [...wrong].filter((id) => cut.has(id));
  const other = [...remarks.keys()].filter((id) => cut.has(id) && !wrong.has(id)), { kerfMm, marginMm } = plan.settings;
  /* „De verificat” de la fierastrau: fara cele de gaurire si montaj (INFO) si fara cele spuse deja mai sus, pe codul piesei.
     O eroare se scrie mereu: acolo trimite „Nu tăiați încă”, chiar cand ea atinge si cota altor piese (sertarul glisantului) */
  const told = (i: ProductionIssue): boolean => i.severity !== 'ERROR' && CUT_SIZE_ISSUE_CODES.includes(i.code) && [...cutSizeNotes({ ...model, issues: [i] }).keys()].some((id) => other.includes(id));
  return `${top}<h3>Plăcile de pregătit</h3><table><thead><tr><th>Material</th><th>Placa (mm)</th><th class="n">Plăci</th><th class="n">Piese</th><th>Fibra</th><th class="n">Folosit</th><th class="n">Tăietură (m)</th></tr></thead><tbody>${plan.materials.map(row).join('')}</tbody></table>${lostHtml(plan)}
<div class="note" style="margin-top:4mm"><b>Planul e făcut pentru o pânză de ${mm(kerfMm)} mm și o margine de ${mm(marginMm)} mm, tăiată de jur împrejur.</b> Dacă la dumneavoastră sunt altele, nu tăiați după el: schimbați-le în Reguli, fila Avansat, și faceți o versiune nouă a proiectului.</div>
${held.length ? `<div class="issue ERROR"><b>Nu tăiați încă ${esc(list(held))}:</b> ${held.length === 1 ? 'piesa are o eroare' : 'piesele au erori'}; vedeți „De verificat”, mai jos.</div>` : ''}${remarksHtml(other, remarks)}${check((i) => i.severity !== 'INFO' && !told(i))}`;
}

/** fisele de productie: sumar, planul de debitare, corpurile cu piesele lor, desenul de gaurire al fiecarei piese. Fara `only`:
    documentul intreg, acelasi octet cu octet; cu `only`, doar partile cerute, fiecare cu foaia ei de deschidere */
export function productionSheetsHtml(result: ProductionResult, info: ProductionDocumentInfo, only?: readonly ProductionSection[]): string {
  const { model, plan, rules } = result, asked = only?.length ? PRODUCTION_SECTIONS.filter((x) => only.includes(x)) : null, has = (x: ProductionSection): boolean => !asked || asked.includes(x);
  /* piesele cu erori nu primesc desen: gaurile lor nu sunt sigure */
  const wrong = blockedParts(model), remarks = remarksOf(model), { drawings, of, failed } = has('CABINETS') || has('DRILLING') ? drawingsOf(model, rules, wrong, remarks) : { drawings: [], of: new Map<string, string[]>(), failed: [] };
  const bare = model.parts.filter((p) => p.ops.length && (wrong.has(p.id) || failed.includes(p.id))).map((p) => p.id);
  const boards = !has('SAW') ? '' : plan.materials.map((m) => {
    let before = 0;
    return m.sheets.map((s) => { const html = sheetHtml(result, m, s, before, model.materials.find((x) => x.id === m.materialId), wrong, remarks); before += s.repeat; return html; }).join('');
  }).join('');
  const drill = (d: Drawing, room: number): string => `<div class="draw"><div class="tag"><b>${d.no}</b><span>${esc(list(d.names))}</span><span class="soft nw">${many(d.pieces, 'piesă', 'piese')}</span></div>${fitted(d, room)}${d.work}</div>`;
  const rows: Drawing[][] = [];
  for (const d of drawings) { const last = rows[rows.length - 1]; if (!d.wide && last?.length === 1 && !last[0].wide) last.push(d); else rows.push([d]); }
  /* primul rand sta sub capul paginii: altfel coala dintai ar ramane goala */
  const drills = rows.map((r, i) => `<div class="${r[0].wide ? 'full' : 'pair'}">${r.map((d) => drill(d, i ? PAGE_PX : PAGE_PX - FIRST_HEAD_PX)).join('')}</div>`).join('');
  /* valabile la orice desen: se spun o data, aici */
  const general = workNotes(GENERAL_WORK_NOTES.filter((kind) => drawings.some((d) => d.general.includes(kind))).map((kind) => ({ note: { kind }, marks: [] })));
  const foot = `font-family: "Inter Documente", Inter, Arial, sans-serif; font-size: 7.5pt; color: #555;`;
  const cabinets = !has('CABINETS') ? '' : model.cabinets.map((c) => cabinetHtml(result, c, of) + (model.cabinets.length <= STEP_PAGES_MAX ? stepsHtml(model, c, rules) : '')).join('');
  const holes = has('DRILLING') && (drawings.length || bare.length) ? `<section class="page"><div class="head"><h2>Desenele de găurire</h2><span class="soft nw">${many(drawings.length, 'desen', 'desene')}</span></div><p class="soft">Fiecare desen arată placa așa cum stă pe masă, cu fața numită în colț în sus. Sub el scrie, pentru fiecare literă, de la ce muchie se măsoară; cu gri, aceleași cote de la originea desenului, din stânga jos.</p>${general.length ? `<div class="note"><b>La toate desenele.</b> ${esc(general.join(' '))}</div>` : ''}${bare.length ? `<div class="issue ERROR"><b>Fără desen, au erori:</b> ${esc(list(bare))}.</div>` : ''}${drills}</section>` : '';
  const pages: Record<ProductionSection, string> = { SUMMARY: '', SAW: boards, CABINETS: cabinets, DRILLING: holes || '<p>Piesele acestui proiect nu au găuri în program.</p>' };
  /* prima foaie nu cere pagina noua: altfel ar iesi una goala inaintea ei */
  const part = (x: ProductionSection, i: number): string => `<section${i ? ' class="page"' : ''}>${x === 'SUMMARY' ? summaryHtml(result, info, routeHtml(rules, x)) : openingHtml(result, info, x, wrong, remarks)}</section>${pages[x]}`;
  const body = asked ? `${asked.map(part).join('')}\n` : `${summaryHtml(result, info)}${boards}${cabinets}\n${holes}\n`;
  const names = asked?.map((x) => SECTION_TITLES[x]) ?? [];
  return `<!DOCTYPE html><html lang="ro"><head><meta charset="utf-8"><title>${esc(`${names.join(', ') || 'Fișe de producție'} ${info.projectNumber}`)}</title><style>
@page { size: A4 portrait; margin: 11mm 10mm 13mm; @bottom-left { content: "${cssText(info.projectNumber)} · ${cssText(versionText(info))} · ${cssText(result.fingerprint)}${names.length === 1 ? ` · ${cssText(names[0])}` : ''}"; ${foot} } @bottom-right { content: counter(page) " / " counter(pages); ${foot} } }
${BASE_CSS}${SHEETS_CSS}${asked ? STATIONS_CSS : ''}</style></head><body>${body}</body></html>`;
}

/* ------------------------------ etichetele ------------------------------ */
/* Code 128, setul B: latimile barelor si spatiilor pentru valorile 0…105, apoi semnul de oprire */
const CODE128 = ('212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 '
  + '212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 '
  + '314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 '
  + '214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 114131 311141 411131 211412 211214 211232 2331112').split(' ');
export function code128(text: string): string {
  const values = [...text].map((c) => { const v = c.charCodeAt(0) - 32; if (v < 0 || v > 94) throw new Error('codul de bare are doar litere fara diacritice, cifre si semne'); return v; });
  const check = values.reduce((s, v, i) => s + v * (i + 1), 104) % 103;
  return [104, ...values, check, 106].map((v) => CODE128[v]).join('');
}
function barcodeSvg(text: string): string {
  let x = 10, bars = '';
  [...code128(text)].forEach((w, i) => { if (i % 2 === 0) bars += `<rect x="${x}" y="0" width="${w}" height="20"/>`; x += Number(w); });
  return `<svg class="bar" viewBox="0 0 ${x + 10} 20" preserveAspectRatio="none" shape-rendering="crispEdges">${bars}</svg>`;
}

/* coala cu 24 de etichete de 70 × 37 mm (3 × 8), cea mai raspandita; fara margini, deci se tipareste la 100 % */
const LABELS_CSS = `
.sheet { width: 210mm; height: 296.5mm; padding-top: 0.5mm; display: grid; grid-template-columns: repeat(3, 70mm); grid-auto-rows: 37mm; break-after: page; overflow: hidden; }
.sheet:last-child { break-after: auto; }
.label { padding: 2.6mm 3mm 2mm 4mm; overflow: hidden; display: grid; grid-template-columns: 1fr 25mm; grid-template-rows: auto 1fr auto; column-gap: 2mm; font-size: 6.6pt; line-height: 1.25; }
.label .code { font-size: 14pt; font-weight: 600; line-height: 1; white-space: nowrap; }
.label .copy { text-align: right; font-size: 7pt; white-space: nowrap; }
.label .what { min-width: 0; padding-top: 1mm; }
.label .name { font-size: 8pt; font-weight: 600; }
.label .dims { font-size: 10pt; font-weight: 600; white-space: nowrap; margin: 0.4mm 0; }
.label .cut { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.label .mat { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; }
.label .lies { padding-top: 0.6mm; font-size: 5.6pt; line-height: 1.12; text-align: center; }
.label .edges { width: 25mm; height: 13mm; }
.label .foot { grid-column: 1 / 3; display: flex; justify-content: space-between; align-items: flex-end; gap: 2mm; }
.label .from { min-width: 0; overflow: hidden; }
.label .bar { width: 34mm; height: 6.4mm; }
.label .prog { font-size: 6pt; text-align: center; }
.label.long .what { padding-top: 0; } .label.long .name { font-size: 7pt; line-height: 1.1; } .label.long .dims { margin: 0; }`;
/* doar pe etichetele cu optiuni: placa sau randul furnizorului langa cod, cota de taiat sub cea finita (randurile se strang cat sa incapa) */
const LABELS_MORE_CSS = `
.label .code { display: flex; align-items: center; gap: 1.8mm; min-width: 0; }
.label .at { font-size: 6.3pt; font-weight: 400; line-height: 1.12; } .label .line { font-size: 10pt; line-height: 1; border: 0.3mm solid #111; padding: 0.3mm 0.9mm; }
.label .saw { font-size: 7pt; font-weight: 600; line-height: 1.2; white-space: nowrap; }
.label.tight .what { padding-top: 0.3mm; } .label.tight .dims { margin: 0; line-height: 1.15; } .label.tight .mat, .label.tight .what .cut { font-size: 6pt; line-height: 1.16; } .label.long.tight .mat { -webkit-line-clamp: 1; }`;
export const LABELS_PER_PAGE = 24;
const MAX_LABELS = 5000;

export interface LabelOptions {
  order?: LabelOrder;          // implicit pe corpuri
  cutSize?: boolean;           // si cota de taiat, la piesele la care nu e cea finita
  barcodeOnAll?: boolean;      // si piesele fara gauri primesc cod de bare, cu codul lor (cele cu erori niciodata)
}

/** ce s-a ales la tiparire; lipsa = documentul obisnuit */
export interface ProductionDocumentOptions { labels?: LabelOptions; sheets?: readonly ProductionSection[] }

/** etichetele: una pe fiecare bucata, cu codul piesei si codul de bare al programului. Fara `options`: documentul obisnuit,
    acelasi octet cu octet; cu `options` (si gol), piesele oprite si cele care nu se taie ca in plan au semn pe desenul lor */
export function productionLabelsHtml(result: ProductionResult, info: ProductionDocumentInfo, options?: LabelOptions): string {
  const { model, rules } = result, cabinets = new Map(model.cabinets.map((c) => [c.id, c])), wrong = blockedParts(model);
  /* fronturile fara placa (MDF vopsit, sticla) nu intra in limita de piese a planului de taiere, dar au si ele eticheta */
  const count = model.parts.reduce((s, p) => s + p.quantity, 0);
  if (count > MAX_LABELS) throw new PricingInputError('TOO_MANY_PIECES', `Proiectul are ${count} etichete; un document are cel mult ${MAX_LABELS}. Împărțiți proiectul sau micșorați cantitățile.`);
  const other = options ? cutSizeNotes(model) : new Map<string, string[]>(), sheeted = new Set(model.materials.flatMap((m) => (m.sheet ? [m.id] : [])));
  const labels = new Map<string, (place: LabelPlace) => string>();
  for (const p of model.parts) {
    const c = cabinets.get(p.cabinetId), programs: CncProgram[] = p.ops.length && !wrong.has(p.id) ? programsFor(p, rules.files) : [];
    /* placa desenata cum sta pe masa la primul program: cantul si cuvintele de pe margini, iar dedesubt ce fata e in sus */
    const lies = firstPlacement(p, rules.files, !wrong.has(p.id));
    const stop: [string, string] | undefined = !options ? undefined : wrong.has(p.id) ? ['NU TĂIAȚI', 'ÎNCĂ'] : other.has(p.id) ? ['NU SE TAIE', 'CA ÎN PLAN'] : undefined;
    const picture = `<div class="lies">${edgeIcon(programPartEdges(lies, p.edges), 100, edgeWords(p, lies), stop)}${esc(faceUpLabel(p, lies.faceUp))} în sus</div>`;
    const program = programs.length ? `<div>${barcodeSvg(programs[0].name)}<div class="prog">${programs.map((x) => esc(x.name)).join(' + ')}</div></div>`
      : options?.barcodeOnAll && !wrong.has(p.id) ? `<div>${barcodeSvg(p.id)}<div class="prog">${esc(p.id)} · fără găuri</div></div>` : `<div class="prog">${wrong.has(p.id) ? '<b>are erori: fără program</b>' : 'fără găuri în program'}</div>`;
    /* piesa oprita sau cu alta cota decat in plan nu primeste cota de taiat: cea din plan nu e buna */
    const saw = options?.cutSize && !stop && (p.cutLength !== p.length || p.cutWidth !== p.width) ? `<div class="saw">de tăiat ${mm(p.cutLength)} × ${mm(p.cutWidth)}</div>` : '';
    const beside = ({ sheet, line }: LabelPlace): string => (line ? `<span class="line">${esc(line)}</span>`
      : sheet ? `<span class="at"><b>Placa ${sheet.no}</b> din ${sheet.of}<br>piesa ${sheet.piece} din ${sheet.pieces}</span>`
      : options?.order !== 'SAW' || wrong.has(p.id) ? '' : `<span class="at">${p.materialId && sheeted.has(p.materialId) ? '<b>Nu încape</b><br>pe placă' : '<b>Se comandă</b><br>la cota finită'}</span>`);
    const side = p.hinge === 'LEFT' ? ' · balamale stânga' : p.hinge === 'RIGHT' ? ' · balamale dreapta' : p.position === 'LEFT' ? ' · stânga' : p.position === 'RIGHT' ? ' · dreapta' : '';
    /* numele lung sta pe doua randuri: literele lui se micsoreaza, ca subsolul (programul, amprenta) sa incapa */
    labels.set(p.id, (place) => `<div class="label${(p.name + side).length > 24 ? ' long' : ''}${saw ? ' tight' : ''}"><div class="code">${esc(p.id)}${stop ? ' !' : ''}${beside(place)}</div><div class="copy">bucata <b>${place.copy}</b> din ${p.quantity}</div>
<div class="what"><div class="name">${esc(p.name)}${side}</div><div class="dims">${mm(p.length)} × ${mm(p.width)} × ${mm(p.thickness)}</div>${saw}<div class="mat">${esc(p.materialName)}</div><div class="cut">${esc(c?.name ?? '')}${c?.roomName ? ` · ${esc(c.roomName)}` : ''}</div></div>${picture}
<div class="foot"><div class="from"><div class="cut">${esc(info.projectNumber)} · ${info.versionNo === null ? 'ciornă' : `v${info.versionNo}`}</div><div class="cut">${esc(result.fingerprint)}</div></div>${program}</div></div>`);
  }
  const all = labelSequence(result, options?.order).map((place) => labels.get(place.partId)?.(place) ?? ''), pages: string[] = [];
  for (let i = 0; i < all.length; i += LABELS_PER_PAGE) pages.push(`<div class="sheet">${all.slice(i, i + LABELS_PER_PAGE).join('')}</div>`);
  return `<!DOCTYPE html><html lang="ro"><head><meta charset="utf-8"><title>${esc(`Etichete ${info.projectNumber}`)}</title><style>
@page { size: A4 portrait; margin: 0; }
${BASE_CSS}${LABELS_CSS}${options ? LABELS_MORE_CSS : ''}</style></head><body>${pages.join('')}</body></html>`;
}
