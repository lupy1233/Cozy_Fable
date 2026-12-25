/* Productie: program TPA (.tcn, TpaCAD / Edicad): Felder si Format-4, Vitap, Busellato, unele Brema.
   Fetele (manualul TpaCAD, cu figuri; se potriveste cu un fisier real cu toate fetele):
     1 = sus: #1 = x, #2 = y                     3 = jos (y = 0) si 5 = sus (y = ly): #1 = x, #2 = inaltimea de la fata de jos
     4 = dreapta si 6 = stanga: #1 = y, #2 = inaltimea de la fata de jos
   #3 = adancimea, NEGATIVA in placa; #1002 = diametrul; #1001 = 1 la gaurile de trecere (la fel in fisierele reale).
   Producatorul masinii poate numerota altfel fetele sau poate intoarce semnul: de aceea sunt in profil.
   EXPERIMENTAL: niciun fisier scris aici nu a fost deschis in TpaCAD si nu a rulat pe o masina. */
import type { CncProgram, TableEdge } from '../programs';
import { CRLF, grooveEnds, grooveRun, num, operatorLines, partTitle, placementText, throughNote, type CncMeta } from './mpr';

export interface TcnProfile {
  zSign: 1 | -1;
  faces: Record<'FACE' | TableEdge, number>;
  /* #201 si #203: 1 si 1 la Felder, Edicad, Busellato; 2 si 1 la Vitap */
  p201: number; p203: number;
  /* numarul operatiei: WS, la Vitap WO */
  counter: 'WS' | 'WO';
  grooveTool: number | null;   // #205; null = canalul nu se scrie
  throughExtraMm: number;      // cat intra burghiul sub placa la gaurile de trecere
}
export const DEFAULT_TCN_PROFILE: TcnProfile = {
  zSign: -1, faces: { FACE: 1, BOTTOM: 3, RIGHT: 4, TOP: 5, LEFT: 6 }, p201: 1, p203: 1, counter: 'WS', grooveTool: null, throughExtraMm: 0,
};
const NOTE_MAX = 100;

/* antetul are un singur rand de text: piesa si fata, apoi MEREU cum se asaza placa; numele prea lung se scurteaza, asezarea
   niciodata. Restul randurilor operatorului intra cat mai este loc, fara acoladele care inchid sectiunile fisierului */
function noteFor(program: CncProgram, meta: CncMeta): string {
  const place = placementText(program), side = `, fata ${program.side} din ${program.sides}; `;
  const head = `${partTitle(program, meta, NOTE_MAX - side.length - place.length)}${side}${place}`;
  return operatorLines(program, meta).slice(1).filter((l) => l !== place)
    .reduce((s, l) => (s.length + 2 + l.length <= NOTE_MAX ? `${s}; ${l}` : s), head).replace(/[{}]/g, ' ');
}

export function tcnProgram(program: CncProgram, meta: CncMeta, profile: Partial<TcnProfile> = {}): string {
  const p: TcnProfile = { ...DEFAULT_TCN_PROFILE, ...profile };
  const { lx, ly, lz } = program;
  const sides = new Map<number, string[]>();
  const put = (face: number, text: string) => { const s = sides.get(face); if (s) s.push(text); else sides.set(face, [text]); };
  let n = 0;
  const next = (key: string) => { n += 1; return `${key}=${n}`; };
  const fixed = `#8015=0 #201=${num(p.p201, 0)} #203=${num(p.p203, 0)}`;
  const bore = (face: number, a: number, b: number, depth: number, d: number, through: boolean) => put(face,
    `W#81{ ::WTp ${next(p.counter)} ${fixed} #1=${num(a)} #2=${num(b)} #3=${num(p.zSign * depth)} #1002=${num(d)} #1001=${through ? 1 : 0} }W`);

  for (const h of program.drills) bore(p.faces.FACE, h.x, h.y, h.through ? lz + p.throughExtraMm : h.depth, h.d, h.through);
  for (const edge of ['BOTTOM', 'RIGHT', 'TOP', 'LEFT'] as const) {
    for (const h of program.sideDrills) if (h.edge === edge) bore(p.faces[edge], edge === 'BOTTOM' || edge === 'TOP' ? h.x : h.y, h.z, h.depth, h.d, false);
  }
  if (p.grooveTool !== null) for (const g of program.grooves) {
    /* freza pe linia de centru (#40 = 0): pregatire + linie */
    const r = grooveEnds(grooveRun(g, lx, ly), 0, g.width / 2);
    put(p.faces.FACE, `W#89{ ::WTs ${next('WS')} #8015=0 #1001=100 #201=${num(p.p201, 0)} #203=${num(p.p203, 0)} #1=${num(r.x0)} #2=${num(r.y0)} #3=${num(p.zSign * g.depth)} #205=${num(p.grooveTool, 0)} #40=0 }W`);
    put(p.faces.FACE, `W#2201{ ::WTl #8015=0 #1=${num(r.x1)} #2=${num(r.y1)} }W`);
  }

  const faces = [...sides.keys()].sort((a, b) => a - b);
  const listed = faces.length ? faces : [p.faces.FACE];
  return [
    'TPA\\ALBATROS\\EDICAD\\02.00:4:r0w0h0', `$=${noteFor(program, meta)}`, `::SIDE=${listed.join(';')};`, `::UNm DL=${num(lx)} DH=${num(ly)} DS=${num(lz)}`,
    'OFFS{', '#0=0|0', '#1=0|0', '#2=0|0', '}OFFS', 'VARV{', '#0=0', '#1=0', '}VARV', 'VAR{', '}VAR',
    ...listed.flatMap((f) => [`SIDE#${f}{`, ...(sides.get(f) ?? []), '}SIDE']),
  ].join(CRLF) + CRLF;
}

export function tcnWarnings(program: CncProgram, profile: Partial<TcnProfile> = {}): string[] {
  const p: TcnProfile = { ...DEFAULT_TCN_PROFILE, ...profile };
  const out = throughNote(program, p.throughExtraMm);
  if (program.sideDrills.length) out.push(`Găurile din muchii sunt pe fețele ${p.faces.BOTTOM}, ${p.faces.RIGHT}, ${p.faces.TOP} și ${p.faces.LEFT}, ca în TpaCAD standard; producătorul mașinii le poate numerota altfel.`);
  if (program.grooves.length) {
    out.push(p.grooveTool === null
      ? 'Canalul NU este în fișier: lipsește numărul sculei din setările mașinii. Faceți-l după desen.'
      : 'Canalul se face dintr-o singură trecere: iese cât scula aleasă, deci scula trebuie să aibă lățimea canalului.');
  }
  return out;
}
