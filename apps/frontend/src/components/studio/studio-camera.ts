import { useThree } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import { PerspectiveCamera, type Vector3 } from 'three';
import { FLOOR_T, WALL_T } from './room-specs';
import { BARS, type Bars } from './use-bars';

// Camera de filmat a Studioului: incadrarea se calculeaza (toata camera incape in ecran), nu e o pozitie fixa.
// Dupa incadrare vederea e a omului: editarile nu o misca.

export type CameraView = 'corner' | 'front' | 'top' | 'fit';
export interface CameraRequest { view: CameraView; nonce: number }

// directia dinspre centrul camerei spre privitor
export interface ViewAngles { azimuth: number; polar: number }
export interface CameraPose extends ViewAngles { distance: number; targetY: number }

const DEG = Math.PI / 180;
const CORNERS = [40, 130, 220, 310].map((d) => d * DEG);
const FRONTS = [0, 90, 180, 270].map((d) => d * DEG);

// Distanta cea mai mica la care toate colturile vazute incap in ecran; tinta ramane pe axa verticala a camerei,
// ca rotirea sa nu leagane incaperea.
export function fitRoom({ widthM, depthM, heightM, fov, aspect, cutaway, azimuth, polar, margin = 1.04, freeY = 0.8 }: {
  widthM: number; depthM: number; heightM: number; fov: number; aspect: number; cutaway: boolean; margin?: number;
  // cat din inaltimea ecranului ramane libera intre barele de sus si de jos
  freeY?: number;
} & ViewAngles): CameraPose {
  const sp = Math.sin(polar), cp = Math.cos(polar), sa = Math.sin(azimuth), ca = Math.cos(azimuth);
  const d = [sp * sa, cp, sp * ca], r = [ca, 0, -sa], u = [-cp * sa, sp, -cp * ca];
  const tanV = Math.tan((fov * DEG) / 2) * freeY, tanH = Math.tan((fov * DEG) / 2) * aspect * 0.97;
  const points: number[][] = [], outX = widthM / 2 + WALL_T, outZ = depthM / 2 + WALL_T;
  // cu grosimea peretilor si a podelei: si marginea lor trebuie sa se vada
  for (const x of [-outX, outX]) for (const z of [-outZ, outZ]) {
    points.push([x, -FLOOR_T, z]);
    // coltul de sus se vede doar daca macar unul din peretii lui nu e taiat
    const cutX = x * d[0] > 1e-6, cutZ = z * d[2] > 1e-6;
    if (!cutaway || !cutX || !cutZ) points.push([x, heightM, z]);
  }
  const distanceFor = (targetY: number) => Math.max(...points.map(([x, y, z]) => {
    const py = y - targetY;
    const px = x * r[0] + z * r[2], pv = x * u[0] + py * u[1] + z * u[2], pd = x * d[0] + py * d[1] + z * d[2];
    return pd + Math.max(Math.abs(px) / tanH, Math.abs(pv) / tanV);
  }));
  // cu cat e camera mai sus decat mijlocul ecranului (0 = tot atata loc deasupra cat si dedesubt)
  const above = (targetY: number) => {
    const distance = distanceFor(targetY);
    const seen = points.map(([x, y, z]) => (x * u[0] + (y - targetY) * u[1] + z * u[2]) / (distance - (x * d[0] + (y - targetY) * d[1] + z * d[2])));
    return Math.max(...seen) + Math.min(...seen);
  };
  let lo = 0, hi = heightM * 0.8;
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    if (above(mid) > -1e-6) lo = mid; else hi = mid;
  }
  const targetY = (lo + hi) / 2;
  return { azimuth, polar, targetY, distance: distanceFor(targetY) * margin };
}

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
// ecran inalt (telefonul tinut in picioare)
const TALL = 0.85;
// Inclinarea fiecarei vederi. Pe telefon, la 58 de grade camera umple si latimea, si inaltimea libera, iar mobila se vede din fata,
// nu doar de sus; privita de mai sus, ar umple la fel, dar s-ar vedea numai blaturile.
function viewPolar(view: Exclude<CameraView, 'fit'>, aspect: number): number {
  if (view === 'top') return 0.0001;
  return (view === 'front' ? (aspect < TALL ? 64 : 73) : aspect < TALL ? 58 : 57) * DEG;
}

// urmatoarea directie din lista, daca privim deja dintr-una din ele; altfel cea mai apropiata
export function nextAngle(list: readonly number[], azimuth: number, already: boolean): number {
  let best = 0;
  list.forEach((a, i) => { if (Math.abs(wrap(a - azimuth)) < Math.abs(wrap(list[best] - azimuth))) best = i; });
  return already && Math.abs(wrap(list[best] - azimuth)) < 0.05 ? list[(best + 1) % list.length] : list[best];
}

