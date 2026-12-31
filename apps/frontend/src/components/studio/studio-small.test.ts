import { renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { floorTexture } from './floor-texture';
import { useSliderKeys } from './slider-keys';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('Studioul: reparatiile mici', () => {
  it('glisorul mutat din taste: o serie de apasari e un singur pas de „Înapoi”; dupa o pauza incepe altul', () => {
    vi.useFakeTimers({ now: 1_000_000 });
    const start = vi.fn();
    const { result } = renderHook(() => useSliderKeys(start));
    for (let i = 0; i < 5; i++) {
      result.current({ key: 'ArrowRight' });
      vi.advanceTimersByTime(300);
    }
    expect(start).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(700);
    result.current({ key: 'Home' });
    expect(start).toHaveBeenCalledTimes(2);
    // Tab trece peste glisor: nu muta nimic, deci nu lasa niciun pas
    vi.advanceTimersByTime(5000);
    result.current({ key: 'Tab' });
    expect(start).toHaveBeenCalledTimes(2);
  });

  it('podeaua se deseneaza in memoria obisnuita: pierderea placii video nu o intoarce neagra', () => {
    const context = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    expect(floorTexture('#a1b2c3', 'PARCHET')).toBeNull();
    expect(context).toHaveBeenCalledWith('2d', { willReadFrequently: true });
    context.mockClear();
    expect(floorTexture('#a1b2c3', 'NETED')).toBeNull();
    expect(context).not.toHaveBeenCalled();
  });
});
