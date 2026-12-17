/* Manopera (docs/19 §9.7–9.9): A = ore de om (pe tip de corp sau pe operatii, cu tarif pe activitate),
   B = procent din costul fiecarei piese, pe categorii. A si B se calculeaza mereu amandoua; `pricedBy` alege ce intra in pret. */

export const ACTIVITIES = ['CUTTING', 'EDGE_BANDING', 'DRILLING', 'ASSEMBLY', 'FINISHING', 'INSTALLATION'] as const;
export type Activity = (typeof ACTIVITIES)[number];

/* minutele pe operatii, legate de activitati (restul minutelor de corp sunt asamblare) */
export const OP_ACTIVITY: Record<string, Activity> = {
  opDebitareMin: 'CUTTING',
  opCant04MinMl: 'EDGE_BANDING', opCant2MinMl: 'EDGE_BANDING',
  opGaurireMin: 'DRILLING', opDemontabilMin: 'DRILLING',
};

export const LABOUR_B_CATEGORIES = ['CARCASS_PAL', 'FRONT_PAL', 'FRONT_MDF', 'GLASS', 'WORKTOP', 'EDGE_BAND', 'HARDWARE'] as const;
export type LabourBCategory = (typeof LABOUR_B_CATEGORIES)[number];

export interface LabourBRules {
  percent: Record<LabourBCategory, number>;   // 0.6 = 60 % din costul piesei
  excludeWaste: boolean;                      // true = baza fara pierderi
  minPerPiece: number;                        // lei; 0 = fara minim
  minPerCabinet: number;                      // lei; 0 = fara minim
}

export interface Team { people: number; hoursPerDay: number; efficiency: number }

/* o piesa a corpului, cu costul ei fara adaos (cu pierderi si fara) */
export interface CostPiece { category: LabourBCategory; label: string; cost: number; costNoWaste: number }

export interface LabourBResult {
  byCategory: Record<LabourBCategory, { base: number; percent: number; value: number }>;
  value: number;
}

const zero = (): Record<LabourBCategory, { base: number; percent: number; value: number }> =>
  Object.fromEntries(LABOUR_B_CATEGORIES.map(c => [c, { base: 0, percent: 0, value: 0 }])) as Record<LabourBCategory, { base: number; percent: number; value: number }>;

/* B = suma pe piese de procent × baza (minimul pe piesa se aplica doar pieselor cu procent > 0), apoi minimul pe corp */
export function labourB(pieces: CostPiece[], rules: LabourBRules): LabourBResult {
  const byCategory = zero();
  let value = 0;
  for (const p of pieces) {
    const pct = Math.max(0, rules.percent[p.category] ?? 0);
    const base = rules.excludeWaste ? p.costNoWaste : p.cost;
    if (!(base > 0)) continue;
    let v = pct * base;
    if (pct > 0 && rules.minPerPiece > 0) v = Math.max(v, rules.minPerPiece);
    byCategory[p.category].base += base;
    byCategory[p.category].percent = pct;
    byCategory[p.category].value += v;
    value += v;
  }
  if (value > 0 && rules.minPerCabinet > 0) value = Math.max(value, rules.minPerCabinet);
  return { byCategory, value };
}

/* diferenta B fata de A, in procente din A; peste ±15 % ecranul avertizeaza */
export function compareAB(a: number, b: number): { diffPercent: number | null; over15: boolean } {
  if (!(a > 0)) return { diffPercent: null, over15: b > 0 };
  const diffPercent = Math.round(((b - a) / a) * 10000) / 100;
  return { diffPercent, over15: Math.abs(diffPercent) > 15 };
}

/* capacitatea zilnica a echipei, in ore */
export const teamCapacity = (t: Team): number => Math.max(1, t.people * t.hoursPerDay * (t.efficiency > 0 ? t.efficiency : 1));

/* montajul: o singura metoda activa (§9.9). `montajActiv` + `montajProcent` sunt forma veche a metodei PERCENT. */
export type InstallMethod = 'PERCENT' | 'PER_CABINET' | 'PER_ML' | 'HOURS';
export interface InstallConfig { method: InstallMethod; percent?: number; perCabinet?: number; perMl?: number; people?: number; hours?: number }

export function installConflict(aj: { montajActiv?: boolean; montaj?: InstallConfig | null } = {}): string | null {
  const m = aj.montaj;
  if (!m || !m.method) return null;
  if (!['PERCENT', 'PER_CABINET', 'PER_ML', 'HOURS'].includes(m.method)) return `Metoda de montaj „${m.method}" nu există.`;
  if (aj.montajActiv && m.method !== 'PERCENT') return 'Montajul procentual și montajul pe ' + ({ PER_CABINET: 'corp', PER_ML: 'metru liniar', HOURS: 'ore' } as Record<string, string>)[m.method] + ' nu pot fi active deodată.';
  return null;
}
