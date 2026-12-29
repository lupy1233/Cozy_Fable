import { useThree } from '@react-three/fiber';
import { useEffect, useRef, type RefObject } from 'react';
import type { Group } from 'three';
import { refreshShadows } from './studio-view';

/* Piesa apucata se ridica putin de pe podea si coboara cand o lasi. */

export const LIFT_M = 0.04;
const UP_MS = 130, DOWN_MS = 160;

const calm = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** inaltimea piesei la momentul `t` (0–1) al miscarii: sus porneste repede, jos se aseaza cu o abia simtita lasare */
export function liftAt(from: number, to: number, t: number): number {
  const k = Math.min(1, Math.max(0, t));
  const eased = to > from ? 1 - (1 - k) ** 3 : k < 0.7 ? (k / 0.7) ** 2 : 1 - 0.09 * Math.sin(((k - 0.7) / 0.3) * Math.PI);
  return from + (to - from) * eased;
}

/** grupul care se ridica; `onDown` = piesa a atins din nou podeaua */
export function useLift(up: boolean, onDown?: () => void): RefObject<Group | null> {
  const group = useRef<Group>(null);
  const invalidate = useThree((s) => s.invalidate);
  const down = useRef(onDown);
  down.current = onDown;
  useEffect(() => {
    const g = group.current, to = up ? LIFT_M : 0;
    if (!g || g.position.y === to) return;
    const from = g.position.y, land = () => { if (!up) down.current?.(); };
    if (calm()) { g.position.y = 0; land(); return; }
    const ms = up ? UP_MS : DOWN_MS, start = performance.now();
    let raf = 0;
    const step = () => {
      const t = Math.min(1, (performance.now() - start) / ms);
      g.position.y = liftAt(from, to, t);
      // umbra se apropie de piesa odata cu ea
      refreshShadows(0.1);
      invalidate();
      if (t < 1) raf = requestAnimationFrame(step); else land();
    };
    raf = requestAnimationFrame(step);
    // desfacut la jumatate (alta tragere, piesa scoasa): miscarea urmatoare porneste de unde a ramas
    return () => cancelAnimationFrame(raf);
  }, [up, invalidate]);
  return group;
}
