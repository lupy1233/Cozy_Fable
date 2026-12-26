/* Productie: lista formatelor pentru utilaje si un singur loc din care se face fisierul unei asezari (programsFor → cncFile).
   Toate sunt EXPERIMENTALE (tested: false): scrise dupa documentatie si fisiere reale, dar nerulate pe nicio masina.
   Fisierele sunt ASCII cu CR LF; se scriu ca octeti, fara sa le schimbe cineva capetele de rand (woodWOP fara CR deschide
   o placa straina, fara nicio eroare). */
import type { CncProgram } from '../programs';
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
export function programProblems(program: CncProgram): string[] {
  const { lx, ly, lz } = program, out: string[] = [];
  const add = (text: string) => { if (!out.includes(text)) out.push(text); };
  const EPS = 0.05;
  for (const h of program.drills) {
    const r = h.d / 2, name = `Gaura Ø${num(h.d, 1)} de la ${num(h.x, 1)} × ${num(h.y, 1)}`;
    if (h.x - r < -EPS || h.y - r < -EPS || h.x + r > lx + EPS || h.y + r > ly + EPS) add(`${name} iese din conturul plăcii.`);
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

/* fisierul unei asezari: randul cu asezarea placii se scrie mereu, inaintea observatiei omului */
export function cncFile(format: CncFormatId, program: CncProgram, meta: CncMeta, options: CncOptions = {}): CncFile {
  const info = CNC_FORMATS.find((f) => f.id === format);
  if (!info) throw new Error(`format necunoscut: ${String(format)}`);
  const full: CncMeta = { ...meta, comment: [placementText(program), meta.comment ?? ''].join('\n') };
  const [content, warnings] = ((): [string, string[]] => {
    switch (format) {
      case 'MPR': return [mprProgram(program, full, options.mpr), mprWarnings(program, options.mpr)];
      case 'CIX': return [cixProgram(program, full, options.cix), cixWarnings(program, options.cix)];
      case 'XXL': return [xxlProgram(program, full, options.xxl), xxlWarnings(program, options.xxl)];
      case 'TCN': return [tcnProgram(program, full, options.tcn), tcnWarnings(program, options.tcn)];
      case 'KDT': return [kdtProgram(program, full, options.kdt), kdtWarnings(program, options.kdt)];
      default: return [dxfForProgram(program, full, options.dxf), dxfWarnings(program, options.dxf)];
    }
  })();
  const name = program.name.replace(/[^A-Za-z0-9_-]+/g, '_');
  return { name: `${name}.${info.ext}`, content, warnings: [...programProblems(program), ...warnings] };
}
