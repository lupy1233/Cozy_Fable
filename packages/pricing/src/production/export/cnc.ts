/* Productie: lista formatelor pentru utilaje si un singur loc din care se face fisierul unei asezari (programsFor → cncFile).
   Toate sunt EXPERIMENTALE (tested: false): scrise dupa documentatie si fisiere reale, dar nerulate pe nicio masina.
   Fisierele sunt ASCII cu CR LF; se scriu ca octeti, fara sa le schimbe cineva capetele de rand (woodWOP fara CR deschide
   o placa straina, fara nicio eroare). */
import { machineSays, type MachineRules } from '../export-rules';
import { programsFor, type CncProgram, type VerticalDrill } from '../programs';
import type { ProductionRules } from '../rules';
import type { ProductionPart } from '../types';
import { cixProgram, cixWarnings, type CixProfile } from './cix';
import { dxfForProgram, dxfWarnings, type DxfInput } from './dxf';
import { kdtProgram, kdtWarnings, type KdtProfile } from './kdt';
import { mprProgram, mprWarnings, num, placementText, type CncMeta, type MprProfile } from './mpr';
import { tcnProgram, tcnWarnings, type TcnProfile } from './tcn';
import { xxlProgram, xxlWarnings, type XxlProfile } from './xxl';

export { placementText };
export type { CixProfile, CncMeta, DxfInput, KdtProfile, MprProfile, TcnProfile, XxlProfile };

/* certainty = cat de sigure sunt regulile formatului, nu ca fisierul a fost incercat pe o masina */
export const CNC_FORMATS = [
  {
    id: 'MPR', ext: 'mpr', label: 'HOMAG / Weeke woodWOP (.mpr)', machine: 'Centre HOMAG și Weeke; îl importă și multe mașini chinezești de găurit pe șase fețe', certainty: 'HIGH', eol: 'CRLF', tested: false,
    notes: 'Deschideți un program în woodWOP și comparați dimensiunile plăcii, muchiile găurite și înălțimea găurilor din muchii înainte de prima placă; dacă apare altă placă, fișierul a fost modificat pe drum.',
  },
  {
    id: 'CIX', ext: 'cix', label: 'Biesse bSolid (.cix)', machine: 'Centre Biesse cu bSolid', certainty: 'MEDIUM', eol: 'CRLF', tested: false,
    notes: 'Verificați în bSolid că găurile din cele patru muchii cad în dreptul celor de pe față și că scula canalului este cea din mașina dumneavoastră, înainte de prima placă.',
  },
  {
    id: 'XXL', ext: 'xxl', label: 'SCM / Morbidelli Xilog Plus (.xxl)', machine: 'Centre SCM și Morbidelli cu Xilog Plus', certainty: 'MEDIUM', eol: 'CRLF', tested: false,
    notes: 'Verificați înainte de prima placă că mașina are originea și semnul adâncimii scrise în fișier (originea e în față la Record și Ergon, în spate la Author, Pratix și Tech; adâncimea e negativă la Record, Ergon și Pratix fără comandă OSAI): cu altă origine, placa iese oglindită.',
  },
  {
    id: 'TCN', ext: 'tcn', label: 'TPA: Felder, Format-4, Vitap, Busellato (.tcn)', machine: 'Mașini cu TpaCAD sau Edicad', certainty: 'MEDIUM', eol: 'CRLF', tested: false,
    notes: 'Verificați în TpaCAD numerotarea fețelor și semnul adâncimii înainte de prima placă: producătorul mașinii le poate schimba.',
  },
  {
    id: 'KDT', ext: 'xml', label: 'KDT, găurire pe șase fețe (.xml)', machine: 'Mașini KDT și compatibile', certainty: 'MEDIUM', eol: 'CRLF', tested: false,
    notes: 'Verificați pe o placă de probă cât de adânc ies găurile de trecere și de unde se măsoară înălțimea găurilor din muchii care nu sunt la mijlocul grosimii.',
  },
  {
    id: 'DXF', ext: 'dxf', label: 'DXF pe straturi (.dxf)', machine: 'Orice program CAM (freze, VCarve, Aspire, Alphacam)', certainty: 'MEDIUM', eol: 'CRLF', tested: false,
    notes: 'Legați o dată fiecare strat de scula lui în programul CAM și comparați o placă de probă cu fișa piesei; găurile din muchii au straturile lor.',
  },
] as const;
export type CncFormatId = (typeof CNC_FORMATS)[number]['id'];

