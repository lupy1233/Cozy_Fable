'use client';

import type { ScenePlacement, SceneView } from '@marketplace/pricing';
import { Canvas, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { BoxGeometry, EdgesGeometry, Raycaster, Vector2, Vector3, type Camera, type Group } from 'three';
import { ShowroomEnvironment } from '@/components/configurator/piece3d/showroom-environment';
import { Bridges, CameraRig, RoomMeshes, RoomShell, presetPosition, roomFrame, type Scene3dStats, type ScenePreset, type SceneQuality, type SceneSnapshotFn } from './scene-canvas';

/* OR-7b (docs/20 §OR-7b) — camera 3D a planificatorului. Aceleasi loturi de geometrie si aceeasi randare la cerere ca OR-7a;
   in plus alegerea unui corp (clic) si tragerea lui pe perete:
   - alegerea si tragerea se decid din amprentele corpurilor (raza camerei contra cutiilor, in mm), in faza de captura a
     apasarii, deci rotirea camerei (OrbitControls) nu porneste sub un corp tras;
   - in timpul tragerii ciorna NU se schimba: corpul tras e un grup separat, mutat prin ref + invalidate (un cadru pe miscare);
     la eliberare, un singur `onCommit` (locul nou) — editarea, pretul si anularea sunt ale apelantului;
   - fara `editable` (doar citire) nu exista tragere: clicul doar alege corpul. */

const M = 0.001;
const CLICK_PX = 4;

export interface PlannerBox { minX: number; maxX: number; minY: number; maxY: number; minZ: number; maxZ: number }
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
}

interface ThreeApi { camera: Camera; dom: HTMLCanvasElement; controls: { enabled: boolean } | null; invalidate: () => void; frame: () => number }

function ApiBridge({ apiRef }: { apiRef: { current: ThreeApi | null } }) {
  const camera = useThree((s) => s.camera);
  const gl = useThree((s) => s.gl);
  const controls = useThree((s) => s.controls) as unknown as { enabled: boolean } | null;
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    apiRef.current = { camera, dom: gl.domElement, controls, invalidate, frame: () => gl.info.render.frame };
    return () => { apiRef.current = null; };
  }, [apiRef, camera, gl, controls, invalidate]);
  return null;
}

