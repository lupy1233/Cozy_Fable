'use client';

import type { SceneViewRoom } from '@marketplace/pricing';
import { useFrame, useThree } from '@react-three/fiber';
import { useCallback, useEffect, useRef } from 'react';
import { Vector3, type PerspectiveCamera } from 'three';
import { presetView } from '@/components/quoting3d/room-view';
import { blendPose, type CameraPose } from './camera';
import { followSpread, roomView, type RoomPreset } from './room-camera';
import type { RoomScene } from './room-scene';

/* Miscarile privirii intr-o camera, aceleasi in Productie si in oferta clientului: intrarea (de putin mai departe, dintr-o parte),
   corpul ramas singur adus aproape si drumul inapoi. O apasare pe imagine le opreste; cine a cerut miscare redusa ajunge direct. */

export const FLIGHT_MS = 620;
/* intrarea in camera: cat dureaza, cat de departe si din ce parte incepe */
const ARRIVE_MS = 1300, ARRIVE_FAR = 1.17, ARRIVE_TURN = 0.24, UP = new Vector3(0, 1, 0);
export const calm = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
type Controls = { target: Vector3; update: () => void; addEventListener: (type: string, f: () => void) => void; removeEventListener: (type: string, f: () => void) => void };

export interface RoomFlightsProps {
  scene: RoomScene;
  plan: SceneViewRoom;
  preset: RoomPreset;
  /** creste la fiecare apasare pe o vedere */
  nonce: number;
  /** cat sunt departate corpurile, 0…1 */
  apart: number;
  /** corpul ramas singur; null = toata camera */
  cabinet: number | null;
  /** privirea intra in camera dintr-o miscare scurta */
  arrive?: boolean;
}

export function RoomFlights({ scene, plan, preset, nonce, apart, cabinet, arrive = false }: RoomFlightsProps) {
  const camera = useThree((s) => s.camera) as PerspectiveCamera, controls = useThree((s) => s.controls) as unknown as Controls | null, invalidate = useThree((s) => s.invalidate);
  const aspect = useThree((s) => Math.round((s.size.width / Math.max(1, s.size.height)) * 50) / 50);
  const flight = useRef<{ from: CameraPose; to: CameraPose; start: number; ms: number } | null>(null), home = useRef<{ pose: CameraPose; nonce: number; apart: number; aspect: number } | null>(null);
  const latest = useRef({ apart, plan });
  latest.current = { apart, plan };
  const now = useCallback((): CameraPose => ({ position: camera.position.clone(), target: controls!.target.clone() }), [camera, controls]);
  const place = useCallback(({ position, target }: CameraPose) => { camera.position.copy(position); controls!.target.copy(target); controls!.update(); invalidate(); }, [camera, controls, invalidate]);
  /* cand s-a cerut vederea (sau a pornit imaginea): mai putin de un zbor, deci privirea nu e inca la locul ei */
  const asked = useRef(0), spread = useRef(apart);
  useEffect(() => { asked.current = performance.now(); }, [nonce, controls]);
  /* glisorul tras in timpul zborului: drumul merge mai departe, cu amandoua capetele mutate odata cu camera */
  useEffect(() => {
    const was = spread.current, f = flight.current;
    spread.current = apart;
    if (!f || was === apart) return;
    const level = cabinet === null ? 0 : f.to.target.y;
    for (const p of [f.from.position, f.from.target, f.to.position, f.to.target]) followSpread(latest.current.plan, p, was, apart, level);
  }, [apart, cabinet]);
  /* CameraRig a asezat deja privirea la locul ei: de acolo se afla unde trebuie ajuns */
  const outside = useRef(arrive);
  useEffect(() => {
    if (!controls || !outside.current) return;
    outside.current = false;
    if (calm()) return;
    const to = now(), from = { target: to.target.clone(), position: to.position.clone().sub(to.target).applyAxisAngle(UP, ARRIVE_TURN).multiplyScalar(ARRIVE_FAR).add(to.target) };
    place(from);
    flight.current = { from, to, start: performance.now(), ms: ARRIVE_MS };
  }, [controls, now, place]);
  useEffect(() => {
    if (!controls) return;
    const go = (to: CameraPose) => { flight.current = { from: now(), to, start: calm() ? -Infinity : performance.now(), ms: FLIGHT_MS }; invalidate(); };
    const { apart, plan } = latest.current, left = home.current;
    if (cabinet !== null) {
      home.current ??= { pose: flight.current?.to ?? now(), nonce: performance.now() - asked.current < FLIGHT_MS ? -1 : nonce, apart, aspect };
      go(roomView(scene, preset, aspect, cabinet));
    } else if (left) {
      home.current = null;
      /* cat era singur s-a cerut alta vedere ori ecranul si-a schimbat forma: inapoi se merge la vedere, altfel de unde a plecat omul. Intre timp camera s-a putut desface */
      const again = left.nonce !== nonce || Math.abs(left.aspect - aspect) > 0.01, { position, target } = again ? presetView(plan, preset, aspect) : { position: left.pose.position.toArray(), target: left.pose.target.toArray() };
      const to = { position: new Vector3(...position), target: new Vector3(...target) };
      for (const p of [to.position, to.target]) followSpread(plan, p, again ? 0 : left.apart, apart);
      go(to);
    }
  }, [cabinet, scene, preset, nonce, aspect, controls, now, invalidate]);
  useEffect(() => () => { flight.current = null; }, [nonce]);
  useEffect(() => {
    if (!controls) return;
    const stop = () => { flight.current = null; };
    controls.addEventListener('start', stop);
    return () => controls.removeEventListener('start', stop);
  }, [controls]);
  useFrame(() => {
    const f = flight.current;
    if (!f || !controls) return;
    const x = Math.min(1, (performance.now() - f.start) / f.ms);
    if (x >= 1) flight.current = null;
    place(blendPose(f.from, f.to, x * x * (3 - 2 * x)));
  }, -1);
  return null;
}
