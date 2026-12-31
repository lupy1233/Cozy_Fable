import { Color, MeshStandardMaterial } from 'three';
import { GLASS } from '@/components/configurator/piece3d/showroom-gloss';
import { programKey, SHOWROOM_PARS, woodUniform } from '@/components/configurator/piece3d/showroom-wood';
import type { RoomLook } from './room-boards';

/* Materialul camerei intregi: fiecare placa e o instanta a aceleiasi cutii de 1 × 1 × 1, iar marimea ei vine ca atribut. Din ea
   shaderul afla distanta pana la fiecare muchie, deci muchia rotunjita, rosturile, fibra si conturul arata ca la corpul
   detaliat (materials.ts), cu un singur apel de desen pe decor. */

/* pe instanta: iSize = lungime, latime, grosime (mm); iLook = ton, locul in imaginea lemnului (x, y), starea (1 sub cursor, 2 ales);
   iGap = rostul spre frontul vecin pe fiecare latura (mm, 0 = fara); iTint = culoarea care inlocuieste decorul si cat de mult */
const VERTEX_PARS = /* glsl */ `
attribute vec3 iSize; attribute vec4 iLook; attribute vec4 iGap; attribute vec4 iTint;
varying vec3 vPlace; varying vec3 vSide; varying vec3 vSize; varying vec4 vLook; varying vec4 vGap; varying vec4 vTint; varying vec3 vAxisU; varying vec3 vAxisV;`;
const VERTEX_MAIN = /* glsl */ `
vPlace = (position + 0.5) * iSize; vSide = normal; vSize = iSize; vLook = iLook; vTint = iTint; vGap = step(0.01, iGap);
/* frontul umple rostul pana la jumatate; ce iese din marimea lui se deseneaza inchis, deci prin rost nu se vede corpul luminat */
{ vec2 grow = vec2(position.x < 0.0 ? -iGap.x : iGap.y, position.y < 0.0 ? -iGap.z : iGap.w) * 0.5; vPlace.xy += grow; transformed.xy += grow / iSize.xy; }
vAxisU = normalMatrix * normalize(instanceMatrix[0].xyz); vAxisV = normalMatrix * normalize(instanceMatrix[1].xyz);`;
const FRAGMENT_PARS = /* glsl */ `
varying vec3 vPlace; varying vec3 vSide; varying vec3 vSize; varying vec4 vLook; varying vec4 vGap; varying vec4 vTint; varying vec3 vAxisU; varying vec3 vAxisV;
uniform float uGrain; uniform float uGlass; uniform float uPale; uniform float uLine; uniform float uEdge; uniform vec3 uAccent;
${SHOWROOM_PARS}
vec2 rmAt = vec2(0.0); vec2 rmSize = vec2(1.0); vec2 rmPx = vec2(1.0); float rmEdge = 0.0;`;
const COLOR = /* glsl */ `#include <color_fragment>
{
  vec3 side = abs(vSide);
  rmAt = side.z > 0.5 ? vPlace.xy : side.y > 0.5 ? vPlace.xz : vPlace.yz;
  rmSize = side.z > 0.5 ? vSize.xy : side.y > 0.5 ? vSize.xz : vSize.yz;
  rmPx = max(fwidth(rmAt), vec2(1e-4));
  vec2 away = min(rmAt, rmSize - rmAt) / rmPx, wide = rmSize / rmPx;
  rmEdge = (1.0 - smoothstep(uLine - 0.5, uLine + 0.5, min(away.x, away.y))) * smoothstep(1.5, 6.0, min(wide.x, wide.y));
  if (uPale > 0.5) {
    diffuseColor = vec4(mix(diffuseColor.rgb, vec3(0.62, 0.55, 0.46), rmEdge), mix(0.1, 0.42, rmEdge));
  } else {
    diffuseColor.rgb *= srTone(vLook.x);
    if (uGrain > 0.5 && vTint.a < 0.5) diffuseColor.rgb = srWoodColor(diffuseColor.rgb, (side.x > 0.5 ? vPlace.yz : vec2(side.y > 0.5 ? vPlace.z : vPlace.y, vPlace.x)) * 0.001 + vLook.yz);
    diffuseColor.rgb = mix(diffuseColor.rgb, vTint.rgb, vTint.a);
    /* inchis doar dincolo de laturile care au vecin: altfel marginile libere ale usii ar iesi punctate cu negru */
    vec4 shut = vGap * clamp(vec4(-rmAt.x, rmAt.x - rmSize.x, -rmAt.y, rmAt.y - rmSize.y) / rmPx.xxyy + 0.5, 0.0, 1.0);
    float gap = step(0.5, side.z) * max(max(shut.x, shut.y), max(shut.z, shut.w));
    diffuseColor.rgb *= side.z > 0.5 ? 1.0 - 0.42 * srJoint(rmAt, rmSize, rmPx, vGap) : 1.0 - 0.72 * srJointEdge(vSide, vGap);
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.16, gap);
  }
}`;
const NORMAL = /* glsl */ `#include <normal_fragment_maps>
{
  vec3 along = normalize(vAxisU), across = normalize(vAxisV), out3 = cross(along, across), side = abs(vSide);
  normal = srWoodNormal(normal, -vViewPosition);
  if (uEdge > 0.5) normal = srRoundEdge(normal, side.x > 0.5 ? across : along, side.z > 0.5 ? across : out3, rmAt, rmSize, rmPx, vec4(1.0));
}`;
const EMISSIVE = /* glsl */ `#include <emissivemap_fragment>
if (vLook.w > 0.5 && uPale < 0.5) {
  float strong = step(1.5, vLook.w);
  totalEmissiveRadiance += mix(vec3(0.03) + diffuseColor.rgb * 0.05, uAccent * 0.055, strong) + uAccent * rmEdge * mix(0.3, 1.0, strong);
  diffuseColor.rgb *= 1.0 - rmEdge * strong * 0.9;
}`;
const OPAQUE = /* glsl */ `
if (uGlass > 0.5 && uPale < 0.5) {
  float fresnel = 1.0 - clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0);
  diffuseColor.a = mix(${GLASS.front}, ${GLASS.side}, fresnel * fresnel * fresnel);
} else if (metalnessFactor < 0.5) {
  outgoingLight += SR_LIFT;
}
#include <opaque_fragment>`;
const KEY = programKey('room-box-v2', VERTEX_PARS, VERTEX_MAIN, FRAGMENT_PARS, COLOR, NORMAL, EMISSIVE, OPAQUE);