/** raza (mm) contra cutiei: distanta de intrare sau null (metoda placilor) */
export function rayBox(o: [number, number, number], d: [number, number, number], b: PlannerBox): number | null {
  let t0 = -Infinity, t1 = Infinity;
  const lo = [b.minX, b.minY, b.minZ], hi = [b.maxX, b.maxY, b.maxZ];
  for (let a = 0; a < 3; a++) {
    if (Math.abs(d[a]) < 1e-12) {
      if (o[a] < lo[a] || o[a] > hi[a]) return null;
      continue;
    }
    const ta = (lo[a] - o[a]) / d[a], tb = (hi[a] - o[a]) / d[a];
    t0 = Math.max(t0, Math.min(ta, tb));
    t1 = Math.min(t1, Math.max(ta, tb));
  }
  return t1 >= Math.max(0, t0) ? Math.max(0, t0) : null;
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
  const { view, roomIndex, preset, presetNonce, quality, byCategory, picks, selectedKey, warnKeys, editable, onSelect, resolve, onCommit, onStats, onSnapshot, onDragStats } = props;
  const room = view.rooms[roomIndex] ?? view.rooms[0];
  const fine = quality === 'quality';
  const api = useRef<ThreeApi | null>(null);
  const [drag, setDrag] = useState<{ pick: PlannerPick } | null>(null);
  const dragRef = useRef(drag);
  dragRef.current = drag;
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

  const dragSet = useMemo(() => (drag ? new Set([drag.pick.index, ...(drag.pick.attached ?? [])]) : null), [drag]);
  const staticRoom = useMemo(() => (room && dragSet ? { ...room, panels: room.panels.filter((p) => !dragSet.has(p.i)) } : room), [room, dragSet]);
  const dragRoom = useMemo(() => (room && dragSet ? { ...room, panels: room.panels.filter((p) => dragSet.has(p.i)) } : null), [room, dragSet]);

  const ray = useCallback((clientX: number, clientY: number) => {
    const a = api.current;
    if (!a) return null;
    const r = a.dom.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return null;
    const rc = new Raycaster();
    rc.setFromCamera(new Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1), a.camera);
    const o: [number, number, number] = [rc.ray.origin.x / M, rc.ray.origin.y / M, rc.ray.origin.z / M];
    const d: [number, number, number] = [rc.ray.direction.x, rc.ray.direction.y, rc.ray.direction.z];
    return { o, d };
  }, []);

  const pickAt = useCallback((clientX: number, clientY: number): PlannerPick | null => {
    const r = ray(clientX, clientY);
    if (!r) return null;
    let best: PlannerPick | null = null, bestT = Infinity;
    for (const p of picks) {
      const t = rayBox(r.o, r.d, p.box);
      if (t !== null && t < bestT) { bestT = t; best = p; }
    }
    return best;
  }, [ray, picks]);

  /** punctul (mm) unde raza taie planul orizontal y */
  const onPlane = useCallback((clientX: number, clientY: number, y: number) => {
    const r = ray(clientX, clientY);
    if (!r || Math.abs(r.d[1]) < 1e-6) return null;
    const t = (y - r.o[1]) / r.d[1];
    if (t <= 0) return null;
    return { x: r.o[0] + r.d[0] * t, z: r.o[2] + r.d[2] * t };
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
    if (e.button !== 0) return;
    const pick = pickAt(e.clientX, e.clientY);
    const startX = e.clientX, startY = e.clientY;
    const canDrag = !!pick && editable && pick.movable;
    const a = api.current;
    if (canDrag && a?.controls) a.controls.enabled = false; // inainte de OrbitControls (canvasul e copilul acestui div)
    const y = pick ? (pick.box.minY + pick.box.maxY) / 2 : 0;
    const start = pick ? onPlane(startX, startY, y) : null;
    const center = pick ? { x: (pick.box.minX + pick.box.maxX) / 2, z: (pick.box.minZ + pick.box.maxZ) / 2 } : null;
    let dragging = false;
    const move = (ev: PointerEvent) => {
      if (!canDrag || !pick || !start || !center) return;
      if (!dragging && Math.hypot(ev.clientX - startX, ev.clientY - startY) < CLICK_PX) return;
      const at = onPlane(ev.clientX, ev.clientY, y);
      if (!at) return;
      const t0 = performance.now();
      const res = resolve(pick.key, { x: center.x + at.x - start.x, z: center.z + at.z - start.z });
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
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      if (a?.controls) a.controls.enabled = true;
      if (!dragging) {
        if (pick && ev.type === 'pointerup' && Math.hypot(ev.clientX - startX, ev.clientY - startY) < CLICK_PX) onSelect(pick.key);
        return;
      }
      const p = live.current;
      const o = pick!.placement;
      const changed = !!p && (Math.abs(p.x - o.x) > 0.05 || Math.abs(p.z - o.z) > 0.05 || p.rot !== o.rot);
      if (!changed || ev.type === 'pointercancel' || !onCommit(pick!.key, p!)) {
        live.current = null;
        setDrag(null);
      }
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };

  if (!room) return null;
  const { center, size } = roomFrame(room);
  const s = size * 0.75 + 1;
  const selected = picks.find((p) => p.key === selectedKey) ?? null;
  const origin = drag ? drag.pick.placement : null;
  return (
    <div className="h-full w-full" onPointerDownCapture={onPointerDownCapture} style={{ cursor: drag ? 'grabbing' : undefined, touchAction: 'none' }}>
      <Canvas
        key={quality}
        shadows={fine}
        dpr={fine ? [1, 1.75] : 1}
        frameloop="demand"
        camera={{ fov: 35, near: 0.05, far: 80, position: presetPosition(room, preset) }}
        gl={{ antialias: fine, preserveDrawingBuffer: false }}
        data-testid="planner-canvas"
      >
        <color attach="background" args={['#f7f3ec']} />
        <ambientLight intensity={0.32} />
        <hemisphereLight args={['#fffaf4', '#b9af9e', 0.5]} />
        <directionalLight
          position={[center[0] - s * 0.6, s * 1.6, center[2] + s * 1.2]}
          intensity={1.6}
          castShadow={fine}
          shadow-mapSize={[2048, 2048]}
          shadow-bias={-0.0003}
          shadow-normalBias={0.02}
          shadow-camera-left={-s}
          shadow-camera-right={s}
          shadow-camera-top={s}
          shadow-camera-bottom={-s}
          shadow-camera-far={s * 6}
        >
          <object3D attach="target" position={center} />
        </directionalLight>
        <directionalLight position={[center[0] + s, s, center[2] - s * 0.4]} intensity={0.5} />
        <ShowroomEnvironment intensity={0.45} overview={!fine}>
          <RoomShell room={room} />
          {staticRoom && <RoomMeshes room={staticRoom} materials={view.materials} byCategory={byCategory} />}
          {dragRoom && origin && (
            <group ref={group} position={[origin.x * M, 0, origin.z * M]}>
              <group position={[-origin.x * M, 0, -origin.z * M]}>
                <RoomMeshes room={dragRoom} materials={view.materials} byCategory={byCategory} />
                <Outline box={drag!.pick.box} color="#8a5a3c" />
              </group>
            </group>
          )}
        </ShowroomEnvironment>
        {selected && (!drag || drag.pick.key !== selected.key) && <Outline box={selected.box} color="#8a5a3c" />}
        {picks.filter((p) => warnKeys.has(p.key) && (!drag || drag.pick.key !== p.key)).map((p) => <Outline key={p.key} box={p.box} color="#c0392b" />)}
        <OrbitControls makeDefault enableDamping={false} enablePan={false} minDistance={0.6} maxDistance={size * 5 + 4} maxPolarAngle={Math.PI / 2 - 0.02} />
        <CameraRig room={room} preset={preset} nonce={presetNonce} />
        <Bridges onStats={onStats} onSnapshot={onSnapshot} />
        <ApiBridge apiRef={api} />
      </Canvas>
    </div>
  );
}
