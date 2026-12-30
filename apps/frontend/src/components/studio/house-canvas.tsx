'use client';

import { HOUSE_WALL_THICKNESS, buildHouseWallPanels, houseRoomBounds, houseWallPoint, type StudioHouse, type StudioScene, type StudioPiece } from '@marketplace/shared';
import { Canvas, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import { useEffect, useMemo, useRef } from 'react';
import { NeutralToneMapping, PerspectiveCamera } from 'three';
import { OpeningMeshes, PieceMeshes, RoomFloor } from './room-canvas';
import { wallColorOf } from './palette';
import { ShowroomEnvironment } from '../configurator/piece3d/showroom-environment';
import { STUDIO } from '../configurator/piece3d/showroom-gloss';
import { RoomRig, STUDIO_LAMP, useContentKey } from '../configurator/piece3d/showroom-rig';
import { HouseCameraRig } from '../configurator/piece3d/stable-orbit-camera';
import { cn } from '@/lib/utils';
import { ContextWatch } from '../production3d/context-watch';
import { LostPicture } from '../quoting3d/lost-picture';
import { ContextRest, useContextLife, useViewLife } from './context-rest';
import type { Bars } from './use-bars';

// inaltimea la care se taie peretii in sectiunea casei
const CUT_H = 0.85;

function StaticHouseShadows({ house, scenes, pieces, cutaway }: { house: StudioHouse; scenes: StudioScene[]; pieces: Record<string, StudioPiece>; cutaway: boolean }) {
  const gl = useThree((s) => s.gl), invalidate = useThree((s) => s.invalidate), life = useContextLife();
  // Lumina si mobilierul nu se misca la orbitare; regeneram doar la editare.
  useEffect(() => { gl.shadowMap.autoUpdate = false; gl.shadowMap.needsUpdate = true; invalidate(); }, [gl, invalidate, house, scenes, pieces, cutaway, life]);
  return null;
}

// casa sta la mijlocul locului liber dintre barele de deasupra ei, nu la mijlocul ecranului
function FreeMiddle({ top, bottom }: Bars) {
  const camera = useThree((s) => s.camera), invalidate = useThree((s) => s.invalidate), { width, height } = useThree((s) => s.size);
  useEffect(() => {
    if (!(camera instanceof PerspectiveCamera) || width < 50 || height < 50) return;
    camera.setViewOffset(width, height, 0, (bottom - top) / 2, width, height);
    invalidate();
    return () => camera.clearViewOffset();
  }, [camera, invalidate, width, height, top, bottom]);
  return null;
}

// aceeasi lumina ca in camera (room-canvas), ca trecerea dintre vederi sa nu schimbe culorile
function HouseLight({ content, ...room }: { content: string; center: readonly [number, number]; width: number; depth: number; height: number }) {
  const key = useContentKey(content, useContextLife());
  return <RoomRig {...room} from={STUDIO_LAMP} shadowSize={1024} softness={3} floorKey={key} />;
}

// `resting` = vederea e acoperita de alta vedere 3D (camera, editorul de piese); `bars` = cat acopera din ea butoanele paginii
export default function HouseCanvas({ house, scenes, pieces, onPiece, cutaway = false, className, resting = false, bars }: {
  house: StudioHouse; scenes: StudioScene[]; pieces: Record<string, StudioPiece>; onPiece?: (piece: StudioPiece) => void; cutaway?: boolean; className?: string; resting?: boolean; bars?: Bars;
}) {
  const veil = useRef<HTMLDivElement>(null);
  const view = useViewLife(resting);
  const panels = useMemo(() => buildHouseWallPanels(house, scenes), [house, scenes]);
  const bounds = scenes.flatMap((s) => house.roomTransforms[s.id] ? [houseRoomBounds(s, house.roomTransforms[s.id])] : []);
  const left = bounds.length ? Math.min(...bounds.map((b) => b.left)) : -2, right = bounds.length ? Math.max(...bounds.map((b) => b.right)) : 2;
  const top = bounds.length ? Math.min(...bounds.map((b) => b.top)) : -2, bottom = bounds.length ? Math.max(...bounds.map((b) => b.bottom)) : 2;
  const cx = (left + right) / 2, cz = (top + bottom) / 2;
  const size = Math.max(right - left, bottom - top, 4);
  const content = useContentKey(house, scenes, pieces, cutaway);
  const pairedOpenings = new Set(house.connections.map((connection) => `${connection.sceneB}:${connection.openingB}`));
  return <div className={cn('relative h-[400px] w-full overflow-hidden rounded-xl border border-border-2 sm:h-[520px]', className)} data-wall-mode={cutaway ? 'cutaway' : 'full'}>
    <Canvas key={view.run} shadows="percentage" dpr={[1, 1.5]} frameloop="demand"
      camera={{ fov: 42, far: 500, near: 0.1 }} gl={{ toneMapping: NeutralToneMapping }}>
      <StaticHouseShadows house={house} scenes={scenes} pieces={pieces} cutaway={cutaway} />
      <color attach="background" args={['#f7f3ec']} />
      <HouseLight center={[cx, cz]} width={right - left} depth={bottom - top} height={Math.max(2.6, ...scenes.map((scene) => scene.room.wallHeightM))} content={content} />
      <ContextRest resting={resting} veil={veil} onStuck={view.onStuck} />
      <ContextWatch onContext={view.onContext} />
      <ShowroomEnvironment overview exposure={STUDIO.exposure}>{scenes.map((scene) => {
        const transform = house.roomTransforms[scene.id]; if (!transform) return null;
        return <group key={scene.id} position={[transform.x, 0, transform.z]} rotation={[0, transform.rotation * Math.PI / 180, 0]}>
          <RoomFloor room={scene.room} flush />
          {scene.placements.map((p) => pieces[p.pieceId] ? <group key={p.id} position={[p.x, 0, p.z]} rotation={[0, p.rotation * Math.PI / 180, 0]}
            onClick={onPiece ? (e) => { e.stopPropagation(); if (e.delta < 5) onPiece(pieces[p.pieceId]); } : undefined}>
            <PieceMeshes piece={pieces[p.pieceId]} />
          </group> : null)}
        </group>;
      })}
      {scenes.flatMap((scene) => {
        const transform = house.roomTransforms[scene.id];
        if (!transform) return [];
        return scene.openings.filter((opening) => !pairedOpenings.has(`${scene.id}:${opening.id}`)).map((opening) => {
          // peste peretii taiati ferestrele ar pluti in aer; usile raman intregi, ca sa se vada pe unde se trece
          if (cutaway && opening.kind !== 'DOOR' && opening.kind !== 'DOOR_DOUBLE') return null;
          const point = houseWallPoint(scene, transform, opening.wall, opening.offset);
          return <group key={`${scene.id}:${opening.id}`} position={[point.x, 0, point.z]} rotation={[0, Math.atan2(-point.nx, -point.nz), 0]} onClick={(event) => event.stopPropagation()}>
            <OpeningMeshes opening={opening} cx={0} selected={false} interactive={false} onPointerDown={() => undefined} />
          </group>;
        });
      })}</ShowroomEnvironment>
      {panels.map((p, i) => {
        const lower = p.y - p.h / 2, upper = cutaway ? Math.min(p.y + p.h / 2, CUT_H) : p.y + p.h / 2;
        if (upper <= lower) return null;
        const scene = scenes.find((s) => s.id === p.sceneId)!;
        return <mesh key={i} position={[p.x, (lower + upper) / 2, p.z]} receiveShadow castShadow onClick={!cutaway ? (event) => event.stopPropagation() : undefined}>
          <boxGeometry args={[p.w, upper - lower, p.d]} /><meshStandardMaterial color={wallColorOf(scene.room.wallColor)} roughness={0.9} />
        </mesh>;
      })}
      <OrbitControls makeDefault enableDamping={false} enablePan maxPolarAngle={Math.PI / 2 - 0.08} />
      {bars && <FreeMiddle {...bars} />}
      <HouseCameraRig size={size} cx={cx} cz={cz} width={right - left + 2 * HOUSE_WALL_THICKNESS} depth={bottom - top + 2 * HOUSE_WALL_THICKNESS} height={Math.max(2.6, ...scenes.map((scene) => scene.room.wallHeightM))} />
    </Canvas>
    <div ref={veil} aria-hidden className="pointer-events-none absolute inset-0" />
    {view.lost && <LostPicture onRetry={view.restart} />}
  </div>;
}
