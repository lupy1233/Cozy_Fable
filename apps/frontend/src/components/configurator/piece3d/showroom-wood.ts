import {
  LinearFilter, LinearMipmapLinearFilter, Mesh, NoColorSpace, OrthographicCamera, PlaneGeometry, RepeatWrapping, RGBAFormat, ShaderMaterial, UnsignedByteType, WebGLRenderTarget,
  type Texture, type WebGLRenderer,
} from 'three';

/* Fibra lemnului, desenata o singura data de placa video: 0,64 m de-a curmezisul × 2,56 m in lungul fibrei, se repeta fara
   cusatura si are mipmap-uri (nu tremura la distanta). Niciun fisier, niciun calcul pe firul paginii.
   R = tonul, G = porii (relieful), B = variatia lenta. Aceleasi functii GLSL le folosesc placile din Productie, camera
   instantiata si materialul comun al configuratorului, deci acelasi decor are aceeasi fibra peste tot. */

export const WOOD_TILE_M = [0.64, 2.56] as const;
const WOOD_PX = 1024;
/* mediile imaginii, masurate dupa desenare (tonul se scade: altfel decorul s-ar departa de culoarea din catalog) */
const MEAN_TONE = 0.434, MEAN_RELIEF = 0.673;

const BAKE_FRAGMENT = /* glsl */ `
precision highp float;
varying vec2 vUv;
float hash(vec2 p) { p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x * 7.0 + p.y); }
/* zgomot care se repeta la fiecare "per" celule: imaginea se lipeste de ea insasi */
float noise(vec2 p, vec2 per) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  vec2 a = mod(i, per), b = mod(i + 1.0, per);
  return mix(mix(hash(a), hash(vec2(b.x, a.y)), f.x), mix(hash(vec2(a.x, b.y)), hash(b), f.x), f.y);
}
float fbm(vec2 uv, vec2 f) {
  float s = 0.0, w = 0.5;
  for (int k = 0; k < 4; k++) { s += w * noise(uv * f, f); f *= 2.0; w *= 0.5; }
  return s / 0.9375;
}
void main() {
  vec2 uv = vUv;
  float slow = fbm(uv, vec2(3.0, 1.0));
  float flow = fbm(uv + 0.37, vec2(3.0, 2.0));
  /* inelele anuale: 46 pe latimea imaginii (cam 14 mm), impinse de o curgere lenta, deci se largesc, se strang si se inchid in arcade lungi */
  float ring = uv.x * 46.0 + (flow - 0.5) * 17.0 + (slow - 0.5) * 9.0 + (noise(uv * vec2(30.0, 6.0), vec2(30.0, 6.0)) - 0.5) * 0.7;
  float s = fract(ring), late = smoothstep(0.2, 0.9, s) * (1.0 - smoothstep(0.93, 1.0, s));
  float strong = 0.25 + 0.75 * noise(vec2(floor(ring) * 0.61, 1.0), vec2(4096.0));
  float fibre = fbm(uv + 0.11, vec2(120.0, 5.0)), fine = noise(uv * vec2(512.0, 20.0), vec2(512.0, 20.0));
  float dash = noise(uv * vec2(400.0, 56.0), vec2(400.0, 56.0)) * 0.6 + noise(uv * vec2(512.0, 100.0) + 0.5, vec2(512.0, 100.0)) * 0.4;
  float pore = smoothstep(0.68, 0.82, dash) * (0.4 + 0.6 * (1.0 - smoothstep(0.0, 0.45, s)));
  float tone = 0.5 + (slow - 0.5) * 0.30 + (0.33 - late) * 0.22 * strong + (fibre - 0.5) * 0.40 + (fine - 0.5) * 0.12 - (pore - 0.07) * 0.28;
  float relief = 0.72 - pore * 0.6 + (fibre - 0.5) * 0.25 - late * 0.06;
  gl_FragColor = vec4(clamp(tone, 0.0, 1.0), clamp(relief, 0.0, 1.0), slow, 1.0);
}`;

type WoodUniform = { value: Texture | null };
/* fiecare placa video (canvas) are imaginea ei: doua ecrane 3D deschise odata nu isi amesteca texturile */
const wood = new WeakMap<WebGLRenderer, WoodUniform>();
/** uniforma `uWood` a acestui canvas; se leaga in `onBeforeCompile`, imaginea vine cand se aprinde studioul (ShowroomEnvironment) */
export function woodUniform(gl: WebGLRenderer | undefined): WoodUniform {
  if (!gl) return { value: null };
  let u = wood.get(gl);
  if (!u) { u = { value: null }; wood.set(gl, u); }
  return u;
}

/** deseneaza fibra pentru canvasul dat; intoarce functia care o elibereaza */
export function bakeWood(gl: WebGLRenderer): () => void {
  const target = new WebGLRenderTarget(WOOD_PX, WOOD_PX, {
    format: RGBAFormat, type: UnsignedByteType, colorSpace: NoColorSpace, depthBuffer: false, generateMipmaps: true, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter,
    wrapS: RepeatWrapping, wrapT: RepeatWrapping, anisotropy: Math.min(8, gl.capabilities.getMaxAnisotropy()),
  });
  const material = new ShaderMaterial({ depthTest: false, depthWrite: false, vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: BAKE_FRAGMENT });
  const quad = new Mesh(new PlaneGeometry(2, 2), material), before = gl.getRenderTarget(), shadows = gl.shadowMap.needsUpdate;
  quad.frustumCulled = false;
  gl.setRenderTarget(target);
  gl.render(quad, new OrthographicCamera(-1, 1, 1, -1, 0, 1));
  gl.setRenderTarget(before);
  gl.shadowMap.needsUpdate = shadows;
  quad.geometry.dispose();
  material.dispose();
  const u = woodUniform(gl);
  u.value = target.texture;
  return () => { if (u.value === target.texture) u.value = null; target.dispose(); };
}

