import { describe, expect, it } from 'vitest';
import {
  METERED_PLAN_FEATURE_KEYS,
  PLAN_CODE_RE,
  PLAN_FEATURE_DEFAULTS,
  PLAN_FEATURE_KEYS,
  cheapestPlanWithFeature,
  planFeatureUsable,
  resolvePlanFeatures,
  type PlanFeaturesDto,
} from './plan-features';

const CLOSED = {
  MARKETPLACE_ACCESS: { enabled: false, limit: null },
  QUOTING_TOOL: { enabled: false, limit: null },
  AI_SKETCH_READS: { enabled: false, limit: 0 },
  AI_3D_CHAT: { enabled: false, limit: 0 },
  PORTFOLIO_INSPIRATION: { enabled: false, limit: null },
  BRANDED_REQUEST_FORM: { enabled: false, limit: null },
};

describe('plan features (E-admin-platform-58)', () => {
  it('no rows → defaults (disabled)', () => {
    expect(resolvePlanFeatures([])).toEqual(CLOSED);
  });

  it('reads enabled rows and limits', () => {
    expect(resolvePlanFeatures([{ featureKey: 'MARKETPLACE_ACCESS', enabled: true, limitValue: 5 }])).toEqual({
      ...CLOSED,
      MARKETPLACE_ACCESS: { enabled: true, limit: 5 },
    });
  });

  it('ignores unknown keys', () => {
    const out = resolvePlanFeatures([{ featureKey: 'AI_READS', enabled: true, limitValue: 10 }]);
    expect(out).toEqual(CLOSED);
    expect(Object.keys(out)).toEqual([...PLAN_FEATURE_KEYS]);
  });

  // OR-3 (D-OR-7): cheile noi intra inchise; ce plan le include = D-OR-8
  it('QUOTING_TOOL and AI_SKETCH_READS are closed by default (AI limit 0)', () => {
    expect(PLAN_FEATURE_DEFAULTS.QUOTING_TOOL).toEqual({ enabled: false, limit: null });
    expect(PLAN_FEATURE_DEFAULTS.AI_SKETCH_READS).toEqual({ enabled: false, limit: 0 });
    expect([...METERED_PLAN_FEATURE_KEYS]).toEqual(['AI_SKETCH_READS', 'AI_3D_CHAT']);
  });

  it('a metered key without a stored limit is closed (limit 0), never unlimited', () => {
    const out = resolvePlanFeatures([{ featureKey: 'AI_SKETCH_READS', enabled: true, limitValue: null }]);
    expect(out.AI_SKETCH_READS).toEqual({ enabled: true, limit: 0 });
    expect(resolvePlanFeatures([{ featureKey: 'AI_SKETCH_READS', enabled: true, limitValue: 30 }]).AI_SKETCH_READS).toEqual({ enabled: true, limit: 30 });
  });

  it('does not mutate the defaults', () => {
    const out = resolvePlanFeatures([]);
    out.MARKETPLACE_ACCESS.enabled = true;
    expect(PLAN_FEATURE_DEFAULTS.MARKETPLACE_ACCESS.enabled).toBe(false);
  });

  it.each([['GOLD', true], ['TEST_FREE', true], ['START_0', true], ['gold', false], ['G', false], ['1GOLD', false], ['GOLD-X', false], ['A'.repeat(33), false]])(
    'PLAN_CODE_RE %s → %s',
    (code, ok) => {
      expect(PLAN_CODE_RE.test(code)).toBe(ok);
    },
  );
});

// PL-1 (D-OR-8 punctul 3, D-OR-30): cheile noi intra inchise; AI_3D_CHAT e contorizata separat de citiri
describe('PL-1 keys', () => {
  it('AI_3D_CHAT is metered and closed by default; the Platinum keys are plain toggles', () => {
    expect(PLAN_FEATURE_DEFAULTS.AI_3D_CHAT).toEqual({ enabled: false, limit: 0 });
    expect(PLAN_FEATURE_DEFAULTS.PORTFOLIO_INSPIRATION).toEqual({ enabled: false, limit: null });
    expect(PLAN_FEATURE_DEFAULTS.BRANDED_REQUEST_FORM).toEqual({ enabled: false, limit: null });
    expect(resolvePlanFeatures([{ featureKey: 'AI_3D_CHAT', enabled: true, limitValue: null }]).AI_3D_CHAT).toEqual({ enabled: true, limit: 0 });
  });
});

