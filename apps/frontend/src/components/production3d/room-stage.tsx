'use client';

import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react';
import type { Group } from 'three';
import { placeRoomLabels } from './room-labels';
import { screenRay } from './room-pick';
import type { RoomPose, RoomScene, RoomSceneLook } from './room-scene';

/* RoomScene pus intr-un <Canvas>: starea de acum (alesul, desfacerea), apasarile, cursorul si numerele de peste imagine. Fara nimic
   din aspectul paginii: butoanele, lista si numerele le deseneaza pagina, in stilul ei (Ivoriu in Productie, ATELIER la client). */

const TAP_PX = 7, TAP_MS = 600, TWICE_MS = 340;
/** marimea unui numar pe ecran si cate incap; pagina care le deseneaza altfel da cifrele ei */
export interface RoomLabelBox { w: number; h: number; max: number }
export const labelBox = (width: number): RoomLabelBox => (width < 640 ? { w: 24, h: 24, max: 12 } : { w: 28, h: 28, max: 40 });

export interface RoomStageProps {
  scene: RoomScene;
  look: Omit<RoomSceneLook, 'hovered'>;
  pose: RoomPose;
  /** apasare: indicele corpului din `scene.model.cabinets`, null = in gol. Lipsa = camera doar se roteste */
  onPick?: (cabinet: number | null) => void;
  /** a doua apasare, repede, pe acelasi corp */
  onOpen?: (cabinet: number) => void;
  /** corpul desenat in detaliu de pagina (`children`), pus la locul lui din camera */
  detailed?: number | null;
  children?: ReactNode;
  /** stratul HTML peste imagine: cate un copil pe corp, cu `data-cabinet` = indicele lui */
  labels?: RefObject<HTMLElement | null>;
  labelSize?: (width: number) => RoomLabelBox;
}

export function RoomStage({ scene, look, pose, onPick, onOpen, detailed = null, children, labels, labelSize = labelBox }: RoomStageProps) {
  const gl = useThree((s) => s.gl), camera = useThree((s) => s.camera), invalidate = useThree((s) => s.invalidate), size = useThree((s) => s.size);
  const hovered = useRef<number | null>(null), seat = useRef<Group>(null), latest = useRef({ look, onPick, onOpen });
  latest.current = { look, onPick, onOpen };
  const { apart, open } = pose, { selected, isolate, tints, accent } = look;
  useLayoutEffect(() => {
    scene.setDetailed(detailed);
    scene.setPose({ apart, open });
    const at = detailed === null ? null : scene.seat(detailed);
    if (seat.current && at) {
      seat.current.position.set(...at.position);
      seat.current.rotation.set(0, at.rotation, 0);
      seat.current.scale.set(at.mirror ? -1 : 1, 1, 1);
    }
    invalidate();
  }, [scene, apart, open, detailed, invalidate]);
  useLayoutEffect(() => { scene.setLook({ selected, isolate, tints, accent, hovered: hovered.current }); invalidate(); }, [scene, selected, isolate, tints, accent, invalidate]);

  const active = !!onPick;
  useEffect(() => {
    if (!active) return;
    const el = gl.domElement, down = new Map<number, { x: number; y: number; t: number }>();
    let many = false, before: { t: number; hit: number } | null = null;
    const at = (e: PointerEvent) => { const ray = screenRay(camera, el.getBoundingClientRect(), e.clientX, e.clientY); return ray ? scene.pick(ray) : null; };
    const hover = (hit: number | null) => { if (hit === hovered.current) return; hovered.current = hit; scene.setLook({ ...latest.current.look, hovered: hit }); invalidate(); };
    /* doua degete apropie sau departeaza: nu aleg nimic, nici cand se ridica pe rand */
    const press = (e: PointerEvent) => { if (e.pointerType === 'mouse' && e.button !== 0) return; down.set(e.pointerId, { x: e.clientX, y: e.clientY, t: e.timeStamp }); many ||= down.size > 1; };
    const lift = (e: PointerEvent) => { const from = down.get(e.pointerId), pinch = many; down.delete(e.pointerId); if (!down.size) many = false; return pinch ? undefined : from; };
    const release = (e: PointerEvent) => {
      // ora degetului, nu a programului: o pagina ocupata nu face dintr-o atingere scurta una lunga
      const from = lift(e), now = e.timeStamp;
      if (!from || Math.hypot(e.clientX - from.x, e.clientY - from.y) > TAP_PX || now - from.t > TAP_MS) return;
      const hit = at(e), twice = hit !== null && before?.hit === hit && now - before.t < TWICE_MS;
      before = hit === null || twice ? null : { t: now, hit };
      if (twice && latest.current.onOpen) latest.current.onOpen(hit); else latest.current.onPick?.(hit);
    };
    const move = (e: PointerEvent) => { if (e.pointerType !== 'mouse' || e.buttons) return; const hit = at(e); el.style.cursor = hit === null ? '' : 'pointer'; hover(hit); };
    const leave = () => { el.style.cursor = ''; hover(null); };
    const events = [['pointerdown', press], ['pointerup', release], ['pointercancel', lift], ['pointermove', move], ['pointerleave', leave]] as const;
    for (const [type, f] of events) el.addEventListener(type, f);
    return () => { for (const [type, f] of events) el.removeEventListener(type, f); el.style.cursor = ''; hovered.current = null; };
  }, [active, gl, camera, scene, invalidate]);

  useFrame(() => {
    const layer = labels?.current;
    if (!layer) return;
    const shown = new Map(placeRoomLabels(scene, camera, size, { ...labelSize(size.width), first: latest.current.look.selected }).map((p) => [String(p.cabinet), p]));
    for (const el of layer.querySelectorAll<HTMLElement>('[data-cabinet]')) {
      const p = shown.get(el.dataset.cabinet ?? '');
      el.style.visibility = p ? 'visible' : 'hidden';
      if (p) el.style.transform = `translate(${Math.round(p.x)}px, ${Math.round(p.y)}px) translate(-50%, -50%)`;
    }
  });
  return (
    <>
      <primitive object={scene.root} dispose={null} />
      <group ref={seat} visible={detailed !== null}>{children}</group>
    </>
  );
}
