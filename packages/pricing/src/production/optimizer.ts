/* Productie: planul de debitare (cate placi, cum se taie). Separat de nesting-ul din pret (cut-list.js), care ramane neschimbat. */
import type { CutPlan, CutSettings, ProductionMaterial, ProductionPart } from './types';

export const DEFAULT_CUT_SETTINGS: CutSettings = { kerfMm: 4, marginMm: 10, minOffcutMm: 250 };

export function optimizeCutting(_parts: ProductionPart[], _materials: ProductionMaterial[], settings: CutSettings = DEFAULT_CUT_SETTINGS): CutPlan {
  return { version: 1, settings, materials: [] };
}
