import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { holdInView } from './hold-in-view';

describe('holdInView', () => {
  let resize: () => void;
  const disconnect = vi.fn();
  const target = document.createElement('div');

  beforeEach(() => {
    vi.useFakeTimers();
    disconnect.mockClear();
    target.scrollIntoView = vi.fn();
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: () => void) {
          resize = callback;
        }
        observe() {}
        disconnect() {
          disconnect();
        }
      },
    );
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('readuce randul in fata cand continutul de deasupra creste mai tarziu', () => {
    const stop = holdInView(target);
    expect(target.scrollIntoView).toHaveBeenCalledTimes(1);
    resize();
    expect(target.scrollIntoView).toHaveBeenCalledTimes(2);
    stop();
  });

  it('se opreste la primul gest, ca sa nu se bata cu omul', () => {
    holdInView(target);
    window.dispatchEvent(new Event('wheel'));
    expect(disconnect).toHaveBeenCalledTimes(1);
  });

  it('se opreste singur dupa cateva secunde', () => {
    holdInView(target);
    vi.advanceTimersByTime(4000);
    expect(disconnect).toHaveBeenCalledTimes(1);
  });
});
