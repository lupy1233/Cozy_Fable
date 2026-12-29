/* „Vezi in camera ta” — munca facuta dinainte, cand pagina e linistita, ca apasarea sa deschida pe loc. */

/* omul rasfoieste corpurile: munca incepe la cel la care s-a oprit */
const CALM_MS = 500;
/* cat asteapta browserul un moment liber */
const IDLE_MS = 1500;

/* Safari nu are requestIdleCallback */
function whenIdle(run: () => void): () => void {
  if (typeof requestIdleCallback !== 'function') { const t = setTimeout(run, 0); return () => clearTimeout(t); }
  const t = requestIdleCallback(run, { timeout: IDLE_MS });
  return () => cancelIdleCallback(t);
}
/** `run`, o singura data, cand butonul `id` se vede si omul s-a oprit; intoarce renuntarea. Cat fila cu butonul e ascunsa nu se
 *  munceste degeaba: un element ascuns nu are marime, iar cand fila se deschide capata una. Daca butonul e mai jos pe pagina,
 *  munca se face totusi: omul ajunge la el dintr-o miscare */
export function whenCalm(id: string, run: () => void): () => void {
  let timer = 0, idle = () => {}, watch: ResizeObserver | null = null;
  const start = () => { watch?.disconnect(); timer = window.setTimeout(() => { idle = whenIdle(run); }, CALM_MS); }, button = document.getElementById(id);
  if (button && typeof ResizeObserver === 'function') {
    watch = new ResizeObserver((seen) => { if (seen.some((s) => s.contentRect.width > 0)) start(); });
    watch.observe(button);
  } else start();
  return () => { watch?.disconnect(); clearTimeout(timer); idle(); };
}
