'use client';

import { buildInteriorDetails, buildPanels, buildStaticHandles, type Panel3d, type StudioPiece } from '@marketplace/shared';
import { memo, useEffect, useMemo } from 'react';
import { Color, Float32BufferAttribute, type BufferGeometry, type MeshStandardMaterial } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { finishSpecForConfig, type FinishSpec } from '../configurator/piece3d/finishes';
import { createShowroomBatches, type ShowroomBatch } from '../configurator/piece3d/showroom-batches';
import { useShowroomLighting } from '../configurator/piece3d/showroom-environment';
import { METAL_GAIN, METALS } from '../configurator/piece3d/showroom-gloss';
import { programKey as keyOf, SHOWROOM_PARS, woodUniform } from '../configurator/piece3d/showroom-wood';

// O piesa inchisa din camera = o singura plasa si un singur material: culoarea, luciul si fibra stau pe varfuri.
// Aceleasi culori, aceeasi fibra si aceleasi rosturi ca in editorul piesei (ShowroomMaterial), dar o comanda de desen in loc de 3–9.

type Surface = { color: string; roughness: number; metalness: number; kind: 0 | 1 | 2 | 3 | 4 };
const AXIS = { X: 0, Y: 1, Z: 2 } as const;
const metal = (kind: keyof typeof METALS): Surface => ({ ...METALS[kind], kind: 0 });

export function surfaceOf(batch: ShowroomBatch, spec: FinishSpec): Surface {
  if (batch.material === 'ROD') return metal('BRASS');
  if (batch.material === 'BACKDROP') return { color: '#302a24', roughness: 1, metalness: 0, kind: 0 };
  const fabric = spec.fabricType === 'VELVET' ? 3 : spec.fabricType === 'BOUCLE' ? 4 : 2;
  switch (batch.surface) {
    case 'HANGER_WOOD': return { color: '#b28b58', roughness: spec.roughness, metalness: 0, kind: 0 };
    case 'BEDDING': return { color: '#f4f1e9', roughness: 0.92, metalness: 0, kind: 2 };
    case 'FABRIC': return { color: spec.fabric ?? spec.body, roughness: 0.92, metalness: 0, kind: fabric };
    case 'ACCENT': return { color: '#514b42', roughness: spec.roughness, metalness: 0, kind: 0 };
    case 'CERAMIC': return { color: '#f1efea', roughness: 0.2, metalness: 0, kind: 0 };
    case 'STONE_LIGHT': return { color: '#f1efea', roughness: 0.48, metalness: 0, kind: 0 };
    case 'STONE_DARK': return { color: '#444742', roughness: 0.48, metalness: 0, kind: 0 };
    case 'MIRROR': case 'METAL': case 'BRASS': return metal(batch.surface);
    case 'LEG_FINISH': return { color: spec.legColor ?? '#a77d50', roughness: 0.48, metalness: 0, kind: 0 };
    default: return { color: batch.front ? spec.front : spec.body, roughness: spec.roughness, metalness: 0, kind: spec.grain ? 1 : 0 };
  }
}

const KEEP = new Set(['position', 'normal', 'color', 'surfaceData', 'surfacePosition', 'showroomFace']);

export function createPieceGeometry(panels: readonly Panel3d[], spec: FinishSpec, detail: boolean): BufferGeometry | null {
  const batches = createShowroomBatches(panels, !detail, !!spec.grain);
  try {
    if (!batches.length) return null;
    for (const batch of batches) {
      const { geometry } = batch;
      const surface = surfaceOf(batch, spec), color = new Color(surface.color);
      const count = geometry.getAttribute('position').count;
      const colors = new Float32Array(count * 3), data = new Float32Array(count * 4);
      for (let i = 0; i < count; i++) {
        colors.set([color.r, color.g, color.b], i * 3);
        data.set([surface.roughness, surface.metalness, detail ? surface.kind : 0, AXIS[batch.grainAxis]], i * 4);
      }
      geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
      geometry.setAttribute('surfaceData', new Float32BufferAttribute(data, 4));
      geometry.setAttribute('surfacePosition', geometry.getAttribute('showroomPosition') ?? geometry.getAttribute('position').clone());
      /* fronturile isi stiu marginile (rostul inchis din jurul lor); restul sta la mijloc, deci fara linie */
      if (!geometry.hasAttribute('showroomFace')) geometry.setAttribute('showroomFace', new Float32BufferAttribute(new Float32Array(count * 2).fill(0.5), 2));
      for (const name of Object.keys(geometry.attributes)) if (!KEEP.has(name)) geometry.deleteAttribute(name);
    }
    const merged = mergeGeometries(batches.map((b) => b.geometry), false);
    merged?.computeBoundingSphere();
    merged?.computeBoundingBox();
    return merged;
  } finally {
    batches.forEach((b) => b.geometry.dispose());
  }
}

