'use client';

import { useThree, type RootState } from '@react-three/fiber';
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { probeWebGl } from '@/components/production3d/webgl';

/* Pagina tine un singur context WebGL viu. Planul casei si editorul de piese au vederea lor 3D peste camera: cat sta acoperita,
   camera elibereaza placa video si o cere inapoi cand se vede din nou. Elementul <canvas> si tot ce e in scena raman pe loc, iar
   ultimul cadru ramane la vedere pana e gata cel nou. */

/* o trecere scurta (deschis si inchis imediat) nu merita eliberarea */
const REST_MS = 300;
/* placa video ar trebui sa raspunda mult mai repede; altfel vederea se porneste din nou, de la zero. Timpul se numara in pasi, ca o
   pagina incetinita de alta munca sa nu treaca drept o placa video care nu mai raspunde */
const STUCK_MS = 2000, STEP_MS = 250;
const FADE_MS = 220;

/** ce se vede acum, ca imagine; null = vederea nu e pornita */
export function stillOf({ gl, scene, camera }: Pick<RootState, 'gl' | 'scene' | 'camera'>): HTMLCanvasElement | null {
  const still = document.createElement('canvas'), ctx = still.getContext('2d');
  if (!ctx || gl.getContext().isContextLost() || !gl.domElement.width || !gl.domElement.height) return null;
  gl.render(scene, camera);
  still.width = gl.domElement.width;
  still.height = gl.domElement.height;
  ctx.drawImage(gl.domElement, 0, 0);
  still.className = 'absolute inset-0 h-full w-full';
  return still;
}

/** imaginea se stinge si dispare */
export function fadeOut(still: HTMLElement, ms: number, delay = 0): void {
  still.animate([{ opacity: 1 }, { opacity: 0 }], { duration: ms, delay, easing: 'ease-out', fill: 'forwards' }).onfinish = () => still.remove();
}

const KINDS = ['Buffer', 'Texture', 'Framebuffer', 'Renderbuffer', 'VertexArray'] as const;
type Made = object | null;
/** Dupa intoarcere, three mai sterge din cand in cand ce avea in memoria pierduta; browserul scrie cate o avertizare pentru fiecare.
    Nu mai e nimic de sters acolo: lasam sa treaca doar ce s-a facut de atunci incoace. */
export function forgetLost(context: WebGL2RenderingContext): void {
  const gl = context as unknown as Record<string, (o?: Made) => Made>;
  let ours = new WeakSet<object>();
  for (const kind of KINDS) {
    const make = gl[`create${kind}`], drop = gl[`delete${kind}`];
    if (!make || !drop) continue;
    gl[`create${kind}`] = () => { const made = make.call(gl); if (made) ours.add(made); return made; };
    gl[`delete${kind}`] = (old = null) => (old && ours.has(old) ? drop.call(gl, old) : null);
  }
  (context.canvas as HTMLCanvasElement).addEventListener('webglcontextlost', () => { ours = new WeakSet(); });
}

/** `veil` = locul imaginii, peste vedere; `onStuck` = placa video nu s-a mai intors */
export function ContextRest({ resting, veil, onStuck }: { resting: boolean; veil: RefObject<HTMLElement | null>; onStuck: () => void }) {
  const get = useThree((s) => s.get), gl = useThree((s) => s.gl), invalidate = useThree((s) => s.invalidate);
  const still = useRef<HTMLCanvasElement | null>(null);
  const stuck = useRef(onStuck), forgets = useRef(false);
  stuck.current = onStuck;
  useEffect(() => {
    if (resting) {
      const timer = setTimeout(() => {
        still.current = stillOf(get());
        if (still.current) veil.current?.replaceChildren(still.current);
        gl.forceContextLoss();
      }, REST_MS);
      return () => clearTimeout(timer);
    }
    if (!gl.getContext().isContextLost()) return;
    let raf = 0, frames = 0;
    // primul cadru intreg vine dupa ce se refac umbrele si studioul foto: abia apoi se da imaginea la o parte
    const settle = () => {
      invalidate();
      if (frames++ < 4) { raf = requestAnimationFrame(settle); return; }
      if (still.current) fadeOut(still.current, FADE_MS);
      still.current = null;
    };
    const back = () => { clearInterval(watchdog); settle(); };
    let waited = 0;
    const watchdog = setInterval(() => {
      waited += STEP_MS;
      if (waited < STUCK_MS) return;
      clearInterval(watchdog);
      still.current?.remove();
      still.current = null;
      stuck.current();
    }, STEP_MS);
    if (!forgets.current) { forgets.current = true; forgetLost(gl.getContext() as WebGL2RenderingContext); }
    gl.domElement.addEventListener('webglcontextrestored', back, { once: true });
    gl.forceContextRestore();
    return () => {
      clearInterval(watchdog);
      cancelAnimationFrame(raf);
      gl.domElement.removeEventListener('webglcontextrestored', back);
      still.current?.remove();
      still.current = null;
    };
  }, [get, gl, invalidate, resting, veil]);
  // pagina parasita chiar atunci: React Three Fiber mai inchide o data contextul scenei plecate; daca e deja pierdut, nu mai are ce
  useEffect(() => {
    const lose = gl.forceContextLoss;
    gl.forceContextLoss = () => { if (!gl.getContext().isContextLost()) lose.call(gl); };
  }, [gl]);
  return null;
}

/** Vederea si placa video: `lost` = browserul a luat-o (nu noi, cat vederea se odihneste) si nu a dat-o inapoi, deci pagina o spune.
    Dupa mai multe caderi browserul refuza o vreme orice vedere noua: atunci una pornita de la zero ar ramane goala, fara o vorba */
export function useViewLife(resting: boolean) {
  const [view, setView] = useState(() => ({ run: 0, lost: !probeWebGl() }));
  const rests = useRef(resting);
  rests.current = resting;
  const restart = useCallback(() => setView((v) => ({ run: v.run + 1, lost: false })), []);
  const onStuck = useCallback(() => (probeWebGl() ? restart() : setView((v) => ({ ...v, lost: true }))), [restart]);
  const onContext = useCallback((alive: boolean) => { if (alive || !rests.current) setView((v) => (v.lost === !alive ? v : { ...v, lost: !alive })); }, []);
  return { run: view.run, lost: view.lost && !resting, restart, onStuck, onContext };
}

/** creste de fiecare data cand placa video se intoarce: ce s-a desenat in memoria ei (umbre) trebuie refacut */
export function useContextLife(): number {
  const gl = useThree((s) => s.gl);
  const [life, setLife] = useState(0);
  useEffect(() => {
    const el = gl.domElement, again = () => setLife((n) => n + 1);
    el.addEventListener('webglcontextrestored', again);
    return () => el.removeEventListener('webglcontextrestored', again);
  }, [gl]);
  return life;
}