export function viewAngles(view: Exclude<CameraView, 'fit'>, azimuth: number, polar: number, aspect: number): ViewAngles {
  const tilt = viewPolar(view, aspect);
  if (view === 'top') return { azimuth: 0, polar: tilt };
  return { azimuth: nextAngle(view === 'front' ? FRONTS : CORNERS, azimuth, Math.abs(polar - tilt) < 0.05), polar: tilt };
}

interface Controls {
  target: Vector3;
  minDistance: number;
  maxDistance: number;
  update: () => void;
}

const MOVE_MS = 420;
// prima vizita: camera vine spre tine de putin mai departe si de putin mai sus
const GLIDE_MS = 900;
const GLIDE = { distance: 1.25, polar: 0.86, turn: 0.2 };
// imaginea urca sau coboara cand se deschide panoul piesei, pe telefon
const SLIDE_MS = 260;
// cadrele lungi (materialele se pregatesc) incetinesc miscarea de inceput in loc sa o sara
const FRAME_MAX_MS = 50;

// O miscare de `ms`, de la 0 la 1; orice gest al omului pe camera o opreste unde a ajuns. Intoarce oprirea.
function play(el: HTMLElement, ms: number, frameMax: number, step: (t: number) => void, done: () => void): () => void {
  let raf = 0, last = performance.now(), gone = 0;
  const stop = () => {
    cancelAnimationFrame(raf);
    el.removeEventListener('pointerdown', stop);
    el.removeEventListener('wheel', stop);
  };
  const tick = () => {
    const now = performance.now();
    gone += Math.min(frameMax, now - last);
    last = now;
    const t = Math.min(1, gone / ms);
    step(t);
    if (t < 1) { raf = requestAnimationFrame(tick); return; }
    stop();
    done();
  };
  el.addEventListener('pointerdown', stop);
  el.addEventListener('wheel', stop, { passive: true });
  raf = requestAnimationFrame(tick);
  return stop;
}
const smooth = (t: number) => t * t * (3 - 2 * t);

// Ce vedere se aseaza. O camera noua se arata din colt; daca omul a cerut deja o vedere cat se incarca scena, pe aceea.
export function viewToFrame({ first, mounting, resized, request }: { first: boolean; mounting: boolean; resized: CameraView | null; request: CameraRequest | null }): CameraView {
  if (first) return mounting && request && request.view !== 'fit' ? request.view : 'corner';
  return resized ?? request?.view ?? 'corner';
}
// Locul camerei de filmat pe un ecran de `width` x `height` pixeli, din care barele Studioului acopera o parte, sus si jos.
export function poseFor({ width, height, bars, ...room }: { width: number; height: number; bars: Bars; widthM: number; depthM: number; heightM: number; fov: number; cutaway: boolean } & ViewAngles): CameraPose {
  const aspect = width / height;
  // pe telefon marginea de siguranta e doar cea din latime (fitRoom tine 3%)
  return fitRoom({ ...room, aspect, margin: aspect < TALL ? 1 : 1.01, freeY: Math.max(0.4, 1 - (bars.top + bars.bottom) / height) });
}

