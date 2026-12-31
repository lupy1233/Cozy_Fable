/* Productie: feroneria sertarului din placa facut dupa regulile firmei (docs/23 §11). Codul glisierei ascunse se alege dupa lungime, dar
   cea obisnuita nu e buna peste tot: sertarul lat cere una pentru sarcina mare, cel de sub cuptor alt fel, mai jos, iar cel care se
   deschide prin apasare varianta lui. Codurile primelor doua nu se stiu inca. Fisele, lista de comanda si avertizarea pleaca toate de aici, ca sa spuna acelasi lucru. */
import type { BoxKind, DoorSlot, DrawerSlot, ProductionCabinet, ProductionPart } from './types';

/* de la latimea asta de corp glisiera obisnuita nu mai e de ajuns */
export const HEAVY_RUNNER_FROM_MM = 800;
export const RUNNER_REASONS = ['HEAVY', 'UNDER_OVEN', 'PUSH'] as const;
export type RunnerReason = (typeof RUNNER_REASONS)[number];

interface RunnerCabinet { G: number; drawers: readonly DrawerSlot[]; doors?: readonly Pick<DoorSlot, 'x0' | 'x1' | 'y0' | 'y1'>[]; niche?: ProductionCabinet['niche'] | null; push?: boolean }

/* latimea corpului pe care l-ar avea sertarul singur: la mai multe coloane conteaza coloana lui, nu tot corpul */
export const runnerWidth = (c: Pick<RunnerCabinet, 'G'>, d: Pick<DrawerSlot, 'innerX0' | 'innerX1'>): number => Math.round((d.innerX1 - d.innerX0 + 2 * c.G) * 10) / 10;

/* nisa care incepe de pe fundul corpului e a frigiderului; cea de mai sus e a cuptorului */
export const isOvenNiche = (c: Pick<RunnerCabinet, 'G' | 'niche'>): boolean => !!c.niche && c.niche.y0 > c.G + 1;

/* sertarul de sub cuptor: intre frontul lui si nisa nu mai e alt front */
function underOven(c: RunnerCabinet, d: DrawerSlot): boolean {
  const { niche } = c;
  if (!niche || !isOvenNiche(c) || d.y0 >= niche.y0 - 1) return false;
  const middle = (d.innerX0 + d.innerX1) / 2, between = (s: { y0: number }): boolean => s.y0 >= d.y1 - 5 && s.y0 < niche.y0 - 5;
  return !c.drawers.some((x) => x !== d && x.column === d.column && between(x)) && !(c.doors ?? []).some((x) => x.x0 <= middle && x.x1 >= middle && between(x));
}

/** de ce nu e buna glisiera obisnuita la sertarul acesta; null = e buna. Sertarul metalic are glisiera lui, din set */
export function runnerReason(c: RunnerCabinet, drawer: number | undefined): RunnerReason | null {
  const d = c.drawers.find((x) => x.index === drawer);
  if (!d || d.system === 'BOX_SYSTEM') return null;
  return underOven(c, d) ? 'UNDER_OVEN' : runnerWidth(c, d) >= HEAVY_RUNNER_FROM_MM ? 'HEAVY' : c.push ? 'PUSH' : null;
}

/* cum se monteaza glisiera, citit din numele articolului firmei: ascunsa sub sertar, sau pe laterala (cu bile, cu role). null = numele
   nu o spune, sau le spune pe amandoua: atunci nu se presupune nimic. „Tandembox” e un sertar metalic, nu o glisiera */
const HIDDEN_WORDS = /ascuns|sub\s+sertar|undermount|hidden|matrix\s*um|quadro|tandem(?!\s*box)/i;
const SIDE_WORDS = /\bcu\s+(?:bile|role)\b|\bbile\b|\bball\b|\broller\b|telescopic/i;
export type RunnerMount = 'HIDDEN' | 'SIDE';
export function runnerMount(article: string | null | undefined): RunnerMount | null {
  const hidden = HIDDEN_WORDS.test(article ?? ''), side = SIDE_WORDS.test(article ?? '');
  return hidden === side ? null : hidden ? 'HIDDEN' : 'SIDE';
}
/** articolul din pret se monteaza altfel decat cere cutia taiata a sertarului: cum se monteaza el. null = se potrivesc, sau nu se stie:
    numele nu o spune, cutia nu e taiata, sertarul metalic are glisiera lui, iar la cel de sub cuptor inca nu se stie care vine */
export function runnerMismatch(c: RunnerCabinet & { boxKind?: BoxKind }, drawer: number | undefined, article: string | null | undefined): RunnerMount | null {
  const d = c.drawers.find((x) => x.index === drawer);
  if (!d || d.system === 'BOX_SYSTEM' || d.noBox || runnerReason(c, drawer) === 'UNDER_OVEN') return null;
  const box: RunnerMount | null = c.boxKind === 'HIDDEN' ? 'HIDDEN' : c.boxKind === 'BALL' ? 'SIDE' : null, mount = box && runnerMount(article);
  return mount && mount !== box ? mount : null;
}

/* prinderea frontului de cutia din placa, ca la corpul de referinta: bucse in dosul frontului, in dreptul unor gauri strapunse din fata
   interioara a cutiei. Gaurile nu sunt in program, iar codul bucsei nu se stie */
export const FRONT_BUSHING = { perFront: 2, diameterMm: 20, depthMm: 11.5, holeMm: 5, endMm: 60 } as const;
/** cate bucse cere un corp al firmei: doar fronturile care au in spate o cutie din placa */
export function frontBushings(parts: readonly ProductionPart[], c: Pick<ProductionCabinet, 'id'>): number {
  const count = (kind: ProductionPart['kind']): number => parts.reduce((n, p) => n + (p.cabinetId === c.id && p.kind === kind && p.codeKey !== undefined ? p.frames.length : 0), 0);
  return FRONT_BUSHING.perFront * Math.min(count('BOX_FRONT'), count('DRAWER_FRONT'));
}
