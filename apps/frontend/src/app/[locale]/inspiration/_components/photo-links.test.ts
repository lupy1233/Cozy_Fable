import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useFreshLinks, useSeenUrl } from './photo-links';

// Linkurile pozelor expira in cinci minute, iar serverul da altele la fiecare raspuns.

const MINUTE = 60_000;

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('linkurile pozelor', () => {
  it('cat e deschisa fereastra mare, se cer din nou inainte sa expire', () => {
    const refetch = vi.fn();
    const start = Date.now();
    const { rerender } = renderHook(({ at, viewing }) => useFreshLinks({ dataUpdatedAt: at, refetch }, viewing), {
      initialProps: { at: start, viewing: false },
    });
    vi.advanceTimersByTime(10 * MINUTE);
    expect(refetch).not.toHaveBeenCalled();

    // deschisa peste o lista de acum zece minute: imediat
    rerender({ at: start, viewing: true });
    vi.advanceTimersByTime(1);
    expect(refetch).toHaveBeenCalledTimes(1);
    // un raspuns care nu a venit nu porneste cereri in lant
    vi.advanceTimersByTime(10 * MINUTE);
    expect(refetch).toHaveBeenCalledTimes(1);

    rerender({ at: Date.now(), viewing: true });
    vi.advanceTimersByTime(3 * MINUTE);
    expect(refetch).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(MINUTE);
    expect(refetch).toHaveBeenCalledTimes(2);

    rerender({ at: Date.now(), viewing: false });
    vi.advanceTimersByTime(10 * MINUTE);
    expect(refetch).toHaveBeenCalledTimes(2);
  });

  it('pozele care nu se incarca cer lista cel mult o data pe minut', () => {
    const refetch = vi.fn();
    const { result } = renderHook(() => useFreshLinks({ dataUpdatedAt: Date.now(), refetch }, false));
    result.current();
    result.current();
    expect(refetch).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(MINUTE);
    result.current();
    expect(refetch).toHaveBeenCalledTimes(2);
  });

  it('o poza vazuta ramane pe linkul ei; una care nu s-a incarcat trece pe cel nou', () => {
    const { result, rerender } = renderHook(({ url }) => useSeenUrl(url), { initialProps: { url: 'a?1' } });
    rerender({ url: 'a?2' });
    expect(result.current.src).toBe('a?2');
    act(() => result.current.onLoad());
    rerender({ url: 'a?3' });
    expect(result.current.src).toBe('a?2');
    act(() => result.current.forget());
    expect(result.current.src).toBe('a?3');
  });
});
