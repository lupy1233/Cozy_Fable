'use client';

import type { ScenePlacement, SceneView } from '@marketplace/pricing';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { BoxGeometry, EdgesGeometry, NeutralToneMapping, Vector3, type Camera, type Group } from 'three';
import { ShowroomEnvironment } from '@/components/configurator/piece3d/showroom-environment';
import { useContentKey } from '@/components/configurator/piece3d/showroom-rig';
import { ContextWatch } from '@/components/production3d/context-watch';
import { settleRoom } from '@/components/production3d/room-offer';
import { onPlane as rayOnPlane, pickBox, screenRay, type PickBox } from '@/components/production3d/room-pick';
import { SCENE_FOV } from './room-view';
import { Bridges, CameraRig, RoomMeshes, RoomShell, SceneLights, presetPosition, roomFrame, type Scene3dStats, type ScenePreset, type SceneQuality, type SceneSnapshotFn } from './scene-canvas';

/* OR-7b (docs/20 §OR-7b) — camera 3D a planificatorului. Aceleasi loturi de geometrie si aceeasi randare la cerere ca OR-7a;
   in plus alegerea unui corp (clic) si tragerea lui pe perete:
   - alegerea si tragerea se decid din amprentele corpurilor (raza camerei contra cutiilor, in mm), in faza de captura a
     apasarii, deci rotirea camerei (OrbitControls) nu porneste sub un corp tras;
   - in timpul tragerii ciorna NU se schimba: corpul tras e un grup separat, mutat prin ref + invalidate (un cadru pe miscare);
     la eliberare, un singur `onCommit` (locul nou) — editarea, pretul si anularea sunt ale apelantului;
   - fara `editable` (doar citire) nu exista tragere: clicul doar alege corpul. */

const M = 0.001;
const CLICK_PX = 4;
/* cat se trage un corp, umbrele il urmeaza la fiecare cadru */
const following = () => true;

export type PlannerBox = PickBox;
/** `attached` = indexii pieselor prinse de corp (frontul frigiderului): se trag odata cu el */
export interface PlannerPick { index: number; key: string; box: PlannerBox; movable: boolean; placement: ScenePlacement; attached?: readonly number[] }
/** masuratori pentru verificarea in browser (doar in dezvoltare): mutari, timpul de rezolvare, cadre, centrul fiecarui corp pe ecran */
export interface PlannerDragStats { moves: number; resolveMs: number; frames: number; points?: Record<string, [number, number]>; dragActive?: boolean }

export interface PlannerCanvasProps {
  view: SceneView;
  roomIndex: number;
  preset: ScenePreset;
  presetNonce: number;
  quality: SceneQuality;
  byCategory: boolean;
  picks: readonly PlannerPick[];
  selectedKey: string | null;
  /** bucatile suprapuse (proiecte vechi, corpuri neasezate): conturate cu rosu */
  warnKeys: ReadonlySet<string>;
  editable: boolean;
  /** `dragged` = ales la inceputul unei trageri (fara sa deschida panoul peste canvas pe ecranul ingust) */
  onSelect: (key: string, dragged?: boolean) => void;
  /** locul pentru mijlocul dorit (mm); null = nu se poate */
  resolve: (key: string, point: { x: number; z: number }) => ScenePlacement | null;
  /** locul final al tragerii; false = refuzat (corpul revine) */
  onCommit: (key: string, placement: ScenePlacement) => boolean;
  onStats?: (s: Scene3dStats) => void;
  onSnapshot?: (fn: SceneSnapshotFn) => void;
  onDragStats?: (s: () => PlannerDragStats) => void;
  /** contextul grafic: false = luat de browser, true = dat inapoi */
  onContext?: (alive: boolean) => void;
}

interface ThreeApi { camera: Camera; dom: HTMLCanvasElement; controls: { enabled: boolean } | null; invalidate: () => void; frame: () => number }

