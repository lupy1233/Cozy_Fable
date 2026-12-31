'use client';

import { SCENE_CATEGORY_COLORS, type SceneView, type SceneViewMaterial, type SceneViewRoom } from '@marketplace/pricing';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import { useCallback, useEffect, useMemo, useRef, type ComponentProps, type RefObject } from 'react';
import { FrontSide, NeutralToneMapping, Vector3, type MeshStandardMaterial, type PerspectiveCamera } from 'three';
import { blendPose, type CameraPose } from '@/components/production3d/camera';
import { ContextWatch } from '@/components/production3d/context-watch';
import { followSpread } from '@/components/production3d/room-camera';
import { spreadRoom, type RoomLook } from '@/components/production3d/room-boards';
import { calm, FLIGHT_MS } from '@/components/production3d/room-flights';
import { settleRoom } from '@/components/production3d/room-offer';
import { ShowroomEnvironment } from '@/components/configurator/piece3d/showroom-environment';
import { GLOSS_ROUGHNESS } from '@/components/configurator/piece3d/showroom-gloss';
import { RoomRig, useContentKey } from '@/components/configurator/piece3d/showroom-rig';
import { clientSun, isClientRoom } from './client-room';
import { ClientRoomShell } from './client-room-shell';
import { RoomFurniture, type RoomChoice } from './room-furniture';
import { presetPosition, presetView, roomFrame, SCENE_FOV, type ScenePreset } from './room-view';

type OrbitControlsImpl = { target: Vector3; update: () => void; addEventListener: (type: string, f: () => void) => void; removeEventListener: (type: string, f: () => void) => void };

/* OR-7a (docs/20 §OR-7a) — camera 3D a ofertei (firma si client), din vederea compacta `SceneView`.
   - randare doar la schimbare (frameloop="demand"): rotirea, zoom-ul, schimbarea camerei sau a modului cer un cadru, altfel nimic;
   - mobila o deseneaza RoomScene (production3d): o cutie instantiata pe fiecare decor, deci cateva apeluri de desen;
   - lumina, lemnul, luciul si tonul sunt cele comune tuturor ecranelor 3D (RoomRig, ShowroomEnvironment);
   - nivelul „rapid” (fara umbre, fara antialias, dpr 1) si „calitate” (umbre, antialias);
   - modul „pe categorii” coloreaza dupa PAL / MDF / sticla / blat, fara fibra. */

export { presetPosition, presetView, roomFrame, type ScenePreset } from './room-view';
export type SceneQuality = 'fast' | 'quality';
/** imaginea de acum, ca PNG; cu `draw`, cadrul se da direct din canvas, fara codarea in PNG (imaginile ofertelor, scene-still.tsx) */
export type SceneSnapshotFn = (draw?: (canvas: HTMLCanvasElement) => void) => string | null;

export interface Scene3dStats {
  /** cadre desenate de la montarea canvasului */
  frames: () => number;
  /** roteste camera in jurul tintei `ms` milisecunde si intoarce cadrele / timpul (masurarea fps-ului) */
  orbit: (ms: number) => Promise<{ frames: number; ms: number; fps: number; width: number; height: number; dpr: number }>;
  renderer: () => string;
  /** `n` cadre desenate unul dupa altul, asteptand placa video la final: timpul mediu pe cadru, fara limita ecranului (rAF) */
  bench: (n: number) => { frames: number; msPerFrame: number; fpsEquivalent: number };
}

const M = 0.001; // mm → m

export function lookOf(m: SceneViewMaterial, byCategory: boolean): RoomLook {
  const glass = m.kind === 'GLASS' && !m.mirrorGlass;
  if (byCategory) return { color: SCENE_CATEGORY_COLORS[m.kind], roughness: 0.75, grain: false, glass, metal: false };
  return { color: m.color, roughness: GLOSS_ROUGHNESS[m.gloss], grain: m.grain && !glass, glass, metal: m.kind === 'METAL', mirror: !!m.mirrorGlass };
}

