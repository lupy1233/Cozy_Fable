/* Productie: program Biesse (.cix, CID3 REL 5.0) pentru bSolid. O gaura = un macro BG, pe latura ei.
   ATENTIE la oglindire: Biesse are Y in JOS (originea in coltul din stanga SUS, colt de referinta CRN "1"). Fiecare latura se
   vede din afara placii, cu originea in coltul ei din stanga sus: X spre dreapta, Y de la fata de sus in jos.
     0 = fata de sus: X = x, Y = ly − y        1 = stanga: X = ly − y        2 = jos (y = 0): X = x
     3 = dreapta: X = y                        4 = sus (y = ly): X = lx − x  (pe laturile 1–4: Y = lz − z)
   Laturile 1 si 3 se potrivesc si cu programe reale (excentricul de pe fata si canalul boltului din muchie cad in acelasi loc);
   2 si 4 vin din aceeasi regula, dar dintr-o singura sursa. In programele reale gaurile din muchii sunt doar la mijlocul
   grosimii, deci sensul lui Y pe laturile 1–4 are tot o singura sursa.
   EXPERIMENTAL: niciun fisier scris aici nu a fost deschis in bSolid si nu a rulat pe o masina. */
import type { CncProgram, ProgramGroove, SideDrill, TableEdge, VerticalDrill } from '../programs';
import { CRLF, grooveEnds, grooveRun, num, offCentreSides, throughNote, type CncMeta } from './mpr';

export interface CixProfile {
  /* tipul si clasa frezei cu care se face canalul: difera de la masina la masina */
  grooveToolType: number; grooveToolClass: number;
  /* cat intra burghiul sub placa la gaurile de trecere */
  throughExtraMm: number;
}
export const DEFAULT_CIX_PROFILE: CixProfile = { grooveToolType: 103, grooveToolClass: 1, throughExtraMm: 0 };

const block = (kind: string, lines: string[]): string[] => [`BEGIN ${kind}`, ...lines.map((l) => `\t${l}`), `END ${kind.split(' ')[0]}`];
const macro = (name: string, params: Record<string, string>): string[] => block('MACRO', [`NAME=${name}`, ...Object.entries(params).map(([k, v]) => `PARAM,NAME=${k},VALUE=${v}`)]);

/* TTP 0 = burghiu cu varf plat, 1 = burghiu de trecere (varf lance), ca in programele reale: gaura de trecere are DP = grosimea */
function bore(side: number, x: number, y: number, depth: number, d: number, through: boolean): string[] {
  return macro('BG', {
    SIDE: String(side), CRN: '"1"', X: num(x), Y: num(y), Z: '0', DP: num(depth), DIA: num(d), THR: 'NO', RTY: 'rpNO', AZ: '0', AR: '0', CKA: 'azrNO',
    TTP: through ? '1' : '0', TCL: '0', LAY: '"Drilling"',
  });
}
const SIDE_NO: Record<TableEdge, number> = { LEFT: 1, BOTTOM: 2, RIGHT: 3, TOP: 4 };
function sidePoint(h: SideDrill, p: CncProgram): [number, number] {
  const down = p.lz - h.z;
  switch (h.edge) {
    case 'LEFT': return [p.ly - h.y, down];
    case 'BOTTOM': return [h.x, down];
    case 'RIGHT': return [h.y, down];
    default: return [p.lx - h.x, down];
  }
}
/* canalul = drum de freza pe linia de centru, cu scula de diametrul canalului (DIA) si fara corectie (CRC 0) */
function grooveMacros(g: ProgramGroove, p: CncProgram, profile: CixProfile): string[][] {
  const r = grooveEnds(grooveRun(g, p.lx, p.ly), 0, g.width / 2);
  return [
    macro('ROUT', {
      SIDE: '0', Z: '0', DP: num(g.depth), DIA: num(g.width), ZS: '0', ZE: '0', THR: 'NO',
      TTP: num(profile.grooveToolType, 0), TCL: num(profile.grooveToolClass, 0), CRC: '0', LAY: '"Groove"',
    }),
    macro('START_POINT', { X: num(r.x0), Y: num(p.ly - r.y0), Z: '0' }),
    macro('LINE_EP', { XE: num(r.x1), YE: num(p.ly - r.y1), ZS: '0', ZE: '0' }),
    macro('ENDPATH', {}),
  ];
}

export function cixProgram(program: CncProgram, _meta: CncMeta, profile: Partial<CixProfile> = {}): string {
  const p: CixProfile = { ...DEFAULT_CIX_PROFILE, ...profile };
  const { lx, ly, lz } = program;
  const sides = [...program.sideDrills].sort((a, b) => SIDE_NO[a.edge] - SIDE_NO[b.edge]);
  const blocks: string[][] = [
    block('ID CID3', ['REL= 5.0']),
    block('MAINDATA', [`LPX=${num(lx)}`, `LPY=${num(ly)}`, `LPZ=${num(lz)}`, 'ORLST="1"']),
    block('VB', ['VBLINE=""']),
    ...program.drills.map((h: VerticalDrill) => bore(0, h.x, ly - h.y, h.through ? lz + p.throughExtraMm : h.depth, h.d, h.through)),
    ...sides.map((h) => { const [x, y] = sidePoint(h, program); return bore(SIDE_NO[h.edge], x, y, h.depth, h.d, false); }),
    ...program.grooves.flatMap((g) => grooveMacros(g, program, p)),
  ];
  /* ca in fisierele reale: un rand gol dupa fiecare bloc, si dupa ultimul */
  return blocks.map((b) => b.join(CRLF) + CRLF + CRLF).join('');
}

export function cixWarnings(program: CncProgram, profile: Partial<CixProfile> = {}): string[] {
  const p: CixProfile = { ...DEFAULT_CIX_PROFILE, ...profile };
  const out: string[] = [];
  if (program.drills.some((h) => h.through)) out.push('Găurile de trecere cer un burghiu lance (TTP 1) de diametrul lor.');
  out.push(...throughNote(program, p.throughExtraMm));
  if (program.sideDrills.some((h) => h.edge === 'BOTTOM' || h.edge === 'TOP')) out.push('Găurile din muchiile lungi (laturile 2 și 4) au regula dintr-o singură sursă: comparați poziția lor în bSolid.');
  if (offCentreSides(program)) out.push('Unele găuri din muchii nu sunt la mijlocul grosimii, iar înălțimea lor e scrisă de la fața de sus: verificați în bSolid.');
  if (program.grooves.length) out.push(`Canalul se frezează cu scula de tip ${num(p.grooveToolType, 0)}, clasa ${num(p.grooveToolClass, 0)} (TTP și TCL), cu diametrul cât lățimea canalului; alegeți scula potrivită în bSolid.`);
  return out;
}
