'use client';

import type { ThreeEvent } from '@react-three/fiber';
import { memo, useEffect, useMemo, useState } from 'react';
import { BufferGeometry, Color, CylinderGeometry, Float32BufferAttribute } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { openingSize, type StudioOpening } from '@marketplace/shared';
import { createBoardGeometry } from '../configurator/piece3d/board-geometry';
import { HIGHLIGHT_COLOR, ROD_COLOR } from '../configurator/piece3d/finishes';
import { ShowroomGeometry, ShowroomMaterial } from '../configurator/piece3d/showroom-panel';
import type { WindowLook } from './daylight';
import { WALL_T } from './room-specs';
import { WindowLight } from './window-light';

const DOOR_FINISH = { body: '#8a6544', front: '#8a6544', roughness: 0.58, grain: true };
const GLASS_COLOR = '#e3f0f4';
const FRAME_COLOR = '#f6f1e8';
const BAR = 0.06;

class Trim {
  private parts: BufferGeometry[] = [];
  private put(source: BufferGeometry, color: string, x: number, y: number, z: number) {
    const geometry = source.index ? source.toNonIndexed() : source;
    if (geometry !== source) source.dispose();
    for (const name of Object.keys(geometry.attributes)) if (name !== 'position' && name !== 'normal') geometry.deleteAttribute(name);
    geometry.clearGroups();
    geometry.translate(x, y, z);
    const c = new Color(color), count = geometry.getAttribute('position').count, colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) colors.set([c.r, c.g, c.b], i * 3);
    geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
    this.parts.push(geometry);
  }
  board(w: number, h: number, d: number, radius: number, color: string, x: number, y: number, z: number) {
    this.put(createBoardGeometry(w, h, d, radius, true), color, x, y, z);
    return this;
  }
  disc(radius: number, depth: number, segments: number, color: string, x: number, y: number, z: number) {
    this.put(new CylinderGeometry(radius, radius, depth, segments).rotateX(Math.PI / 2), color, x, y, z);
    return this;
  }
  bar(radius: number, length: number, color: string, x: number, y: number, z: number) {
    this.put(new CylinderGeometry(radius, radius, length, 12).rotateZ(Math.PI / 2), color, x, y, z);
    return this;
  }
  build(): BufferGeometry {
    const merged = mergeGeometries(this.parts, false) ?? new BufferGeometry();
    this.parts.forEach((p) => p.dispose());
    return merged;
  }
}

// Tocul, cerceveaua, pervazul si priza: o singura plasa pe gol (o comanda de desen in loc de 9–12).
function trimGeometry(opening: StudioOpening, selected: boolean): BufferGeometry {
  const { w, h, sill } = openingSize(opening);
  const trim = new Trim();
  const mid = sill + h / 2;
  if (opening.kind === 'OUTLET') {
    trim.board(w, h, 0.025, 0.008, selected ? HIGHLIGHT_COLOR : '#f2ede4', 0, mid, WALL_T / 2 + 0.013);
    for (const dx of [-w * 0.25, w * 0.25]) {
      trim.disc(Math.min(w * 0.2, h * 0.3), 0.004, 20, '#c9c2b4', dx, mid, WALL_T / 2 + 0.027);
      for (const side of [-1, 1]) trim.disc(Math.min(0.004, h * 0.045), 0.002, 8, '#45413c', dx + side * w * 0.058, mid, WALL_T / 2 + 0.03);
    }
    return trim.build();
  }
  const isDoor = opening.kind === 'DOOR' || opening.kind === 'DOOR_DOUBLE';
  const color = selected ? HIGHLIGHT_COLOR : FRAME_COLOR;
  const z = WALL_T / 2 + 0.012;
  // muchii drepte: o tesitura de 2 mm e mai subtire decat un pixel si lasa puncte inchise pe marginea tocului
  trim.board(w + 2 * BAR, BAR, 0.03, 0, color, 0, sill + h + BAR / 2, z);
  for (const side of [-1, 1]) trim.board(BAR, h + (isDoor ? BAR : 2 * BAR), 0.03, 0, color, (side * (w + BAR)) / 2, mid + (isDoor ? BAR / 2 : 0), z);
  if (isDoor) return trim.build();
  trim.board(w + 2 * BAR, BAR, 0.03, 0, color, 0, sill - BAR / 2, z);
  // cerceveaua trece cu 2 mm de fata peretelui: altfel, intre ea si toc s-ar vedea o dunga subtire din culoarea lui
  const sash = WALL_T / 2 + 0.002 - 0.019;
  for (const side of [-1, 1]) {
    trim.board(0.035, h, 0.038, 0, FRAME_COLOR, side * (w / 2 - 0.018), mid, sash);
    trim.board(w - 0.07, 0.035, 0.038, 0, FRAME_COLOR, 0, mid + side * (h / 2 - 0.018), sash);
  }
  trim.board(w + 2 * BAR, 0.024, 0.18, 0, FRAME_COLOR, 0, sill - BAR - 0.012, 0.025);
  if (opening.kind === 'WINDOW_WIDE') trim.board(0.05, h - 0.02, 0.03, 0, FRAME_COLOR, 0, mid, 0.012);
  return trim.build();
}