/** mobila camerei, cu decorurile din catalog sau colorata pe categorii */
export function RoomMeshes({ room, materials, byCategory, ...more }: { byCategory: boolean } & Omit<ComponentProps<typeof RoomFurniture>, 'look'>) {
  const look = useCallback((m: SceneViewMaterial) => lookOf(m, byCategory), [byCategory]);
  return <RoomFurniture room={room} materials={materials} look={look} {...more} />;
}

/** podeaua si peretii (doar fata dinspre camera, ca privirea din spatele unui perete sa nu fie acoperita) */
export function RoomShell({ room }: { room: SceneViewRoom }) {
  return isClientRoom(room) ? <ClientRoomShell room={room} /> : <PlainRoomShell room={room} />;
}

/* camera fara desenul clientului: o podea si niste pereti neutri, care se pierd in fundal la margini (nu stim cat e camera de mare) */
const FLOOR = '#c6bcae', WALL = '#e2dacd', SOFT_FLOOR = 1.5, SOFT_WALL = 1.3, SOFT_TOP = 1.5;
/* peretele neutru se stinge treptat peste mobila, nu la inaltimea lui: altfel deasupra corpurilor ramane un gol */
const ABOVE = 0.9;
/* peretele trece putin in spatele celui cu care se intalneste si sub podea, ca pe linia dintre ele sa nu se vada fundalul */
const BEHIND = 0.006;
/** marginile care se sting: stanga, dreapta, jos, sus, in metri (0 = lipita de alt perete sau de podea) */
function Fading({ size, soft, color, roughness }: { size: [number, number]; soft: [number, number, number, number]; color: string; roughness: number }) {
  const uniforms = useRef({ uFadeSize: { value: size }, uFadeSoft: { value: soft } });
  uniforms.current.uFadeSize.value = size;
  uniforms.current.uFadeSoft.value = soft;
  const compile = useCallback<NonNullable<MeshStandardMaterial['onBeforeCompile']>>((shader) => {
    Object.assign(shader.uniforms, uniforms.current);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vFade; uniform vec2 uFadeSize;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvFade = uv * uFadeSize;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vFade; uniform vec2 uFadeSize; uniform vec4 uFadeSoft;')
      .replace('#include <color_fragment>', `#include <color_fragment>
vec4 edge = vec4(vFade.x, uFadeSize.x - vFade.x, vFade.y, uFadeSize.y - vFade.y), soft = step(vec4(1e-3), uFadeSoft);
vec4 seen = mix(vec4(1.0), smoothstep(vec4(0.0), max(uFadeSoft, vec4(1e-3)), edge), soft), lit = 1.0 - (1.0 - soft) * 0.2 * exp(-max(edge, vec4(0.0)) / 0.26);
diffuseColor.a = seen.x * seen.y * seen.z * seen.w;
diffuseColor.rgb *= lit.x * lit.y * lit.z * lit.w;`);
  }, []);
  return <meshStandardMaterial color={color} roughness={roughness} side={FrontSide} transparent depthWrite={false} onBeforeCompile={compile} customProgramCacheKey={() => 'scene-fading-v1'} />;
}