export interface RoomUniforms { uGrain: { value: number }; uGlass: { value: number }; uPale: { value: number }; uLine: { value: number }; uEdge: { value: number }; uAccent: { value: Color } }
export type RoomMaterial = MeshStandardMaterial & { userData: { uniforms: RoomUniforms } };

/* in camera nu are ce oglindi (decorul e o cutie goala): ca metal curat ar iesi o placa gri. Asa ramane deschisa si rece, ca o oglinda langa un perete luminat */
const MIRROR_SHEEN = 0.2;

/** `pale` = corpurile date la o parte: transparente, doar cu muchiile usor trasate */
export function createRoomMaterial(look: RoomLook, accent: Color, pale = false): RoomMaterial {
  const clear = look.glass || pale;
  const m = new MeshStandardMaterial({ color: pale ? '#efe8dc' : look.color, roughness: look.roughness, metalness: look.mirror ? MIRROR_SHEEN : look.metal ? 0.75 : 0, transparent: clear, depthWrite: !clear }) as RoomMaterial;
  const uniforms: RoomUniforms = { uGrain: { value: look.grain ? 1 : 0 }, uGlass: { value: look.glass ? 1 : 0 }, uPale: { value: pale ? 1 : 0 }, uLine: { value: pale ? 0.8 : 1.6 }, uEdge: { value: look.plain ? 0 : 1 }, uAccent: { value: accent } };
  m.userData.uniforms = uniforms;
  m.customProgramCacheKey = () => KEY;
  m.onBeforeCompile = (shader, renderer) => {
    Object.assign(shader.uniforms, uniforms, { uWood: woodUniform(renderer) });
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>${VERTEX_PARS}`).replace('#include <begin_vertex>', `#include <begin_vertex>${VERTEX_MAIN}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>${FRAGMENT_PARS}`)
      .replace('#include <color_fragment>', COLOR)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = srWoodRoughness(roughnessFactor);')
      .replace('#include <normal_fragment_maps>', NORMAL)
      .replace('#include <emissivemap_fragment>', EMISSIVE)
      .replace('#include <opaque_fragment>', OPAQUE);
  };
  return m;
}
