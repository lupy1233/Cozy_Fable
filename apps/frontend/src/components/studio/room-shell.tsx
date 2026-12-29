'use client';

import { useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AdditiveBlending, BoxGeometry, BufferGeometry, Color, Float32BufferAttribute, Vector2, Vector3, type Group, type Mesh, type MeshStandardMaterial } from 'three';
import type { StudioOpening, StudioRoom, StudioWall } from '@marketplace/shared';
import type { WindowLook } from './daylight';
import { floorTexture, FLOOR_TILE_M } from './floor-texture';
import { floorStyleOf } from './palette';
import { OpeningMeshes } from './room-openings';
import { FLOOR_T, sunPatchGeometry, WALL_T, wallGeometry, wallSpecs, wallStubGeometry } from './room-specs';

// Carcasa camerei: podea, pereti, plinta, lumina de la ferestre. Folosita in Studio, in planul casei si in vizualizarea firmei.

// Grila podelei: linii la 0.5m — reper vizual; snap-ul real e la 1cm.
export function FloorGrid({ w, d }: { w: number; d: number }) {
  const geometry = useMemo(() => {
    const pts: number[] = [];
    const step = 0.5;
    for (let x = -w / 2 + step; x < w / 2 - 1e-6; x += step) {
      pts.push(x, 0, -d / 2, x, 0, d / 2);
    }
    for (let z = -d / 2 + step; z < d / 2 - 1e-6; z += step) {
      pts.push(-w / 2, 0, z, w / 2, 0, z);
    }
    const geo = new BufferGeometry();
    geo.setAttribute('position', new Float32BufferAttribute(pts, 3));
    return geo;
  }, [w, d]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return (
    <lineSegments geometry={geometry} position={[0, 0.002, 0]}>
      <lineBasicMaterial color="#000000" transparent opacity={0.1} depthWrite={false} />
    </lineSegments>
  );
}

type Shader = Parameters<MeshStandardMaterial['onBeforeCompile']>[0];

// Umbra moale din colturi si de langa pereti (ocluzie calculata, fara textura): da adancime camerei.
const corners = (half: { value: Vector2 | Vector3 }, body: string) => (shader: Shader) => {
  shader.uniforms.roomHalf = half;
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vRoom;\nvarying vec3 vRoomNormal;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRoom = position;\nvRoomNormal = normal;');
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vRoom;\nvarying vec3 vRoomNormal;\nuniform vec3 roomHalf;')
    .replace('#include <color_fragment>', `#include <color_fragment>\n${body}`);
};
const WALL_AO = `
  if (vRoomNormal.z > 0.5) {
    float corner = roomHalf.x - abs(vRoom.x);
    float shade = mix(0.84, 1.0, smoothstep(0.0, 0.5, corner)) * mix(0.88, 1.0, smoothstep(0.0, 0.55, vRoom.y));
    diffuseColor.rgb *= shade;
  }`;
const FLOOR_AO = `
  if (vRoomNormal.y > 0.5) {
    vec2 edge = roomHalf.xy - abs(vRoom.xz);
    diffuseColor.rgb *= mix(0.74, 1.0, smoothstep(0.0, 0.42, edge.x)) * mix(0.74, 1.0, smoothstep(0.0, 0.42, edge.y));
  }`;

// `flush` = fara marginea de sub pereti (in planul casei peretii sunt comuni si se deseneaza separat)
export function RoomFloor({ room, flush = false, onClick }: { room: StudioRoom; flush?: boolean; onClick?: (e: ThreeEvent<MouseEvent>) => void }) {
  const { widthM: w, depthM: d } = room;
  const { color, pattern } = floorStyleOf(room.floorColor);
  const map = useMemo(() => floorTexture(color, pattern), [color, pattern]);
  const geometry = useMemo(() => {
    const rim = flush ? 0 : 2 * WALL_T;
    const geo = new BoxGeometry(w + rim, FLOOR_T, d + rim);
    // textura in metri, masurata din coltul camerei: scandurile nu se intind cand camera creste
    const p = geo.getAttribute('position'), uv = geo.getAttribute('uv');
    for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) + w / 2) / FLOOR_TILE_M, -(p.getZ(i) + d / 2) / FLOOR_TILE_M);
    return geo;
  }, [w, d, flush]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  const half = useRef({ value: new Vector3() });
  half.current.value.set(w / 2, d / 2, 0);
  const compile = useMemo(() => corners(half.current, FLOOR_AO), []);
  return (
    <mesh position={[0, -FLOOR_T / 2, 0]} receiveShadow onClick={onClick}>
      <primitive object={geometry} attach="geometry" />
      <meshStandardMaterial
        key={map ? 'map' : 'flat'}
        color={map ? '#ffffff' : color}
        map={map}
        roughness={pattern === 'GRESIE' ? 0.55 : 0.78}
        onBeforeCompile={compile}
        customProgramCacheKey={() => 'studio-floor-v1'}
      />
    </mesh>
  );
}