function PlainRoomShell({ room }: { room: SceneViewRoom }) {
  const { center } = roomFrame(room), [x0, , z0] = room.bounds.min, [x1, , z1] = room.bounds.max;
  /* unde e perete, podeaua se opreste in el; in rest se stinge */
  const stop = (axis: 'x' | 'z', c: number) => room.walls.some((w) => Math.abs(w[`${axis}0`] - c) < 2 && Math.abs(w[`${axis}1`] - c) < 2);
  const pad = { l: stop('x', x0) ? 0 : 1, r: stop('x', x1) ? 0 : 1, b: stop('z', z0) ? 0 : 1, f: stop('z', z1) ? 0 : 1 }, G = 2;
  const w = (x1 - x0) * M + (pad.l + pad.r) * G, d = (z1 - z0) * M + (pad.b + pad.f) * G;
  return (
    <>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[center[0] + ((pad.r - pad.l) * G) / 2, -0.001, center[2] + ((pad.f - pad.b) * G) / 2]} receiveShadow renderOrder={-5}>
        <planeGeometry args={[w, d]} />
        <Fading size={[w, d]} soft={[pad.l * SOFT_FLOOR, pad.r * SOFT_FLOOR, pad.f * SOFT_FLOOR, pad.b * SOFT_FLOOR]} color={FLOOR} roughness={0.85} />
      </mesh>
      {room.walls.map((wall, i) => {
        const dx = wall.x1 - wall.x0, dz = wall.z1 - wall.z0, len = Math.hypot(dx, dz);
        if (len < 1) return null;
        const mx = (wall.x0 + wall.x1) / 2, mz = (wall.z0 + wall.z1) / 2;
        // normala spre interiorul camerei (spre centrul cadrului)
        let nx = -dz / len, nz = dx / len;
        if (nx * (center[0] / M - mx) + nz * (center[2] / M - mz) < 0) { nx = -nx; nz = -nz; }
        /* peretele continua putin dincolo de mobila, unde nu se intalneste cu altul; dreapta lui, vazut din camera = (nz, -nx) */
        const meets = (x: number, z: number) => room.walls.some((o, j) => j !== i && (Math.hypot(o.x0 - x, o.z0 - z) < 2 || Math.hypot(o.x1 - x, o.z1 - z) < 2));
        const start = meets(wall.x0, wall.z0) ? 0 : SOFT_WALL, end = meets(wall.x1, wall.z1) ? 0 : SOFT_WALL, same = nz * dx - nx * dz > 0;
        const [left, right] = same ? [start, end] : [end, start], grow = [left ? left + 0.4 : BEHIND, right ? right + 0.4 : BEHIND], L = len * M + grow[0] + grow[1], H = wall.height * M + ABOVE, by = (grow[1] - grow[0]) / 2;
        return (
          <mesh key={i} position={[mx * M + nz * by, (H - BEHIND) / 2, mz * M - nx * by]} rotation={[0, Math.atan2(nx, nz), 0]} receiveShadow renderOrder={-6}>
            <planeGeometry args={[L, H + BEHIND]} />
            <Fading size={[L, H + BEHIND]} soft={[left, right, 0, SOFT_TOP]} color={WALL} roughness={0.95} />
          </mesh>
        );
      })}
    </>
  );
}

/** Cadrarea: muta camera la prezentarea aleasa si tinta orbitei in mijlocul mobilei; cand camera se desface, privirea se departeaza cu
 *  ea. `smooth` (fereastra ofertei) = zboara pana acolo si, cat omul nu a rotit, se recadreaza cand ecranul isi schimba forma.
 *  `alone` = se vede un singur corp: apropierea de el e treaba lui RoomFlights. */
