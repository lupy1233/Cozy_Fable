'use client';

import { pieceElevation, type StudioPiece, type StudioRoom } from '@marketplace/shared';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { NeutralToneMapping } from 'three';
import { cn } from '@/lib/utils';
import { overlappingPlacements, useActiveScene, useStudioStore } from '@/stores/studio-store';
import { ShowroomEnvironment } from '../configurator/piece3d/showroom-environment';
import { ROOM, STUDIO } from '../configurator/piece3d/showroom-gloss';
import { useContentKey } from '../configurator/piece3d/showroom-rig';
import { ContextWatch } from '../production3d/context-watch';
import { LostPicture } from '../quoting3d/lost-picture';
import { ContextRest, fadeOut, stillOf, useContextLife, useViewLife } from './context-rest';
import { DAYLIGHT, type Daytime } from './daylight';
import { wallColorOf } from './palette';
import { PhotoCamera } from './photo-camera';
import { ClosedPiece } from './piece-mesh';
import { DragGhost, PlacedPiece } from './placed-piece';
import type { RoomCheck } from './room-checks';
import { DragDimensions, OpeningDragDimensions, SnapGuides } from './room-dimensions';
import { RoomLight } from './room-light';
import { FloorGrid, RoomFloor, SunPatches, Walls } from './room-shell';
import { StudioCameraRig } from './studio-camera';
import { CheckMarkers } from './studio-checks';
import { useStudioDrag } from './studio-drag';
import { shadowClock, useStudioView } from './studio-view';
import type { Bars } from './use-bars';
import { useRoomDrag } from './use-room-drag';

// Scena camerei din Studio 3D (stil Sims building): podea cu model, pereti care se taie cand ajung intre camera
// si privitor, usi si ferestre, piesele generate din acelasi model parametric ca in configurator (buildPanels).
// Interactiune (use-room-drag): apasare = selectie, dubla apasare = deschide usile, tragere = mutare cu magnet.
// Randare frameloop="demand", ca in PieceCanvas.

// folosite si de planul casei si de vizualizarea cererii (room-viewer.tsx)
export { FLOOR_T, WALL_T } from './room-specs';
export { FloorGrid, RoomFloor, SunPatches, Walls } from './room-shell';
export { OpeningMeshes } from './room-openings';

// O piesa inchisa, randata static, la inaltimea ei de montaj.
export const PieceMeshes = memo(function PieceMeshes({ piece }: { piece: StudioPiece }) {
  return (
    <group position={[0, pieceElevation(piece.config), 0]}>
      <ClosedPiece kind={piece.kind} config={piece.config} />
    </group>
  );
});

// Dimensiuni si linii ajutatoare cat timp se trage o piesa (se redeseneaza doar ele).
function DragOverlay({ room, pieces }: { room: StudioRoom; pieces: Record<string, StudioPiece> }) {
  const preview = useStudioDrag((s) => s.preview);
  const piece = preview && pieces[preview.pieceId];
  if (!preview || !piece) return null;
  return (
    <group>
      <FloorGrid w={room.widthM} d={room.depthM} />
      <DragDimensions placement={preview} piece={piece} room={room} nearest />
      <SnapGuides guides={preview.guides} />
    </group>
  );
}

