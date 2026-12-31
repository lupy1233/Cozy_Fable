'use client';

import { useLayoutEffect, useRef, useState, useSyncExternalStore, type RefObject } from 'react';

/* Productie — placa video a browserului: daca exista, si un singur context viu in pagina. */

/** poate browserul sa arate 3D? Three porneste doar cu WebGL2: cu cel vechi ar ramane o fereastra goala, fara mesaj */
export function probeWebGl(): boolean {
  try {
    const probe = document.createElement('canvas').getContext('webgl2');
    /* proba nu ramane vie cat pagina: browserul tine putine contexte deodata, telefonul si mai putine */
    probe?.getExtension?.('WEBGL_lose_context')?.loseContext();
    return Boolean(probe);
  } catch {
    return false;
  }
}
/* Dupa mai multe caderi ale placii video browserul refuza o vreme orice vedere noua, apoi o da iar: fiecare vedere intreaba cand
   apare in pagina. Cele care apar deodata (cartonasele cu oferte) folosesc acelasi raspuns: o proba costa cateva milisecunde */
const ANSWER_MS = 1000;
let answer: { at: number; yes: boolean } | null = null;
const hasWebGl = (): boolean => {
  const now = performance.now();
  if (!answer || now - answer.at > ANSWER_MS) answer = { at: now, yes: probeWebGl() };
  return answer.yes;
};
const never = () => () => {};
/** null = inca nu se stie (pe server si la prima randare); raspunsul nu se schimba cat vederea sta in pagina */
export function useWebGl(): boolean | null {
  const asked = useRef<boolean | null>(null);
  return useSyncExternalStore<boolean | null>(never, () => (asked.current ??= hasWebGl()), () => null);
}

/* React Three Fiber inchide contextul unei scene abia la jumatate de secunda dupa ce ea a iesit din pagina. Doua vederi 3D care
   se schimba intre ele (corpul si camera) ar tine o clipa doua contexte, adica de doua ori memoria, exact pe telefon. Cine pleaca
   isi lasa canvasul aici si contextul lui se inchide pe loc; cine vine porneste dupa aceea. */
const LONGEST_WAIT_MS = 900;
const leaving = new Set<HTMLCanvasElement>();
const waiting = new Set<() => void>();

function closeContext(canvas: HTMLCanvasElement): void {
  const gl = canvas.getContext('webgl2'), own = gl?.getExtension?.('WEBGL_lose_context');
  if (!gl || !own) return;
  own.loseContext();
  /* React Three Fiber il mai inchide o data, mai tarziu: nu mai are ce. Un context pierdut nu mai da nicio extensie, iar three ar
     scrie in consola ca browserul nu o are: pe aceasta, si numai pe ea, o primeste pe cea de acum */
  own.loseContext = () => undefined;
  const ask = gl.getExtension.bind(gl) as (name: string) => unknown;
  gl.getExtension = ((name: string) => (name === 'WEBGL_lose_context' ? own : ask(name))) as typeof gl.getExtension;
}

export function retireCanvas(canvas: HTMLCanvasElement): void {
  /* fara semnul pus de three nu are inca niciun context (o fila ascunsa), iar intrebarea despre el ar face unul */
  if (leaving.has(canvas) || !canvas.dataset.engine) return;
  const gone = () => {
    if (!leaving.delete(canvas)) return;
    clearTimeout(limit);
    canvas.removeEventListener('webglcontextlost', gone);
    for (const start of [...waiting]) start();
  };
  const limit = setTimeout(gone, LONGEST_WAIT_MS);
  canvas.addEventListener('webglcontextlost', gone);
  leaving.add(canvas);
  /* in dezvoltare React monteaza totul de doua ori: un canvas ramas in pagina isi pastreaza contextul */
  setTimeout(() => { if (canvas.isConnected) gone(); else closeContext(canvas); });
}

/** adevarat din clipa in care scena din `box` poate porni; odata pornita, ramane pornita */
export function useOwnContext(box: RefObject<HTMLElement | null>): boolean {
  const [started, setStarted] = useState(false);
  /* abia dupa ce pagina s-a schimbat se stie cine a plecat din ea */
  useLayoutEffect(() => {
    const el = box.current;
    const start = () => {
      if (leaving.size) return;
      waiting.delete(start);
      setStarted(true);
    };
    waiting.add(start);
    start();
    return () => {
      waiting.delete(start);
      el?.querySelectorAll('canvas').forEach(retireCanvas);
    };
  }, [box]);
  return started;
}
