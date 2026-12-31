import { production } from '@marketplace/pricing';
import type { Part, Program, ProductionIndex } from './production-model';

// docs/23: gaurirea pe rand, placa cu placa. Un pas = un singur lucru de facut cu mana: placa pusa pe masa (sau intoarsa),
// apoi cate o grupa de gauri la fel (un rand din tabelul gaurilor), apoi canalele. Cotele vin neatinse din programul
// piesei, acelasi din care se fac fisierele si desenele. Functii pure, fara React.

export type HoleRow = production.HoleRow;

export type DrillStep = { side: 1 | 2; program: Program } & (
  | { kind: 'PLACE'; /** cum s-a intors placa dupa fata 1; null = prima asezare */ turn: 'SHORT' | 'LONG' | null }
  | { kind: 'HOLES'; row: HoleRow }
  | { kind: 'GROOVE'; groove: production.ProgramGroove }
);

export function drillSteps(programs: readonly Program[]): DrillStep[] {
  return programs.flatMap((program): DrillStep[] => {
    const at = { side: program.side, program };
    return [
      { ...at, kind: 'PLACE', turn: program.side === 2 ? (program.flip ?? 'SHORT') : null },
      ...production.holeTable(program).map((row): DrillStep => ({ ...at, kind: 'HOLES', row })),
      ...program.grooves.map((groove): DrillStep => ({ ...at, kind: 'GROOVE', groove })),
    ];
  });
}

/** pasii unei piese. O piesa cu erori sau cu alta cota de taiere nu primeste niciun pas: nimeni nu e pus sa o gaureasca */
export const drillStepsOf = (index: ProductionIndex, partId: string): DrillStep[] => (index.blockers(partId).length || index.held(partId) ? [] : drillSteps(index.programsOf(partId)));

/* ------------------------------ cotele unei grupe ------------------------------ */
// mutate in pachet (production/hole-lines.ts): fisele tiparite spun aceleasi cote, cu aceleasi functii
export type HoleLine = production.HoleLine;
export type HoleRun = production.HoleRun;
export const holeLines = production.holeLines;
export const holeRuns = production.holeRuns;

/* ------------------------------ cum sta placa pe masa ------------------------------ */
export interface Lying {
  /** ce fata e in sus („fața interioară”) */
  up: string;
  /** cuvantul muchiei dinspre om si al celei din stanga („FAȚĂ”, „SUS”); null = exemplarele piesei stau diferit in corp */
  towards: string | null;
  left: string | null;
  /** latura dinspre om, in mm: cu ea se spune asezarea cand muchiile nu au nume */
  side: number;
}
export function lyingOf(part: Pick<Part, 'kind' | 'frames'>, program: Pick<Program, 'edges' | 'faceUp' | 'lx'>, locale: production.DrawingLocale): Lying {
  const words = production.edgeWords(part, program, locale);
  return { up: production.faceUpLabel(part, program.faceUp, locale), towards: words.BOTTOM ?? null, left: words.LEFT ?? null, side: program.lx };
}

/* ------------------------------ etichetele de pe margine ------------------------------ */
/** asaza etichetele unei axe la cel putin `gap` una de alta, cat mai aproape de locul lor; null = nu incap. `wanted` e crescator */
export function spreadOut(wanted: readonly number[], gap: number, min: number, max: number): number[] | null {
  const n = wanted.length;
  if (!n) return [];
  if (max - min < gap * (n - 1)) return null;
  const up: number[] = [];
  const down = new Array<number>(n);
  wanted.forEach((w, i) => up.push(Math.max(w, min + gap * i, i ? up[i - 1] + gap : min)));
  for (let i = n - 1; i >= 0; i -= 1) down[i] = Math.min(wanted[i], max - gap * (n - 1 - i), i < n - 1 ? down[i + 1] - gap : max);
  // mijlocul celor doua impinsuri pastreaza distantele si nu trage totul intr-o parte
  return up.map((u, i) => Math.min(max - gap * (n - 1 - i), Math.max(min + gap * i, (u + down[i]) / 2)));
}