/* setarile masinii; ce lipseste ramane pe valoarea implicita a formatului */
export interface CncOptions { mpr?: Partial<MprProfile>; cix?: Partial<CixProfile>; xxl?: Partial<XxlProfile>; tcn?: Partial<TcnProfile>; kdt?: Partial<KdtProfile>; dxf?: DxfInput }
export interface CncFile { name: string; content: string; warnings: string[] }

/* ultima verificare inainte de fisier: ce n-ar trebui sa ajunga niciodata pe masina */
const MIN_LEFT_MM = 2;                               // materialul ramas sub o gaura infundata, ca la gaurire (machining.ts)
/* cu cat trece gaura de fiecare latura a placii (negativ = ramane pe placa) */
const pastEdges = ({ lx, ly }: CncProgram, h: VerticalDrill): number[] => { const r = h.d / 2; return [r - h.x, r - h.y, h.x + r - lx, h.y + r - ly]; };
export function programProblems(program: CncProgram): string[] {
  const { lx, ly, lz } = program, out: string[] = [];
  const add = (text: string) => { if (!out.includes(text)) out.push(text); };
  const EPS = 0.05;
  for (const h of program.drills) {
    const r = h.d / 2, name = `Gaura Ø${num(h.d, 1)} de la ${num(h.x, 1)} × ${num(h.y, 1)}`;
    /* locasul deschis (Rafix la polita fixa) trece intentionat de o singura latura, cu centrul pe placa */
    const past = pastEdges(program, h).filter((by) => by > EPS).length;
    const opens = h.open && past === 1 && h.x > 0 && h.x < lx && h.y > 0 && h.y < ly;
    if (past && !opens) add(`${name} iese din conturul plăcii.`);
    if (!h.through && h.depth > lz - MIN_LEFT_MM + EPS) add(`${name} e înfundată, dar lasă mai puțin de ${MIN_LEFT_MM} mm din placă.`);
    if (h.d <= 0 || h.depth <= 0) add(`${name} nu are diametru sau adâncime.`);
  }
  for (const h of program.sideDrills) {
    const r = h.d / 2, name = `Gaura Ø${num(h.d, 1)} din muchie, de la ${num(h.x, 1)} × ${num(h.y, 1)}`;
    const alongX = h.edge === 'BOTTOM' || h.edge === 'TOP';
    const across = alongX ? h.y : h.x, wanted = h.edge === 'RIGHT' ? lx : h.edge === 'TOP' ? ly : 0, along = alongX ? h.x : h.y;
    if (Math.abs(across - wanted) > EPS) add(`${name} nu pornește de pe muchie.`);
    if (along - r < -EPS || along + r > (alongX ? lx : ly) + EPS || h.z - r < EPS || h.z + r > lz - EPS) add(`${name} iese din grosimea sau din lungimea muchiei.`);
    if (h.d <= 0 || h.depth <= 0 || h.depth >= (alongX ? ly : lx)) add(`${name} are o adâncime imposibilă.`);
  }
  for (const g of program.grooves) {
    const dx = Math.abs(g.x1 - g.x0), dy = Math.abs(g.y1 - g.y0);
    if (g.width <= 0 || g.depth <= 0 || g.depth > lz - EPS || Math.hypot(dx, dy) < g.width) add('Un canal are cote imposibile.');
    if (dx > EPS && dy > EPS) add('Un canal nu e paralel cu muchiile plăcii: fișierele presupun că este.');
    /* axul poate ajunge pana la muchie (canal deschis); latimea canalului sta toata pe placa */
    const wx = dy > dx ? g.width / 2 : 0, wy = dy > dx ? 0 : g.width / 2;
    if (Math.min(g.x0, g.x1) - wx < -EPS || Math.min(g.y0, g.y1) - wy < -EPS || Math.max(g.x0, g.x1) + wx > lx + EPS || Math.max(g.y0, g.y1) + wy > ly + EPS) add('Un canal iese din conturul plăcii.');
  }
  return out;
}

/* ------------------------------ ce nu primeste fisier, dupa masina firmei ------------------------------
   Fara regulile masinii (`rules.machine`) nu se opreste nimic. Codul si cotele sunt pentru pagina, care le spune in limba ei;
   `message` e textul din fisiere (CITESTE, lista programelor). O piesa oprita nu are fisier, deci nici cod de bare in lista de debitare. */