/** cheia programului = amprenta sursei: alt shader inseamna alta cheie, deci un program vechi nu ramane folosit */
export function programKey(name: string, ...source: string[]): string {
  let h = 2166136261;
  for (const s of source) for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return `${name}-${(h >>> 0).toString(36)}`;
}

/* ------------------------------ abaterile fiecarei placi ------------------------------ */
const spread = (seed: number): number => { const k = Math.sin(seed * 12.9898 + 4.1414) * 43758.5453; return k - Math.floor(k); };
/** tonul placii, mereu acelasi pentru acelasi numar de ordine: lemnul ±3,5 %, decorul uni abia simtit (usile albe raman la fel) */
export const boardTone = (seed: number, grain: boolean): number => 1 + (spread(seed) - 0.5) * (grain ? 0.07 : 0.012);
/** locul din imagine din care incepe fibra placii (metri); exemplarele aceleiasi piese pornesc din locuri diferite */
export const boardWoodOffset = (order: number, copy = 0): [number, number] => [(order * 0.377 + copy * 1.37) % 3, (order * 0.813 + copy * 2.11) % 5];

/* ------------------------------ functiile GLSL comune ------------------------------
   Toate lucreaza in fragment, dupa <common>; cer `vViewPosition` (MeshStandardMaterial / MeshPhysicalMaterial il au). */
export const SHOWROOM_PARS = /* glsl */ `
uniform sampler2D uWood;
/* NeutralToneMapping scade 4 % din orice culoare, cat ar adauga oglindirea unei fete netede. O fata mata adauga doar vreo jumatate:
   fara diferenta aceasta, nucul si antracitul ar iesi mai inchise si mai saturate decat in catalog */
const vec3 SR_LIFT = vec3(0.014);
vec2 srWoodUv = vec2(0.0);
vec3 srWoodTexel = vec3(${MEAN_TONE}, ${MEAN_RELIEF}, 0.5);
float srWood = 0.0;
/* fibra: at = metri, (de-a curmezisul, in lungul ei). Liniile inchise sunt si putin mai roscate, ca la lemnul adevarat */
vec3 srWoodColor(vec3 color, vec2 at) {
  srWoodUv = at / vec2(${WOOD_TILE_M[0]}, ${WOOD_TILE_M[1]});
  srWoodTexel = texture2D(uWood, srWoodUv).rgb;
  srWood = 1.0;
  float t = srWoodTexel.r - ${MEAN_TONE};
  return pow(max(color, vec3(0.001)), vec3(1.0 - 0.32 * t)) * (1.0 + 0.72 * t);
}
float srWoodRoughness(float roughness) { return srWood > 0.5 ? clamp(roughness + (0.7 - srWoodTexel.g) * 0.35, 0.2, 1.0) : roughness; }
/* relieful porilor (0,35 mm), in metri: aceleasi derivate ca harta de relief din three, dar cu mipmap-uri */
vec3 srWoodNormal(vec3 n, vec3 at) {
  if (srWood < 0.5) return n;
  vec2 dx = dFdx(srWoodUv), dy = dFdy(srWoodUv);
  float hx = texture2D(uWood, srWoodUv + dx).g - srWoodTexel.g, hy = texture2D(uWood, srWoodUv + dy).g - srWoodTexel.g;
  vec3 sx = dFdx(at), sy = dFdy(at), r1 = cross(sy, n), r2 = cross(n, sx);
  float det = dot(sx, r1);
  return normalize(abs(det) * n - sign(det) * (hx * r1 + hy * r2) * 0.00035);
}
/* tonul placii, cu o abatere foarte mica de culoare */
vec3 srTone(float v) { float r = (v - 1.0) / 0.07; return v * vec3(1.0, 1.0 + r * 0.012, 1.0 - r * 0.02); }
/* muchia rotunjita, fara geometrie: normala se inclina spre fata vecina pe ultimul milimetru (cel putin 1,1 pixeli).
   at = locul pe fata, size = marimile fetei, px = un pixel, radius = raza la (p = 0, p = max, q = 0, q = max); toate in mm */
vec3 srRoundEdge(vec3 n, vec3 axisP, vec3 axisQ, vec2 at, vec2 size, vec2 px, vec4 radius) {
  vec4 w = max(radius, vec4(px.xx, px.yy) * 1.1);
  vec4 near = 1.0 - clamp(vec4(at.x, size.x - at.x, at.y, size.y - at.y) / w, 0.0, 1.0);
  near *= near * step(w * 3.0, size.xxyy);
  return normalize(n + (axisP * (near.y - near.x) + axisQ * (near.w - near.z)) * 0.85);
}
/* rostul dintre doua fronturi: laturile cu un front vecin (gap, in aceeasi ordine) primesc o linie inchisa de un pixel */
float srJoint(vec2 at, vec2 size, vec2 px, vec4 gap) {
  vec4 line = gap * (1.0 - smoothstep(vec4(0.35), vec4(1.35), vec4(at.x, size.x - at.x, at.y, size.y - at.y) / px.xxyy));
  return max(max(line.x, line.y), max(line.z, line.w));
}
/* muchia placii care da in rost sta in umbra (normala in sistemul placii: ±X = capetele, ±Y = laturile) */
float srJointEdge(vec3 n, vec4 gap) { return n.x < -0.5 ? gap.x : n.x > 0.5 ? gap.y : n.y < -0.5 ? gap.z : n.y > 0.5 ? gap.w : 0.0; }
`;
