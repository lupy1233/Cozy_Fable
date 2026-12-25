import { SCENE_NEUTRAL_COLORS, type SceneVisuals } from '@marketplace/pricing';
import { Color, DoubleSide, FrontSide, MeshStandardMaterial, type Side, Vector2, Vector3, Vector4 } from 'three';
import { GROUP_COLORS, type GroupId } from './legend';
import type { Part } from './viewer-model';

/* Productie — materialele vizualizatorului. Un singur program pentru toate placile: culoarea, luciul si fibra vin din
   catalog, iar muchiile, cantul de 2 mm, conturul piesei alese si taietura sectiunii se deseneaza in shader, din
   coordonatele in mm ale fetei (aFace). Asa nu exista linii separate si conturul are aceeasi grosime la orice zoom. */

export type ColorMode = 'MATERIAL' | 'MACHINING' | 'PARTS';
export interface BoardLook { color: string; core: string; roughness: number; grain: boolean; glass: boolean }

const GLOSS = { MATTE: 0.72, SATIN: 0.46, GLOSS: 0.16 } as const;
/* miezul placii: muchia fara cant, gaurile si taietura */
const CORE: Record<string, string> = { pal: '#c8a678', mdf: '#b08a5c', pfl: '#8d6b48', sticla: '#8fb8ab' };
/* aceleasi culori neutre ca in 3D-ul ofertei: catalogul fara culoare nu primeste una inventata */
const NEUTRAL: Record<string, string> = { pal: SCENE_NEUTRAL_COLORS.PAL, mdf: SCENE_NEUTRAL_COLORS.MDF, pfl: SCENE_NEUTRAL_COLORS.BACK, sticla: SCENE_NEUTRAL_COLORS.GLASS };
/* culorile modului „Piese”: tonuri deschise, destul de diferite intre vecine */
const TINTS = ['#e8b48a', '#9fc3a4', '#a9bfe3', '#e9d38a', '#d5a6c4', '#8fcbc9', '#c9b299', '#b9aee0', '#c5d58c', '#eaa59b', '#98b7c9', '#dcc4a0'];

export function boardLook(part: Pick<Part, 'materialId' | 'materialKind' | 'mat'>, visuals?: SceneVisuals): BoardLook {
  const v = part.materialId ? visuals?.[part.materialId] : undefined;
  const kind = part.mat === 'sticla' || v?.kind === 'GLASS' ? 'sticla' : part.mat === 'pfl' ? 'pfl' : part.materialKind === 'mdf' || v?.kind === 'MDF' ? 'mdf' : 'pal';
  return { color: v?.color ?? NEUTRAL[kind], core: CORE[kind], roughness: v?.gloss ? GLOSS[v.gloss] : kind === 'sticla' ? 0.08 : GLOSS.MATTE, grain: !!v?.grain && kind !== 'sticla', glass: kind === 'sticla' };
}
export const partTint = (index: number): string => TINTS[index % TINTS.length];

type Uniform<T> = { value: T };
export interface BoardUniforms {
  uCore: Uniform<Color>; uAccent: Uniform<Color>; uGrain: Uniform<number>; uOffset: Uniform<Vector2>;
  /** opacitatea fetei si a liniei */
  uAlpha: Uniform<Vector2>;
  /** grosimea liniei (px) si taria ei */
  uLine: Uniform<Vector2>;
  /** 0 = obisnuit, 1 = sub cursor, 2 = ales */
  uState: Uniform<number>;
  /** gaurile din placa: 0 = nu se deseneaza aici (modul „Prelucrari” le are separat) */
  uBores: Uniform<number>;
  uCut: Uniform<number>;
  /** umbra din colturi (shade.ts): laturile fetei A si B, adancimea in corp, fetele dinauntru, taria */
  uRawBack: Uniform<number>;
  uShadeA: Uniform<Vector4>; uShadeB: Uniform<Vector4>; uDeep: Uniform<Vector3>; uInside: Uniform<Vector2>; uShade: Uniform<number>;
}
export type BoardMaterial = MeshStandardMaterial & { userData: { uniforms: BoardUniforms } };

