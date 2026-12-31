'use client';

import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { DirectionalLight } from 'three';
import { ShowroomContactShadow } from './showroom-contact-shadow';
import { LAMP_COLOR } from './showroom-gloss';

/* Lumina unei camere intregi, aceeasi in planificator, in oferta clientului, in Studio si la firma: un decor nu isi schimba
   culoarea de la un ecran la altul. Lumina de fond vine din studioul foto (ShowroomEnvironment); aici sunt cerul, lampa mare
   care face umbra, o lumina slaba din partea opusa si umbra moale de sub mobila. Se regleaza numai aici. */

/* dinspre ce parte bate lampa cand camera nu are ferestre: din fata, putin din dreapta, destul de jos ca blatul si podeaua sa nu
   iasa mai deschise decat decorul lor, iar umbrele mobilei sa cada pe pereti */
const LAMP_FROM = [0.7, 0.62, 1] as const;
/** in Studio mobila e des deschisa si se priveste de sus: fara ferestre, lampa sta mai sus si mai in lateral, ca dulapurile sa aiba
    adancime. Si mai in lateral ar iesi fronturile mai inchise decat pe celelalte ecrane */
export const STUDIO_LAMP = [0.9, 0.95, 0.75] as const;
/* soarele de la ferestre coboara la 37 de grade, ca petele de lumina de pe podea (room-specs.ts) */
const SUN_RISE = Math.tan((37 * Math.PI) / 180);
const AMBIENT = 0.5, BOUNCE = 1, LAMP = 1.75;
/* peretii din partea opusa intorc lumina: doua umpleri slabe, rasfirate la 50 de grade, ca fronturile de pe orice perete sa ramana citibile.
   Langa ferestre vin aproape orizontal: de sus ar lumina mai mult podeaua decat mobila */
const FILL = { strength: 0.35, rise: 0.5 }, FILL_SUN = { strength: 0.95, rise: 0.12 }, SPREAD = (50 * Math.PI) / 180;
/* lumina intoarsa de podea si de pereti: mai multa de jos decat de sus, altfel blaturile si podeaua ies mai deschise decat decorul lor */
const FROM_ABOVE = '#bdb9b2', FROM_BELOW = '#f5eee4';

/** cheia umbrelor: alt sir de fiecare data cand se schimba continutul */
export function useContentKey(...content: unknown[]): string {
  const state = useRef({ content, n: 0 });
  if (content.length !== state.current.content.length || content.some((x, i) => x !== state.current.content[i])) state.current = { content, n: state.current.n + 1 };
  return String(state.current.n);
}

export interface RoomRigProps {
  /** mijlocul podelei (x, z) si marimile camerei, in metri */
  center?: readonly [number, number]; width: number; depth: number; height: number;
  /** directia orizontala in care merge lumina ferestrelor (sunDirection); lipsa = lampa */
  sun?: { x: number; z: number } | null;
  /** locul lampii fata de mijlocul camerei cand nu sunt ferestre */
  from?: readonly [number, number, number];
  shadows?: boolean; shadowSize?: number; softness?: number;
  /** cheia continutului: cand se schimba, umbrele se redeseneaza o data (rotirea vederii le refoloseste). Lipsa = le tine apelantul */
  cacheKey?: string;
  /** umbra moale de sub mobila: cheia dupa care se redeseneaza; lipsa = fara ea */
  floorKey?: string;
  /** cat timp intoarce true, umbra de sub mobila se redeseneaza la fiecare cadru (o piesa trasa) */
  floorLive?: () => boolean;
  /** inaltimea la care sta umbra, putin peste podea */
  floorY?: number;
}