export function StudioCameraRig({ widthM, depthM, heightM, sceneId, cutaway, request, bars = BARS, cover = 0, glide = false }: {
  widthM: number; depthM: number; heightM: number; sceneId: string; cutaway: boolean; request: CameraRequest | null;
  // cat acopera barele acum; cand se schimba, vederea neatinsa se potriveste lin
  bars?: Bars;
  // cat mai acopera jos panoul piesei alese, pe telefon: imaginea urca putin, fara sa se micsoreze
  cover?: number;
  // prima incadrare vine de mai departe (doar la prima vizita)
  glide?: boolean;
}) {
  const { top: barTop, bottom: barBottom } = bars;
  const camera = useThree((s) => s.camera);
  const controls = useThree((s) => s.controls) as unknown as Controls | null;
  const gl = useThree((s) => s.gl);
  const size = useThree((s) => s.size);
  const invalidate = useThree((s) => s.invalidate);
  const framed = useRef<{ sceneId: string; nonce: number } | null>(null);
  // unde a lasat rig-ul privirea: daca e tot acolo, omul nu a miscat-o
  const placed = useRef<{ position: Vector3; target: Vector3; width: number; height: number; view: CameraView; bars: string } | null>(null);
  const stop = useRef<(() => void) | null>(null);
  // centrul optic sta in mijlocul zonei libere dintre bare; razele cursorului folosesc aceeasi proiectie
  const optic = (barBottom + cover - barTop) / 2;
  const middle = useRef(optic);
  const heading = useRef(optic);
  const opening = useRef(glide);
  const arriving = useRef(false);

  useEffect(() => {
    if (!(camera instanceof PerspectiveCamera) || size.width < 50 || size.height < 50) return;
    camera.setViewOffset(size.width, size.height, 0, middle.current, size.width, size.height);
    invalidate();
    return () => camera.clearViewOffset();
  }, [camera, invalidate, size.width, size.height]);

  useEffect(() => {
    if (!controls || size.width < 50 || size.height < 50) return;
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    // muta doar imaginea pe ecran; privirea ramane unde e
    const raise = (at: number) => {
      if (at === middle.current || !(camera instanceof PerspectiveCamera)) return;
      middle.current = at;
      camera.setViewOffset(size.width, size.height, 0, at, size.width, size.height);
      invalidate();
    };
    const mounting = framed.current === null, first = framed.current?.sceneId !== sceneId;
    const asked = !!request && framed.current?.nonce !== request.nonce;
    // fereastra si-a schimbat marimea (telefon intors, ecran complet): vederea neatinsa se potriveste din nou
    // la fel cand se schimba barele (cardul inchis, butonul aparut), dar lin: ecranul e acelasi
    const was = placed.current, barsKey = `${barTop}:${barBottom}`;
    const sized = !!was && (was.width !== size.width || was.height !== size.height);
    const resized = !first && !asked && !!was && (sized || was.bars !== barsKey)
      && camera.position.distanceToSquared(was.position) < 1e-4 && controls.target.distanceToSquared(was.target) < 1e-4;
    const middle0 = middle.current;
    if (!first && !asked && !resized) {
      if (heading.current === optic) return;
      heading.current = optic;
      stop.current?.();
      if (reduced) raise(optic);
      else stop.current = play(gl.domElement, SLIDE_MS, Infinity, (t) => raise(middle0 + (optic - middle0) * smooth(t)), () => { stop.current = null; });
      return;
    }
    framed.current = { sceneId, nonce: request?.nonce ?? 0 };
    heading.current = optic;

    const aspect = size.width / size.height;
    const fov = (camera as unknown as { fov?: number }).fov ?? 36;
    const offset = camera.position.clone().sub(controls.target);
    const distance0 = offset.length() || 1;
    const polar0 = Math.acos(Math.min(1, Math.max(-1, offset.y / distance0))), azimuth0 = Math.atan2(offset.x, offset.z);
    const view = viewToFrame({ first, mounting, resized: resized ? was.view : null, request });
    const angles = view === 'fit' ? { azimuth: azimuth0, polar: polar0 } : resized ? { azimuth: azimuth0, polar: viewPolar(view, aspect) } : first ? viewAngles(view, CORNERS[0], 0, aspect) : viewAngles(view, azimuth0, polar0, aspect);
    const pose = poseFor({ width: size.width, height: size.height, bars: { top: barTop, bottom: barBottom }, widthM, depthM, heightM, fov, cutaway, ...angles });

    const apply = (azimuth: number, polar: number, distance: number, target: { x: number; y: number; z: number }, at = optic) => {
      const sp = Math.sin(polar);
      raise(at);
      camera.position.set(target.x + distance * sp * Math.sin(azimuth), target.y + distance * Math.cos(polar), target.z + distance * sp * Math.cos(azimuth));
      controls.target.set(target.x, target.y, target.z);
      controls.update();
      placed.current = { position: camera.position.clone(), target: controls.target.clone(), width: size.width, height: size.height, view, bars: barsKey };
      invalidate();
    };
    controls.minDistance = 0.8;
    controls.maxDistance = Math.max(24, pose.distance * 3);
    stop.current?.();
    const arrive = first && opening.current && !reduced;
    opening.current = false;
    arriving.current = arrive;
    if (!arrive && (first || (resized && sized) || reduced)) {
      apply(pose.azimuth, pose.polar, pose.distance, { x: 0, y: pose.targetY, z: 0 });
      return;
    }
    // drumul scurt pe orizontala
    const from = arrive
      ? { target: { x: 0, y: pose.targetY, z: 0 }, azimuth: pose.azimuth + GLIDE.turn, polar: pose.polar * GLIDE.polar, distance: pose.distance * GLIDE.distance }
      : { target: controls.target.clone(), azimuth: azimuth0, polar: polar0, distance: distance0 };
    const turn = wrap(pose.azimuth - from.azimuth);
    if (arrive) apply(from.azimuth, from.polar, from.distance, from.target);
    stop.current = play(gl.domElement, arrive ? GLIDE_MS : MOVE_MS, arrive ? FRAME_MAX_MS : Infinity, (t) => {
      const k = arrive ? 1 - (1 - t) ** 3 : smooth(t);
      apply(from.azimuth + turn * k, from.polar + (pose.polar - from.polar) * k, from.distance + (pose.distance - from.distance) * k, {
        x: from.target.x * (1 - k), y: from.target.y + (pose.targetY - from.target.y) * k, z: from.target.z * (1 - k),
      }, arrive ? optic : middle0 + (optic - middle0) * k);
    }, () => { stop.current = null; arriving.current = false; });
  }, [camera, controls, gl, invalidate, sceneId, request, size.width, size.height, widthM, depthM, heightM, cutaway, barTop, barBottom, optic]);

  useEffect(() => () => {
    stop.current?.();
    // demontata in mijlocul sosirii (React verifica asa efectele in dezvoltare): la remontare o ia de la capat
    if (arriving.current) { framed.current = null; opening.current = true; }
  }, []);
  return null;
}
