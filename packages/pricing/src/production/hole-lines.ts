/* Productie (docs/23): cotele unei grupe de gauri, stranse pe cat mai putine randuri, ca omul sa puna opritorul o data si sa
   mearga pe rand. Le folosesc cuvintele fiselor (work.ts) si pagina de gaurire. Functii pure: nimic nu se masoara din nou aici,
   cotele sunt cele din randul programului (holeTable). */
import type { HoleRow } from './export/drawing';

/** `at` = cota comuna (una sau mai multe, cu aceleasi gauri pe ele), `values` = celelalte. La gaurile din muchie cota comuna
    e inaltimea (Z) */
export interface HoleLine {
  axis: 'X' | 'Y' | 'Z';
  at: number[];
  along: 'X' | 'Y';
  values: number[];
}

/** cotele unei grupe, pe cat mai putine randuri: opritorul se pune o data, apoi se merge pe rand */
export function holeLines(row: Pick<HoleRow, 'face' | 'points'>): HoleLine[] {
  type Point = HoleRow['points'][number];
  const group = (axis: HoleLine['axis'], along: HoleLine['along'], key: (p: Point) => number, value: (p: Point) => number): HoleLine[] => {
    const m = new Map<number, number[]>();
    for (const p of row.points) m.set(key(p), [...(m.get(key(p)) ?? []), value(p)]);
    const lines: HoleLine[] = [];
    for (const [at, list] of [...m.entries()].sort((a, b) => a[0] - b[0])) {
      const values = list.sort((a, b) => a - b);
      const same = lines.find((l) => l.values.join() === values.join());
      if (same) same.at.push(at);
      else lines.push({ axis, at: [at], along, values });
    }
    return lines;
  };
  if (row.face !== 'SUS') {
    const upright = row.face === 'STANGA' || row.face === 'DREAPTA';
    return group('Z', upright ? 'Y' : 'X', (p) => p.z ?? 0, (p) => (upright ? p.y : p.x));
  }
  const byX = group('X', 'Y', (p) => p.x, (p) => p.y);
  const byY = group('Y', 'X', (p) => p.y, (p) => p.x);
  // putine randuri, apoi putine cote comune: atatea mutari ale opritorului
  const cost = (lines: HoleLine[]): number => lines.length * 1000 + lines.reduce((n, l) => n + l.at.length, 0);
  return cost(byX) < cost(byY) ? byX : byY;
}

/** cote la distante egale, ca „190,5 … 318,5 din 32 în 32”; step null = o cota singura */
export interface HoleRun { from: number; to: number; n: number; step: number | null }
const RUN_MIN = 4;
export function holeRuns(values: readonly number[]): HoleRun[] {
  const runs: HoleRun[] = [];
  for (let i = 0; i < values.length; ) {
    let j = i + 1;
    const step = values[j] - values[i];
    while (j + 1 < values.length && Math.abs(values[j + 1] - values[j] - step) < 0.02) j += 1;
    const n = j - i + 1;
    if (j < values.length && n >= RUN_MIN) {
      runs.push({ from: values[i], to: values[j], n, step: Math.round(step * 100) / 100 });
      i = j + 1;
    } else {
      runs.push({ from: values[i], to: values[i], n: 1, step: null });
      i += 1;
    }
  }
  return runs;
}
