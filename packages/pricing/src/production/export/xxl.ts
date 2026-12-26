/* Productie: program SCM / Morbidelli Xilog Plus (.xxl, textul din care masina face .pgm). Gaurile se cer dupa diametru (XBO),
   fara numar de scula. Fetele (manualul SCM, figurile „References for front / rear machine origin”):
     F=1 sus: X = x, Y = y                       F=3 stanga si F=2 dreapta: X = INALTIMEA de la fata de jos, Y = y
     F=4 jos (y = 0) si F=5 sus (y = ly): X = x, Y = inaltimea de la fata de jos
   La masinile cu originea in SPATE, Y-ul placii porneste de la muchia din spate: Y = ly − y pe fetele 1, 2 si 3. Dupa manual,
   originea e in fata la Record si Ergon, in spate la Author, Pratix si Tech.
   Adancimea e pozitiva; la Record, Ergon si Pratix fara comanda OSAI e negativa. Cu semnul gresit burghiul se departeaza de
   placa, nu o strica; cu originea gresita placa iese OGLINDITA. De aceea amandoua se spun mereu, in avertizari si in fisier.
   EXPERIMENTAL: niciun fisier scris aici nu a fost compilat in Xilog Plus si nu a rulat pe o masina. */
import type { CncProgram, ProgramGroove, SideDrill, TableEdge } from '../programs';
import { asciiText, CRLF, grooveRun, num, operatorLines, stoppedNote, throughNote, type CncMeta } from './mpr';

export interface XxlProfile {
  origin: 'FRONT' | 'REAR';
  zSign: 1 | -1;
  area: string;                // zona mesei: A, B, AB…
  tooling: string;             // fisierul de scule al masinii
  grooveTool: number | null;   // numarul panzei / frezei pentru canal; null = canalul nu se scrie
  throughExtraMm: number;      // cat intra burghiul sub placa la gaurile de trecere
}
export const DEFAULT_XXL_PROFILE: XxlProfile = { origin: 'FRONT', zSign: 1, area: 'A', tooling: 'def', grooveTool: null, throughExtraMm: 0 };

/* ordinea fetelor in fisier: stanga, dreapta, jos, sus */
const FACES: [TableEdge, number][] = [['LEFT', 3], ['RIGHT', 2], ['BOTTOM', 4], ['TOP', 5]];
const PARK_MM = 200;                                 // capul se opreste la 200 mm dupa placa, ca in programele reale

export function xxlProgram(program: CncProgram, meta: CncMeta, profile: Partial<XxlProfile> = {}): string {
  const p: XxlProfile = { ...DEFAULT_XXL_PROFILE, ...profile };
  const { lx, ly, lz } = program;
  let face = 0;
  const panelY = (y: number) => num(p.origin === 'REAR' ? ly - y : y);
  const z = (depth: number) => num(p.zSign * depth);
  /* fata se scrie si pe randul ei, si la fiecare gaura: manualul o cere la XBO, iar programele scrise de SCM le au pe amandoua */
  const bore = (x: string, y: string, depth: number, d: number, through: boolean) => `XBO X=${x} Y=${y} Z=${z(depth)} D=${num(d)} N="${through ? 'L' : 'P'}" R=1 F=${face}`;
  const sidePoint = (h: SideDrill): [string, string] => (h.edge === 'LEFT' || h.edge === 'RIGHT' ? [num(h.z), panelY(h.y)] : [num(h.x), num(h.z)]);

  /* H e obligatoriu prima instructiune; comentariile vin dupa el */
  const out = [`H DX=${num(lx)} DY=${num(ly)} DZ=${num(lz)} -${asciiText(p.area, 2) || 'A'} C=0 T=0 R=1 *MM /"${asciiText(p.tooling, 40)}"`];
  for (const text of operatorLines(program, meta)) out.push(`; ${text}`);
  out.push(`; Masina cu originea in ${p.origin === 'REAR' ? 'spate' : 'fata'}, adancime ${p.zSign === -1 ? 'negativa' : 'pozitiva'}`);
  const onFace = (f: number) => { if (f !== face) { out.push(`F=${f}`); face = f; } };
  for (const h of program.drills) { onFace(1); out.push(bore(num(h.x), panelY(h.y), h.through ? lz + p.throughExtraMm : h.depth, h.d, h.through)); }
  for (const [edge, f] of FACES) {
    for (const h of program.sideDrills) {
      if (h.edge !== edge) continue;
      onFace(f);
      const [x, y] = sidePoint(h);
      out.push(bore(x, y, h.depth, h.d, false));
    }
  }
  const grooves: ProgramGroove[] = p.grooveTool === null ? [] : program.grooves;
  if (grooves.length) { onFace(1); out.push('C=0'); }
  for (const g of grooves) {
    /* pe linia de centru, dinspre capatul departat spre origine, ca in programele reale */
    const r = grooveRun(g, lx, ly);
    out.push(`XG0 X=${num(r.x1)} Y=${panelY(r.y1)} Z=${z(g.depth)} T=${num(p.grooveTool ?? 0, 0)}`, `XL2P X=${num(r.x0)} Y=${panelY(r.y0)}`);
  }
  out.push(`N X=${num(lx + PARK_MM)} Y=0 Q=1`);
  return out.join(CRLF) + CRLF;
}

export function xxlWarnings(program: CncProgram, profile: Partial<XxlProfile> = {}): string[] {
  const p: XxlProfile = { ...DEFAULT_XXL_PROFILE, ...profile };
  const [own, other] = p.origin === 'REAR' ? ['spate', 'față'] : ['față', 'spate'];
  const out = [`Fișierul e numai pentru mașini cu originea în ${own} și adâncimea ${p.zSign === -1 ? 'negativă' : 'pozitivă'}: pe una cu originea în ${other}, placa ar ieși oglindită.`];
  if (program.drills.some((h) => h.through)) out.push('Găurile de trecere cer un burghiu lance (N="L") de diametrul lor.');
  out.push(...throughNote(program, p.throughExtraMm));
  if (program.sideDrills.some((h) => h.edge === 'BOTTOM' || h.edge === 'TOP')) out.push('Găurile din muchiile lungi (fețele 4 și 5) sunt scrise după manual, fără un program real de comparat: verificați-le în Xilog Plus.');
  if (program.grooves.length) {
    out.push(p.grooveTool === null
      ? 'Canalul NU este în fișier: lipsește numărul sculei din setările mașinii. Faceți-l după desen.'
      : 'Canalul se face dintr-o singură trecere: iese cât pânza sau freza aleasă, deci scula trebuie să aibă lățimea canalului.');
    if (p.grooveTool !== null) out.push(...stoppedNote(program));
  }
  return out;
}
