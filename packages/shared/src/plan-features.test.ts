import { describe, expect, it } from 'vitest';
import { METERED_PLAN_FEATURE_KEYS, PLAN_CODE_RE, PLAN_FEATURE_DEFAULTS, PLAN_FEATURE_KEYS, resolvePlanFeatures } from './plan-features';

const CLOSED = {
  MARKETPLACE_ACCESS: { enabled: false, limit: null },
  QUOTING_TOOL: { enabled: false, limit: null },
  AI_SKETCH_READS: { enabled: false, limit: 0 },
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
    expect([...METERED_PLAN_FEATURE_KEYS]).toEqual(['AI_SKETCH_READS']);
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
