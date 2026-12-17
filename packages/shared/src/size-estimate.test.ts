import { describe, expect, it } from 'vitest';
import {
  ESTIMATE_SIZING_SETTING_KEYS as K,
  creditsFromValue,
  estimateSizingReady,
  resolveEstimateSizingRules,
  sizeFromHours,
  sizingFromEstimate,
  type EstimateSizingRules,
} from './size-estimate';

/* OR-8b (D-OR-20 + raspunsul PO din 2026-12-14): marimea si zilele din ore, creditele din valoare (1 credit ≈ credit_value_ron lei).
   Pragurile de aici sunt doar pentru test. */
const READY: Record<string, string> = {
  [K.source]: 'ESTIMATE',
  [K.mediumMinHours]: '40',
  [K.largeMinHours]: '100',
  [K.slaDaysSmall]: '3',
  [K.slaDaysMedium]: '4',
  [K.slaDaysLarge]: '6',
};
const COST = { creditValueRon: 1000, min: 1, max: null };
const ok = (h: number | null, status: 'OK' | 'PARTIAL' | 'FAILED' = 'OK') => ({ status, referenceHours: h });

describe('resolveEstimateSizingRules / estimateSizingReady', () => {
  it('fara setari: SCORE si nimic setat (nu e gata)', () => {
    const r = resolveEstimateSizingRules({});
    expect(r.source).toBe('SCORE');
    expect(estimateSizingReady(r)).toBe(false);
  });
  it('valorile goale / invalide raman nesetate', () => {
    const r = resolveEstimateSizingRules({ ...READY, [K.mediumMinHours]: '', [K.largeMinHours]: 'abc', [K.slaDaysLarge]: '0' });
    expect(r.mediumMinHours).toBeNull();
    expect(r.largeMinHours).toBeNull();
    expect(r.slaDays.LARGE).toBeNull();
    expect(estimateSizingReady(r)).toBe(false);
  });
  it('gata doar cu M < L si toate zilele', () => {
    expect(estimateSizingReady(resolveEstimateSizingRules(READY))).toBe(true);
    expect(estimateSizingReady(resolveEstimateSizingRules({ ...READY, [K.largeMinHours]: '40' }))).toBe(false);
    expect(estimateSizingReady(resolveEstimateSizingRules({ ...READY, [K.slaDaysMedium]: '' }))).toBe(false);
  });
  it('orice alta valoare a sursei = SCORE', () => {
    expect(resolveEstimateSizingRules({ ...READY, [K.source]: 'estimate' }).source).toBe('SCORE');
  });
});

describe('sizeFromHours', () => {
  const rules: EstimateSizingRules = resolveEstimateSizingRules(READY);
  it.each([
    [10, 'SMALL'],
    [39.99, 'SMALL'],
    [40, 'MEDIUM'],
    [99.5, 'MEDIUM'],
    [100, 'LARGE'],
  ] as const)('%s ore → %s', (h, size) => {
    expect(sizeFromHours(ok(h), rules)).toBe(size);
  });
  it('volumul incomplet sau fara ore → null', () => {
    expect(sizeFromHours(ok(50, 'PARTIAL'), rules)).toBeNull();
    expect(sizeFromHours(ok(50, 'FAILED'), rules)).toBeNull();
    expect(sizeFromHours(ok(null), rules)).toBeNull();
    expect(sizeFromHours(ok(0), rules)).toBeNull();
  });
});

describe('creditsFromValue', () => {
  it('in sus la 1.000 lei pe credit (ca scorul de azi)', () => {
    expect(creditsFromValue(35_000, COST)).toBe(35);
    expect(creditsFromValue(35_001, COST)).toBe(36);
    expect(creditsFromValue(400, COST)).toBe(1);
  });
  it('fara zgomot de virgula mobila: 0,1 + 0,2 mii = 1 credit', () => {
    expect(creditsFromValue((0.1 + 0.2) * 1000, { ...COST, creditValueRon: 300 })).toBe(1);
  });
  it('respecta claim_cost_min / claim_cost_max si valoarea unui credit din Admin', () => {
    expect(creditsFromValue(1500, { ...COST, min: 3 })).toBe(3);
    expect(creditsFromValue(90_000, { ...COST, max: 60 })).toBe(60);
    expect(creditsFromValue(10_000, { ...COST, creditValueRon: 500 })).toBe(20);
  });
  it('valoarea lipsa / zero → null', () => {
    expect(creditsFromValue(0, COST)).toBeNull();
    expect(creditsFromValue(Number.NaN, COST)).toBeNull();
  });
});

describe('sizingFromEstimate', () => {
  const rules: EstimateSizingRules = resolveEstimateSizingRules(READY);
  it('marimea si zilele din ore, creditele din valoare (decuplate)', () => {
    expect(sizingFromEstimate(ok(60), 35_000, rules, COST)).toEqual({ size: 'MEDIUM', creditCost: 35, slaWorkingDays: 4 });
    // acelasi volum, material mai scump: aceeasi marime si zile, mai multe credite
    expect(sizingFromEstimate(ok(60), 52_000, rules, COST)).toEqual({ size: 'MEDIUM', creditCost: 52, slaWorkingDays: 4 });
    // proiect mare ca timp, ieftin: L cu putine credite
    expect(sizingFromEstimate(ok(150), 9_000, rules, COST)).toEqual({ size: 'LARGE', creditCost: 9, slaWorkingDays: 6 });
  });
  it('totul sau nimic: fara ore, fara valoare sau pragurile incomplete → null (scorul de azi)', () => {
    expect(sizingFromEstimate(ok(50, 'PARTIAL'), 10_000, rules, COST)).toBeNull();
    expect(sizingFromEstimate(ok(null), 10_000, rules, COST)).toBeNull();
    expect(sizingFromEstimate(ok(50), null, rules, COST)).toBeNull();
    expect(sizingFromEstimate(ok(50), 0, rules, COST)).toBeNull();
    expect(sizingFromEstimate(ok(50), 10_000, resolveEstimateSizingRules({ ...READY, [K.slaDaysSmall]: '' }), COST)).toBeNull();
  });
});