function ApiBridge({ apiRef }: { apiRef: { current: ThreeApi | null } }) {
  const camera = useThree((s) => s.camera);
  const gl = useThree((s) => s.gl);
  const controls = useThree((s) => s.controls) as unknown as { enabled: boolean } | null;
  const invalidate = useThree((s) => s.invalidate);
  const drawn = useRef(0);
  useFrame(() => { drawn.current += 1; });
  useEffect(() => {
    apiRef.current = { camera, dom: gl.domElement, controls, invalidate, frame: () => drawn.current };
    return () => { apiRef.current = null; };
  }, [apiRef, camera, gl, controls, invalidate]);
  return null;
}

/** conturul unei cutii (mm) in metri, cu centrul ei */
function Outline({ box, color, origin }: { box: PlannerBox; color: string; origin?: [number, number, number] }) {
  const geo = useMemo(() => {
    const g = new BoxGeometry((box.maxX - box.minX + 8) * M, (box.maxY - box.minY + 8) * M, (box.maxZ - box.minZ + 8) * M);
    const e = new EdgesGeometry(g);
    g.dispose();
    return e;
  }, [box]);
  useEffect(() => () => geo.dispose(), [geo]);
  const o = origin ?? [0, 0, 0];
  return (
    <lineSegments geometry={geo} position={[((box.minX + box.maxX) / 2 - o[0]) * M, ((box.minY + box.maxY) / 2 - o[1]) * M, ((box.minZ + box.maxZ) / 2 - o[2]) * M]} renderOrder={5}>
      <lineBasicMaterial color={color} depthTest={false} transparent />
    </lineSegments>
  );
}

