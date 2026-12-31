'use client';

import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, type RefObject } from 'react';
import { placeSizes, sizeLines, type SizeBox } from './size-lines';

export interface SizeTarget {
  box: SizeBox;
  // stratul din pagina cu liniile si numerele (SizeLayer)
  layer: RefObject<HTMLElement | null>;
  // alt sir = alt text pe linii: se aseaza din nou
  watch?: string;
}

// Sta in Canvas; la fiecare cadru desenat pune liniile marimilor la locul lor, dupa camera.
export function SizeProjector({ box, layer, watch }: SizeTarget) {
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => { invalidate(); }, [box, watch, invalidate]);
  useFrame(() => {
    if (!layer.current) return;
    // matricea camerei se innoieste abia la desenare; liniile au nevoie de cea de acum
    camera.updateMatrixWorld();
    placeSizes(layer.current, sizeLines(camera, size, box), size);
  });
  return null;
}
