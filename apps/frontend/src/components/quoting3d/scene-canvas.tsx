'use client';

import type { Panel3d } from '@marketplace/shared';
import { SCENE_CATEGORY_COLORS, type SceneView, type SceneViewMaterial, type SceneViewRoom } from '@marketplace/pricing';
import { Canvas, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import { useEffect, useMemo, useRef } from 'react';
import { ACESFilmicToneMapping, DoubleSide, FrontSide, NeutralToneMapping, type Camera, type Vector3 } from 'three';

type OrbitControlsImpl = { target: Vector3; update: () => void };
import { createShowroomBatches } from '@/components/configurator/piece3d/showroom-batches';
import { ShowroomMaterial } from '@/components/configurator/piece3d/showroom-panel';
import { ShowroomEnvironment, useShowroomLighting } from '@/components/configurator/piece3d/showroom-environment';
import type { FinishSpec } from '@/components/configurator/piece3d/finishes';
import { bestSide, fitPosition, isClientRoom } from './client-room';
import { ClientRoomShell } from './client-room-shell';

/* OR-7a (docs/20 §OR-7a) — camera 3D a ofertei (firma si client), din vederea compacta `SceneView`.
   - randare doar la schimbare (frameloop="demand"): rotirea, zoom-ul, schimbarea camerei sau a modului cer un cadru, altfel nimic;
   - un lot de geometrie pe material (culoarea / luciul / fibra din catalog), ca o bucatarie intreaga sa fie cateva apeluri de desen;
   - nivelul „rapid” (fara umbre, fara antialias, dpr 1, fara reflexii) si „calitate” (umbre, antialias, reflexiile de studio);
   - modul „pe categorii” coloreaza dupa PAL / MDF / sticla / blat, fara fibra. */

export type SceneQuality = 'fast' | 'quality';
export type ScenePreset = 'front' | 'corner' | 'top';
export type SceneSnapshotFn = () => string | null;

export interface Scene3dStats {
  /** cadre desenate de la montarea canvasului */
  frames: () => number;
  /** roteste camera in jurul tintei `ms` milisecunde si intoarce cadrele / timpul (masurarea fps-ului) */
  orbit: (ms: number) => Promise<{ frames: number; ms: number; fps: number; width: number; height: number; dpr: number }>;
  renderer: () => string;
  /** `n` cadre desenate unul dupa altul, asteptand placa video la final: timpul mediu pe cadru, fara limita ecranului (rAF) */
  bench: (n: number) => { frames: number; msPerFrame: number; fpsEquivalent: number };
}

const GLOSS_ROUGHNESS: Record<SceneViewMaterial['gloss'], number> = { MATTE: 0.78, SATIN: 0.5, GLOSS: 0.2 };
const M = 0.001; // mm → m

/** piesele camerei ca panouri showroom (metri); fata (usa / sertar) e marcata ca front */
export function roomPanels(room: SceneViewRoom): Panel3d[] {
  return room.panels.map((p) => ({
    role: p.f ? 'DOOR_FRONT' : 'SIDE',
    x: p.b[0] * M, y: p.b[1] * M, z: p.b[2] * M,
    w: p.b[3] * M, h: p.b[4] * M, d: p.b[5] * M,
    radius: Math.min(0.002, (Math.min(p.b[3], p.b[4], p.b[5]) * M) / 3),
  }));
}

/** centrul si marimea camerei (metri) pentru cadrare */
export function roomFrame(room: SceneViewRoom): { center: [number, number, number]; size: number } {
  const [x0, y0, z0] = room.bounds.min;
  const [x1, y1, z1] = room.bounds.max;
  return { center: [((x0 + x1) / 2) * M, ((y0 + y1) / 2) * M, ((z0 + z1) / 2) * M], size: Math.max(x1 - x0, y1 - y0, z1 - z0, 600) * M };
}

/** pozitia camerei pentru o prezentare (fata = dinspre +Z, coltul = dinspre fata-stanga sus, sus = aproape vertical).
 *  Camera inchisa a clientului: din partea din care se vad cele mai multe fronturi, cu toata camera in cadru. */
export function presetPosition(room: SceneViewRoom, preset: ScenePreset, aspect = 1.6): [number, number, number] {
  const { center: [cx, cy, cz], size } = roomFrame(room);
  if (isClientRoom(room)) {
    const { corner, front } = bestSide(room);
    const direction: [number, number, number] = preset === 'top' ? [0, 1, 0.002] : preset === 'corner' ? [corner[0] * 0.62, 0.62, corner[1] * 0.78] : [front[0], 0.22, front[1]];
    return fitPosition(room.bounds, [cx, cy * 0.8, cz], direction, aspect);
  }
  const dist = size * 1.1 + 0.6;
  if (preset === 'top') return [cx, cy + dist * 1.1, cz + 0.01];
  if (preset === 'corner') return [cx + dist * 0.62, cy + dist * 0.42, cz + dist * 0.78];
  return [cx, cy + dist * 0.18, cz + dist];
}

export function lookOf(m: SceneViewMaterial, byCategory: boolean): { color: string; roughness: number; grain: boolean; glass: boolean; metal: boolean } {
  const glass = m.kind === 'GLASS';
  if (byCategory) return { color: SCENE_CATEGORY_COLORS[m.kind], roughness: 0.75, grain: false, glass, metal: false };
  return { color: m.color, roughness: GLOSS_ROUGHNESS[m.gloss], grain: m.grain, glass, metal: m.kind === 'METAL' };
}

/** materialul unui lot; `grainAxis` = axa fibrei calculata de lot pe fiecare panou (lungimea panoului), ca in configurator */
export function BatchMaterial({ look, front, grainAxis }: { look: ReturnType<typeof lookOf>; front: boolean; grainAxis: 'X' | 'Y' | 'Z' }) {
  const lighting = useShowroomLighting();
  if (look.glass)
    return <meshPhysicalMaterial color={look.color} roughness={0.08} metalness={0} transparent opacity={0.42} depthWrite={false} side={DoubleSide}
      envMap={lighting.map} envMapIntensity={lighting.intensity} />;
  if (look.metal) return <meshStandardMaterial color={look.color} roughness={0.32} metalness={0.75} envMap={lighting.map} envMapIntensity={lighting.intensity} />;
  const spec: FinishSpec = { body: look.color, front: look.color, roughness: look.roughness, grain: look.grain };
  return <ShowroomMaterial spec={spec} front={front} grainAxis={grainAxis} batched />;
}

export function RoomMeshes({ room, materials, byCategory }: { room: SceneViewRoom; materials: SceneViewMaterial[]; byCategory: boolean }) {
  const { overview } = useShowroomLighting();
  const panels = useMemo(() => roomPanels(room), [room]);
  const batches = useMemo(
    () => createShowroomBatches(panels, overview, !byCategory, (_p, i) => String(room.panels[i]?.m ?? 0)),
    [panels, overview, byCategory, room],
  );
  useEffect(() => () => batches.forEach((b) => b.geometry.dispose()), [batches]);
  return (
    <>
      {batches.map((b) => {
        const m = materials[Number(b.materialKey ?? 0)] ?? materials[0];
        const look = m ? lookOf(m, byCategory) : { color: '#e6dfd2', roughness: 0.7, grain: false, glass: false, metal: false };
        return (
          <mesh key={b.key} castShadow={!look.glass} receiveShadow={!look.glass} renderOrder={look.glass ? 2 : 0}>
            <primitive object={b.geometry} attach="geometry" />
            <BatchMaterial look={look} front={b.front} grainAxis={b.grainAxis} />
          </mesh>
        );
      })}
    </>
  );
}

/** podeaua si peretii (doar fata dinspre camera, ca privirea din spatele unui perete sa nu fie acoperita) */
export function RoomShell({ room }: { room: SceneViewRoom }) {
  return isClientRoom(room) ? <ClientRoomShell room={room} /> : <PlainRoomShell room={room} />;
}

function PlainRoomShell({ room }: { room: SceneViewRoom }) {
  const { center } = roomFrame(room);
  const [x0, , z0] = room.bounds.min;
  const [x1, , z1] = room.bounds.max;
  const pad = 600;
  return (
    <>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[center[0], -0.001, center[2]]} receiveShadow>
        <planeGeometry args={[(x1 - x0 + pad * 2) * M, (z1 - z0 + pad * 2) * M]} />
        <meshStandardMaterial color="#e9e2d6" roughness={0.95} />
      </mesh>
      {room.walls.map((w, i) => {
        const dx = w.x1 - w.x0;
        const dz = w.z1 - w.z0;
        const len = Math.hypot(dx, dz);
        if (len < 1) return null;
        const mx = (w.x0 + w.x1) / 2;
        const mz = (w.z0 + w.z1) / 2;
        // normala spre interiorul camerei (spre centrul cadrului)
        let nx = -dz / len;
        let nz = dx / len;
        if (nx * (center[0] / M - mx) + nz * (center[2] / M - mz) < 0) { nx = -nx; nz = -nz; }
        return (
          <mesh key={i} position={[mx * M, (w.height / 2) * M, mz * M]} rotation={[0, Math.atan2(nx, nz), 0]} receiveShadow>
            <planeGeometry args={[len * M, w.height * M]} />
            <meshStandardMaterial color="#f3eee6" roughness={0.97} side={FrontSide} />
          </mesh>
        );
      })}
    </>
  );
}

