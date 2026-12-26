'use client';

import { pieceElevation, type StudioPiece, type StudioRoom } from '@marketplace/shared';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { NeutralToneMapping } from 'three';
import { overlappingPlacements, useActiveScene, useStudioStore } from '@/stores/studio-store';
import { ShowroomEnvironment } from '../configurator/piece3d/showroom-environment';
import { wallColorOf } from './palette';
import { ClosedPiece } from './piece-mesh';
import { DragGhost, PlacedPiece } from './placed-piece';
import type { RoomCheck } from './room-checks';
import { DragDimensions, OpeningDragDimensions, SnapGuides } from './room-dimensions';
import { FloorGrid, RoomFloor, SunPatches, Walls } from './room-shell';
import { StudioCameraRig } from './studio-camera';
import { CheckMarkers } from './studio-checks';
import { useStudioDrag } from './studio-drag';
import { shadowClock, useStudioView } from './studio-view';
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
      <DragDimensions placement={preview} piece={piece} room={room} />
      <SnapGuides guides={preview.guides} />
    </group>
  );
}

function StudioSceneView({ onDraggingChange, cutaway, checks }: { onDraggingChange: (v: boolean) => void; cutaway: boolean; checks: readonly RoomCheck[] }) {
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

  return (
    <group>
      {/* click scurt pe podea = deselectare — e.delta filtreaza orbita camerei (gestul lung nu deselecteaza) */}
      <RoomFloor
        room={room}
        onClick={(e) => {
          e.stopPropagation();
          if (e.delta <= 4) {
            setSelected(null);
            setSelectedOpening(null);
          }
        }}
      />
      <SunPatches room={room} openings={scene.openings} />
      <Walls
        cutaway={cutaway}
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
  }, [gl, invalidate, scene, pieces, dragging, signature]);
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

// Pe un dispozitiv slab, modul automat trece singur pe randarea rapida: masoara cadrele consecutive din timpul rotirii.
function FrameWatch({ onSlow }: { onSlow: () => void }) {
  const last = useRef(0);
  const samples = useRef<number[]>([]);
  useFrame(() => {
    const now = performance.now(), delta = now - last.current;
    last.current = now;
    // pauza dintre gesturi nu e un cadru lent
    if (delta > 250) return;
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

function RoomLights({ room, detail }: { room: StudioRoom; detail: boolean }) {
  const { widthM: w, depthM: d, wallHeightM: h } = room;
  // cadrul umbrei urmeaza camera: aceeasi harta, umbre mai clare intr-o camera mica
  const r = Math.hypot(w / 2, d / 2, h * 0.6) + 0.3;
  const size = detail ? 2048 : 1024;
  return (
    <>
      <ambientLight intensity={0.95} color="#fffdf9" />
      <hemisphereLight args={['#ffffff', '#e9e1d5', 1.15]} />
      <directionalLight
        key={`${r.toFixed(2)}:${size}`}
        position={[6.2, 10.5, 5.4]}
        intensity={1.75}
        color="#fff7ec"
        castShadow
        shadow-mapSize={[size, size]}
        shadow-radius={detail ? 5 : 2}
        shadow-bias={-0.0004}
        shadow-normalBias={0.02}
      >
        <orthographicCamera attach="shadow-camera" args={[-r, r, r, -r, 2, 26]} />
      </directionalLight>
      {/* lumina de umplere din partea opusa: peretii din umbra raman citibili din orice unghi */}
      <directionalLight position={[-6, 5, -5]} intensity={0.8} color="#f3f6ff" />
    </>
  );
}

const NO_CHECKS: readonly RoomCheck[] = [];

export default function RoomCanvas({ className, cutaway = true, checks = NO_CHECKS }: { className?: string; cutaway?: boolean; checks?: readonly RoomCheck[] }) {
  const scene = useActiveScene();
  // cat timp se trage ceva, orbita camerei sta pe loc (OrbitControls asculta
  // direct pe elementul canvas — stopPropagation din scena nu ajunge la el)
  const [dragging, setDragging] = useState(false);
  const quality = useStudioStore((s) => s.quality);
  const [slow, setSlow] = useState(weakDevice);
  const request = useStudioView((s) => s.camera);
  const detail = quality === 'quality' || (quality === 'auto' && !slow);
  const { widthM, depthM, wallHeightM } = scene.room;
  return (
    <div className={className} data-wall-mode={cutaway ? 'cutaway' : 'full'} data-quality={detail ? 'quality' : 'fast'}>
      <Canvas
        shadows="percentage"
        dpr={detail ? [1, 1.75] : 1}
        frameloop="demand"
        camera={{ fov: 36, near: 0.05, far: 200 }}
        gl={{ antialias: true, toneMapping: NeutralToneMapping }}
      >
        <color attach="background" args={['#f7f3ec']} />
        <RoomLights room={scene.room} detail={detail} />
        <ShowroomEnvironment overview={!detail} intensity={0.35}>
          <StudioSceneView onDraggingChange={setDragging} cutaway={cutaway} checks={checks} />
        </ShowroomEnvironment>
        <CachedShadows signature={`${detail}`} />
        {quality === 'auto' && !slow && <FrameWatch onSlow={() => setSlow(true)} />}
        <OrbitControls
          makeDefault
          enableDamping={false}
          enabled={!dragging}
          enablePan
          minPolarAngle={0}
          maxPolarAngle={Math.PI / 2 - 0.08}
        />
        <StudioCameraRig widthM={widthM} depthM={depthM} heightM={wallHeightM} sceneId={scene.id} cutaway={cutaway} request={request} />
      </Canvas>
    </div>
  );
}
