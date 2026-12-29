'use client';

import { useCallback, useRef, useState, type ComponentType, type ReactNode } from 'react';
import { LostPicture } from './lost-picture';
import type { SceneCanvasProps } from './scene-canvas';

/** Imaginea ofertei, cu mesajul ei: cand browserul ia contextul grafic mobila dispare, deci pagina o spune, iar cand il da inapoi
 *  (sau la „Încearcă din nou”) scena se face din nou. `children` = ce sta peste imagine cat ea se vede. */
export function SceneStage({ Canvas, label, children, ...props }: Omit<SceneCanvasProps, 'onContext'> & { Canvas: ComponentType<SceneCanvasProps>; label: string; children?: ReactNode }) {
  const box = useRef<HTMLDivElement>(null), [stage, setStage] = useState({ run: 0, lost: false });
  const restart = useCallback(() => setStage((s) => ({ run: s.run + 1, lost: false })), []);
  const onContext = useCallback((alive: boolean) => { if (alive) restart(); else setStage((s) => ({ ...s, lost: true })); }, [restart]);
  return (
    <>
      <div ref={box} role="img" aria-label={label} tabIndex={-1} className="absolute inset-0 outline-none">
        <Canvas key={stage.run} {...props} onContext={onContext} />
      </div>
      {/* butonul dispare odata cu mesajul: focusul trece pe imagine, altfel ar cadea in pagina din spatele ferestrei */}
      {stage.lost ? <LostPicture onRetry={() => { restart(); box.current?.focus({ preventScroll: true }); }} /> : children}
    </>
  );
}