function StudioSceneView({ onDraggingChange, cutaway, checks, daytime }: { onDraggingChange: (v: boolean) => void; cutaway: boolean; checks: readonly RoomCheck[]; daytime: Daytime }) {
  const scene = useActiveScene();
  const pieces = useStudioStore((s) => s.pieces);
  const selectedId = useStudioStore((s) => s.selectedId);
  const selectedOpeningId = useStudioStore((s) => s.selectedOpeningId);
  const setSelected = useStudioStore((s) => s.setSelected);
  const setSelectedOpening = useStudioStore((s) => s.setSelectedOpening);
  const invalidate = useThree((s) => s.invalidate);
  const { onPiecePointerDown, onOpeningPointerDown, draggedOpeningId } = useRoomDrag({ cutaway, onDraggingChange });
  const room = scene.room;

  const overlapping = useMemo(
    () => overlappingPlacements(scene.placements, pieces),
    [scene.placements, pieces],
  );

  // orice schimbare de continut cere un cadru nou (frameloop demand)
  useEffect(() => {
    invalidate();
  }, [scene, pieces, checks, selectedId, selectedOpeningId, draggedOpeningId, invalidate]);

  // handlerele sunt noi la fiecare randare; piesele memorate primesc o referinta stabila
  const latest = useRef({ onPiecePointerDown, onOpeningPointerDown });
  latest.current = { onPiecePointerDown, onOpeningPointerDown };
  const handlers = useMemo(() => ({
    piece: (...args: Parameters<typeof onPiecePointerDown>) => latest.current.onPiecePointerDown(...args),
    opening: (...args: Parameters<typeof onOpeningPointerDown>) => latest.current.onOpeningPointerDown(...args),
  }), []);
  const draggedOpening = draggedOpeningId ? scene.openings.find((o) => o.id === draggedOpeningId) : undefined;
  const { sun, patch, window: windows } = DAYLIGHT[daytime];
  const patches = useMemo(() => (sun === null ? null : { elevation: sun, ...patch }), [sun, patch]);

  return (
    <group>
      {/* click scurt pe podea = deselectare — e.delta filtreaza orbita camerei (gestul lung nu deselecteaza) */}
      <RoomFloor
        room={room}
        onClick={(e) => {
          // degetul a cazut pe podea, dar destul de aproape de o piesa mica: apasarea e a ei
          if (e.intersections.some((hit) => hit.object.userData.reach)) return;
          e.stopPropagation();
          if (e.delta <= 4) {
            setSelected(null);
            setSelectedOpening(null);
          }
        }}
      />
      {patches && <SunPatches room={room} openings={scene.openings} sun={patches} />}
      <Walls
        cutaway={cutaway}
        windows={windows}
        room={room}
        openings={scene.openings}
        color={wallColorOf(room.wallColor)}
        handlers={{ selectedOpeningId, onOpeningPointerDown: handlers.opening }}
      />
      {scene.placements.map((p) => {
        const piece = pieces[p.pieceId];
        if (!piece) return null;
        return (
          <PlacedPiece
            key={p.id}
            placement={p}
            piece={piece}
            selected={p.id === selectedId}
            overlapping={overlapping.has(p.id)}
            onPointerDown={handlers.piece}
          />
        );
      })}
      <DragGhost pieces={pieces} />
      <DragOverlay room={room} pieces={pieces} />
      <CheckMarkers checks={checks} room={room} cutaway={cutaway} />
      {draggedOpening && <OpeningDragDimensions opening={draggedOpening} room={room} />}
    </group>
  );
}

// Umbrele se recalculeaza doar cand se schimba ceva in camera; rotirea vederii refoloseste harta de umbre.
function CachedShadows({ signature }: { signature: string }) {
  const life = useContextLife();
  const gl = useThree((s) => s.gl);
  const invalidate = useThree((s) => s.invalidate);
  const scene = useActiveScene();
  const pieces = useStudioStore((s) => s.pieces);
  const dragging = useStudioDrag((s) => s.preview !== null);
  useLayoutEffect(() => {
    gl.shadowMap.autoUpdate = false;
    gl.shadowMap.needsUpdate = true;
    return () => { gl.shadowMap.autoUpdate = true; };
  }, [gl]);
  useEffect(() => {
    gl.shadowMap.needsUpdate = true;
    invalidate();
  }, [gl, invalidate, scene, pieces, dragging, signature, life]);
  useFrame((_, delta) => {
    // three incarca o geometrie o singura data pe numar de cadru, iar umbrele cadrului trecut au deja numarul acestuia: fara
    // pasul de umbre, o geometrie eliberata intre timp s-ar desena goala. Numarul nou o obliga sa verifice din nou.
    gl.info.render.frame += 1;
    if (!dragging && shadowClock.left <= 0) return;
    gl.shadowMap.needsUpdate = true;
    shadowClock.left -= Math.min(delta, 0.05);
  });
  return null;
}

// pana se pregatesc materialele si se descarca restul paginii
const WARM_MS = 3000;
// Pe un dispozitiv slab, modul automat trece singur pe randarea rapida: masoara cadrele consecutive din timpul rotirii.
function FrameWatch({ onSlow }: { onSlow: () => void }) {
  const last = useRef(0);
  const samples = useRef<number[]>([]);
  const [warm] = useState(() => performance.now() + WARM_MS);
  useFrame(() => {
    const now = performance.now(), delta = now - last.current;
    last.current = now;
    // pauza dintre gesturi nu e un cadru lent, iar la pornire cadrele sunt lungi pe orice dispozitiv
    if (delta > 250 || now < warm) return;
    samples.current.push(delta);
    if (samples.current.length < 45) return;
    const sorted = [...samples.current].sort((a, b) => a - b);
    samples.current = [];
    if (sorted[22] > 34) onSlow();
  });
  return null;
}

const weakDevice = () => {
  const { hardwareConcurrency = 8, deviceMemory = 8 } = navigator as Navigator & { deviceMemory?: number };
  return hardwareConcurrency <= 3 || deviceMemory <= 3;
};

/* cat timp se trage sau se deschide ceva, umbra de sub mobila urmeaza piesa */
const moving = () => useStudioDrag.getState().preview !== null || shadowClock.left > 0;

