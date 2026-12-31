'use client';

import type { ZoneBox3d } from '@marketplace/shared';
import { useEffect, useMemo, useState } from 'react';
import { DoubleSide, Path, Shape, ShapeGeometry } from 'three';
import { HIGHLIGHT_COLOR } from './finishes';
import type { ZoneRef } from './zone-ref';

function zoneFrame(w: number, h: number, line: number) {
  const box = (shape: Shape | Path, x: number, y: number) => shape.moveTo(-x, -y).lineTo(x, -y).lineTo(x, y).lineTo(-x, y).lineTo(-x, -y);
  const outer = new Shape();
  box(outer, w / 2, h / 2);
  const inner = new Path();
  box(inner, Math.max(0.001, w / 2 - line), Math.max(0.001, h / 2 - line));
  outer.holes.push(inner);
  return new ShapeGeometry(outer);
}

// Hit-target invizibil per zona: hover → tenta, click → selecteaza/deschide.
export function ZoneHotspot({
  box,
  line,
  active,
  onClick,
}: {
  box: ZoneBox3d;
  line: number;
  active: boolean;
  onClick?: (zone: ZoneRef) => void;
}) {
  const [hovered, setHovered] = useState(false);
  useEffect(() => {
    if (!hovered) return;
    document.body.style.cursor = 'pointer';
    return () => {
      document.body.style.cursor = '';
    };
  }, [hovered]);
  // rama din fata a compartimentului ales, groasa cat sa se vada la orice marime a piesei
  const frame = useMemo(() => (active ? zoneFrame(box.w, box.h, line) : null), [active, box.w, box.h, line]);
  useEffect(() => () => frame?.dispose(), [frame]);
  return (
    <group position={[box.x, box.y, box.z]} userData={{ editorOnly: true }}>
      {/* neatinsa nu se deseneaza deloc; apasarea o simte la fel (raza nu se uita la `visible`) */}
      <mesh
        visible={active || hovered}
        onClick={(e) => {
          e.stopPropagation();
          if (e.delta <= 3) onClick?.({ col: box.col, zone: box.zone });
        }}
        onPointerOver={(e) => {
          e.stopPropagation();
          setHovered(true);
        }}
        onPointerOut={() => setHovered(false)}
      >
        <boxGeometry args={[box.w, box.h, box.d]} />
        <meshBasicMaterial
          color={HIGHLIGHT_COLOR}
          transparent
          opacity={active ? 0.22 : 0.12}
          depthWrite={false}
        />
      </mesh>
      {/* vizibila si prin fronturi: alegerea se citeste clar */}
      {frame && (
        <mesh geometry={frame} position={[0, 0, box.d / 2]} renderOrder={10} raycast={() => null}>
          <meshBasicMaterial color={HIGHLIGHT_COLOR} transparent opacity={0.95} depthTest={false} side={DoubleSide} toneMapped={false} />
        </mesh>
      )}
    </group>
  );
}