/** cadrarea: muta camera la prezentarea aleasa si tinta orbitei in centrul camerei */
export function CameraRig({ room, preset, nonce }: { room: SceneViewRoom; preset: ScenePreset; nonce: number }) {
  const camera = useThree((s) => s.camera);
  const controls = useThree((s) => s.controls) as unknown as OrbitControlsImpl | null;
  const invalidate = useThree((s) => s.invalidate);
  const canvas = useRef({ width: 16, height: 10 });
  canvas.current = useThree((s) => s.size);
  const latest = useRef(room);
  latest.current = room;
  // camera se reasaza cand se schimba incaperea sau marginile ei, nu la fiecare corp mutat (rotirea omului ramane)
  const frame = `${room.name}|${room.bounds.min.join()}|${room.bounds.max.join()}`;
  useEffect(() => {
    const room = latest.current;
    const { center, size } = roomFrame(room);
    const [px, py, pz] = presetPosition(room, preset, canvas.current.width / Math.max(1, canvas.current.height));
    camera.position.set(px, py, pz);
    camera.near = 0.05;
    camera.far = Math.max(60, size * 12);
    (camera as Camera & { updateProjectionMatrix?: () => void }).updateProjectionMatrix?.();
    if (controls) {
      controls.target.set(center[0], center[1] * 0.8, center[2]);
      controls.update();
    } else camera.lookAt(center[0], center[1], center[2]);
    invalidate();
  }, [camera, controls, invalidate, frame, preset, nonce]);
  return null;
}

