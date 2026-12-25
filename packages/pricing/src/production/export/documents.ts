/* Productie: documentele tiparite (HTML pentru PDF), construite in workerul motorului. Fara preturi si fara client.
   Reguli: orice text venit din proiect trece prin `esc`; doar caractere din fontul documentelor (fara sageti, ≤, ≥, ✓);
   marimea colii vine din `@page`, iar culorile raman citibile pe o imprimanta alb-negru. */
import { PricingInputError } from '../../errors';
import { firstPlacement, programPartEdges, programsFor, type CncProgram, type TableEdge } from '../programs';
import type { ProductionRules } from '../rules';
import { assemblySteps, type AssemblyNote, type AssemblyTitle } from '../steps';
import type {
  CutMaterialPlan, CutSheet, EdgeBand, EdgeBands, HardwareItem, HardwareKind, ProductionCabinet, ProductionIssue, ProductionMaterial, ProductionModel, ProductionPart, ProductionResult, SupportLevel,
} from '../types';
import { blockedParts } from '../validate';
import { cutSheetSvg } from './cut-drawing';
import { cutLines } from './cut-files';
import { edgeWords, faceUpLabel, mirrorPairOf, mm, partDrawingSvg } from './drawing';
import { assemblyStepSvgs, cabinetFrontSvg, cabinetIsometricSvg, partNumber } from './isometric';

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
function edgeIcon(bands: Record<TableEdge, EdgeBand>, width: number, words?: Partial<Record<TableEdge, string>>): string {
  const h = width * (words ? 0.52 : 0.62), pad = words ? width * 0.13 : 2.5, x0 = pad, y0 = pad, x1 = width - pad, y1 = h - pad, thick = width > 60 ? 3.4 : 2.4, thin = width > 60 ? 1.3 : 1;
  const side = (band: string, a: number, b: number, c: number, d: number) => (band ? `<path d="M${a} ${b}L${c} ${d}" stroke="#000" stroke-width="${band === '2' ? thick : thin}"/>` : '');
  const word = (t: string | undefined, x: number, y: number, turn = false) => (t ? `<text x="${x}" y="${y}" font-size="${width * 0.085}" text-anchor="middle" dominant-baseline="central"${turn ? ` transform="rotate(-90 ${x} ${y})"` : ''}>${esc(t)}</text>` : '');
  return `<svg class="edges" width="${width}" height="${h}" viewBox="0 0 ${width} ${h}"><rect x="${x0}" y="${y0}" width="${x1 - x0}" height="${y1 - y0}" fill="#fff" stroke="#9a9a9a" stroke-width="0.6"/>`
    + side(bands.TOP, x0, y0, x1, y0) + side(bands.BOTTOM, x0, y1, x1, y1) + side(bands.LEFT, x0, y0, x0, y1) + side(bands.RIGHT, x1, y0, x1, y1)
    + (words ? word(words.TOP, width / 2, pad * 0.45) + word(words.BOTTOM, width / 2, h - pad * 0.45) + word(words.LEFT, pad * 0.45, h / 2, true) + word(words.RIGHT, width - pad * 0.45, h / 2, true) : '')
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
.cols { display: flex; gap: 8mm; } .cols > div { flex: 1; }
.pair, .full { break-inside: avoid; margin: 0 0 6mm; }
.pair { display: grid; grid-template-columns: 1fr 1fr; column-gap: 5mm; }
/* un desen mai inalt decat pagina se micsoreaza cat sa ramana intreg pe ea (sub randul cu codul lui) */
.draw svg { width: 100%; height: auto; max-height: 258mm; }
.draw .tag { display: flex; gap: 3mm; align-items: baseline; font-size: 8.5pt; border-top: 0.35mm solid #111; padding-top: 1.5mm; margin-bottom: 1mm; }
.draw .tag b { font-size: 11pt; }
.steps { display: grid; grid-template-columns: repeat(3, 1fr); gap: 5mm 6mm; }
.step { break-inside: avoid; border-top: 0.25mm solid #cfcac2; padding-top: 1.5mm; }
.step svg { width: 100%; height: auto; }
.step h4 { margin: 1mm 0 0.8mm; font-size: 9.2pt; font-weight: 600; line-height: 1.25; } .step p { margin: 0 0 0.8mm; font-size: 8.2pt; line-height: 1.3; }`;

/* ------------------------------ montajul pas cu pas ------------------------------ */
/* aceiasi pasi ca in pagina (steps.ts), cu textele hartiei: aici se vorbeste cu „dumneavoastra” */
const STEP_TITLES: Record<AssemblyTitle, string> = {
  PREPARE: 'Pregătiți plăcile pe masă', FRAME: 'Începeți carcasa pe laterala din stânga', FRAME_DESK: 'Prindeți traversa între picioare', CLOSE: 'Închideți carcasa cu laterala din dreapta',
  CLOSE_DESK: 'Prindeți blatul de picioare', BACK: 'Puneți spatele', FEET: 'Puneți picioarele și plinta', FEET_LEGS: 'Puneți picioarele', FEET_PLINTH: 'Puneți plinta',
  INSIDE: 'Puneți polițele', INSIDE_RAIL: 'Puneți bara de haine', INSIDE_BOTH: 'Puneți polițele și bara de haine', DRAWERS: 'Montați cutiile sertarelor', DRAWER_FRONTS: 'Prindeți fronturile sertarelor',
  DOORS: 'Puneți ușile', DOORS_FLAP: 'Puneți clapeta', FINISH: 'Puneți restul pieselor', FINISH_HANDLES: 'Puneți mânerele', LOOSE: 'Piesele, la locul lor',
};
const STEP_NOTES: Record<AssemblyNote, string> = {
  MIRRORED_SIDES: 'Laterala din stânga și cea din dreapta sunt în oglindă: nu le încurcați.', DIVIDER_FIRST: 'Prindeți întâi despărțitorul de plăcile de sus și de jos, abia apoi laterala.',
  SHELF_BETWEEN_DIVIDERS: 'Prindeți întâi polița fixă dintre despărțitori, apoi plăcile de sus și de jos, abia apoi laterala.',
  TOP_FACE_DOWN: 'Lucrați cu blatul întors, cu fața în jos.',
  DOWELS_DRY: 'Diblurile se pun fără adeziv, ca să se poată desface corpul.', DOWELS_GLUE: 'Puneți adeziv la dibluri: îmbinarea nu se mai desface.',
  JOINTS_BY_HAND: 'O parte din îmbinări nu sunt în program: se fac pe loc.', TIGHTEN_CAMS: 'Strângeți excentricele abia acum, când toate plăcile stau la locul lor.',
  CHECK_DIAGONALS: 'Măsurați diagonalele înainte să fixați spatele: trebuie să fie egale.', HANG_ON_WALL: 'Agățați corpul pe perete înainte să puneți polițele și ușile.',
  FIX_TO_WALL: 'Corp înalt: prindeți-l de perete, ca să nu se răstoarne.', SHELVES_BY_HAND: 'Polițele nu au suporți în program: potriviți-le la montaj.',
  BOX_JOINT_BY_HAND: 'Cutiile au doar plăcile tăiate: îmbinarea lor nu e în program.', BOX_SYSTEM_SHEET: 'Lateralele metalice țin de sistemul ales: urmați fișa lui.',
  EVEN_GAPS: 'Potriviți rosturile înainte să strângeți fronturile.', SLIDING_TRACKS: 'Șinele nu sunt în desen: montați-le după fișa sistemului.', CORNER_DOORS: 'Ușile pliante ale colțului se potrivesc la montaj.',
  HINGE_NO_PLATE: 'Unele balamale nu au placă în dreptul lor: vedeți avertizările corpului.', LIFT_TEMPLATE: 'Ridicătorul clapetei se pune după șablonul producătorului.',
  ADJUST_HINGES: 'Reglați balamalele la sfârșit, până sunt rosturile egale.', END_PANELS_LAST: 'Panourile de capăt se pun la urmă: ascund capetele confirmatelor.',
  TEMPLATE: 'O parte din feronerie nu are găuri în program: se pune după șablon.', NO_JOINTS: 'Îmbinările acestui mobilier nu sunt în program: le alege firma.',
};
const STEP_HARDWARE: Record<HardwareKind, [string, string]> = {
  CAM: ['excentric', 'excentrice'], CAM_BOLT: ['bolț de excentric', 'bolțuri de excentric'], CONFIRMAT: ['confirmat', 'confirmate'], DOWEL: ['diblu', 'dibluri'], SHELF_PIN: ['suport de poliță', 'suporți de poliță'],
  HINGE: ['balama', 'balamale'], HINGE_PLATE: ['plăcuță de balama', 'plăcuțe de balama'], RUNNER: ['pereche de glisiere', 'perechi de glisiere'], HANDLE: ['mâner', 'mânere'], LEG: ['picior', 'picioare'],
  RAIL: ['bară de haine', 'bare de haine'], LIFT: ['ridicător', 'ridicătoare'], HANGER: ['agățător de perete', 'agățători de perete'],
};
/* o pagina in plus la fiecare corp: la proiectele mari documentul ar iesi prea incet, deci acolo montajul ramane pe ecran */
export const STEP_PAGES_MAX = 60;

function stepsHtml(model: ProductionModel, c: ProductionCabinet): string {
  const steps = assemblySteps(model, c.id);
  /* un singur pas (piese fara imbinari in program) nu are ce arata in plus fata de pagina corpului */
  if (steps.length < 2) return '';
  const pictures = attempt(() => assemblyStepSvgs(model, c.id, steps, { widthPx: 230, heightPx: 170 }));
  if (!pictures) return '';
  const carrier = new Map(model.parts.filter((p) => p.cabinetId === c.id).flatMap((p) => p.boardKeys.map((key) => [key, p.id] as const)));
  const cell = (s: (typeof steps)[number], i: number): string => {
    /* la pregatire: placile in care se pune feroneria */
    const keys = new Set(s.kind === 'PREPARE' ? s.hardwareItems.map((h) => c.hardware[h].boardKey) : []), ids = s.boards.length ? s.boards.map((b) => b.partId) : [...keys].flatMap((k) => (k && carrier.get(k)) || []);
    const own = new Map<string, number>();
    for (const id of ids) { const no = partNumber(id); own.set(no, (own.get(no) ?? 0) + 1); }
    const pieces = [...own].sort((a, b) => a[0].localeCompare(b[0], 'en', { numeric: true })).map(([no, n]) => `<span class="nw">${esc(no)}${n > 1 ? ` × ${n}` : ''}</span>`);
    const hardware = s.hardware.map((h) => many(h.kind === 'RUNNER' ? Math.ceil(h.count / 2) : h.count, ...STEP_HARDWARE[h.kind])).join(', ');
    const what = [pieces.length ? `${ids.length === 1 ? 'Piesa' : 'Piesele'} ${pieces.join(', ')}` : '', esc(hardware)].filter(Boolean).join(' · ');
    return `<div class="step">${pictures[i]}<h4>${i + 1}. ${STEP_TITLES[s.title]}</h4>${what ? `<p class="soft">${what}</p>` : ''}${s.notes.map((n) => `<p>${STEP_NOTES[n]}</p>`).join('')}</div>`;
  };
  return `<section class="page"><div class="head"><h2>${esc(c.no)} · Montajul pas cu pas</h2><span class="nw">${esc(c.name)} · ${many(steps.length, 'pas', 'pași')}</span></div>
<p class="soft">Mai închis: ce se pune la pasul acela. Numerele pieselor sunt cele de pe etichete, fără codul corpului.</p><div class="steps"${steps.length > 9 ? ' style="grid-template-columns:repeat(4,1fr)"' : ''}>${steps.map(cell).join('')}</div></section>`;
}

interface Drawing { no: string; svg: string; wide: boolean; names: string[]; pieces: number }
/* peste atatea gauri desenul ia toata latimea colii; celelalte stau cate doua pe rand */
const WIDE_HOLES = 14, FULL_PX = 718, HALF_PX = 360;

/* desenele la fel (aceeasi placa, aceleasi gauri, aceeasi asezare) apar o data, cu toate codurile */
/* un desen care nu iese nu opreste toata hartia: lipseste doar el */
const attempt = <T>(make: () => T): T | null => { try { return make(); } catch { return null; } };

/* `failed` = piesele al caror desen nu a iesit: se scriu langa cele cu erori */
function drawingsOf(parts: ProductionPart[], rules: ProductionRules, skip: ReadonlySet<string>): { drawings: Drawing[]; of: Map<string, string[]>; failed: string[] } {
  const byLook = new Map<string, Drawing & { part: ProductionPart; program: CncProgram }>(), of = new Map<string, string[]>(), failed: string[] = [];
  const draw = (part: ProductionPart, program: CncProgram, wide: boolean, pairId?: string) =>
    partDrawingSvg(part, program, { theme: 'print', widthPx: wide ? FULL_PX : HALF_PX, maxBoardPx: wide ? 420 : 300, ...(pairId ? { pairId } : {}) });
  for (const part of parts) {
    if (!part.ops.length || skip.has(part.id)) continue;
    /* desenul fara cod, fara numar de bucati si fara numerele imbinarilor (nu se vad pe hartie) = cum arata placa */
    const looks = attempt(() => programsFor(part, rules.files).map((program) => {
      const wide = program.drills.length + program.sideDrills.length > WIDE_HOLES;
      return { program, wide, look: draw({ ...part, id: '#', quantity: 1 }, program, wide).replace(/ data-joint="[^"]*"/g, '') };
    }));
    if (!looks) { failed.push(part.id); continue; }
    for (const { program, wide, look } of looks) {
      let d = byLook.get(look);
      if (!d) byLook.set(look, (d = { no: `D${byLook.size + 1}`, svg: '', wide, names: [], pieces: 0, part, program }));
      d.names.push(program.name);
      d.pieces += part.quantity;
      of.set(part.id, [...(of.get(part.id) ?? []), d.no]);
    }
  }
  /* perechea in oglinda se numeste doar cand desenul e al unei singure piese; altfel ramane observatia generala */
  const drawings = [...byLook.values()].map(({ part, program, ...d }): Drawing => ({ ...d, svg: draw({ ...part, quantity: d.pieces }, program, d.wide, d.names.length === 1 ? mirrorPairOf({ parts }, part)?.id : undefined) }));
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

function rulesHtml(r: ProductionRules, sliding: boolean): string {
  const j = r.joinery, h = r.hinges, s = r.shelves, bySheet = 'după șablon';
  const joint = j.system === 'CONFIRMAT' ? 'confirmat' : j.system === 'ECCENTRIC' ? 'excentric cu bolț' : 'ca în ofertă';
  const rows: [string, string][] = [
    ['Îmbinarea carcasei', `${joint}; excentric Ø${mm(j.camDiameterMm)} la ${mm(j.camDistanceMm)} mm de capăt, bolț Ø${mm(j.boltFaceDiameterMm)} × ${mm(j.boltFaceDepthMm)} mm în placă; confirmat Ø${mm(j.confirmatFaceDiameterMm)} / Ø${mm(j.confirmatEdgeDiameterMm)} × ${mm(j.confirmatEdgeDepthMm)} mm; prima îmbinare la ${mm(j.frontMm)} mm de față`],
    ['Dibluri', j.dowels === 'NONE' ? 'fără' : `${j.dowels === 'ALL' ? 'la toate îmbinările' : 'doar la traverse'}, Ø${mm(j.dowelDiameterMm)} × ${mm(j.dowelFaceDepthMm)} mm în placă, ${mm(j.dowelEdgeDepthMm)} mm în muchie`],
    ['Suporți de poliță', s.holes === 'NONE' ? 'fără găuri' : `Ø${mm(s.diameterMm)} × ${mm(s.depthMm)} mm, la ${mm(s.frontMm)} mm de față; ${s.holes === 'ROWS' ? 'rânduri la 32 mm pe toată înălțimea' : s.holes === 'EXACT' ? 'doar la înălțimea poliței' : `încă ${s.extraPositions} poziții în sus și în jos, la 32 mm`}`],
    ['Balamale', `cupa Ø${mm(h.cupDiameterMm)}, cu marginea la ${mm(h.cupEdgeMm)} mm de muchie, prima la ${mm(h.endMm)} mm de capăt; plăcuța ${h.plate === 'NONE' ? bySheet : `Ø${mm(h.plateDiameterMm)} × ${mm(h.plateDepthMm)} mm, la ${mm(h.plateSetbackMm)} mm de față`}`],
    ...(sliding ? [['Uși glisante', `${r.sliding.heightDeductionMm === null ? 'nu e scris cu cât e ușa mai scundă decât golul' : `ușa e cu ${mm(r.sliding.heightDeductionMm)} mm mai scundă decât golul`}; șinele ocupă ${mm(r.sliding.trackDepthMm)} mm din adâncime`] as [string, string]] : []),
    ['Glisiere', [r.runners.ball === 'TEMPLATE' ? `simple: ${bySheet}` : `simple: ${r.runners.ball.replace(/_/g, ' ')}`, r.runners.box === 'TEMPLATE' ? `sertare metalice: ${bySheet}` : `sertare metalice: ${r.runners.box.replace(/_/g, ' ')}`].join('; ')],
    ['Mânere', r.handles.holes === 'NONE' ? 'fără găuri în program' : r.handles.holes === 'KNOB' ? `buton, Ø${mm(r.handles.diameterMm)} mm` : `distanța ${mm(r.handles.spacingMm)} mm, Ø${mm(r.handles.diameterMm)} mm`],
    ['Fața a doua', `placa se întoarce peste latura ${r.files.flipAxis === 'SHORT' ? 'scurtă' : 'lungă'}`],
    ['Cotele programelor', r.files.programSize === 'FINISHED' ? 'finite: se găurește după aplicarea cantului' : 'de tăiere: se găurește înainte de cant'],
  ];
  return `<table><tbody>${rows.map(([a, b]) => `<tr><td class="nw b">${a}</td><td>${esc(b)}</td></tr>`).join('')}</tbody></table>`;
}

function summaryHtml(result: ProductionResult, info: ProductionDocumentInfo): string {
  const { model, plan } = result, planOf = new Map(plan.materials.map((m) => [m.materialId, m]));
  const pieces = model.parts.reduce((s, p) => s + p.quantity, 0), holes = model.parts.reduce((s, p) => s + p.quantity * p.ops.filter((o) => o.kind === 'HOLE').length, 0);
  const sheets = plan.materials.reduce((s, m) => s + m.sheetCount, 0), cut = plan.materials.reduce((s, m) => s + m.cutLengthM, 0), cabinets = model.cabinets.reduce((s, c) => s + c.quantity, 0);
  const material = (m: ProductionMaterial): string => {
    const own = model.parts.filter((p) => p.materialId === m.id), n = own.reduce((s, p) => s + p.quantity, 0), p = planOf.get(m.id);
    const area = own.reduce((s, x) => s + (x.quantity * x.length * x.width) / 1e6, 0);
    const how = !m.sheet ? '<td colspan="3" class="soft">nu se taie din plăci întregi</td>' : `<td class="n b">${p?.sheetCount ?? 0}</td><td class="n">${p ? percent(p.usage) : '–'}</td><td class="n">${p ? mm(p.cutLengthM) : '–'}</td>`;
    return `<tr><td>${esc(m.name)}${m.code ? ` <span class="soft">${esc(m.code)}</span>` : ''}</td><td class="nw">${m.sheet ? `${mm(m.sheet.length)} × ${mm(m.sheet.width)}` : '–'} × ${mm(m.thickness)}</td><td class="n">${n}</td><td class="n">${mm(area)}</td>${how}</tr>`;
  };
  const boards = new Map<string, number>();      // placile unui corp, nu felurile de piese
  for (const p of model.parts) boards.set(p.cabinetId, (boards.get(p.cabinetId) ?? 0) + p.perCabinet);
  const lost = plan.materials.flatMap((m) => m.unplaced.map((u) => `${u.partId} (${u.count} buc.)`));
  return `<header class="top"><div><h1>Fișe de producție</h1><div class="b">${esc(info.projectNumber)}</div><div class="soft">${versionText(info)} din ${day(info.day)} · amprenta calculului <b>${esc(result.fingerprint)}</b></div></div><div class="company">${logo(info)}${esc(info.companyName)}</div></header>
<div class="note"><b>Înainte de prima piesă:</b> faceți proba pe un panou de test. Verificați cotele, fața de sus și sensul în care se întoarce placa, abia apoi tăiați și găuriți tot proiectul. Amprenta calculului, de mai sus, e scrisă și pe etichete și în numele dosarului cu programe: dacă diferă, hârtiile și fișierele vin din calcule diferite.</div>
<div class="tiles"><div><b>${thousands(cabinets)}</b>corpuri</div><div><b>${thousands(pieces)}</b>piese</div><div><b>${thousands(sheets)}</b>plăci întregi</div><div><b>${thousands(cut)}</b>metri de tăietură</div><div><b>${thousands(holes)}</b>găuri</div></div>
<h3>Materiale</h3><table><thead><tr><th>Material</th><th>Placa (mm)</th><th class="n">Piese</th><th class="n">m²</th><th class="n">Plăci</th><th class="n">Folosit</th><th class="n">Tăietură (m)</th></tr></thead><tbody>${model.materials.map(material).join('')}</tbody></table>
${lost.length ? `<div class="issue ERROR" style="margin-top:2mm"><b>Nu încap pe placă:</b> ${esc(list(lost))}.</div>` : ''}
<h3>Corpuri</h3><table><thead><tr><th>Nr.</th><th>Corp</th><th>Camera</th><th>L × Î × A (mm)</th><th class="n">Buc.</th><th class="n">Piese</th><th>Găurire</th></tr></thead><tbody>${model.cabinets.map((c) => `<tr><td class="b">${esc(c.no)}</td><td>${esc(c.name)}</td><td>${esc(c.roomName)}</td><td class="nw">${mm(c.W)} × ${mm(c.H)} × ${mm(c.D)}</td><td class="n">${c.quantity}</td><td class="n">${boards.get(c.id) ?? 0}</td><td>${SUPPORT[c.support]}</td></tr>`).join('')}</tbody></table>
${model.cabinets.length > STEP_PAGES_MAX ? `<p class="soft" style="margin-top:1.5mm">Paginile „Montajul pas cu pas” se tipăresc la proiectele de cel mult ${STEP_PAGES_MAX} de corpuri; la acesta montajul se vede pe ecran, la fiecare corp, cu butonul „Montaj”.</p>` : ''}
${model.issues.length ? `<h3>De verificat</h3>${issuesHtml(model.issues)}` : ''}
<h3>Regulile de găurire folosite</h3>${rulesHtml(result.rules, model.parts.some((p) => p.kind === 'SLIDING_DOOR'))}`;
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

function hardwareHtml(items: HardwareItem[]): string {
  const rows = new Map<string, { text: string; n: number; drilled: boolean }>();
  for (const h of items) {
    const text = [HARDWARE[h.kind], h.variant ? VARIANT[h.variant] ?? '' : '', h.size && (h.kind === 'RUNNER' || h.kind === 'RAIL') ? `${mm(h.size)} mm` : ''].filter(Boolean).join(' '), key = `${text}|${h.drilled !== false}`;
    const r = rows.get(key);
    if (r) r.n += 1; else rows.set(key, { text, n: 1, drilled: h.drilled !== false });
  }
  if (!rows.size) return '';
  return `<div><h3>Feroneria unui corp</h3><table><tbody>${[...rows.values()].map((r) => `<tr><td>${esc(r.text)}</td><td class="n b">${r.n} buc.</td><td class="soft">${r.drilled ? 'găurile sunt în program' : 'după șablon'}</td></tr>`).join('')}</tbody></table></div>`;
}

function cabinetHtml(result: ProductionResult, c: ProductionCabinet, drawings: Map<string, string[]>): string {
  const { model } = result, own = model.parts.filter((p) => p.cabinetId === c.id), issues = model.issues.filter((i) => i.cabinetId === c.id);
  const row = (p: ProductionPart): string => {
    const cutSame = p.cutLength === p.length && p.cutWidth === p.width;
    return `<tr><td class="b nw">${esc(p.id)}</td><td>${esc(p.name)}${p.hinge === 'LEFT' ? ' <span class="soft">(balamale stânga)</span>' : p.hinge === 'RIGHT' ? ' <span class="soft">(balamale dreapta)</span>' : p.position === 'LEFT' ? ' <span class="soft">(stânga)</span>' : p.position === 'RIGHT' ? ' <span class="soft">(dreapta)</span>' : ''}</td><td class="soft">${esc(p.materialName)}</td><td class="nw b">${mm(p.length)} × ${mm(p.width)} × ${mm(p.thickness)}</td><td class="nw">${cutSame ? '<span class="soft">la fel</span>' : `${mm(p.cutLength)} × ${mm(p.cutWidth)}`}</td><td class="n">${p.perCabinet}</td><td>${edgeIcon(byLength(p.edges), 26)}</td><td class="nw">${drawings.get(p.id)?.join(', ') ?? '–'}</td></tr>`;
  };
  const views = own.some((p) => p.frames.length)
    ? attempt(() => cabinetIsometricSvg(model, c.id, { theme: 'print', widthPx: 410, maxHeightPx: 330, hideFronts: true }) + cabinetFrontSvg(model, c.id, { theme: 'print', widthPx: 270, maxHeightPx: 300 })) : null;
  return `<section class="page"><div class="head"><h2>${esc(c.no)} · ${esc(c.name)}</h2><span class="nw">${esc(c.roomName)}${c.roomName ? ' · ' : ''}${mm(c.W)} × ${mm(c.H)} × ${mm(c.D)} mm · <b>${c.quantity} buc.</b></span></div>
${views ? `<div class="views">${views}</div>` : ''}
<table><thead><tr><th>Cod</th><th>Piesa</th><th>Material</th><th>Cotă finită</th><th>De tăiat</th><th class="n">Buc.</th><th>Cant</th><th>Desen</th></tr></thead><tbody>${own.map(row).join('')}</tbody></table>
<p class="soft" style="margin:1.5mm 0 0;font-size:8pt">Cantul: linia groasă e de 2 mm, cea subțire de 0,4 mm; jos e muchia din față (la uși, cea cu balamale). „Buc.” = pe un corp.</p>
<div class="cols">${hardwareHtml(c.hardware)}${issues.length ? `<div><h3>De verificat la acest corp</h3>${issuesHtml(issues.map((i) => ({ ...i, cabinetNo: undefined })))}</div>` : ''}</div></section>`;
}

/** fisele de productie: sumar, planul de debitare, corpurile cu piesele lor, desenul de gaurire al fiecarei piese */
export function productionSheetsHtml(result: ProductionResult, info: ProductionDocumentInfo): string {
  const { model, plan, rules } = result;
  /* piesele cu erori nu primesc desen: gaurile lor nu sunt sigure */
  const wrong = blockedParts(model), { drawings, of, failed } = drawingsOf(model.parts, rules, wrong);
  const bare = model.parts.filter((p) => p.ops.length && (wrong.has(p.id) || failed.includes(p.id))).map((p) => p.id);
  const remarks = remarksOf(model);
  const boards = plan.materials.map((m) => {
    let before = 0;
    return m.sheets.map((s) => { const html = sheetHtml(result, m, s, before, model.materials.find((x) => x.id === m.materialId), wrong, remarks); before += s.repeat; return html; }).join('');
  }).join('');
  const drill = (d: Drawing): string => `<div class="draw"><div class="tag"><b>${d.no}</b><span>${esc(list(d.names))}</span><span class="soft nw">${many(d.pieces, 'piesă', 'piese')}</span></div>${d.svg}</div>`;
  const rows: Drawing[][] = [];
  for (const d of drawings) { const last = rows[rows.length - 1]; if (!d.wide && last?.length === 1 && !last[0].wide) last.push(d); else rows.push([d]); }
  const drills = rows.map((r) => `<div class="${r[0].wide ? 'full' : 'pair'}">${r.map(drill).join('')}</div>`).join('');
  const foot = `font-family: "Inter Documente", Inter, Arial, sans-serif; font-size: 7.5pt; color: #555;`;
  return `<!DOCTYPE html><html lang="ro"><head><meta charset="utf-8"><title>${esc(`Fișe de producție ${info.projectNumber}`)}</title><style>
@page { size: A4 portrait; margin: 11mm 10mm 13mm; @bottom-left { content: "${cssText(info.projectNumber)} · ${cssText(versionText(info))} · ${cssText(result.fingerprint)}"; ${foot} } @bottom-right { content: counter(page) " / " counter(pages); ${foot} } }
${BASE_CSS}${SHEETS_CSS}</style></head><body>${summaryHtml(result, info)}${boards}${model.cabinets.map((c) => cabinetHtml(result, c, of) + (model.cabinets.length <= STEP_PAGES_MAX ? stepsHtml(model, c) : '')).join('')}
${drawings.length || bare.length ? `<section class="page"><div class="head"><h2>Desenele de găurire</h2><span class="soft nw">${many(drawings.length, 'desen', 'desene')}</span></div><p class="soft">Fiecare desen arată placa așa cum stă pe masă, cu fața numită în colț în sus. Cotele se iau de la originea din stânga jos.</p>${bare.length ? `<div class="issue ERROR"><b>Fără desen, au erori:</b> ${esc(list(bare))}.</div>` : ''}${drills}</section>` : ''}
</body></html>`;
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
const PER_SHEET = 24, MAX_LABELS = 5000;

/** etichetele: una pe fiecare bucata, cu codul piesei si codul de bare al programului */
export function productionLabelsHtml(result: ProductionResult, info: ProductionDocumentInfo): string {
  const { model, rules } = result, cabinets = new Map(model.cabinets.map((c) => [c.id, c])), wrong = blockedParts(model);
  /* fronturile fara placa (MDF vopsit, sticla) nu intra in limita de piese a planului de taiere, dar au si ele eticheta */
  const count = model.parts.reduce((s, p) => s + p.quantity, 0);
  if (count > MAX_LABELS) throw new PricingInputError('TOO_MANY_PIECES', `Proiectul are ${count} etichete; un document are cel mult ${MAX_LABELS}. Împărțiți proiectul sau micșorați cantitățile.`);
  const labels: string[] = [];
  for (const p of model.parts) {
    const c = cabinets.get(p.cabinetId), programs: CncProgram[] = p.ops.length && !wrong.has(p.id) ? programsFor(p, rules.files) : [];
    /* placa desenata cum sta pe masa la primul program: cantul si cuvintele de pe margini, iar dedesubt ce fata e in sus */
    const lies = firstPlacement(p, rules.files, !wrong.has(p.id));
    const picture = `<div class="lies">${edgeIcon(programPartEdges(lies, p.edges), 100, edgeWords(p, lies))}${esc(faceUpLabel(p, lies.faceUp))} în sus</div>`;
    const program = programs.length ? `<div>${barcodeSvg(programs[0].name)}<div class="prog">${programs.map((x) => esc(x.name)).join(' + ')}</div></div>` : `<div class="prog">${wrong.has(p.id) ? '<b>are erori: fără program</b>' : 'fără găuri în program'}</div>`;
    const side = p.hinge === 'LEFT' ? ' · balamale stânga' : p.hinge === 'RIGHT' ? ' · balamale dreapta' : p.position === 'LEFT' ? ' · stânga' : p.position === 'RIGHT' ? ' · dreapta' : '';
    /* numele lung sta pe doua randuri: literele lui se micsoreaza, ca subsolul (programul, amprenta) sa incapa */
    const body = (copy: number): string => `<div class="label${(p.name + side).length > 24 ? ' long' : ''}"><div class="code">${esc(p.id)}</div><div class="copy">bucata <b>${copy}</b> din ${p.quantity}</div>
<div class="what"><div class="name">${esc(p.name)}${side}</div><div class="dims">${mm(p.length)} × ${mm(p.width)} × ${mm(p.thickness)}</div><div class="mat">${esc(p.materialName)}</div><div class="cut">${esc(c?.name ?? '')}${c?.roomName ? ` · ${esc(c.roomName)}` : ''}</div></div>${picture}
<div class="foot"><div class="from"><div class="cut">${esc(info.projectNumber)} · ${info.versionNo === null ? 'ciornă' : `v${info.versionNo}`}</div><div class="cut">${esc(result.fingerprint)}</div></div>${program}</div></div>`;
    for (let i = 1; i <= p.quantity; i++) labels.push(body(i));
  }
  const pages: string[] = [];
  for (let i = 0; i < labels.length; i += PER_SHEET) pages.push(`<div class="sheet">${labels.slice(i, i + PER_SHEET).join('')}</div>`);
  return `<!DOCTYPE html><html lang="ro"><head><meta charset="utf-8"><title>${esc(`Etichete ${info.projectNumber}`)}</title><style>
@page { size: A4 portrait; margin: 0; }
${BASE_CSS}${LABELS_CSS}</style></head><body>${pages.join('')}</body></html>`;
}
