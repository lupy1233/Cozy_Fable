'use client';

import {
  buildDoorHingeDetails,
  buildDrawerAssembly,
  buildFrontHandle,
  buildTiltTray,
  type Panel3d,
} from '@marketplace/shared';
import type { ThreeEvent } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import type { Group } from 'three';
import { DRAWER_INTERIOR_SPEC, type FinishSpec } from './finishes';
import { OPEN_DURATION_MS } from './open-tween';
import { ShowroomBatches } from './showroom-batches';
import { useOpenTween } from './use-open-tween';

// Usile, sertarele si fronturile rabatabile ale unei piese: cele care se misca (grup propriu, cu
// interiorul sertarului) si cele inchise (un singur desen pe material pentru toate).

// unghiul maxim al usii (~105°) si al frontului rabatabil (~38°)
const DOOR_OPEN_RAD = 1.85;
const TILT_OPEN_RAD = 0.66;

// Aplica starea de deschidere pe grupul-pivot al unui front.
function applyFrontTransform(group: Group | null, front: Panel3d, p: number, drawerTravel: number) {
  if (!group) return;
  group.userData.openProgress = p;
  // rotatia se reseteaza mereu: daca grupul e refolosit dupa o schimbare de rol
  // (usa deschisa -> sertar), unghiul de usa ar ramane aplicat pe noul front
  group.rotation.set(0, 0, 0);
  if (front.role === 'DOOR_FRONT') {
    // balamaua pe muchia exterioara: L → unghi negativ, R → pozitiv
    const sign = front.hinge === 'R' ? 1 : -1;
    group.rotation.y = sign * p * DOOR_OPEN_RAD;
  } else if (front.role === 'TILT_FRONT') {
    // pivot pe muchia de jos, partea de sus cade spre privitor
    group.rotation.x = p * TILT_OPEN_RAD;
  } else if (front.role === 'SLIDING_FRONT') {
    // usa glisanta: culiseaza lateral peste coloana vecina (T1)
    group.position.x = front.x + p * (front.slideDx ?? 0);
  } else {
    // sertar: culiseaza spre privitor
    group.position.z = front.z + p * drawerTravel;
  }
}

const NO_PANELS: Panel3d[] = [];

// Punctul in jurul caruia se misca un front: balamaua usii, muchia de jos (rabatabil) sau centrul lui.
export function pivotOf(front: Panel3d): [number, number, number] {
  if (front.role === 'DOOR_FRONT') return [front.x + ((front.hinge === 'R' ? 1 : -1) * front.w) / 2, front.y, front.z + front.d / 2];
  if (front.role === 'TILT_FRONT') return [front.x, front.y - front.h / 2, front.z + front.d / 2];
  return [front.x, front.y, front.z];
}

// Frontul cu ce poarta pe el (maner, balamale), in coordonatele piesei.
export function dressedFront(front: Panel3d, look: { withHandles: boolean; recessed: boolean; hinges: boolean }): Panel3d[] {
  const details = [
    ...(look.hinges ? buildDoorHingeDetails(front) : []),
    ...(look.withHandles ? buildFrontHandle(front, look.recessed && front.role === 'DRAWER_FRONT') : []),
  ];
  return [
    { ...front, grainAxis: front.grainAxis ?? (front.w > front.h ? 'X' : 'Y') },
    ...details.map((p) => ({ ...p, x: p.x + front.x, y: p.y + front.y, z: p.z + front.z })),
  ];
}