export default function PlannerCanvas(props: PlannerCanvasProps) {
  const { view, roomIndex, preset, presetNonce, quality, byCategory, picks, selectedKey, warnKeys, editable, onSelect, resolve, onCommit, onStats, onSnapshot, onDragStats, onContext } = props;
  const drawn = view.rooms[roomIndex] ?? view.rooms[0];
  const settled = useMemo(() => (drawn ? settleRoom(drawn, view.materials) : null), [drawn, view.materials]);
  const room = settled?.room;
  /* conturul si apasarea urmeaza corpul asa cum se vede (frontul masinii de vase sta in rand cu vecinii) */
  const shown = useCallback((p: PlannerPick): PlannerBox => {
    const m = settled?.moves.get(p.index)?.move, b = p.box;
    return m ? { minX: b.minX + m[0], maxX: b.maxX + m[0], minY: b.minY + m[1], maxY: b.maxY + m[1], minZ: b.minZ + m[2], maxZ: b.maxZ + m[2] } : b;
  }, [settled]);
  const fine = quality === 'quality';
  const api = useRef<ThreeApi | null>(null);
  const [drag, setDrag] = useState<{ pick: PlannerPick } | null>(null);
  const dragRef = useRef(drag);
  dragRef.current = drag;
  /* tragerea inceputa inainte de o editare (raspunsul AI) se incheie pe scena de acum, altfel ar scrie peste ea */
  const latest = useRef({ resolve, onCommit });
  latest.current = { resolve, onCommit };
  const live = useRef<ScenePlacement | null>(null);
  const group = useRef<Group>(null);
  const stats = useRef<PlannerDragStats>({ moves: 0, resolveMs: 0, frames: 0 });
  const picksRef = useRef(picks);
  picksRef.current = picks;
  useEffect(() => {
    onDragStats?.(() => {
      const a = api.current;
      const points: Record<string, [number, number]> = {};
      if (a) {
        const r = a.dom.getBoundingClientRect();
        for (const p of picksRef.current) {
          const v = new Vector3(((p.box.minX + p.box.maxX) / 2) * M, ((p.box.minY + p.box.maxY) / 2) * M, ((p.box.minZ + p.box.maxZ) / 2) * M).project(a.camera);
          points[p.key] = [r.left + ((v.x + 1) / 2) * r.width, r.top + ((1 - v.y) / 2) * r.height];
        }
      }
      return { ...stats.current, frames: a?.frame() ?? 0, points, dragActive: !!dragRef.current };
    });
  }, [onDragStats]);

  // locul tras ramane aratat pana vine scena noua (fara o clipa inapoi pe locul vechi); orice scena noua il sterge
  useEffect(() => { setDrag(null); live.current = null; }, [view, roomIndex]);

  const content = useContentKey(room, byCategory, drag);
  const dragSet = useMemo(() => (drag ? new Set([drag.pick.index, ...(drag.pick.attached ?? [])]) : null), [drag]);
  const only = useCallback((keep: (item: number) => boolean) => (settled ? { ...settled, room: { ...settled.room, panels: settled.room.panels.filter((p) => keep(p.i)) } } : null), [settled]);
  const staticRoom = useMemo(() => (dragSet ? only((i) => !dragSet.has(i)) : settled), [settled, only, dragSet]);
  const dragRoom = useMemo(() => (dragSet ? only((i) => dragSet.has(i)) : null), [only, dragSet]);

  const ray = useCallback((clientX: number, clientY: number) => {
    const a = api.current;
    return a ? screenRay(a.camera, a.dom.getBoundingClientRect(), clientX, clientY) : null;
  }, []);

  const pickAt = useCallback((clientX: number, clientY: number): PlannerPick | null => {
    const r = ray(clientX, clientY);
    return r ? pickBox(r, picks, shown)?.item ?? null : null;
  }, [ray, picks, shown]);

  /** punctul (mm) unde raza taie planul orizontal y */
  const onPlane = useCallback((clientX: number, clientY: number, y: number) => {
    const r = ray(clientX, clientY);
    return r ? rayOnPlane(r, y) : null;
  }, [ray]);

  const applyLive = useCallback((p: ScenePlacement, origin: ScenePlacement) => {
    const g = group.current;
    if (!g) return;
    g.position.set(p.x * M, (p.y - origin.y) * M, p.z * M);
    g.rotation.set(0, ((p.rot - origin.rot) * Math.PI) / 180, 0);
    api.current?.invalidate();
  }, []);

  // grupul abia montat (prima miscare) primeste locul curent
  useEffect(() => {
    if (drag && live.current) applyLive(live.current, drag.pick.placement);
  }, [drag, applyLive]);

  const onPointerDownCapture = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !e.isPrimary) return; // al doilea deget nu incepe alta tragere
    const pick = pickAt(e.clientX, e.clientY);
    const startX = e.clientX, startY = e.clientY, finger = e.pointerId;
    const canDrag = !!pick && editable && pick.movable;
    const a = api.current;
    if (canDrag && a?.controls) a.controls.enabled = false; // inainte de OrbitControls (canvasul e copilul acestui div)
    const y = pick ? (pick.box.minY + pick.box.maxY) / 2 : 0;
    const start = pick ? onPlane(startX, startY, y) : null;
    const center = pick ? { x: (pick.box.minX + pick.box.maxX) / 2, z: (pick.box.minZ + pick.box.maxZ) / 2 } : null;
    /* raspunsul AI poate muta sau micsora scena sub deget: tragerea se socoteste pana la capat in imaginea de la apasare */
    const held = a && { camera: a.camera.clone(), rect: a.dom.getBoundingClientRect() };
    /** mijlocul dorit al corpului (mm), dupa locul degetului; cu vederea inchisa ramane ultimul loc vazut */
    const wanted = (ev: PointerEvent) => {
      const r = held && api.current && screenRay(held.camera, held.rect, ev.clientX, ev.clientY), at = r && rayOnPlane(r, y);
      return at && start && center ? { x: center.x + at.x - start.x, z: center.z + at.z - start.z } : null;
    };
    let dragging = false;
    const move = (ev: PointerEvent) => {
      if (!canDrag || !pick || ev.pointerId !== finger) return;
      if (!dragging && Math.hypot(ev.clientX - startX, ev.clientY - startY) < CLICK_PX) return;
      const want = wanted(ev);
      if (!want) return;
      const t0 = performance.now();
      const res = latest.current.resolve(pick.key, want);
      stats.current.moves++;
      stats.current.resolveMs += performance.now() - t0;
      if (!dragging) {
        dragging = true;
        onSelect(pick.key, true);
        setDrag({ pick });
      } else if (!dragRef.current) {
        // o scena noua (recalculul editarii de dinainte) a sters tragerea: grupul tras se remonteaza la locul de acum
        setDrag({ pick });
      }
      if (res) {
        live.current = res;
        applyLive(res, pick.placement);
      }
    };
    const up = (ev: PointerEvent) => {
      if (ev.pointerId !== finger) return;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      if (a?.controls) a.controls.enabled = true;
      if (!dragging) {
        if (pick && ev.type === 'pointerup' && Math.hypot(ev.clientX - startX, ev.clientY - startY) < CLICK_PX) onSelect(pick.key);
        return;
      }
      /* scena noua venita dupa ultima miscare a sters locul tras: se afla din nou, din locul ridicarii */
      const want = live.current || ev.type === 'pointercancel' ? null : wanted(ev);
      const p = live.current ?? (want && latest.current.resolve(pick!.key, want));
      const o = pick!.placement;
      const changed = !!p && (Math.abs(p.x - o.x) > 0.05 || Math.abs(p.z - o.z) > 0.05 || p.rot !== o.rot);
      if (!changed || ev.type === 'pointercancel' || !latest.current.onCommit(pick!.key, p!)) {
        live.current = null;
        setDrag(null);
      }
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };

  if (!room) return null;
  const { size } = roomFrame(room);
  const selected = picks.find((p) => p.key === selectedKey) ?? null;
  const origin = drag ? drag.pick.placement : null;
  return (
    <div className="h-full w-full" data-testid="planner-drag" onPointerDownCapture={onPointerDownCapture} style={{ cursor: drag ? 'grabbing' : undefined, touchAction: 'none' }}>
      <Canvas
        key={quality}
        shadows={fine ? 'percentage' : false}
        dpr={fine ? [1, 1.75] : 1}
        frameloop="demand"
        camera={{ fov: SCENE_FOV, near: 0.05, far: 80, position: presetPosition(room, preset) }}
        gl={{ antialias: fine, preserveDrawingBuffer: false, toneMapping: NeutralToneMapping }}
        data-testid="planner-canvas"
      >
        <color attach="background" args={['#f7f3ec']} />
        <SceneLights room={room} fine={fine} content={content} live={drag ? following : undefined} />
        <ShowroomEnvironment overview={!fine}>
          <RoomShell room={room} />
          {staticRoom && <RoomMeshes room={staticRoom} materials={view.materials} byCategory={byCategory} />}
          {dragRoom && origin && (
            <group ref={group} position={[origin.x * M, 0, origin.z * M]}>
              <group position={[-origin.x * M, 0, -origin.z * M]}>
                <RoomMeshes room={dragRoom} materials={view.materials} byCategory={byCategory} />
                <Outline box={shown(drag!.pick)} color="#8a5a3c" />
              </group>
            </group>
          )}
        </ShowroomEnvironment>
        {selected && (!drag || drag.pick.key !== selected.key) && <Outline box={shown(selected)} color="#8a5a3c" />}
        {picks.filter((p) => warnKeys.has(p.key) && (!drag || drag.pick.key !== p.key)).map((p) => <Outline key={p.key} box={shown(p)} color="#c0392b" />)}
        <OrbitControls makeDefault enableDamping={false} enablePan={false} minDistance={0.6} maxDistance={size * 5 + 4} maxPolarAngle={Math.PI / 2 - 0.02} />
        <CameraRig room={room} preset={preset} nonce={presetNonce} />
        <Bridges onStats={onStats} onSnapshot={onSnapshot} />
        <ApiBridge apiRef={api} />
        <ContextWatch onContext={onContext} />
      </Canvas>
    </div>
  );
}