export const PROGRAM_STOPS = ['PART_SMALL', 'PART_BIG', 'PART_THICK', 'DRILL_MISSING', 'EDGE_DRILL_MISSING', 'EDGE_TOO_DEEP', 'GROOVE_BELOW', 'BELOW_FORMAT', 'SIZE_UNSETTLED'] as const;
export type ProgramStopCode = (typeof PROGRAM_STOPS)[number];
export interface ProgramStop { code: ProgramStopCode; params: Record<string, string>; message: string }
const STOP_TEXTS: Record<ProgramStopCode, (p: Record<string, string>) => string> = {
  PART_SMALL: (p) => `Piesa de ${p.size} mm e mai mică decât primește mașina de găurit (${p.limit} mm): se găurește de mână.`,
  PART_BIG: (p) => `Piesa de ${p.size} mm nu încape în mașina de găurit (cel mult ${p.limit} mm): se găurește de mână.`,
  PART_THICK: (p) => `Placa de ${p.size} mm e prea groasă pentru mașina de găurit (cel mult ${p.limit} mm): se găurește de mână.`,
  DRILL_MISSING: (p) => `Mașina nu are burghiu de Ø${p.d} mm pentru fața plăcii: piesa se găurește de mână.`,
  EDGE_DRILL_MISSING: (p) => `Mașina nu are burghiu de Ø${p.d} mm pentru muchia plăcii: piesa se găurește de mână.`,
  EDGE_TOO_DEEP: (p) => `Găurile din muchie au ${p.depth} mm, iar mașina ajunge la ${p.limit} mm: piesa se găurește de mână.`,
  GROOVE_BELOW: () => 'Canalul vine pe fața de jos, iar pentru el nu avem un program sigur: canalul și găurile piesei se fac separat.',
  BELOW_FORMAT: () => 'Piesa stă cu fața interioară în jos, cum spun regulile mașinii, iar formatul acesta nu poate scrie găuri de dedesubt: alegeți MPR.',
  SIZE_UNSETTLED: () => 'Piesa se taie la altă cotă decât în plan, deci programul nu i s-ar potrivi: rezolvați întâi avertizarea corpului, apoi descărcați din nou.',
};
const stop = (code: ProgramStopCode, params: Record<string, string> = {}): ProgramStop => ({ code, params, message: STOP_TEXTS[code](params) });
/** la firma cu regulile ei, piesa care nu se taie ca in plan (cutSizeNotes) nu are rand in foaie si nici program: gaurile ei ar fi
    masurate de la alta margine */
export const sizeStop = (): ProgramStop => stop('SIZE_UNSETTLED');

/** de ce nu se face programul acesta pe masina firmei: marimea piesei, burghiele care lipsesc, adancimea in cant, canalul de dedesubt.
    O limita pe care firma nu a spus-o nu opreste nimic: pagina doar avertizeaza (machineLimits din validate.ts) */
