import type { ConstructionRules } from '@marketplace/pricing';

// „Cum lucrezi?”: ce hotaraste motorul dintr-un raspuns (cate prinderi, cate picioare, ce laterala de sertar) si corpul de
// proba din desene. Formulele stau in packages/pricing (v2/construction.ts, production/hardware.ts), care nu le exporta: aici e
// singura lor copie din ecran, tinuta egala cu motorul de how-we-work-drawings-geometry.test.ts.

/** corpul din desene: baza de bucatarie de 600 × 750 × 530, din placa de 18 */
export const PROBE = { W: 600, G: 18 } as const;
/** cat ramane din placa sub o gaura infundata; ceruta mai adanca, gaura se opreste aici */
const LEFT_MM = { hinge: 3, leg: 5, runner: 3, cup: 2, rafix: 3, boxCam: 2 } as const;
export const deepest = (hole: keyof typeof LEFT_MM): number => PROBE.G - LEFT_MM[hole];
/** gaura eurosurubului din cant trece macar de varful surubului de 50 */
export const EURO_MM = 50;
export const euroDepth = (asked: number): number => Math.max(asked, EURO_MM - PROBE.G + 1);
/** intre corp si spatele usii raman 3 mm (tampoanele) */
export const DOOR_AIR = 3;

/** locurile prinderilor pe o lungime: prima la `end` de la inceput, ultima la `end` de la capat, cel mult `step` intre ele */
export function jointPositions(length: number, end: number, step: number): number[] {
  const last = length - end;
  if (last - end < 32) return [length / 2];
  const parts = Math.max(1, Math.ceil((last - end) / step - 1e-6));
  return Array.from({ length: parts + 1 }, (_, i) => end + (i * (last - end)) / parts);
}
/** picioarele unui corp fara perete la mijloc */
export const legCount = (fourUpToMm: number, W: number): number => (W <= fourUpToMm ? 4 : 6);
/** centrele balamalelor pe inaltimea usii; pe o usa scunda se apropie de capete cand la cota firmei ar ramane sub 100 intre ele */
export function hingePositions(length: number, count: number, end: number): number[] {
  const e = length >= 2 * end + 100 ? end : Math.min(end, length / 4);
  return count <= 1 ? [length / 2] : Array.from({ length: count }, (_, i) => e + (i * (length - 2 * e)) / (count - 1));
}
/** cea mai lunga glisiera care lasa locul cerut in spate; niciuna = cea mai scurta */
export const runnerLength = (lengths: readonly number[], depth: number, free: number): number => { const own = [...lengths].sort((a, b) => b - a); return own.find((l) => l <= depth - free) ?? own[own.length - 1] ?? 0; };

const RUNNER_HOLES: Readonly<Record<string, readonly number[]>> = {
  BALL_45: [37, 165, 357], MATRIX_UM_A30: [37, 69, 165, 325], TANDEM_560H: [37, 69, 261],
  MATRIX_BOX_S35: [37, 69, 261, 293], MATRIX_BOX_P35: [37, 325], TANDEMBOX_30: [19, 37, 261], LEGRABOX_40: [19, 37, 69, 261, 293],
};
export const RUNNER_MM = 500;
/** gaurile glisierei de 500 pe laterala corpului, de la muchia din fata; null = dupa sablon. Cutia firmei pe glisiere ascunse are
    cotele glisierei Matrix, deci la alta glisiera motorul nu gaureste */
export const runnerHoles = (model: string, box: ConstructionRules['drawers']['box']): readonly number[] | null =>
  (box === 'HIDDEN' && (model === 'BALL_45' || model === 'TANDEM_560H') ? null : RUNNER_HOLES[model] ?? null);
/** in ce ordine se prind politele unui corp inalt; locul lor = partea din inaltime, de sus in jos. Intai cele de langa aparat, apoi de
    la mijlocul celui mai inalt gol spre capete, iar la distanta egala cea de jos */
export function fixedOrder(held: readonly number[], loose: readonly number[]): number[] {
  const over = Math.min(...held), under = Math.max(...held), middle = !held.length ? 0.51 : over >= 1 - under ? over / 2 : (1 + under) / 2;
  const far = (at: number) => Math.round(Math.abs(at - middle) * 1000);
  return [...held, ...[...loose].sort((a, b) => far(a) - far(b) || b - a)];
}

export type EdgeKey = 'l1' | 'l2' | 'w1' | 'w2';
/** muchiile cu cant, ca in lista: l1 = muchia din fata, l2 = cealalta muchie lunga, w1 / w2 = capetele; `covered` = capetele stau sub alta placa.
    Plinta sta in picioare: w2 = muchia de sus, w1 = cea de jos, l1 / l2 = capetele */
export function bandedEdges(place: string, covered = false, standing = false): Record<EdgeKey, boolean> {
  const ends = (place === 'FRONT_ENDS' || place === 'ALL') && !covered;
  if (standing) return { l1: ends, l2: ends, w1: place === 'ALL', w2: place !== 'NONE' };
  return { l1: place !== 'NONE', l2: place === 'ALL', w1: ends, w2: ends };
}