export function Bridges({ onSnapshot, onStats }: { onSnapshot?: (fn: SceneSnapshotFn) => void; onStats?: (s: Scene3dStats) => void }) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const controls = useThree((s) => s.controls) as unknown as OrbitControlsImpl | null;
  const invalidate = useThree((s) => s.invalidate);
  const sizeRef = useRef(size);
  sizeRef.current = size;
  useEffect(() => {
    onSnapshot?.(() => {
      try {
        gl.render(scene, camera);
        return gl.domElement.toDataURL('image/png');
      } catch {
        return null;
      }
    });
  }, [gl, scene, camera, onSnapshot]);
  useEffect(() => {
    if (!onStats) return;
    onStats({
      frames: () => gl.info.render.frame,
      renderer: () => {
        const ctx = gl.getContext();
        const ext = ctx.getExtension('WEBGL_debug_renderer_info');
        return String(ext ? ctx.getParameter(ext.UNMASKED_RENDERER_WEBGL) : ctx.getParameter(ctx.RENDERER));
      },
      bench: (n) => {
        const ctx = gl.getContext();
        const px = new Uint8Array(4);
        gl.render(scene, camera);
        ctx.readPixels(0, 0, 1, 1, ctx.RGBA, ctx.UNSIGNED_BYTE, px);
        const t0 = performance.now();
        for (let i = 0; i < n; i++) {
          camera.rotateY(0.0005);
          gl.render(scene, camera);
        }
        // citirea unui pixel asteapta terminarea tuturor cadrelor pe placa video
        ctx.readPixels(0, 0, 1, 1, ctx.RGBA, ctx.UNSIGNED_BYTE, px);
        const ms = (performance.now() - t0) / n;
        invalidate();
        return { frames: n, msPerFrame: Math.round(ms * 100) / 100, fpsEquivalent: Math.round(1000 / ms) };
      },
      orbit: (ms) => new Promise((resolve) => {
        const target = controls?.target ?? { x: 0, y: 0, z: 0 };
        const dx = camera.position.x - target.x;
        const dz = camera.position.z - target.z;
        const r = Math.hypot(dx, dz);
        const a0 = Math.atan2(dx, dz);
        const f0 = gl.info.render.frame;
        const t0 = performance.now();
        const step = () => {
          const t = performance.now() - t0;
          const a = a0 + (t / 4000) * Math.PI * 2 * 0.25;
          camera.position.x = target.x + Math.sin(a) * r;
          camera.position.z = target.z + Math.cos(a) * r;
          camera.lookAt(target.x, target.y, target.z);
          invalidate();
          if (t < ms) requestAnimationFrame(step);
          else {
            const frames = gl.info.render.frame - f0;
            const s = sizeRef.current;
            resolve({ frames, ms: Math.round(t), fps: Math.round((frames / t) * 10000) / 10, width: s.width, height: s.height, dpr: gl.getPixelRatio() });
          }
        };
        requestAnimationFrame(step);
      }),
    });
  }, [gl, scene, camera, controls, invalidate, onStats]);
  return null;
}