const VERTEX_PARS = /* glsl */ `
attribute vec4 aFace; attribute vec4 aInfo;
varying vec4 vFace; varying vec4 vInfo; varying vec3 vBoard; varying vec3 vBoardN;`;
const VERTEX_MAIN = /* glsl */ `
vFace = aFace; vInfo = aInfo; vBoard = position; vBoardN = normal;`;
const FRAGMENT_PARS = /* glsl */ `
varying vec4 vFace; varying vec4 vInfo; varying vec3 vBoard; varying vec3 vBoardN;
float cvHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float cvNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(cvHash(i), cvHash(i + vec2(1.0, 0.0)), f.x), mix(cvHash(i + vec2(0.0, 1.0)), cvHash(i + vec2(1.0, 1.0)), f.x), f.y);
}`;

/* conturul fetei: distanta pana la cea mai apropiata latura, in pixeli; se stinge cand fata e prea mica pe ecran */
const EDGE_LINE = /* glsl */ `
  vec2 cvPx = max(fwidth(vFace.xy), vec2(1e-4));
  vec2 cvDist = min(vFace.xy, vFace.zw - vFace.xy) / cvPx;
  vec2 cvSize = vFace.zw / cvPx;
  float cvEdge = 1.0 - smoothstep(uLine.x - 0.5, uLine.x + 0.5, min(cvDist.x, cvDist.y));
  cvEdge *= smoothstep(1.5, 6.0, min(cvSize.x, cvSize.y));`;

