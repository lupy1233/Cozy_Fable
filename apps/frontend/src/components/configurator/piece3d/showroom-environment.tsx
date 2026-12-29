'use client';

import { useThree } from '@react-three/fiber';
import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useState, type ReactNode } from 'react';
import { NeutralToneMapping, type Texture } from 'three';
import { PIECE, ROOM } from './showroom-gloss';
import { lightStudio } from './showroom-studio';

// Studioul foto comun tuturor ecranelor 3D: reflexii si lumina de fond generate local (fara HDR extern sau request-uri),
// fibra lemnului si acelasi ton de imagine. Fiecare canvas are resursele lui si le elibereaza la inchidere.
const LightingContext = createContext<{ map: Texture | null; intensity: number; overview: boolean }>({ map: null, intensity: 0, overview: false });
export const useShowroomLighting = () => useContext(LightingContext);

// Fara `intensity` si `exposure` = valorile unei camere luminate de RoomRig. Cine da doar `intensity` are lampile lui (configuratorul).
export function ShowroomEnvironment({ intensity: own, exposure = own === undefined ? ROOM.exposure : PIECE.exposure, overview = false, children }: { intensity?: number; exposure?: number; overview?: boolean; children?: ReactNode }) {
  const { gl, scene, invalidate } = useThree(), intensity = own ?? ROOM.reflections;
  const [map, setMap] = useState<Texture | null>(null);
  // placa video poate pierde contextul (telefonul in fundal, Quick Look): imaginile desenate se refac la intoarcere
  const [life, setLife] = useState(0);
  useEffect(() => {
    const el = gl.domElement, again = () => setLife((n) => n + 1);
    el.addEventListener('webglcontextrestored', again);
    return () => el.removeEventListener('webglcontextrestored', again);
  }, [gl]);
  // inaintea primului cadru: mobila nu apare o clipa fara lumina
  useLayoutEffect(() => {
    const studio = lightStudio(gl);
    scene.environment = studio.environment;
    setMap(studio.environment);
    invalidate();
    return () => {
      if (scene.environment === studio.environment) scene.environment = null;
      studio.dispose();
    };
  }, [gl, scene, invalidate, life]);
  useLayoutEffect(() => { scene.environmentIntensity = intensity; invalidate(); }, [scene, intensity, invalidate]);
  // expunerea se da numai aici: pusa si in `gl` pe Canvas, ar fi scrisa la loc la fiecare randare a paginii
  useLayoutEffect(() => { gl.toneMapping = NeutralToneMapping; gl.toneMappingExposure = exposure; invalidate(); }, [gl, exposure, invalidate]);
  const value = useMemo(() => ({ map, intensity, overview }), [map, intensity, overview]);
  return <LightingContext.Provider value={value}>{children}</LightingContext.Provider>;
}