// Lumina comuna a camerelor 3D (RoomRig), la ora aleasa: bate dinspre ferestre, in aceeasi directie ca petele de soare de pe podea.
function RoomLights({ detail, daytime }: { detail: boolean; daytime: Daytime }) {
  const scene = useActiveScene();
  const pieces = useStudioStore((s) => s.pieces);
  // dupa ce vederea a cedat placa video, si umbra de sub mobila se deseneaza din nou
  const life = useContextLife();
  const content = useContentKey(scene, pieces, life);
  return <RoomLight room={scene.room} openings={scene.openings} daytime={daytime} shadowSize={detail ? 2048 : 1024} softness={detail ? 5 : 2} floorKey={detail ? content : undefined} floorLive={moving} />;
}

const calm = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const FADE_MS = 450;

// Ora se schimba lin: cadrul vechi ramane o clipa deasupra celui nou si se stinge.
function LightFade({ over }: { over: RefObject<HTMLDivElement | null> }) {
  const get = useThree((s) => s.get);
  useEffect(() => useStudioView.subscribe((now, before) => {
    if (now.daytime === before.daytime || calm()) return;
    const still = stillOf(get());
    if (!still || !over.current) return;
    over.current.replaceChildren(still);
    // cadrul nou are nevoie de o clipa: pana atunci se vede cel vechi intreg
    fadeOut(still, FADE_MS, 50);
  }), [get, over]);
  return null;
}

const NO_CHECKS: readonly RoomCheck[] = [];

export default function RoomCanvas({ className, cutaway = true, checks = NO_CHECKS, bars, cover, glide = false, resting = false }: {
  className?: string; cutaway?: boolean; checks?: readonly RoomCheck[];
  // cat acopera barele paginii, sus si jos, si cat mai acopera panoul piesei alese
  bars?: Bars;
  cover?: number;
  // prima vizita: camera vine spre tine de putin mai departe
  glide?: boolean;
  // vederea e acoperita de alta vedere 3D: elibereaza placa video pana se vede din nou
  resting?: boolean;
}) {
  const scene = useActiveScene();
  const daytime = useStudioView((s) => s.daytime);
  const light = DAYLIGHT[daytime];
  const veil = useRef<HTMLDivElement>(null);
  // alta cheie = vedere noua, de la zero, daca placa video nu se mai intoarce
  const view = useViewLife(resting);
  // cat timp se trage ceva, orbita camerei sta pe loc (OrbitControls asculta
  // direct pe elementul canvas — stopPropagation din scena nu ajunge la el)
  const [dragging, setDragging] = useState(false);
  const quality = useStudioStore((s) => s.quality);
  const [slow, setSlow] = useState(weakDevice);
  const request = useStudioView((s) => s.camera);
  const detail = quality === 'quality' || (quality === 'auto' && !slow);
  const { widthM, depthM, wallHeightM } = scene.room;
  return (
    <div className={cn('relative', className)} data-wall-mode={cutaway ? 'cutaway' : 'full'} data-quality={detail ? 'quality' : 'fast'} data-daytime={daytime}>
      <Canvas
        key={view.run}
        shadows="percentage"
        dpr={detail ? [1, 1.75] : 1}
        frameloop="demand"
        camera={{ fov: 36, near: 0.05, far: 200 }}
        gl={{ antialias: true, toneMapping: NeutralToneMapping }}
      >
        <color attach="background" args={[light.backdrop]} />
        <RoomLights detail={detail} daytime={daytime} />
        <ShowroomEnvironment overview={!detail} intensity={ROOM.reflections * light.reflections} exposure={STUDIO.exposure * light.exposure}>
          <StudioSceneView onDraggingChange={setDragging} cutaway={cutaway} checks={checks} daytime={daytime} />
        </ShowroomEnvironment>
        <CachedShadows signature={`${detail}`} />
        <ContextRest resting={resting} veil={veil} onStuck={view.onStuck} />
        <ContextWatch onContext={view.onContext} />
        <PhotoCamera />
        <LightFade over={veil} />
        {quality === 'auto' && !slow && <FrameWatch onSlow={() => setSlow(true)} />}
        <OrbitControls
          makeDefault
          enableDamping={false}
          enabled={!dragging}
          enablePan
          minPolarAngle={0}
          maxPolarAngle={Math.PI / 2 - 0.08}
        />
        <StudioCameraRig widthM={widthM} depthM={depthM} heightM={wallHeightM} sceneId={scene.id} cutaway={cutaway} request={request} bars={bars} cover={cover} glide={glide} />
      </Canvas>
      <div ref={veil} aria-hidden className="pointer-events-none absolute inset-0" />
      {view.lost && <LostPicture onRetry={view.restart} />}
    </div>
  );
}
