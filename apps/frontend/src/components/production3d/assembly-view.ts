import type { production } from '@marketplace/pricing';
import type { ViewerModel } from './viewer-model';

/* Productie — montajul pas cu pas in scena: ce se vede la fiecare pas. Fara three si fara texte: scena (cabinet-scene) aseaza
   placile dupa starea lor, bara de jos (step-bar) spune pasul. */

/** PLACED = pusa la un pas dinainte; COMING = vine acum la locul ei; BENCH = pe masa, departata, cat i se pune feroneria */
export type BoardStage = 'PLACED' | 'COMING' | 'BENCH' | 'HIDDEN';

export interface StepView {
  step: production.AssemblyStep;
  /** starea fiecarei placi, in ordinea din model.boards */
  stages: readonly BoardStage[];
  /** feroneria care se vede (indicii din cabinet.hardware) si cea a pasului de acum */
  shown: ReadonlySet<number>;
  fresh: ReadonlySet<number>;
  /** piesele de luat la pasul acesta, cu numarul scurt de pe eticheta: „03”, „08 × 2”; `boards` = cate placi sunt cu totul */
  pieces: string[];
  boards: number;
}

export function stepViews(viewer: ViewerModel, steps: readonly production.AssemblyStep[]): StepView[] {
  const at = new Map(viewer.boards.map((b) => [`${b.part.id}|${b.instance}`, b.index]));
  const placed = new Set<number>(), mounted = new Set<number>();
  return steps.map((step) => {
    const coming = new Set(step.boards.map((b) => at.get(`${b.partId}|${b.frame}`)).filter((i): i is number => i !== undefined));
    const fresh = new Set(step.hardwareItems);
    /* pasul care pune doar feronerie in placi nemontate inca le arata pe acelea, departate */
    const bench = new Set(coming.size ? [] : step.hardwareItems.map((i) => viewer.hardware[i]?.board ?? -1).filter((i) => i >= 0 && !placed.has(i)));
    const stages = viewer.boards.map((b): BoardStage => (placed.has(b.index) ? 'PLACED' : coming.has(b.index) ? 'COMING' : bench.has(b.index) ? 'BENCH' : 'HIDDEN'));
    for (const i of fresh) mounted.add(i);
    /* piesa pusa pe o placa care nu e inca aici se vede odata cu placa */
    const shown = new Set([...mounted].filter((i) => { const board = viewer.hardware[i]?.board ?? -1; return board < 0 || stages[board] !== 'HIDDEN'; }));
    const active = viewer.boards.filter((b) => stages[b.index] === 'COMING' || stages[b.index] === 'BENCH');
    const count = new Map<string, number>();
    for (const b of active) { const no = b.part.id.split('-').pop() ?? b.part.id; count.set(no, (count.get(no) ?? 0) + 1); }
    const pieces = [...count].sort((a, b) => a[0].localeCompare(b[0], 'en', { numeric: true })).map(([no, n]) => (n > 1 ? `${no}\u00a0×\u00a0${n}` : no));
    for (const i of coming) placed.add(i);
    return { step, stages, shown, fresh, pieces, boards: active.length };
  });
}