export function CameraRig({ room, preset, nonce, apart = 0, smooth = false, alone = false }: { room: SceneViewRoom; preset: ScenePreset; nonce: number; apart?: number; smooth?: boolean; alone?: boolean }) {
  const camera = useThree((s) => s.camera) as PerspectiveCamera;
  const controls = useThree((s) => s.controls) as unknown as OrbitControlsImpl | null;
  const invalidate = useThree((s) => s.invalidate);
  const size = useThree((s) => s.size), aspect = size.width / Math.max(1, size.height);
  const latest = useRef({ room, apart, aspect, alone });
  latest.current = { room, apart, aspect, alone };
  const spread = useRef(0), touched = useRef(false), seen = useRef<string | null>(null);
  const flight = useRef<{ from: CameraPose; to: CameraPose; start: number } | null>(null);
  const place = useCallback(({ position, target }: CameraPose) => {
    camera.position.copy(position);
    if (controls) { controls.target.copy(target); controls.update(); } else camera.lookAt(target);
    invalidate();
  }, [camera, controls, invalidate]);
  // camera se reasaza cand se schimba incaperea sau marginile ei, nu la fiecare corp mutat (rotirea omului ramane)
  const frame = `${room.name}|${room.bounds.min.join()}|${room.bounds.max.join()}`;
  const go = useCallback((fly: boolean) => {
    const { room, apart, aspect } = latest.current, { position, target } = presetView(room, preset, aspect), to: CameraPose = { position: new Vector3(...position), target: new Vector3(...target) };
    camera.near = 0.05;
    camera.far = Math.max(60, roomFrame(room).size * 12);
    camera.updateProjectionMatrix();
    for (const p of [to.position, to.target]) followSpread(room, p, 0, apart);
    spread.current = apart;
    touched.current = false;
    flight.current = fly && controls ? { from: { position: camera.position.clone(), target: controls.target.clone() }, to, start: performance.now() } : null;
    if (flight.current) invalidate(); else place(to);
  }, [camera, controls, invalidate, place, preset]);
  useEffect(() => {
    const again = seen.current === frame;
    seen.current = controls ? frame : null;
    /* la un singur corp, vederea ceruta o face RoomFlights: doua zboruri deodata s-ar opri uneori pe toata camera */
    if (again && latest.current.alone) return;
    go(smooth && again && !calm());
  }, [go, controls, smooth, frame, nonce]);
  useEffect(() => {
    if (!smooth || !controls) return;
    let held = false;
    const start = () => { held = true; }, end = () => { held = false; }, change = () => { if (held) { touched.current = true; flight.current = null; } };
    controls.addEventListener('start', start); controls.addEventListener('change', change); controls.addEventListener('end', end);
    return () => { controls.removeEventListener('start', start); controls.removeEventListener('change', change); controls.removeEventListener('end', end); };
  }, [smooth, controls]);
  const shape = useRef(aspect);
  useEffect(() => {
    if (!smooth || Math.abs(shape.current - aspect) < 0.01) return;
    shape.current = aspect;
    if (!touched.current && !latest.current.alone) go(false);
  }, [smooth, aspect, go]);
  useEffect(() => {
    if (spread.current === apart) return;
    const at = flight.current?.to ?? { position: camera.position.clone(), target: controls?.target.clone() ?? new Vector3() };
    flight.current = null;
    const level = latest.current.alone ? at.target.y : 0;
    for (const p of [at.position, at.target]) followSpread(latest.current.room, p, spread.current, apart, level);
    spread.current = apart;
    if (controls) place(at); else { camera.position.copy(at.position); invalidate(); }
  }, [camera, controls, invalidate, place, apart]);
  useFrame(() => {
    const f = flight.current;
    if (!f) return;
    const x = Math.min(1, (performance.now() - f.start) / FLIGHT_MS);
    if (x >= 1) flight.current = null;
    place(blendPose(f.from, f.to, x * x * (3 - 2 * x)));
  }, -2);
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
  // umbrele de pe podea deseneaza si ele in acelasi context: se numara doar cadrele imaginii
  const drawn = useRef(0);
  useFrame(() => { drawn.current += 1; });
  useEffect(() => {
    onSnapshot?.((draw) => {
      try {
        gl.render(scene, camera);
        if (!draw) return gl.domElement.toDataURL('image/png');
        // cat dureaza apelul, cadrul e inca in canvas (preserveDrawingBuffer e oprit)
        draw(gl.domElement);
        return null;
      } catch {
        return null;
      }
    });
  }, [gl, scene, camera, onSnapshot]);
  useEffect(() => {
    if (!onStats) return;
    onStats({
      frames: () => drawn.current,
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
        const f0 = drawn.current;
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
            const frames = drawn.current - f0;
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

/** Lumina camerei, aceeasi pe toate ecranele (RoomRig); cand clientul a desenat ferestre, bate dinspre ele. `live` = o piesa e trasa acum */
export function SceneLights({ room, fine, content, live }: { room: SceneViewRoom; fine: boolean; content: string; live?: () => boolean }) {
  const { min: [x0, , z0], max: [x1, y1, z1] } = room.bounds;
  const sun = useMemo(() => clientSun(room), [room]);
  return (
    <RoomRig center={[((x0 + x1) / 2) * M, ((z0 + z1) / 2) * M]} width={(x1 - x0) * M} depth={(z1 - z0) * M} height={y1 * M} sun={sun}
      shadows={fine} cacheKey={live ? undefined : content} floorKey={fine ? content : undefined} floorLive={live} />
  );
}

/** rotirea cu degetul sau cu mouse-ul, masurata fata de inaltimea imaginii: pe telefon, unde e scunda, acelasi gest ar roti de doua ori mai mult */
export function Orbit({ reach, smooth }: { reach: number; smooth: boolean }) {
  const height = useThree((s) => s.size.height);
  return (
    <OrbitControls makeDefault enableDamping={smooth && !calm()} dampingFactor={0.14} rotateSpeed={smooth ? Math.min(1, Math.max(0.45, height / 720)) : 1}
      enablePan={false} minDistance={0.6} maxDistance={reach * 5 + 4} maxPolarAngle={Math.PI / 2 - 0.02} />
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
  /** contextul grafic: false = luat de browser, true = dat inapoi (gol); vezi SceneStage */
  onContext?: (alive: boolean) => void;
  /** corpul ales, „doar corpul acesta” si apasarea pe un corp (vezi RoomChoice); lipsa = imaginea doar se roteste */
  choice?: RoomChoice;
  /** cat sunt departate corpurile unele de altele, 0…1 */
  apart?: number;
  /** stratul cu numerele corpurilor (vezi RoomStage) */
  labels?: RefObject<HTMLElement | null>;
  /** camera zboara intre prezentari, rotirea are inertie, iar cadrarea urmeaza forma ecranului */
  smooth?: boolean;
  /** cati pixeli de imagine pe un pixel de pagina; lipsa = dupa nivel si ecran */
  dpr?: number;
}

export default function SceneCanvas({ view, roomIndex, preset, presetNonce, quality, byCategory, onSnapshot, onStats, onContext, choice, apart = 0, labels, smooth = false, dpr }: SceneCanvasProps) {
  const drawn = view.rooms[roomIndex] ?? view.rooms[0];
  const settled = useMemo(() => (drawn ? settleRoom(drawn, view.materials) : null), [drawn, view.materials]);
  const room = settled?.room;
  const fine = quality === 'quality';
  const shell = useMemo(() => (room ? spreadRoom(room, apart) : null), [room, apart]);
  // unde camera se poate desface, luminile se aseaza de la inceput pentru camera desfacuta de tot: umbrele nu se mai refac la fiecare pas
  const parted = choice !== undefined;
  const lit = useMemo(() => (room && parted ? spreadRoom(room, 1) : room), [room, parted]);
  const alone = choice?.isolate ? choice.selected : null, content = useContentKey(room, byCategory, apart, alone);
  if (!settled || !room || !shell) return null;
  const { size } = roomFrame(room);
  return (
    // nivelul schimba antialias-ul si umbrele: canvasul se remonteaza (contextul WebGL nu le poate schimba din mers)
    <Canvas
      key={quality}
      shadows={fine ? 'percentage' : false}
      dpr={dpr ?? (fine ? [1, 1.75] : 1)}
      frameloop="demand"
      camera={{ fov: SCENE_FOV, near: 0.05, far: 80, position: presetPosition(room, preset) }}
      gl={{ antialias: fine, preserveDrawingBuffer: false, toneMapping: NeutralToneMapping }}
      data-testid="scene3d-canvas"
    >
      <color attach="background" args={['#f7f3ec']} />
      <SceneLights room={lit ?? shell} fine={fine} content={content} />
      <ShowroomEnvironment overview={!fine}>
        <RoomShell room={shell} />
        <RoomMeshes room={settled} materials={view.materials} byCategory={byCategory} apart={apart} choice={choice} labels={labels} flight={choice && { plan: room, preset, nonce: presetNonce }} />
      </ShowroomEnvironment>
      <Orbit reach={size} smooth={smooth} />
      <CameraRig room={room} preset={preset} nonce={presetNonce} apart={apart} smooth={smooth} alone={alone !== null} />
      <Bridges onSnapshot={onSnapshot} onStats={onStats} />
      <ContextWatch onContext={onContext} />
    </Canvas>
  );
}
