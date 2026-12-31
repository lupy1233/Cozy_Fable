'use client';

import { useThree } from '@react-three/fiber';
import { useEffect } from 'react';

/** Browserul poate lua contextul grafic (placa resetata, telefonul trecut in alta aplicatie): `false` = luat, `true` = dat inapoi, gol */
export function ContextWatch({ onContext }: { onContext?: (alive: boolean) => void }) {
  const gl = useThree((s) => s.gl);
  useEffect(() => {
    const el = gl.domElement, lost = () => onContext?.(false), back = () => onContext?.(true);
    el.addEventListener('webglcontextlost', lost);
    el.addEventListener('webglcontextrestored', back);
    return () => { el.removeEventListener('webglcontextlost', lost); el.removeEventListener('webglcontextrestored', back); };
  }, [gl, onContext]);
  return null;
}
