'use client';

import { useEffect, useMemo } from 'react';
import { Color, ShaderMaterial } from 'three';

// Podeaua scenei de studio: o balta de lumina calda sub mobila, care se topeste in fundalul paginii (fara margine vizibila).
// Nu primeste si nu lasa umbra; umbrele moi sunt desenate separat (ShowroomContactShadow).
export function ShowroomFloorLight({ size, center = [0, 0], y = -0.005, color = '#fbf4e8', strength = 0.62 }: {
  size: number; center?: readonly [number, number]; y?: number; color?: string; strength?: number;
}) {
  const material = useMemo(() => new ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { tint: { value: new Color(color) }, strength: { value: strength } },
    vertexShader: 'varying vec2 at; void main() { at = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'varying vec2 at; uniform vec3 tint; uniform float strength; void main() { gl_FragColor = vec4(tint, strength * pow(max(0.0, 1.0 - length(at)), 1.6));\n#include <colorspace_fragment>\n}',
  }), [color, strength]);
  useEffect(() => () => material.dispose(), [material]);
  return (
    <mesh position={[center[0], y, center[1]]} rotation={[-Math.PI / 2, 0, 0]} material={material} renderOrder={-3}>
      <planeGeometry args={[size, size]} />
    </mesh>
  );
}
