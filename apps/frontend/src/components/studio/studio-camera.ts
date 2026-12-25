import { useThree } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import { PerspectiveCamera, type Vector3 } from 'three';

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
  const points: number[][] = [];
  for (const x of [-widthM / 2, widthM / 2]) for (const z of [-depthM / 2, depthM / 2]) {
    points.push([x, 0, z]);
    // coltul de sus se vede doar daca macar unul din peretii lui nu e taiat
    const cutX = x * d[0] > 1e-6, cutZ = z * d[2] > 1e-6;
    if (!cutaway || !cutX || !cutZ) points.push([x, heightM, z]);
  }
  const distanceFor = (targetY: number) => Math.max(...points.map(([x, y, z]) => {
    const py = y - targetY;
    const px = x * r[0] + z * r[2], pv = x * u[0] + py * u[1] + z * u[2], pd = x * d[0] + py * d[1] + z * d[2];
    return pd + Math.max(Math.abs(px) / tanH, Math.abs(pv) / tanV);
  }));
  let lo = 0, hi = heightM * 0.8;
  for (let i = 0; i < 24; i++) {
    const a = lo + (hi - lo) / 3, b = hi - (hi - lo) / 3;
    if (distanceFor(a) <= distanceFor(b)) hi = b; else lo = a;
  }
  const targetY = (lo + hi) / 2;
  return { azimuth, polar, targetY, distance: distanceFor(targetY) * margin };
}

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
// Inclinarea fiecarei vederi; pe telefon (ecran inalt) privim mai de sus: camera umple ecranul, nu doar o fasie.
function viewPolar(view: Exclude<CameraView, 'fit'>, aspect: number): number {
  if (view === 'top') return 0.0001;
  return (view === 'front' ? (aspect < 0.85 ? 58 : 73) : aspect < 0.85 ? 44 : 57) * DEG;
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

// Ce vedere se aseaza. O camera noua se arata din colt; daca omul a cerut deja o vedere cat se incarca scena, pe aceea.
export function viewToFrame({ first, mounting, resized, request }: { first: boolean; mounting: boolean; resized: CameraView | null; request: CameraRequest | null }): CameraView {
  if (first) return mounting && request && request.view !== 'fit' ? request.view : 'corner';
  return resized ?? request?.view ?? 'corner';
}
// barele Studioului peste imagine (px): sus proiectul, jos vederea si uneltele
const BAR_TOP = 72;
const BAR_BOTTOM = 146;

export function StudioCameraRig({ widthM, depthM, heightM, sceneId, cutaway, request }: {
  widthM: number; depthM: number; heightM: number; sceneId: string; cutaway: boolean; request: CameraRequest | null;
}) {
  const camera = useThree((s) => s.camera);
  const controls = useThree((s) => s.controls) as unknown as Controls | null;
  const gl = useThree((s) => s.gl);
  const size = useThree((s) => s.size);
  const invalidate = useThree((s) => s.invalidate);
  const framed = useRef<{ sceneId: string; nonce: number } | null>(null);
  // unde a lasat rig-ul privirea: daca e tot acolo, omul nu a miscat-o
  const placed = useRef<{ position: Vector3; target: Vector3; width: number; height: number; view: CameraView } | null>(null);
  const stop = useRef<(() => void) | null>(null);

  // centrul optic urca in mijlocul zonei libere dintre bare; razele cursorului folosesc aceeasi proiectie
  useEffect(() => {
    if (!(camera instanceof PerspectiveCamera) || size.width < 50 || size.height < 50) return;
    camera.setViewOffset(size.width, size.height, 0, (BAR_BOTTOM - BAR_TOP) / 2, size.width, size.height);
    invalidate();
    return () => camera.clearViewOffset();
  }, [camera, invalidate, size.width, size.height]);

  useEffect(() => {
    if (!controls || size.width < 50 || size.height < 50) return;
    const mounting = framed.current === null, first = framed.current?.sceneId !== sceneId;
    const asked = !!request && framed.current?.nonce !== request.nonce;
    // fereastra si-a schimbat marimea (telefon intors, ecran complet): vederea neatinsa se potriveste din nou
    const was = placed.current;
    const resized = !first && !asked && !!was && (was.width !== size.width || was.height !== size.height)
      && camera.position.distanceToSquared(was.position) < 1e-4 && controls.target.distanceToSquared(was.target) < 1e-4;
    if (!first && !asked && !resized) return;
    framed.current = { sceneId, nonce: request?.nonce ?? 0 };

    const aspect = size.width / size.height;
    const fov = (camera as unknown as { fov?: number }).fov ?? 36;
    const offset = camera.position.clone().sub(controls.target);
    const distance0 = offset.length() || 1;
    const polar0 = Math.acos(Math.min(1, Math.max(-1, offset.y / distance0))), azimuth0 = Math.atan2(offset.x, offset.z);
    const view = viewToFrame({ first, mounting, resized: resized ? was.view : null, request });
    const angles = view === 'fit' ? { azimuth: azimuth0, polar: polar0 } : resized ? { azimuth: azimuth0, polar: viewPolar(view, aspect) } : first ? viewAngles(view, CORNERS[0], 0, aspect) : viewAngles(view, azimuth0, polar0, aspect);
    const pose = fitRoom({ widthM, depthM, heightM, fov, aspect, cutaway, freeY: Math.max(0.5, 1 - (BAR_TOP + BAR_BOTTOM) / size.height), ...angles });

    const apply = (azimuth: number, polar: number, distance: number, target: { x: number; y: number; z: number }) => {
      const sp = Math.sin(polar);
      camera.position.set(target.x + distance * sp * Math.sin(azimuth), target.y + distance * Math.cos(polar), target.z + distance * sp * Math.cos(azimuth));
      controls.target.set(target.x, target.y, target.z);
      controls.update();
      placed.current = { position: camera.position.clone(), target: controls.target.clone(), width: size.width, height: size.height, view };
      invalidate();
    };
    controls.minDistance = 0.8;
    controls.maxDistance = Math.max(24, pose.distance * 3);
    stop.current?.();
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (first || resized || reduced) {
      apply(pose.azimuth, pose.polar, pose.distance, { x: 0, y: pose.targetY, z: 0 });
      return;
    }
    // drumul scurt pe orizontala; orice gest al omului opreste miscarea
    const from = { target: controls.target.clone(), azimuth: azimuth0, polar: polar0, distance: distance0 };
    const turn = wrap(pose.azimuth - azimuth0);
    const start = performance.now();
    let raf = 0;
    const cancel = () => {
      cancelAnimationFrame(raf);
      gl.domElement.removeEventListener('pointerdown', cancel);
      gl.domElement.removeEventListener('wheel', cancel);
      stop.current = null;
    };
    const step = () => {
      const t = Math.min(1, (performance.now() - start) / MOVE_MS), k = t * t * (3 - 2 * t);
      apply(from.azimuth + turn * k, from.polar + (pose.polar - from.polar) * k, from.distance + (pose.distance - from.distance) * k, {
        x: from.target.x * (1 - k), y: from.target.y + (pose.targetY - from.target.y) * k, z: from.target.z * (1 - k),
      });
      if (t < 1) raf = requestAnimationFrame(step); else cancel();
    };
    gl.domElement.addEventListener('pointerdown', cancel);
    gl.domElement.addEventListener('wheel', cancel, { passive: true });
    stop.current = cancel;
    raf = requestAnimationFrame(step);
  }, [camera, controls, gl, invalidate, sceneId, request, size.width, size.height, widthM, depthM, heightM, cutaway]);

  useEffect(() => () => stop.current?.(), []);
  return null;
}