export function machineStops(program: CncProgram, machine: MachineRules | null | undefined): ProgramStop[] {
  const out: ProgramStop[] = [], EPS = 0.05, { lx, ly, lz } = program, size = `${num(lx, 1)} × ${num(ly, 1)}`;
  if (machine) {
    /* latura lunga sta mereu pe X, deci lx ≥ ly */
    if (machineSays(machine, lx < machine.minLengthMm - EPS && 'minLengthMm', ly < machine.minWidthMm - EPS && 'minWidthMm')) out.push(stop('PART_SMALL', { size, limit: `${num(machine.minLengthMm, 1)} × ${num(machine.minWidthMm, 1)}` }));
    if (machineSays(machine, lx > machine.maxLengthMm + EPS && 'maxLengthMm', ly > machine.maxWidthMm + EPS && 'maxWidthMm')) out.push(stop('PART_BIG', { size, limit: `${num(machine.maxLengthMm, 1)} × ${num(machine.maxWidthMm, 1)}` }));
    if (machineSays(machine, lz > machine.maxThicknessMm + EPS && 'maxThicknessMm')) out.push(stop('PART_THICK', { size: num(lz, 1), limit: num(machine.maxThicknessMm, 1) }));
    const missing = (holes: { d: number }[], bits: readonly number[]): string => [...new Set(holes.map((h) => h.d))].filter((d) => !bits.some((b) => Math.abs(b - d) < 0.01)).sort((a, b) => a - b).map((d) => num(d, 2)).join(', Ø');
    const face = missing(program.drills, machine.drills), edge = missing(program.sideDrills, machine.edgeDrills);
    if (machineSays(machine, !!face && 'drills')) out.push(stop('DRILL_MISSING', { d: face }));
    if (machineSays(machine, !!edge && 'edgeDrills')) out.push(stop('EDGE_DRILL_MISSING', { d: edge }));
    const deepest = Math.max(0, ...program.sideDrills.map((h) => h.depth));
    if (machineSays(machine, deepest > machine.edgeDepthMm + EPS && 'edgeDepthMm')) out.push(stop('EDGE_TOO_DEEP', { depth: num(deepest, 1), limit: num(machine.edgeDepthMm, 1) }));
  }
  if (program.grooves.some((g) => g.below)) out.push(stop('GROOVE_BELOW'));
  return out;
}
const writesBelow = (format: CncFormatId, options: CncOptions): boolean => format === 'MPR' && options.mpr?.dialect === 'WEEKE';
/** gaurile de dedesubt le scrie doar woodWOP, cu profilul firmei; in celelalte formate ar iesi pe fata vazuta */
export const formatStops = (program: CncProgram, format: CncFormatId, options: CncOptions = {}): ProgramStop[] =>
  (program.drills.some((h) => h.below) && !writesBelow(format, options) ? [stop('BELOW_FORMAT')] : []);

/** numele fisierului, fara extensie */
export const programFileName = (program: Pick<CncProgram, 'name'>): string => program.name.replace(/[^A-Za-z0-9_-]+/g, '_');
/** codul de bare al piesei in lista de debitare = numele fisierului ei de gaurire (al primei asezari, cand are doua); '' = piesa nu are
 *  gauri sau nu primeste fisier. `blocked` = piesele oprite de o eroare (blockedParts) */
export function programBarcode(part: ProductionPart, rules: Pick<ProductionRules, 'files' | 'machine'>, blocked: ReadonlySet<string>): string {
  if (!part.ops.length || blocked.has(part.id)) return '';
  const programs = programsFor(part, rules.files);
  return programs.every((p) => !programProblems(p).length && !machineStops(p, rules.machine).length) ? programFileName(programs[0]) : '';
}

/* in DXF, cercul locasului deschis trece de conturul placii: asezat dupa marginile desenului, ar muta toate gaurile */
function openNote(program: CncProgram): string[] {
  const over = Math.max(0, ...program.drills.filter((h) => h.open).flatMap((h) => pastEdges(program, h)));
  return over > 0 ? [`Un locaș deschis iese cu ${num(over, 1)} mm din placă: așezați desenul după stratul plăcii, nu după marginile desenului.`] : [];
}

/* fisierul unei asezari: randul cu asezarea placii se scrie mereu, inaintea observatiei omului */
export function cncFile(format: CncFormatId, program: CncProgram, meta: CncMeta, options: CncOptions = {}): CncFile {
  const info = CNC_FORMATS.find((f) => f.id === format);
  if (!info) throw new Error(`format necunoscut: ${String(format)}`);
  /* o gaura de dedesubt scrisa ca una de sus strica fata vazuta: mai bine fara fisier */
  const [refused] = [...machineStops(program, null), ...formatStops(program, format, options)];
  if (refused) throw new Error(refused.message);
  const full: CncMeta = { ...meta, comment: [placementText(program), meta.comment ?? ''].join('\n') };
  const [content, warnings] = ((): [string, string[]] => {
    switch (format) {
      case 'MPR': return [mprProgram(program, full, options.mpr), mprWarnings(program, options.mpr)];
      case 'CIX': return [cixProgram(program, full, options.cix), cixWarnings(program, options.cix)];
      case 'XXL': return [xxlProgram(program, full, options.xxl), xxlWarnings(program, options.xxl)];
      case 'TCN': return [tcnProgram(program, full, options.tcn), tcnWarnings(program, options.tcn)];
      case 'KDT': return [kdtProgram(program, full, options.kdt), kdtWarnings(program, options.kdt)];
      default: return [dxfForProgram(program, full, options.dxf), [...openNote(program), ...dxfWarnings(program, options.dxf)]];
    }
  })();
  return { name: `${programFileName(program)}.${info.ext}`, content, warnings: [...programProblems(program), ...warnings] };
}