// Durata mecanismului ramane aceeasi inclusiv dupa pauze intre cadre.
export function AnimatedFronts({
  fronts,
  open,
  depthM,
  spec,
  withHandles,
  onClick,
  onComplete,
  attachments = NO_PANELS,
  recessedHandles = false,
}: {
  fronts: Panel3d[];
  open: boolean;
  depthM: number;
  spec: FinishSpec;
  withHandles: boolean;
  onClick?: () => void;
  onComplete?: (open: boolean) => void;
  // sinele care merg cu usa glisanta
  attachments?: Panel3d[];
  recessedHandles?: boolean;
}) {
  const groups = useRef<(Group | null)[]>([]);
  const parts = useMemo(() => fronts.map((front) => {
    const drawer = front.role === 'DRAWER_FRONT' ? buildDrawerAssembly(front, depthM) : null;
    return {
      front,
      pivot: pivotOf(front),
      own: [...dressedFront(front, { withHandles, recessed: recessedHandles, hinges: true }), ...attachments],
      // cutia sertarului (sau tava rabatabila) pleaca odata cu frontul; glisierele raman pe loc
      inside: drawer?.moving ?? (front.role === 'TILT_FRONT' ? buildTiltTray(front, depthM) : NO_PANELS),
      fixed: drawer?.fixed ?? NO_PANELS,
      travel: drawer?.travel ?? 0,
    };
  }), [fronts, depthM, withHandles, recessedHandles, attachments]);
  const role = fronts[0]?.role;
  const duration = role === 'SLIDING_FRONT' ? OPEN_DURATION_MS.sliding
    : role === 'DOOR_FRONT' ? OPEN_DURATION_MS.door
      : role === 'TILT_FRONT' ? OPEN_DURATION_MS.tilt : OPEN_DURATION_MS.drawer;
  useOpenTween(open, duration, (progress) => {
    parts.forEach(({ front, travel }, i) => applyFrontTransform(groups.current[i], front, progress, travel));
  }, onComplete);

  return (
    <group onClick={onClick ? (event) => { event.stopPropagation(); if (event.delta <= 3) onClick(); } : undefined}>
      {parts.map(({ front: f, pivot: [px, py, pz], own, inside, fixed }, i) => (
        <group key={`${f.role}-${i}`}>
          {fixed.length > 0 && <group position={[f.x, f.y, f.z]}><ShowroomBatches panels={fixed} spec={DRAWER_INTERIOR_SPEC} /></group>}
          <group
            name={`front:${f.role}:${f.col}:${f.zone ?? 0}:${i}`}
            ref={(el) => {
              groups.current[i] = el;
            }}
            position={[px, py, pz]}
          >
            <group position={[-px, -py, -pz]}><ShowroomBatches panels={own} spec={spec} /></group>
            {inside.length > 0 && <group position={[f.x - px, f.y - py, f.z - pz]}><ShowroomBatches panels={inside} spec={DRAWER_INTERIOR_SPEC} /></group>}
          </group>
        </group>
      ))}
    </group>
  );
}

// Fronturile inchise nu se misca: toate intr-un singur desen pe material (fara balamale, care oricum
// nu se vad). Un dulap lat are astfel zeci de desene mai putin si se reface repede sub glisor.
export function ClosedFronts({ fronts, attachments, spec, withHandles, recessedHandles, onPick }: {
  fronts: Panel3d[];
  attachments: Panel3d[];
  spec: FinishSpec;
  withHandles: boolean;
  recessedHandles: boolean;
  // frontul apasat si inaltimea la care a fost apasat
  onPick?: (front: Panel3d, y: number) => void;
}) {
  const panels = useMemo(
    () => [...fronts.flatMap((f) => dressedFront(f, { withHandles, recessed: recessedHandles, hinges: false })), ...attachments],
    [fronts, attachments, withHandles, recessedHandles],
  );
  const pick = (event: ThreeEvent<MouseEvent>) => {
    event.stopPropagation();
    if (event.delta > 3) return;
    const p = event.eventObject.worldToLocal(event.point.clone());
    const away = (f: Panel3d) => Math.max(Math.abs(p.x - f.x) - f.w / 2, Math.abs(p.y - f.y) - f.h / 2);
    onPick?.(fronts.reduce((best, f) => (away(f) < away(best) ? f : best)), p.y);
  };
  if (fronts.length === 0) return null;
  return (
    <group name="fronts:closed" onClick={onPick ? pick : undefined}>
      <ShowroomBatches panels={panels} spec={spec} />
    </group>
  );
}