export function createBoardMaterial(): BoardMaterial {
  const uniforms: BoardUniforms = {
    uCore: { value: new Color(CORE.pal) }, uAccent: { value: new Color('#e2662e') }, uGrain: { value: 0 }, uOffset: { value: new Vector2() }, uAlpha: { value: new Vector2(1, 1) },
    uLine: { value: new Vector2(0.8, 0.5) }, uState: { value: 0 }, uBores: { value: 1 }, uCut: { value: 0 }, uRawBack: { value: 0 },
    uShadeA: { value: new Vector4() }, uShadeB: { value: new Vector4() }, uDeep: { value: new Vector3() }, uInside: { value: new Vector2() }, uShade: { value: 0 },
  };
  const m = new MeshStandardMaterial({ metalness: 0, roughness: 0.6 }) as BoardMaterial;
  m.userData.uniforms = uniforms;
  m.customProgramCacheKey = () => 'production-board-v3';
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>${VERTEX_PARS}`).replace('#include <begin_vertex>', `#include <begin_vertex>${VERTEX_MAIN}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>${FRAGMENT_PARS}
uniform vec3 uCore; uniform vec3 uAccent; uniform float uGrain; uniform vec2 uOffset; uniform vec2 uAlpha; uniform vec2 uLine; uniform float uState; uniform float uBores; uniform float uCut; uniform float uRawBack;
uniform vec4 uShadeA; uniform vec4 uShadeB; uniform vec3 uDeep; uniform vec2 uInside; uniform float uShade;`)
      .replace('#include <color_fragment>', /* glsl */ `
float cvZone = vInfo.x;
float cvLine = 0.0;
if (cvZone > 2.5) {
  if (uBores < 0.5) discard;
  /* gaura: miezul placii, tot mai umbrit spre fund, cu buza inchisa la culoare */
  float t = clamp(vFace.x / max(vFace.y, 0.001), 0.0, 1.0);
  float rim = 1.0 - smoothstep(0.4, 1.6, vFace.x / max(fwidth(vFace.x), 1e-4));
  diffuseColor.rgb = uCore * mix(0.62, 0.2, sqrt(t)) * (1.0 - 0.45 * rim);
} else {
  ${EDGE_LINE}
  cvLine = cvEdge;
  if (cvZone > 1.5 || (uRawBack > 0.5 && cvZone < 0.5 && vBoardN.z < 0.0)) {
    diffuseColor.rgb = uCore * (0.88 + 0.24 * cvNoise(vBoard.xy * 900.0 + vBoard.z * 700.0));
  } else {
    if (uGrain > 0.5) {
      vec2 wood = (abs(vBoardN.x) > 0.8 ? vBoard.yz : vec2(abs(vBoardN.y) > abs(vBoardN.z) ? vBoard.z : vBoard.y, vBoard.x)) + uOffset;
      float broad = cvNoise(wood * vec2(11.0, 0.9));
      float fiber = wood.x * 195.0 + broad * 8.0 + cvNoise(wood * vec2(28.0, 3.0)) * 2.0;
      float seen = 1.0 - smoothstep(0.45, 2.5, fwidth(fiber));
      float streak = sin(fiber) * 0.55 + sin(fiber * 2.17 + 1.3) * 0.22;
      float pore = cvNoise(wood * vec2(340.0, 24.0));
      float poreSeen = 1.0 - smoothstep(0.3, 1.5, length(fwidth(wood * vec2(340.0, 24.0))));
      float band = cvNoise(wood * vec2(46.0, 1.3));
      diffuseColor.rgb *= 0.9 + broad * 0.1 + (band - 0.5) * 0.12 + streak * 0.045 * seen + (pore - 0.5) * 0.09 * poreSeen;
    }
    if (cvZone < 0.5 && vInfo.y > 0.5) {
      /* cantul gros: 2 mm de contur, putin mai deschis */
      int mask = int(vInfo.y + 0.5);
      float band = 1e6;
      if ((mask & 1) != 0) band = min(band, vFace.x);
      if ((mask & 2) != 0) band = min(band, vFace.z - vFace.x);
      if ((mask & 4) != 0) band = min(band, vFace.y);
      if ((mask & 8) != 0) band = min(band, vFace.w - vFace.y);
      float w = max(cvPx.x, cvPx.y);
      diffuseColor.rgb = mix(diffuseColor.rgb, mix(diffuseColor.rgb, vec3(1.0), 0.32), 1.0 - smoothstep(2.0 - w * 0.5, 2.0 + w * 0.5, band));
      cvLine = max(cvLine, 0.35 * (1.0 - smoothstep(0.4, 1.0, abs(band - 2.0) / w)) * smoothstep(1.2, 3.0, 2.0 / w));
    }
  }
  if (cvZone < 0.5 && uShade > 0.001) {
    bool inner = vBoardN.z > 0.0;
    vec2 at = vBoard.xy * 1000.0;
    vec4 near = (inner ? uShadeA : uShadeB) * exp(-max(vec4(at.x, vFace.z - at.x, at.y, vFace.w - at.y), 0.0) / 42.0);
    vec4 dim = 1.0 - 0.3 * near;
    float deep = clamp(uDeep.x * at.x + uDeep.y * at.y + uDeep.z, 0.0, 1.0);
    diffuseColor.rgb *= mix(1.0, dim.x * dim.y * dim.z * dim.w * (1.0 - (inner ? uInside.x : uInside.y) * 0.34 * (1.0 - deep)), uShade);
  }
  vec3 cvInk = diffuseColor.rgb * 0.34;
  diffuseColor.rgb = mix(diffuseColor.rgb, cvInk, cvLine * uLine.y);
}
diffuseColor.a = mix(uAlpha.x, uAlpha.y, cvLine);
if (!gl_FrontFacing) diffuseColor.a *= 0.7;`)
      .replace('#include <emissivemap_fragment>', /* glsl */ `#include <emissivemap_fragment>
if (uState > 0.5) {
  float strong = step(1.5, uState);
  /* sub cursor: doar putin mai deschis, ca sa nu para alt material; aleasa: si o urma din culoarea de accent */
  totalEmissiveRadiance += mix(vec3(0.03) + diffuseColor.rgb * 0.05, uAccent * 0.055, strong) + uAccent * cvLine * mix(0.3, 1.0, strong);
  diffuseColor.rgb *= 1.0 - cvLine * strong * 0.9;
}`)
      .replace('#include <opaque_fragment>', /* glsl */ `
if (uCut > 0.5 && !gl_FrontFacing) {
  /* taietura: spatele fetelor se vede doar prin planul de sectiune, deci placa pare plina; hasura la 45 de grade */
  float h = fract((gl_FragCoord.x + gl_FragCoord.y) / 7.0);
  outgoingLight = uCore * (0.8 - (uCut > 1.5 ? 0.22 : 0.0) * smoothstep(0.0, 0.18, h) * (1.0 - smoothstep(0.22, 0.4, h)));
  diffuseColor.a = 1.0;
}
#include <opaque_fragment>`);
  };
  return m;
}

