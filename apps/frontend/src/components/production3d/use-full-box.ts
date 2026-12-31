'use client';

import { useCallback, useEffect, useState, type RefObject } from 'react';

export type FullState = 'no' | 'native' | 'page';

/** Ecranul complet al unei vederi 3D: al browserului unde se poate; pe telefon (iPhone-ul nu il are, iar meniurile stau in afara
 *  cutiei) vederea se intinde peste toata pagina, cu `data-full="page"`, si atunci Escape o strange. */
export function useFullBox(box: RefObject<HTMLElement | null>, page: boolean) {
  const [full, setFull] = useState<FullState>('no');
  useEffect(() => {
    const onChange = () => setFull((f) => (document.fullscreenElement === box.current && box.current ? 'native' : f === 'native' ? 'no' : f));
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, [box]);
  const toggle = useCallback(async () => {
    if (full === 'native') { await document.exitFullscreen?.().catch(() => undefined); return; }
    if (full === 'page') { setFull('no'); return; }
    if (!page && box.current?.requestFullscreen) {
      try { await box.current.requestFullscreen(); return; } catch { /* refuzat: varianta din pagina */ }
    }
    setFull('page');
  }, [box, full, page]);
  const leave = useCallback(() => setFull('no'), []);
  return { full, toggle, leave };
}
