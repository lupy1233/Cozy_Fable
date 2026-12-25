'use client';

import type { SceneViewRoom } from '@marketplace/pricing';
import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import { BoxGeometry, type Group, type Mesh } from 'three';
import { FLOOR_TILE_M, floorTexture } from '@/components/studio/floor-texture';
import { OpeningMeshes } from '@/components/studio/room-openings';
import { FLOOR_T, WALL_T, wallGeometry, wallStubGeometry } from '@/components/studio/room-specs';
import { clientWalls } from './client-room';

/* Camera clientului in 3D-ul ofertei: aceeasi podea, aceiasi pereti si aceleasi goluri ca in Studio 3D. Peretele ajuns intre
   privitor si camera se taie jos (ramane conturul), ca mobila sa se vada din orice parte. */

const M = 0.001;
const WALL_COLOR = '#f3eee6';
const FLOOR_COLOR = '#e9e2d6';
const nothing = () => undefined;

function ClientFloor({ room }: { room: SceneViewRoom }) {
  const [x0, , z0] = room.bounds.min, [x1, , z1] = room.bounds.max;
  const color = room.colors?.floor ?? FLOOR_COLOR, pattern = room.colors?.pattern ?? 'NETED';
  const map = useMemo(() => floorTexture(color, pattern), [color, pattern]);
  const w = (x1 - x0) * M, d = (z1 - z0) * M;
  const geometry = useMemo(() => {
    const geo = new BoxGeometry(w + 2 * WALL_T, FLOOR_T, d + 2 * WALL_T);
    // textura in metri, din coltul camerei (ca in Studio)
    const p = geo.getAttribute('position'), uv = geo.getAttribute('uv');
    for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) + w / 2) / FLOOR_TILE_M, -(p.getZ(i) + d / 2) / FLOOR_TILE_M);
    return geo;
  }, [w, d]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return (
    <mesh position={[((x0 + x1) / 2) * M, -FLOOR_T / 2 - 0.001, ((z0 + z1) / 2) * M]} receiveShadow>
      <primitive object={geometry} attach="geometry" />
      <meshStandardMaterial key={map ? 'map' : 'flat'} color={map ? '#ffffff' : color} map={map} roughness={pattern === 'GRESIE' ? 0.55 : 0.8} />
    </mesh>
  );
}

export function ClientRoomShell({ room }: { room: SceneViewRoom }) {
  const color = room.colors?.wall ?? WALL_COLOR;
  const walls = useMemo(
    () => clientWalls(room).map((w) => ({ ...w, full: wallGeometry(w.spec, w.heightM, w.openings, color), stub: wallStubGeometry(w.spec, w.openings, color) })),
    [room, color],
  );
  useEffect(() => () => walls.forEach((w) => { w.full.dispose(); w.stub.dispose(); }), [walls]);
  const groups = useRef<(Group | null)[]>([]);
  const stubs = useRef<(Mesh | null)[]>([]);
  useFrame(({ camera }) => {
    walls.forEach(({ spec }, i) => {
      const visible = (camera.position.x - spec.pos[0]) * spec.nx + (camera.position.z - spec.pos[2]) * spec.nz < 0;
      const full = groups.current[i], stub = stubs.current[i];
      if (full) full.visible = visible;
      if (stub) stub.visible = !visible;
    });
  });
  return (
    <>
      <ClientFloor room={room} />
      {walls.map(({ spec, openings, full, stub }, i) => (
        <group key={i} position={spec.pos} rotation={[0, spec.rotY, 0]}>
          <mesh ref={(el) => { stubs.current[i] = el; }} visible={false} receiveShadow>
            <primitive object={stub} attach="geometry" />
            <meshStandardMaterial vertexColors roughness={0.95} />
          </mesh>
          <group ref={(el) => { groups.current[i] = el; }}>
            <mesh receiveShadow>
              <primitive object={full} attach="geometry" />
              <meshStandardMaterial vertexColors roughness={0.95} />
            </mesh>
            {openings.map((o) => <OpeningMeshes key={o.id} opening={o} cx={spec.sign * o.offset} selected={false} interactive={false} onPointerDown={nothing} />)}
          </group>
        </group>
      ))}
    </>
  );
}
