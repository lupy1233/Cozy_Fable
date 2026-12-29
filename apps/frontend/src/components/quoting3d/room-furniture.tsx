'use client';

import type { SceneViewMaterial } from '@marketplace/pricing';
import { useEffect, useMemo, type RefObject } from 'react';
import type { RoomLook } from '@/components/production3d/room-boards';
import { fromOffer, type SettledRoom } from '@/components/production3d/room-offer';
import { RoomFlights, type RoomFlightsProps } from '@/components/production3d/room-flights';
import { RoomScene } from '@/components/production3d/room-scene';
import { RoomStage } from '@/components/production3d/room-stage';

/* Mobila camerei in oferta si in planificator: placile din vederea compacta, desenate de RoomScene (aceeasi clasa ca in
   Productie). Alegerea unui corp, numerele si desfacerea sunt optionale: fara ele e doar o imagine care se roteste. */

/* conturul corpului ales: nucul din tema clientului */
const ACCENT = '#8a5a3c';

/** corpul ales = indicele lui in `fromOffer(...).cabinets` */
export interface RoomChoice { selected: number | null; isolate: boolean; onSelect?: (cabinet: number | null) => void }

export function RoomFurniture({ room, materials, look, apart = 0, choice, labels, flight }: {
  room: SettledRoom; materials: SceneViewMaterial[]; look: (m: SceneViewMaterial) => RoomLook; apart?: number; choice?: RoomChoice;
  /** stratul HTML cu numerele corpurilor (vezi RoomStage) */
  labels?: RefObject<HTMLElement | null>;
  /** privirea se apropie de corpul ramas singur; lipsa = ramane unde e */
  flight?: Pick<RoomFlightsProps, 'plan' | 'preset' | 'nonce'>;
}) {
  const scene = useMemo(() => new RoomScene(fromOffer(room, materials, look)), [room, materials, look]);
  useEffect(() => () => scene.dispose(), [scene]);
  const selected = choice?.selected ?? null, isolate = !!choice?.isolate && selected !== null;
  return (
    <>
      <RoomStage scene={scene} pose={{ apart, open: 0 }} look={{ selected, isolate, accent: ACCENT }} onPick={choice?.onSelect} labels={labels} />
      {flight && <RoomFlights scene={scene} {...flight} apart={apart} cabinet={isolate ? selected : null} />}
    </>
  );
}
