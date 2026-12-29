import { useEffect, useState, type RefObject } from 'react';

/* Cat acopera barele din camera 3D, sus si jos (px). Se masoara, nu se scrie: inaltimea de jos se schimba cu telefonul, cu limba si
   cu butonul de camera, care apare doar unde merge. */

export interface Bars { top: number; bottom: number }
export const BARS: Bars = { top: 72, bottom: 146 };

/* camera nu se lipeste de ce e sub ea */
const AIR = 8;

/** `slot` = ce sta deasupra barei de jos. Cat e ascuns (un panou deschis, casa) ramane ultima masura: camera nu se misca degeaba. */
export function useBars(frame: RefObject<HTMLElement | null>, slot: RefObject<HTMLElement | null>): Bars & { slot: number } {
  const [bars, setBars] = useState({ ...BARS, slot: 0 });
  useEffect(() => {
    const outer = frame.current, inner = slot.current;
    if (!outer || !inner || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      const box = inner.getBoundingClientRect();
      if (box.height < 20) return;
      const bottom = Math.round(outer.getBoundingClientRect().bottom - box.top + AIR), height = Math.round(box.height);
      setBars((was) => (Math.abs(was.bottom - bottom) < 3 && Math.abs(was.slot - height) < 3 ? was : { ...was, bottom, slot: height }));
    };
    const watch = new ResizeObserver(measure);
    watch.observe(outer);
    watch.observe(inner);
    return () => watch.disconnect();
  }, [frame, slot]);
  return bars;
}
