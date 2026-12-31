'use client';

import type { SceneView, SceneViewRoom } from '@marketplace/pricing';
import dynamic from 'next/dynamic';
import { Component, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from 'react';
import { useOwnContext, useWebGl } from '@/components/production3d/webgl';
import { useQuoteScene3d } from '@/hooks/use-quotes';
import { reportClientError } from '@/lib/monitoring';
import type { Scene3dStats, SceneSnapshotFn } from './scene-canvas';
import { beginStill, currentStill, finishStill, roomsWithFurniture, stillKey, stillOf, subscribeStills, wantStill, type StillJob } from './stills';

/* Imaginea ofertei: mobila din 3D-ul trimis de firma, fotografiata in browser. O scena ascunsa (StillStudio, una pe pagina)
   deseneaza pe rand ce cere pagina, lasa in urma cate o poza si isi inchide contextul grafic. Asa, trei oferte stau una langa
   alta fara trei scene vii, iar pe telefon pagina se deruleaza ca orice pagina cu poze. */

/* 3:2; destul pentru un telefon cu ecran dens pe toata latimea si pentru coloana ofertei pe calculator */
export const STILL = { width: 1200, height: 800 } as const;
/* se deseneaza mai mare si se micsoreaza: rosturile dintre usi au sub un pixel si altfel ies intrerupte */
const FINER = 1.5;
/* de doua ori acelasi cadru = lumina, lemnul si umbrele sunt la locul lor */
const LOOK_MS = 90;
/* cat are voie sa dureze o imagine de cand scena ei e pusa, respectiv de cand o asteptam (vine si three.js) */
const DRAW_MS = 10_000, WAIT_MS = 40_000;
/* o privire mica ajunge ca sa stim daca imaginea s-a schimbat; sub atata contrast e doar peretele gol */
const PROOF = { w: 96, h: 64 }, LEAST = 24;

const SceneCanvas = dynamic(() => import('./scene-canvas'), { ssr: false, loading: () => null });

/** amprenta cadrului de acum; null = inca nimic de vazut */
function mark(shoot: SceneSnapshotFn, proof: CanvasRenderingContext2D): string | null {
  let seen: string | null = null;
  shoot((canvas) => {
    proof.drawImage(canvas, 0, 0, PROOF.w, PROOF.h);
    const { data } = proof.getImageData(0, 0, PROOF.w, PROOF.h);
    let low = 255, high = 0, sum = 0x811c9dc5;
    for (let i = 0; i < data.length; i += 4) {
      low = Math.min(low, data[i + 1]);
      high = Math.max(high, data[i + 1]);
      sum = Math.imul(sum ^ ((data[i] << 16) | (data[i + 1] << 8) | data[i + 2]), 0x01000193);
    }
    if (high - low >= LEAST) seen = String(sum >>> 0);
  });
  return seen;
}

function keep(key: string, shoot: SceneSnapshotFn): void {
  const picture = document.createElement('canvas');
  picture.width = STILL.width;
  picture.height = STILL.height;
  const paper = picture.getContext('2d');
  if (paper) paper.imageSmoothingQuality = 'high';
  shoot((canvas) => paper?.drawImage(canvas, 0, 0, STILL.width, STILL.height));
  /* JPEG: Safari nu scrie WebP, iar imaginea nu are transparenta */
  picture.toBlob((blob) => finishStill(key, blob && URL.createObjectURL(blob)), 'image/jpeg', 0.9);
}

function Scene({ job, onLost }: { job: StillJob; onLost: () => void }) {
  const box = useRef<HTMLDivElement>(null), free = useOwnContext(box);
  const { key } = job;
  const stats = useRef<Scene3dStats | null>(null);
  const [camera, setCamera] = useState<{ key: string; shoot: SceneSnapshotFn } | null>(null);
  /* alta functie la fiecare imagine: Bridges o cheama abia cand scena ei e pusa, deci nu se fotografiaza mobila altei firme */
  const onSnapshot = useCallback((shoot: SceneSnapshotFn) => setCamera({ key, shoot }), [key]);
  const onStats = useCallback((s: Scene3dStats) => { stats.current = s; }, []);

  useEffect(() => { box.current?.setAttribute('inert', ''); }, []);
  useEffect(() => {
    beginStill(key);
    const late = setTimeout(() => finishStill(key, null), WAIT_MS);
    return () => clearTimeout(late);
  }, [key]);
  useEffect(() => {
    if (camera?.key !== key) return;
    const canvas = box.current?.querySelector('canvas');
    const small = document.createElement('canvas');
    small.width = PROOF.w;
    small.height = PROOF.h;
    const proof = small.getContext('2d', { willReadFrequently: true });
    const start = performance.now(), first = stats.current?.frames() ?? 0;
    let before: string | null = null, timer = 0;
    const look = () => {
      const now = proof && mark(camera.shoot, proof), age = performance.now() - start;
      const drawn = (stats.current?.frames() ?? 0) > first || age > 5 * LOOK_MS;
      if (now && now === before && drawn) { keep(key, camera.shoot); return; }
      if (age > DRAW_MS) { finishStill(key, null); return; }
      before = now;
      timer = window.setTimeout(look, LOOK_MS);
    };
    timer = window.setTimeout(look, LOOK_MS);
    canvas?.addEventListener('webglcontextlost', onLost);
    return () => { clearTimeout(timer); canvas?.removeEventListener('webglcontextlost', onLost); };
  }, [camera, key, onLost]);

  return (
    <div ref={box} aria-hidden className="pointer-events-none fixed left-[-10000px] top-0 overflow-hidden" style={STILL} data-testid="still-studio">
      {free && <SceneCanvas view={job.view} roomIndex={job.room} preset="corner" presetNonce={job.n} quality="quality" byCategory={false} dpr={FINER} onSnapshot={onSnapshot} onStats={onStats} />}
    </div>
  );
}

/** ce tine de 3D si nu porneste (placa video, retea) nu opreste pagina: oferta ramane cu ce are */
export class Quiet extends Component<{ children: ReactNode; onFail?: () => void }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: Error) { reportClientError(error, 'locale'); this.props.onFail?.(); }
  render() { return this.state.failed ? null : this.props.children; }
}

