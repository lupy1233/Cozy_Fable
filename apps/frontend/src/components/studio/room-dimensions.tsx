'use client';

import { Html, Line } from '@react-three/drei';
import {
  openingSize,
  placementHalfExtents,
  type StudioOpening,
  type StudioPiece,
  type StudioPlacement,
  type StudioRoom,
} from '@marketplace/shared';
import { wallLength } from '@/stores/studio-store';
import type { SnapGuide } from './placement-magnet';

const cm = (v: number) => `${Math.round(v * 100)} cm`;
const LABEL: React.CSSProperties = {
  background: 'rgba(247,243,236,0.94)',
  border: '1px solid rgba(122,86,56,0.35)',
  borderRadius: '999px',
  padding: '1px 7px',
  fontSize: '12px',
  fontVariantNumeric: 'tabular-nums',
  color: '#5b4632',
  whiteSpace: 'nowrap',
};

// Linia subtire care arata de ce s-a lipit piesa: muchia sau axa comuna cu vecinul, cu fereastra, cu peretele.
export function SnapGuides({ guides }: { guides: readonly SnapGuide[] }) {
  return (
    <group>
      {guides.map((g, i) => (
        <Line key={i} points={[[g.from.x, 0.012, g.from.z], [g.to.x, 0.012, g.to.z]]} color="#c2622d" lineWidth={2} depthTest={false} renderOrder={5} />
      ))}
    </group>
  );
}

// Cotele live in timpul mutarii unei piese (stil Sims): linii pe podea de la
// muchiile piesei pana la pereti, cu distanta in cm pe fiecare — precizia de
// 1cm devine vizibila, nu doar simtita (feedback PO r2, itemul 1).
export function DragDimensions({
  placement,
  piece,
  room,
}: {
  placement: Pick<StudioPlacement, 'x' | 'z' | 'rotation'>;
  piece: StudioPiece;
  room: StudioRoom;
}) {
  const { hx, hz } = placementHalfExtents(piece.config, placement.rotation);
  const y = 0.02;
  const rails: { from: [number, number, number]; to: [number, number, number]; dist: number }[] = [
    {
      from: [-room.widthM / 2, y, placement.z],
      to: [placement.x - hx, y, placement.z],
      dist: placement.x - hx + room.widthM / 2,
    },
    {
      from: [placement.x + hx, y, placement.z],
      to: [room.widthM / 2, y, placement.z],
      dist: room.widthM / 2 - (placement.x + hx),
    },
    {
      from: [placement.x, y, -room.depthM / 2],
      to: [placement.x, y, placement.z - hz],
      dist: placement.z - hz + room.depthM / 2,
    },
    {
      from: [placement.x, y, placement.z + hz],
      to: [placement.x, y, room.depthM / 2],
      dist: room.depthM / 2 - (placement.z + hz),
    },
  ];
  return (
    <group>
      {rails
        .filter((r) => r.dist > 0.015)
        .map((r, i) => (
          <group key={i}>
            <Line points={[r.from, r.to]} color="#7a5638" lineWidth={1.5} dashed dashSize={0.06} gapSize={0.04} />
            <Html
              center
              zIndexRange={[5, 0]}
              position={[(r.from[0] + r.to[0]) / 2, 0.05, (r.from[2] + r.to[2]) / 2]}
              style={{ pointerEvents: 'none' }}
            >
              <span style={LABEL}>{cm(r.dist)}</span>
            </Html>
          </group>
        ))}
    </group>
  );
}

// Cotele live ale unui gol tras de-a lungul peretelui: distantele de la
// muchiile lui pana la capetele peretelui, la inaltimea golului (feedback PO
// r5 — aceeasi plansa ca la piese, pe verticala peretelui).
export function OpeningDragDimensions({ opening, room }: { opening: StudioOpening; room: StudioRoom }) {
  const size = openingSize(opening);
  const L = wallLength(room, opening.wall);
  const y = size.sill + size.h / 2;
  // pozitia 3D a unui punct de pe axa peretelui, usor desprins de perete
  const at = (along: number): [number, number, number] => {
    switch (opening.wall) {
      case 'N':
        return [along, y, -room.depthM / 2 + 0.03];
      case 'S':
        return [along, y, room.depthM / 2 - 0.03];
      case 'E':
        return [room.widthM / 2 - 0.03, y, along];
      default:
        return [-room.widthM / 2 + 0.03, y, along];
    }
  };
  const rails = [
    { from: at(-L / 2), to: at(opening.offset - size.w / 2), dist: opening.offset - size.w / 2 + L / 2 },
    { from: at(opening.offset + size.w / 2), to: at(L / 2), dist: L / 2 - (opening.offset + size.w / 2) },
  ];
  return (
    <group>
      {rails
        .filter((r) => r.dist > 0.015)
        .map((r, i) => (
          <group key={i}>
            <Line points={[r.from, r.to]} color="#7a5638" lineWidth={1.5} dashed dashSize={0.06} gapSize={0.04} />
            <Html
              center
              zIndexRange={[5, 0]}
              position={[
                (r.from[0] + r.to[0]) / 2,
                y + 0.06,
                (r.from[2] + r.to[2]) / 2,
              ]}
              style={{ pointerEvents: 'none' }}
            >
              <span style={LABEL}>{cm(r.dist)}</span>
            </Html>
          </group>
        ))}
    </group>
  );
}
