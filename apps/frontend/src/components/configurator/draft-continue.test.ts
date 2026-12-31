import { afterEach, describe, expect, it, vi } from 'vitest';
import { markDraftContinue, takeDraftContinue } from './draft-continue';

describe('semnul „merg mai departe cu cererea inceputa”', () => {
  afterEach(() => vi.restoreAllMocks());

  it('se citeste o singura data', () => {
    expect(takeDraftContinue()).toBe(false);
    markDraftContinue();
    expect([takeDraftContinue(), takeDraftContinue()]).toEqual([true, false]);
  });

  it('browserul care nu lasa nimic salvat: la fel, din memoria paginii', () => {
    for (const name of ['getItem', 'setItem', 'removeItem'] as const) vi.spyOn(Storage.prototype, name).mockImplementation(() => { throw new Error('SecurityError'); });
    markDraftContinue();
    expect([takeDraftContinue(), takeDraftContinue()]).toEqual([true, false]);
  });
});
