'use client';

import type { StudioOpening, StudioRoom } from '@marketplace/shared';
import { useThree } from '@react-three/fiber';
import { useLayoutEffect, useMemo, useRef } from 'react';
import type { AmbientLight, Color, DirectionalLight, Group, HemisphereLight, Light, Object3D } from 'three';
import { RoomRig, STUDIO_LAMP, type RoomRigProps } from '../configurator/piece3d/showroom-rig';
import { CEILING_LAMP, DAYLIGHT, lampFrom, type Daytime, type Tone } from './daylight';
import { sunDirection } from './room-specs';

/* Lumina camerei din Studio: RoomRig, dinspre ferestre. La alta ora, aceleasi lampi primesc alta culoare si alta tarie; RoomRig
   ramane singurul loc in care se regleaza lumina de zi. */

/* ce a dat RoomRig fiecarei lampi si ce am pus noi: daca o schimba el intre timp (camera a primit o fereastra), pornim de la noua valoare */
interface Given { strength: number; ours: number; color: Color; ground?: Color }
const given = new WeakMap<Light, Given>();

function paint(light: Light, tone: Tone | undefined) {
  const hemisphere = (light as HemisphereLight).isHemisphereLight ? (light as HemisphereLight) : null;
  const was = given.get(light) ?? { strength: light.intensity, ours: light.intensity, color: light.color.clone(), ground: hemisphere?.groundColor.clone() };
  if (light.intensity !== was.ours) was.strength = light.intensity;
  light.intensity = was.ours = was.strength * (tone?.strength ?? 1);
  if (tone) light.color.set(tone.color); else light.color.copy(was.color);
  if (hemisphere && was.ground) { if (tone?.ground) hemisphere.groundColor.set(tone.ground); else hemisphere.groundColor.copy(was.ground); }
  given.set(light, was);
}

/** aceleasi lampi, la ora ceruta */
export function paintLights(root: Object3D, daytime: Daytime): void {
  const { tones } = DAYLIGHT[daytime];
  root.traverse((o) => {
    if ((o as AmbientLight).isAmbientLight) paint(o as Light, tones?.ambient);
    else if ((o as HemisphereLight).isHemisphereLight) paint(o as Light, tones?.sky);
    else if ((o as DirectionalLight).isDirectionalLight) paint(o as Light, o.castShadow ? tones?.lamp : tones?.fill);
  });
}

export function RoomLight({ room, openings, daytime, ...rig }: { room: StudioRoom; openings: readonly StudioOpening[]; daytime: Daytime } & Pick<RoomRigProps, 'shadowSize' | 'softness' | 'floorKey' | 'floorLive'>) {
  const group = useRef<Group>(null);
  const invalidate = useThree((s) => s.invalidate);
  const sun = useMemo(() => sunDirection(openings), [openings]);
  const from = useMemo(() => lampFrom(daytime, sun, STUDIO_LAMP), [daytime, sun]);
  // dupa fiecare desenare: RoomRig poate da alta tarie lampilor cand camera primeste sau pierde o fereastra
  useLayoutEffect(() => {
    if (group.current) paintLights(group.current, daytime);
    invalidate();
  });
  return (
    <group ref={group}>
      <RoomRig width={room.widthM} depth={room.depthM} height={room.wallHeightM} sun={daytime === 'day' ? sun : null} from={from} {...rig} />
      {/* ziua e doar stinsa: o lampa adaugata sau scoasa ar pune placa video sa pregateasca din nou toate materialele */}
      <pointLight position={[0, room.wallHeightM - CEILING_LAMP.below, 0]} color={CEILING_LAMP.color} intensity={daytime === 'evening' ? CEILING_LAMP.strength : 0} distance={CEILING_LAMP.reach} decay={2} />
    </group>
  );
}