// Fibra, luciul, metalul si tonul sunt cele comune (showroom-wood, showroom-gloss); derivatele se calculeaza in afara ramurilor.
const COMMON = `#include <common>
      varying vec4 vSurface;
      varying vec3 vSurfacePosition;
      varying vec3 vSurfaceNormal;
      varying vec3 vShowroomFace;
      float pieceHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float pieceNoise(vec2 p) {
        vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(pieceHash(i), pieceHash(i + vec2(1, 0)), f.x), mix(pieceHash(i + vec2(0, 1)), pieceHash(i + vec2(1, 1)), f.x), f.y);
      }
${SHOWROOM_PARS}`;
const COLOR = `#include <color_fragment>
      float surfaceKind = floor(vSurface.z + 0.5), grainAxis = floor(vSurface.w + 0.5);
      vec3 sp = vSurfacePosition, sn = abs(vSurfaceNormal);
      vec2 woodX = sn.x > 0.8 ? sp.yz : vec2(sn.y > sn.z ? sp.z : sp.y, sp.x);
      vec2 woodY = sn.y > 0.8 ? sp.xz : vec2(sn.z > sn.x ? sp.x : sp.z, sp.y);
      vec2 woodZ = sn.z > 0.8 ? sp.xy : vec2(sn.y > sn.x ? sp.x : sp.y, sp.z);
      float isWood = step(0.5, surfaceKind) * step(surfaceKind, 1.5);
      vec3 woodRgb = srWoodColor(diffuseColor.rgb, grainAxis < 0.5 ? woodX : grainAxis < 1.5 ? woodY : woodZ);
      srWood = isWood;
      vec3 thread = sp * (surfaceKind > 3.5 ? 650.0 : 1500.0);
      vec3 threadSeen = 1.0 - smoothstep(vec3(0.4), vec3(2.5), fwidth(thread));
      float weave = dot(sin(thread) * threadSeen, vec3(0.333));
      float slub = pieceNoise(sp.xz * 180.0);
      float clothTone = 0.97 + weave * (abs(surfaceKind - 3.0) < 0.5 ? 0.012 : 0.045) + slub * (surfaceKind > 3.5 ? 0.095 : 0.045);
      diffuseColor.rgb = surfaceKind > 1.5 ? diffuseColor.rgb * clothTone : mix(diffuseColor.rgb, woodRgb, isWood);`;
const JOINT = `float joint = srJoint(vShowroomFace.xy, vec2(1.0), max(fwidth(vShowroomFace.xy), vec2(1e-6)), vec4(1.0));
outgoingLight *= 1.0 - 0.5 * joint * step(0.5, vShowroomFace.z);
outgoingLight += SR_LIFT;
#include <opaque_fragment>`;
const compile: MeshStandardMaterial['onBeforeCompile'] = (shader, renderer) => {
  shader.uniforms.uWood = woodUniform(renderer);
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nattribute vec4 surfaceData;\nattribute vec3 surfacePosition;\nattribute vec2 showroomFace;\nvarying vec4 vSurface;\nvarying vec3 vSurfacePosition;\nvarying vec3 vSurfaceNormal;\nvarying vec3 vShowroomFace;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSurface = surfaceData;\nvSurfacePosition = surfacePosition;\nvSurfaceNormal = normal;\nvShowroomFace = vec3(showroomFace, abs(normal.z));');
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', COMMON)
    .replace('#include <color_fragment>', COLOR)
    .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp(srWoodRoughness(vSurface.x), 0.05, 1.0);')
    .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = vSurface.y;')
    .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = srWoodNormal(normal, -vViewPosition);')
    /* metalul arata doar ce reflecta: ia studioul foto mai tare (oglinda, neteda, ramane cum e) */
    .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>\nradiance *= 1.0 + vSurface.y * step(0.1, vSurface.x) * ${(METAL_GAIN - 1).toFixed(2)};`)
    .replace('#include <opaque_fragment>', JOINT);
};
const KEY = keyOf('studio-piece-v2', COMMON, COLOR, JOINT);
const programKey = () => KEY;

export const ClosedPiece = memo(function ClosedPiece({ kind, config }: Pick<StudioPiece, 'kind' | 'config'>) {
  const { map, intensity, overview } = useShowroomLighting();
  const geometry = useMemo(() => {
    const structure = buildPanels(config, kind);
    return createPieceGeometry([...structure, ...buildInteriorDetails(structure), ...buildStaticHandles(config, structure)], finishSpecForConfig(config), !overview);
  }, [config, kind, overview]);
  useEffect(() => () => geometry?.dispose(), [geometry]);
  if (!geometry) return null;
  return (
    <mesh castShadow receiveShadow>
      <primitive object={geometry} attach="geometry" />
      <meshStandardMaterial vertexColors envMap={map} envMapIntensity={intensity} onBeforeCompile={compile} customProgramCacheKey={programKey} />
    </mesh>
  );
});