// Soarele care intra pe ferestre: o pata calda pe podea. Mobila o acopera firesc (e chiar pe podea).
// `sun` = alta ora (doar in Studio); lipsa = soarele de zi.
export function SunPatches({ room, openings, sun }: { room: StudioRoom; openings: readonly StudioOpening[]; sun?: { elevation: number; tint: string; strength: number } }) {
  const elevation = sun?.elevation, tint = sun?.tint ?? '#ffeccd', strength = sun?.strength ?? 1;
  const geometry = useMemo(() => sunPatchGeometry(room, openings, elevation), [room, openings, elevation]);
  const uniforms = useMemo(() => ({ tint: { value: new Color(tint).multiplyScalar(strength) } }), [tint, strength]);
  useEffect(() => () => geometry?.dispose(), [geometry]);
  if (!geometry) return null;
  return (
    <mesh position={[0, 0.003, 0]} renderOrder={1}>
      <primitive object={geometry} attach="geometry" />
      <shaderMaterial
        transparent
        depthWrite={false}
        blending={AdditiveBlending}
        toneMapped={false}
        uniforms={uniforms}
        vertexShader="attribute float panes; varying vec2 vUv; varying float vPanes; void main() { vUv = uv; vPanes = panes; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }"
        fragmentShader={`
          uniform vec3 tint; varying vec2 vUv; varying float vPanes;
          float soft(float v, float e) { return smoothstep(0.0, e, v) * smoothstep(0.0, e, 1.0 - v); }
          void main() {
            float bar = vPanes > 1.5 ? smoothstep(0.012, 0.035, abs(vUv.x - 0.5)) : 1.0;
            float a = soft(vUv.x, 0.09) * soft(vUv.y, 0.07 + 0.1 * vUv.y) * bar * mix(0.24, 0.13, vUv.y);
            gl_FragColor = vec4(tint * a, 1.0);
          }`}
      />
    </mesh>
  );
}

export interface OpeningHandlers {
  selectedOpeningId: string | null;
  onOpeningPointerDown: (e: ThreeEvent<PointerEvent>, opening: StudioOpening) => void;
}

const NOOP_OPENING_HANDLERS: OpeningHandlers = {
  selectedOpeningId: null,
  onOpeningPointerDown: () => undefined,
};

function WallMesh({ geometry, half, blocking, refStub }: { geometry: BufferGeometry; half: number; blocking?: boolean; refStub?: (el: Mesh | null) => void }) {
  const uniform = useRef({ value: new Vector3() });
  uniform.current.value.set(half, 0, 0);
  const compile = useMemo(() => corners(uniform.current, WALL_AO), []);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return (
    <mesh ref={refStub} receiveShadow onPointerDown={blocking ? (event) => event.stopPropagation() : undefined}>
      <primitive object={geometry} attach="geometry" />
      <meshStandardMaterial vertexColors roughness={0.94} onBeforeCompile={compile} customProgramCacheKey={() => 'studio-wall-v1'} />
    </mesh>
  );
}

