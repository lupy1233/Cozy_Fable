import { useRef, type KeyboardEvent } from 'react';

const SLIDER_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End']);
/** glisorul mutat din taste: o rafala de apasari = un pas de „Inapoi”, ca la mutarea fina a piesei */
export function useSliderKeys(onGestureStart?: () => void) {
  const last = useRef(0);
  return (e: Pick<KeyboardEvent, 'key'>) => {
    if (!SLIDER_KEYS.has(e.key)) return;
    if (Date.now() - last.current > 800) onGestureStart?.();
    last.current = Date.now();
  };
}