/** Luminile scenei. Camera clientului are luminile si tonurile din Studio 3D, ca peretii si podeaua sa aiba chiar culorile alese de el. */
export function SceneLights({ room, fine }: { room: SceneViewRoom; fine: boolean }) {
  const gl = useThree((s) => s.gl);
  const invalidate = useThree((s) => s.invalidate);
  const client = isClientRoom(room);
  useEffect(() => {
    gl.toneMapping = client ? NeutralToneMapping : ACESFilmicToneMapping;
    invalidate();
  }, [gl, invalidate, client]);
  const { center, size } = roomFrame(room);
  const s = size * 0.75 + 1;
  return (
    <>
      <ambientLight intensity={client ? 0.7 : 0.32} />
      <hemisphereLight args={client ? ['#ffffff', '#e9e1d5', 0.8] : ['#fffaf4', '#b9af9e', 0.5]} />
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
    </>
  );
}

export interface SceneCanvasProps {
  view: SceneView;
  roomIndex: number;
  preset: ScenePreset;
  /** creste la fiecare apasare pe o prezentare (aceeasi prezentare de doua ori recadreaza) */
  presetNonce: number;
  quality: SceneQuality;
  byCategory: boolean;
  onSnapshot?: (fn: SceneSnapshotFn) => void;
  onStats?: (s: Scene3dStats) => void;
}

export default function SceneCanvas({ view, roomIndex, preset, presetNonce, quality, byCategory, onSnapshot, onStats }: SceneCanvasProps) {
  const room = view.rooms[roomIndex] ?? view.rooms[0];
  const fine = quality === 'quality';
  if (!room) return null;
  const { size } = roomFrame(room);
  return (
    // nivelul schimba antialias-ul si umbrele: canvasul se remonteaza (contextul WebGL nu le poate schimba din mers)
    <Canvas
      key={quality}
      shadows={fine}
      dpr={fine ? [1, 1.75] : 1}
      frameloop="demand"
      camera={{ fov: 35, near: 0.05, far: 80, position: presetPosition(room, preset) }}
      gl={{ antialias: fine, preserveDrawingBuffer: false }}
      data-testid="scene3d-canvas"
    >
      <color attach="background" args={['#f7f3ec']} />
      <SceneLights room={room} fine={fine} />
      <ShowroomEnvironment intensity={0.45} overview={!fine}>
        <RoomShell room={room} />
        <RoomMeshes room={room} materials={view.materials} byCategory={byCategory} />
      </ShowroomEnvironment>
      <OrbitControls makeDefault enableDamping={false} enablePan={false} minDistance={0.6} maxDistance={size * 5 + 4} maxPolarAngle={Math.PI / 2 - 0.02} />
      <CameraRig room={room} preset={preset} nonce={presetNonce} />
      <Bridges onSnapshot={onSnapshot} onStats={onStats} />
    </Canvas>
  );
}
