import { production } from '@marketplace/pricing';
import { sampleProduction } from './production-fixture';
import { productionIndex, type ProductionIndex } from './production-model';

// Date inventate pentru testele debitarii pe rand: opt feluri de piese pe placi adevarate, taiate de optimizatorul motorului.
const SIZES: [number, number, number][] = [[720, 560, 6], [564, 540, 5], [716, 396, 4], [873, 620, 3], [2100, 580, 2], [564, 100, 6], [400, 320, 4], [1200, 300, 3]];
export const NO_EDGES: production.EdgeBands = { L1: '', L2: '', W1: '', W2: '' };
// optimizatorul e adevarat, deci scump: acelasi plan se socoteste o singura data intr-un fisier de teste (nimeni nu il schimba)
const plans = new Map<string, production.ProductionDto['plan']>();

/** C1-01 … C1-08 (sau alte marimi), pe un singur material; `issues` = de ce nu se taie unele ca in plan */
export function cutProject(issues: Partial<production.ProductionIssue>[] = [], settings: production.CutSettings = production.DEFAULT_CUT_SETTINGS, over: Partial<production.ProductionDto> = {}, sizes: [number, number, number][] = SIZES): ProductionIndex {
  const dto = sampleProduction(over);
  const base = dto.model.parts[2];
  const parts = sizes.map(([length, width, quantity], k): production.ProductionPart => ({
    ...base, id: `C1-${String(k + 1).padStart(2, '0')}`, length, width, cutLength: length, cutWidth: width, quantity, perCabinet: quantity, edges: { ...NO_EDGES }, ops: [],
  }));
  dto.model.parts = parts;
  dto.model.issues = issues.map((i) => ({ code: 'X', severity: 'WARN', cabinetId: 'cab-C1', cabinetNo: 'C1', message: 'm', ...i }) as production.ProductionIssue);
  const key = JSON.stringify([settings, sizes]);
  dto.plan = plans.get(key) ?? production.optimizeCutting(parts, dto.model.materials, settings);
  plans.set(key, dto.plan);
  return productionIndex(dto);
}
/** doua piese care ies din aceeasi taietura: fasia are exact lungimea lor, cu panza cu tot; a doua ramane dincolo de panza */
export const twoInOneCut = (issues: Partial<production.ProductionIssue>[] = []): ProductionIndex => cutProject(issues, { kerfMm: 4, marginMm: 0, minOffcutMm: 250 }, {}, [[1400, 560, 1], [1396, 560, 1]]);
/** o piesa oprita de o eroare */
export const STOPPED = { code: 'HOLE_OUTSIDE', severity: 'ERROR' as const, partId: 'C1-04', params: { d: 5, board: 'Poliță' } };