// Peretii camerei, cate o plasa pe perete. In sectiune, cei ajunsi intre camera si privitor se taie
// (normala exterioara spre camera), ca in The Sims; ramane doar conturul de jos. Zidul taiat nu are handlere —
// nu intercepteaza raycast-ul spre piese.
export function Walls({
  room,
  openings,
  color,
  handlers,
  cutaway = true,
  windows,
}: {
  room: StudioRoom;
  openings: StudioOpening[];
  color: string;
  // lipsa = mod viewer (read-only): golurile nu se selecteaza si nu se trag
  handlers?: OpeningHandlers;
  cutaway?: boolean;
  // cerul din geamuri si lumina de pe perete (doar in Studio); lipsa = geam simplu
  windows?: WindowLook;
}) {
  const hs = handlers ?? NOOP_OPENING_HANDLERS;
  const refs = useRef<Partial<Record<StudioWall, Group | null>>>({});
  const stubs = useRef<Partial<Record<StudioWall, Mesh | null>>>({});
  const camPos = useRef(new Vector3());
  const { widthM, depthM, wallHeightM } = room;
  const walls = useMemo(
    () => wallSpecs({ widthM, depthM } as StudioRoom).map((spec) => {
      const own = openings.filter((o) => o.wall === spec.wall);
      return { spec, own, full: wallGeometry(spec, wallHeightM, own, color), stub: wallStubGeometry(spec, own, color) };
    }),
    [widthM, depthM, wallHeightM, openings, color],
  );
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => { invalidate(); }, [cutaway, walls, invalidate]);

  // vizibilitatea peretilor si in state React, nu doar pe grupurile three:
  // golurile de pe peretii ascunsi isi pierd handlerele — nu se mai pot
  // selecta si nu mai intercepteaza click-urile spre piesele din spate
  // (feedback PO r6); setState DOAR la schimbare, orbita nu redeseneaza degeaba
  const visRef = useRef<Record<StudioWall, boolean>>({ N: true, E: true, S: true, W: true });
  const [visibleWalls, setVisibleWalls] = useState<Record<StudioWall, boolean>>(visRef.current);

  useFrame(({ camera }) => {
    camera.getWorldPosition(camPos.current);
    let changed = false;
    const next = { ...visRef.current };
    for (const { spec } of walls) {
      const group = refs.current[spec.wall];
      if (!group) continue;
      const toCam =
        (camPos.current.x - spec.pos[0]) * spec.nx + (camPos.current.z - spec.pos[2]) * spec.nz;
      const visible = !cutaway || toCam < 0;
      group.visible = visible;
      const stub = stubs.current[spec.wall];
      if (stub) stub.visible = !visible;
      if (next[spec.wall] !== visible) {
        next[spec.wall] = visible;
        changed = true;
      }
    }
    if (changed) {
      visRef.current = next;
      setVisibleWalls(next);
    }
  });

  return (
    <group>
      {walls.map(({ spec, own, full, stub }) => (
        <group key={spec.wall} position={spec.pos} rotation={[0, spec.rotY, 0]}>
          <WallMesh geometry={stub} half={spec.innerLen / 2} refStub={(el) => { stubs.current[spec.wall] = el; }} />
          <group ref={(el) => { refs.current[spec.wall] = el; }}>
            <WallMesh geometry={full} half={spec.innerLen / 2} blocking={!cutaway} />
            {own.map((opening) => (
              <OpeningMeshes
                key={opening.id}
                opening={opening}
                cx={spec.sign * opening.offset}
                selected={hs.selectedOpeningId === opening.id}
                interactive={handlers !== undefined && visibleWalls[spec.wall]}
                look={windows}
                onPointerDown={hs.onOpeningPointerDown}
              />
            ))}
          </group>
        </group>
      ))}
    </group>
  );
}