/* gaurile colorate din modul „Prelucrari”: culoarea si vizibilitatea dupa felul prelucrarii */
export interface BoreUniforms { uColors: Uniform<Color[]>; uShown: Uniform<number[]> }
export type BoreMaterial = MeshStandardMaterial & { userData: { uniforms: BoreUniforms } };
export function createBoreMaterial(purposes: readonly GroupId[]): BoreMaterial {
  const uniforms: BoreUniforms = { uColors: { value: purposes.map((g) => new Color(GROUP_COLORS[g])) }, uShown: { value: purposes.map(() => 1) } };
  const m = new MeshStandardMaterial({ metalness: 0, roughness: 0.55, side: DoubleSide }) as BoreMaterial;
  m.userData.uniforms = uniforms;
  m.customProgramCacheKey = () => `production-bore-v1-${purposes.length}`;
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nattribute vec4 aFace; attribute vec4 aInfo; varying vec2 vDepth; varying vec3 vTint;\nuniform vec3 uColors[${purposes.length}]; uniform float uShown[${purposes.length}];`)
      .replace('#include <project_vertex>', `#include <project_vertex>\nint cvKind = clamp(int(aInfo.z + 0.5), 0, ${purposes.length - 1});\nvDepth = aFace.xy; vTint = uColors[cvKind];\nif (uShown[cvKind] < 0.5) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vDepth; varying vec3 vTint;')
      .replace('#include <color_fragment>', `float cvRim = 1.0 - smoothstep(0.6, 1.8, vDepth.x / max(fwidth(vDepth.x), 1e-4));
diffuseColor.rgb = vTint * mix(1.0, 0.72, clamp(vDepth.x / max(vDepth.y, 0.001), 0.0, 1.0)) * (1.0 - 0.45 * cvRim) * (gl_FrontFacing ? 0.72 : 1.0);`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vTint * 0.16;');
  };
  return m;
}

/* feroneria: culoarea vine din varfuri; in modul „Prelucrari” primeste culoarea grupei */
export interface HardwareUniforms { uTint: Uniform<Color>; uTintMix: Uniform<number>; uPale: Uniform<number>; uCutMetal: Uniform<number> }
export type HardwareMaterial = MeshStandardMaterial & { userData: { uniforms: HardwareUniforms } };
export function createHardwareMaterial(group: GroupId): HardwareMaterial {
  const uniforms: HardwareUniforms = { uTint: { value: new Color(GROUP_COLORS[group]) }, uTintMix: { value: 0 }, uPale: { value: 0 }, uCutMetal: { value: 0 } };
  const m = new MeshStandardMaterial({ vertexColors: true, metalness: 1, roughness: 0.34, envMapIntensity: 1.9 }) as HardwareMaterial;
  m.userData.uniforms = uniforms;
  m.customProgramCacheKey = () => 'production-hardware-v1';
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute float aMetal; varying float vMetal;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvMetal = aMetal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vMetal; uniform vec3 uTint; uniform float uTintMix; uniform float uPale; uniform float uCutMetal;')
      .replace('#include <color_fragment>', `#include <color_fragment>
float cvLum = dot(diffuseColor.rgb, vec3(0.333));
diffuseColor.rgb = mix(diffuseColor.rgb, uTint * (0.55 + 0.65 * cvLum), uTintMix);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.85, 0.82), uPale);`)
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor *= vMetal * (1.0 - 0.75 * uTintMix) * (1.0 - 0.8 * uPale);\nroughnessFactor = mix(roughnessFactor, 0.55, max(1.0 - vMetal, uTintMix));')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += uTint * 0.12 * uTintMix;')
      .replace('#include <opaque_fragment>', 'if (uCutMetal > 0.5 && !gl_FrontFacing) outgoingLight = diffuseColor.rgb * 0.45;\n#include <opaque_fragment>');
  };
  return m;
}

/** transparenta si fetele desenate se schimba doar cand e nevoie (altfel three recompileaza degeaba) */
export function setSurface(m: MeshStandardMaterial, transparent: boolean, side: Side): void {
  if (m.transparent !== transparent || m.side !== side) { m.transparent = transparent; m.side = side; m.needsUpdate = true; }
  m.depthWrite = !transparent;
}
export { DoubleSide, FrontSide };
