'use client';

import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { toast } from 'sonner';
import { labelOf, type ArButtonProps } from '@/components/production3d/ar-button';
import type { ArMade } from '@/lib/ar/ar-file';
import type { ArWhat } from '@/lib/ar/ar-what';
import { whenCalm } from '@/lib/ar/calm';
import { Visit, type Ended } from '@/lib/ar/live/visit';
import { reportClientError } from '@/lib/monitoring';
import { LiveView, type LiveTexts } from './live-view';

/* Butonul „Vezi in camera ta” pe un telefon cu Android care poate deschide camera din pagina. Mobila si programul de desenat se
   pregatesc cand pagina e linistita; apasarea cere camera pe loc, iar ce mai lipseste ajunge cat omul cauta podeaua. */

const loadStage = () => import('@/lib/ar/live/stage');
const stageOf = (lost: () => void) => loadStage().then((m) => new m.Stage(lost));
const TEXTS = ['title', 'find', 'private', 'slow', 'loading', 'aim', 'carry', 'move', 'real', 'size', 'lost', 'put', 'again', 'turn', 'done', 'close'] as const;
/* gesturile de peste camera sunt ale ei: un panou deschis dedesubt s-ar inchide la fiecare atingere */
const OURS = ['pointerdown', 'mousedown', 'touchstart', 'click', 'focusin', 'keydown'];

/* camera e una singura, oricate butoane are pagina */
let running = false, refusals = 0;

/** deschide camera, chiar in apasare; `shown` = telefonul a raspuns (camera e deschisa sau nu se mai deschide) */
function openCamera(made: () => Promise<ArMade | null>, text: LiveTexts, shown: () => void): Promise<Ended> {
  const root = document.createElement('div'), tries = new URLSearchParams(window.location.search).get('ar');
  root.className = 'ar-live-root';
  document.body.append(root);
  for (const type of OURS) root.addEventListener(type, (e) => e.stopPropagation());
  const live = new Visit({ xr: navigator.xr!, root, stage: stageOf, made, newLayers: tries === '2', still: window.matchMedia('(prefers-reduced-motion: reduce)').matches });
  const page = createRoot(root), stop = live.watch(() => { if (live.state.phase !== 'opening') { stop(); shown(); } });
  page.render(<LiveView live={live} text={text} details={tries === '1' || tries === '2'} />);
  return live.ended.finally(() => { stop(); shown(); page.unmount(); root.remove(); });
}

export function LiveButton({ what, render }: ArButtonProps) {
  const t = useTranslations('Production3d.ar'), id = useId();
  /* mobila pentru care nu iese nimic de aratat: butonul se retrage */
  const [none, setNone] = useState<ArWhat | null>(null), [ready, setReady] = useState<ArWhat | null>(null), [asking, setAsking] = useState(false);
  const job = useRef<{ made: Promise<ArMade | null>; stop: AbortController; open: boolean } | null>(null);

  /* mobila in cifre, o singura data pentru aceeasi mobila */
  const make = useCallback((): Promise<ArMade | null> => {
    if (job.current) return job.current.made;
    const stop = new AbortController(), made = import('@/lib/ar/ar-file').then((m) => m.makeArModel(what, { signal: stop.signal })), own = { made, stop, open: false };
    job.current = own;
    made.then((m) => { if (!stop.signal.aborted) (m ? setReady : setNone)(what); }, () => { /* reteaua a pierdut o bucata de program: apasarea mai incearca */ if (job.current === own) job.current = null; });
    return made;
  }, [what]);
  useEffect(() => {
    const forget = whenCalm(id, () => { make().catch(() => {}); loadStage().catch(() => {}); });
    /* camera deschisa isi pastreaza mobila si daca pagina a inchis intre timp panoul cu butonul */
    return () => { forget(); if (job.current && !job.current.open) job.current.stop.abort(); job.current = null; };
  }, [id, make]);

  const open = () => {
    if (running) return;
    running = true;
    setAsking(true);
    const text = Object.fromEntries(TEXTS.map((k) => [k, t(`live.${k}`)])) as LiveTexts;
    void openCamera(() => { const made = make(); if (job.current) job.current.open = true; return made; }, text, () => setAsking(false)).then(({ why, error }) => {
      running = false;
      if (job.current) job.current.open = false;
      if (why === 'refused') toast.message(t(refusals++ ? 'live.blocked' : 'live.refused'));
      else refusals = 0;
      if (why === 'failed') toast.message(t('live.failed'));
      if (error && why !== 'refused') reportClientError(error instanceof Error ? error : new Error(String(error)), 'locale');
      document.getElementById(id)?.focus({ preventScroll: true });
    });
  };
  if (none === what) return null;
  return render(
    { id, type: 'button', 'aria-busy': asking || undefined, 'data-testid': 'ar-open', 'data-state': ready === what ? 'ready' : 'preparing', onClick: open },
    { label: t(asking ? 'preparing' : labelOf(what)), hint: t('hint') },
  );
}
