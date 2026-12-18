/**
 * Deruleaza la un rand si il tine acolo cat timp se incarca ce e deasupra lui (formularul fiscal,
 * bannerele): altfel continutul venit mai tarziu impinge randul sub marginea ecranului.
 * Se opreste la primul gest al omului sau dupa cateva secunde.
 */
export function holdInView(target: HTMLElement): () => void {
  target.scrollIntoView({ block: 'start' });
  if (typeof ResizeObserver === 'undefined') return () => undefined;
  const observer = new ResizeObserver(() => target.scrollIntoView({ block: 'start' }));
  observer.observe(document.body);
  const gestures = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;
  const stop = () => {
    observer.disconnect();
    window.clearTimeout(timer);
    gestures.forEach((name) => window.removeEventListener(name, stop));
  };
  const timer = window.setTimeout(stop, 4000);
  gestures.forEach((name) => window.addEventListener(name, stop, { passive: true }));
  return stop;
}