/** porneste cand pagina s-a linistit, apoi ramane pornit; Safari nu are requestIdleCallback */
function useCalm(asked: boolean): boolean {
  const [calm, setCalm] = useState(false);
  useEffect(() => {
    if (!asked || calm) return;
    if (typeof requestIdleCallback !== 'function') { const t = setTimeout(() => setCalm(true), 250); return () => clearTimeout(t); }
    const t = requestIdleCallback(() => setCalm(true), { timeout: 1500 });
    return () => cancelIdleCallback(t);
  }, [asked, calm]);
  return calm;
}

/** Camera obscura a paginii: se pune o singura data; fara nimic de facut nu exista in pagina si nu tine placa video. */
export function StillStudio() {
  const job = useSyncExternalStore(subscribeStills, currentStill, () => null);
  const calm = useCalm(job !== null);
  /* dupa un context pierdut sau o eroare, imaginea urmatoare porneste cu o scena noua */
  const [run, setRun] = useState(0);
  const fail = useCallback(() => {
    const own = currentStill();
    if (own) finishStill(own.key, null);
    setRun((n) => n + 1);
  }, []);
  if (!job || !calm) return null;
  return (
    <Quiet key={run} onFail={fail}>
      <Scene job={job} onLost={fail} />
    </Quiet>
  );
}

/** true dupa ce elementul a ajuns aproape de ecran (sau browserul nu stie sa spuna) */
export function useNear(ref: RefObject<HTMLElement | null>, margin = 400): boolean {
  const [near, setNear] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (near || !el) return;
    if (typeof IntersectionObserver === 'undefined') { setNear(true); return; }
    const watch = new IntersectionObserver((seen) => { if (seen.some((e) => e.isIntersecting)) setNear(true); }, { rootMargin: `${margin}px` });
    watch.observe(el);
    return () => watch.disconnect();
  }, [ref, near, margin]);
  return near;
}

const never = () => () => {};
/* cine isi numara megaocteti nu descarca 3D-ul decat daca il cere */
const frugal = (): boolean => (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true;

export interface SceneStill {
  /** wait = se face acum; none = nu exista imagine (vezi `why`) */
  status: 'wait' | 'ready' | 'none';
  src: string | null;
  /** camerele din 3D, cand se stiu */
  rooms: SceneViewRoom[];
  /** vederea cu aceste camere, pentru cine deseneaza mobila in alt fel (offer-ar.tsx) */
  view: SceneView | null;
  /** saver = omul economiseste date; webgl = browserul nu poate; failed = nu s-a putut face sau 3D-ul e gol */
  why?: 'saver' | 'webgl' | 'failed';
}

/** Imaginea unei camere dintr-o varianta de oferta cu 3D. `rank` = a cata se face; `on` = abia acum e nevoie de ea */
export function useSceneStill({ quoteId, versionId, room = 0, rank = 0, on = true }: { quoteId: string; versionId: string; room?: number; rank?: number; on?: boolean }): SceneStill {
  const webgl = useWebGl(), saver = useSyncExternalStore(never, frugal, () => false);
  const active = on && webgl === true && !saver;
  const scene = useQuoteScene3d(quoteId, versionId, active);
  const own = useMemo(() => (scene.data ? roomsWithFurniture(scene.data) : null), [scene.data]);
  const key = stillKey(versionId, room);
  const src = useSyncExternalStore(subscribeStills, () => stillOf(key), () => undefined);
  const view = own && own.rooms[room] ? own.view : null;
  /* randul conteaza doar cand se cere imaginea: schimbat mai tarziu, nu o ia de la capat */
  const turn = useRef(rank);
  turn.current = rank;
  useEffect(() => (active && view ? wantStill(key, view, room, turn.current) : undefined), [active, view, key, room]);
  const rooms = own?.rooms ?? [];
  if (src) return { status: 'ready', src, rooms, view };
  const why = webgl === false ? 'webgl' : saver ? 'saver' : src === null || scene.isError || (own && !view) ? 'failed' : undefined;
  return { status: why ? 'none' : 'wait', src: null, rooms, view, why };
}
