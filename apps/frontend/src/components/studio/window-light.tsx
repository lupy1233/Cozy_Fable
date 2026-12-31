'use client';

import { useEffect, useMemo } from 'react';
import { BufferGeometry, Color, Float32BufferAttribute, PlaneGeometry } from 'three';
import type { WindowLook } from './daylight';
import { WALL_T } from './room-specs';

/* Fereastra luminoasa din Studio: cerul in geam (mai alb spre orizont) si lumina care se prelinge pe perete in jurul ei. Doua
   plane, fara textura si fara lampa in plus. Peretele e ascuns odata cu grupul lui, deci si lumina de pe el. */

/* cat iese lumina pe perete, in jurul golului */
const SPILL_M = 0.55;

function glassGeometry(w: number, h: number, look: Pick<WindowLook, 'top' | 'bottom'>): BufferGeometry {
  const g = new PlaneGeometry(w, h, 1, 6), y = g.getAttribute('position'), top = new Color(look.top), bottom = new Color(look.bottom), mix = new Color();
  const colors = new Float32Array(y.count * 3);
  for (let i = 0; i < y.count; i++) {
    // orizontul luminos tine cam o treime din geam
    const up = Math.min(1, Math.max(0, y.getY(i) / h + 0.5)) ** 0.75;
    mix.copy(bottom).lerp(top, up).toArray(colors, i * 3);
  }
  g.setAttribute('color', new Float32BufferAttribute(colors, 3));
  return g;
}

const SPILL_VERTEX = 'varying vec2 vAt; void main() { vAt = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';
/* distanta pana la marginea golului; peste geam nu se pune nimic */
const SPILL_FRAGMENT = `
  uniform vec2 pane; uniform vec3 tint; uniform float spill; varying vec2 vAt;
  void main() {
    float far = length(max(abs(vAt) - pane, 0.0)) / ${SPILL_M.toFixed(2)};
    float a = step(0.0001, far) * pow(clamp(1.0 - far, 0.0, 1.0), 2.4) * spill;
    gl_FragColor = vec4(tint, a);
    #include <colorspace_fragment>
  }`;

// lumina de pe perete nu prinde apasarile: ar face fereastra de selectat si de langa ea
const untouchable = () => null;

export function WindowLight({ w, h, sill, look }: { w: number; h: number; sill: number; look: WindowLook }) {
  const { top, bottom, halo, spill } = look;
  const glass = useMemo(() => glassGeometry(w - 0.04, h - 0.04, { top, bottom }), [w, h, top, bottom]);
  useEffect(() => () => glass.dispose(), [glass]);
  const uniforms = useMemo(() => ({ pane: { value: [w / 2, h / 2] }, tint: { value: new Color(halo) }, spill: { value: spill } }), [w, h, halo, spill]);
  return (
    <group position={[0, sill + h / 2, 0]}>
      <mesh>
        <primitive object={glass} attach="geometry" />
        <meshBasicMaterial vertexColors toneMapped={false} />
      </mesh>
      {spill > 0 && (
        <mesh position={[0, 0, WALL_T / 2 + 0.003]} renderOrder={1} raycast={untouchable}>
          <planeGeometry args={[w + 2 * SPILL_M, h + 2 * SPILL_M]} />
          <shaderMaterial transparent depthWrite={false} toneMapped={false} uniforms={uniforms} vertexShader={SPILL_VERTEX} fragmentShader={SPILL_FRAGMENT} />
        </mesh>
      )}
    </group>
  );
}