// PL-1 (D-OR-24): ce plan deblocheaza o cheie
describe('cheapestPlanWithFeature', () => {
  const feats = (over: Partial<PlanFeaturesDto>): PlanFeaturesDto => ({ ...resolvePlanFeatures([]), ...over });
  const on = { enabled: true, limit: null };
  const silver = { code: 'SILVER', priceRon: 899, features: feats({ MARKETPLACE_ACCESS: on }) };
  const gold = {
    code: 'GOLD',
    priceRon: 1499,
    features: feats({ MARKETPLACE_ACCESS: on, QUOTING_TOOL: on, AI_SKETCH_READS: { enabled: true, limit: 10 }, AI_3D_CHAT: { enabled: true, limit: 30 } }),
  };
  const platinum = {
    code: 'PLATINUM',
    priceRon: 2999,
    features: feats({
      ...gold.features,
      AI_SKETCH_READS: { enabled: true, limit: 50 },
      AI_3D_CHAT: { enabled: true, limit: 150 },
      PORTFOLIO_INSPIRATION: on,
      BRANDED_REQUEST_FORM: on,
    }),
  };
  const grid = [platinum, silver, gold];

  it('the grid: quoting and AI → Gold; Platinum perks → Platinum; marketplace → Silver', () => {
    expect(cheapestPlanWithFeature(grid, 'QUOTING_TOOL')?.code).toBe('GOLD');
    expect(cheapestPlanWithFeature(grid, 'AI_SKETCH_READS')?.code).toBe('GOLD');
    expect(cheapestPlanWithFeature(grid, 'AI_3D_CHAT')?.code).toBe('GOLD');
    expect(cheapestPlanWithFeature(grid, 'PORTFOLIO_INSPIRATION')?.code).toBe('PLATINUM');
    expect(cheapestPlanWithFeature(grid, 'BRANDED_REQUEST_FORM')?.code).toBe('PLATINUM');
    expect(cheapestPlanWithFeature(grid, 'MARKETPLACE_ACCESS')?.code).toBe('SILVER');
  });

  it('skips inactive plans, free plans and metered keys with limit 0', () => {
    expect(cheapestPlanWithFeature([{ ...gold, isActive: false }, platinum], 'QUOTING_TOOL')?.code).toBe('PLATINUM');
    expect(cheapestPlanWithFeature([{ ...gold, priceRon: 0 }, platinum], 'QUOTING_TOOL')?.code).toBe('PLATINUM');
    const goldNoAi = { ...gold, features: { ...gold.features, AI_SKETCH_READS: { enabled: true, limit: 0 } } };
    expect(cheapestPlanWithFeature([goldNoAi, platinum], 'AI_SKETCH_READS')?.code).toBe('PLATINUM');
    expect(cheapestPlanWithFeature([goldNoAi, platinum], 'QUOTING_TOOL')?.code).toBe('GOLD');
  });

  it('equal price → the code decides (stable whatever the order); no plan → null', () => {
    const a = { ...gold, code: 'A_PLAN' };
    expect(cheapestPlanWithFeature([gold, a], 'QUOTING_TOOL')?.code).toBe('A_PLAN');
    expect(cheapestPlanWithFeature([a, gold], 'QUOTING_TOOL')?.code).toBe('A_PLAN');
    expect(cheapestPlanWithFeature([silver], 'QUOTING_TOOL')).toBeNull();
    expect(cheapestPlanWithFeature(undefined, 'QUOTING_TOOL')).toBeNull();
  });

  it('works on the billing DTO shape (tier instead of code)', () => {
    expect(cheapestPlanWithFeature([{ tier: 'GOLD', priceRon: 1499, features: gold.features }], 'QUOTING_TOOL')?.tier).toBe('GOLD');
  });

  it('planFeatureUsable: metered needs limit > 0, toggles need enabled', () => {
    expect(planFeatureUsable(gold.features, 'AI_3D_CHAT')).toBe(true);
    expect(planFeatureUsable(silver.features, 'AI_3D_CHAT')).toBe(false);
    expect(planFeatureUsable({ AI_3D_CHAT: { enabled: true, limit: 0 } }, 'AI_3D_CHAT')).toBe(false);
    expect(planFeatureUsable(null, 'QUOTING_TOOL')).toBe(false);
  });
});