function doorHandles(opening: StudioOpening): BufferGeometry {
  const { w, h } = openingSize(opening);
  const trim = new Trim();
  for (const side of opening.kind === 'DOOR_DOUBLE' ? [-1, 1] : [0]) {
    const x = side ? side * 0.07 : w / 2 - 0.09, y = Math.min(1.02, h * 0.52);
    trim.disc(0.025, 0.006, 20, ROD_COLOR, x, y, 0.027).disc(0.008, 0.036, 12, ROD_COLOR, x, y, 0.048).bar(0.009, 0.105, ROD_COLOR, x + (side || -1) * 0.043, y, 0.061);
  }
  return trim.build();
}

// Un gol in perete (coordonate locale): tocul, foaia de usa / geamul si
// hit-target-ul invizibil pentru selectie + drag de-a lungul peretelui.
// `interactive: false` (perete ascuns / mod viewer) scoate handlerele de tot:
// fara ele, R3F nici nu mai raycasteaza golul — nu se poate selecta si nu mai
// intercepteaza click-urile spre piesele din spatele lui (feedback PO r6).
export const OpeningMeshes = memo(function OpeningMeshes({
  opening,
  cx,
  selected,
  interactive,
  onPointerDown,
  look,
}: {
  opening: StudioOpening;
  cx: number;
  selected: boolean;
  interactive: boolean;
  onPointerDown: (e: ThreeEvent<PointerEvent>, opening: StudioOpening) => void;
  // cerul din geam (doar in Studio); lipsa = geamul simplu
  look?: WindowLook;
}) {
  const { w, h, sill } = openingSize(opening);
  const isDoor = opening.kind === 'DOOR' || opening.kind === 'DOOR_DOUBLE';
  const isOutlet = opening.kind === 'OUTLET';
  const [hovered, setHovered] = useState(false);
  useEffect(() => {
    if (!hovered) return;
    document.body.style.cursor = 'grab';
    return () => {
      document.body.style.cursor = '';
    };
  }, [hovered]);
  // peretele s-a ascuns cat timp golul era sub cursor → pointerout nu mai
  // vine niciodata, cursorul ar ramane "grab"
  useEffect(() => {
    if (!interactive && hovered) setHovered(false);
  }, [interactive, hovered]);
  // pozitia golului pe perete nu schimba plasa: `cx` muta doar grupul
  const { kind } = opening;
  const trim = useMemo(() => trimGeometry({ id: '', wall: 'N', offset: 0, kind, w, h, sill }, selected), [kind, w, h, sill, selected]);
  const handles = useMemo(() => (isDoor ? doorHandles({ id: '', wall: 'N', offset: 0, kind, w, h, sill }) : null), [isDoor, kind, w, h, sill]);
  useEffect(() => () => trim.dispose(), [trim]);
  useEffect(() => () => handles?.dispose(), [handles]);

  const handlerProps = interactive
    ? {
        onPointerDown: (e: ThreeEvent<PointerEvent>) => onPointerDown(e, opening),
        onClick: (e: ThreeEvent<MouseEvent>) => e.stopPropagation(),
        onPointerOver: (e: ThreeEvent<PointerEvent>) => {
          e.stopPropagation();
          setHovered(true);
        },
        onPointerOut: () => setHovered(false),
      }
    : {};

  return (
    <group position={[cx, 0, 0]} {...handlerProps}>
      {/* hit-target pe tot golul (priza: mai mare decat placa); materialul invizibil nu se deseneaza, dar se poate apuca */}
      <mesh position={[0, sill + h / 2, 0]}>
        <boxGeometry args={isOutlet ? [Math.max(0.24, w), Math.max(0.2, h), WALL_T + 0.06] : [w, h, WALL_T + 0.05]} />
        <meshBasicMaterial visible={false} />
      </mesh>
      <mesh receiveShadow>
        <primitive object={trim} attach="geometry" />
        <meshStandardMaterial vertexColors roughness={0.62} />
      </mesh>
      {isDoor && (opening.kind === 'DOOR_DOUBLE' ? [-1, 1] : [0]).map((side) => {
        const leafW = opening.kind === 'DOOR_DOUBLE' ? w / 2 - 0.02 : w - 0.03;
        return (
          <mesh key={side} position={[(side * (leafW + 0.02)) / 2, h / 2 - 0.01, 0.004]} receiveShadow>
            <ShowroomGeometry w={leafW} h={h - 0.02} d={0.04} radius={0.003} />
            <ShowroomMaterial spec={DOOR_FINISH} grainAxis="Y" />
          </mesh>
        );
      })}
      {handles && (
        <mesh>
          <primitive object={handles} attach="geometry" />
          <meshStandardMaterial vertexColors roughness={0.32} metalness={0.7} />
        </mesh>
      )}
      {!isDoor && !isOutlet && look && <WindowLight w={w} h={h} sill={sill} look={look} />}
      {!isDoor && !isOutlet && !look && (
        <mesh position={[0, sill + h / 2, 0]}>
          <boxGeometry args={[w - 0.04, h - 0.04, 0.012]} />
          <meshBasicMaterial color={GLASS_COLOR} transparent opacity={0.82} depthWrite={false} toneMapped={false} />
        </mesh>
      )}
    </group>
  );
});