export function RoomRig({ center = [0, 0], width, depth, height, sun, from = LAMP_FROM, shadows = true, shadowSize = 2048, softness = 5, cacheKey, floorKey, floorLive, floorY = 0.0015 }: RoomRigProps) {
  const lamp = useRef<DirectionalLight>(null), left = useRef<DirectionalLight>(null), right = useRef<DirectionalLight>(null);
  const gl = useThree((s) => s.gl), invalidate = useThree((s) => s.invalidate);
  /* browserul poate lua contextul grafic (telefonul in fundal, Quick Look) si il da inapoi gol: ce s-a desenat o singura data,
     harta umbrelor si umbra de pe podea, se deseneaza din nou */
  const [life, setLife] = useState(0);
  useEffect(() => {
    const el = gl.domElement, again = () => setLife((n) => n + 1);
    el.addEventListener('webglcontextrestored', again);
    return () => el.removeEventListener('webglcontextrestored', again);
  }, [gl]);
  const [cx, cz] = center, [fx, fy, fz] = sun ? [-sun.x, SUN_RISE, -sun.z] : from;
  /* cadrul umbrei urmeaza camera: aceeasi harta, umbre mai clare intr-o camera mica */
  const cached = cacheKey !== undefined;
  const reach = Math.hypot(width / 2, depth / 2, height * 0.6) + 0.3, floor = Math.max(width, depth) + 1.2, { strength, rise } = sun ? FILL_SUN : FILL;
  useLayoutEffect(() => {
    const l = lamp.current, fills = [left.current, right.current];
    if (!l || !fills[0] || !fills[1]) return;
    const n = Math.hypot(fx, fy, fz) || 1, far = reach * 2 + 1, aim = height * 0.35;
    l.position.set(cx + (fx / n) * far, aim + (fy / n) * far, cz + (fz / n) * far);
    fills.forEach((f, i) => { const a = Math.atan2(-fx, -fz) + (i ? SPREAD : -SPREAD); f!.position.set(cx + Math.sin(a) * far, aim + far * rise, cz + Math.cos(a) * far); });
    for (const x of [l, ...fills]) { x!.target.position.set(cx, aim, cz); x!.target.updateMatrixWorld(); }
    const c = l.shadow.camera;
    c.left = c.bottom = -reach; c.right = c.top = reach; c.near = Math.max(0.1, far - reach - 0.5); c.far = far + reach + 0.5;
    c.updateProjectionMatrix();
    gl.shadowMap.needsUpdate = true;
    invalidate();
    /* alta marime a hartii de umbre inseamna alta lampa (cheia de mai jos): si ea trebuie pusa la locul ei */
  }, [gl, invalidate, cx, cz, fx, fy, fz, rise, reach, height, shadows, shadowSize]);
  useLayoutEffect(() => {
    if (!cached) return;
    gl.shadowMap.autoUpdate = false;
    return () => { gl.shadowMap.autoUpdate = true; };
  }, [gl, cached]);
  useEffect(() => { if (cached) { gl.shadowMap.needsUpdate = true; invalidate(); } }, [gl, invalidate, cached, cacheKey, life]);
  /* three trimite matricele instantelor o data pe cadru, iar desenarea umbrelor schimba numarul cadrului la jumatate: fara asta,
     cadrul de dupa o umbra ar arata mobila in locul vechi */
  useFrame(() => { gl.info.render.frame += 1; }, -10);
  return (
    <>
      <ambientLight intensity={AMBIENT} color="#fffdf9" />
      <hemisphereLight args={[FROM_ABOVE, FROM_BELOW, BOUNCE]} />
      <directionalLight ref={lamp} key={`${shadows}:${shadowSize}`} intensity={LAMP} color={LAMP_COLOR} castShadow={shadows} shadow-mapSize={[shadowSize, shadowSize]} shadow-radius={softness} shadow-bias={-0.0004} shadow-normalBias={0.02} />
      <directionalLight ref={left} intensity={strength} color="#fafaff" />
      <directionalLight ref={right} intensity={strength} color="#fafaff" />
      {floorKey !== undefined && (
        <ShowroomContactShadow dirtyKey={`${floorKey}|${life}`} live={floorLive} scale={floor} center={center} y={floorY} far={0.9} opacity={0.5} blur={1.7} resolution={512} color="#3a2a1c" />
      )}
    </>
  );
}
