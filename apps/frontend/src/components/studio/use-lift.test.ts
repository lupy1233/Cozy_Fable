import { describe, expect, it } from 'vitest';
import { LIFT_M, liftAt } from './use-lift';

const path = (from: number, to: number) => Array.from({ length: 41 }, (_, i) => liftAt(from, to, i / 40));

describe('ridicarea si asezarea piesei', () => {
  it('urca pana la 4 cm fara sa treaca de ei', () => {
    const up = path(0, LIFT_M);
    expect(up[0]).toBe(0);
    expect(up.at(-1)).toBeCloseTo(LIFT_M, 9);
    for (let i = 1; i < up.length; i++) expect(up[i]).toBeGreaterThanOrEqual(up[i - 1]);
  });

  it('coboara pana pe podea, niciodata sub ea, si ramane acolo', () => {
    const down = path(LIFT_M, 0);
    expect(down[0]).toBeCloseTo(LIFT_M, 9);
    expect(Math.min(...down)).toBeGreaterThanOrEqual(-1e-9);
    expect(down.at(-1)).toBeCloseTo(0, 9);
    expect(liftAt(LIFT_M, 0, 7)).toBeCloseTo(0, 9);
  });
});
