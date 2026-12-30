'use client';

import { useTranslations } from 'next-intl';
import dynamic from 'next/dynamic';
import { Component, useCallback, useRef, useState, type ReactNode } from 'react';
import { reportClientError } from '@/lib/monitoring';
import type { RoomCanvasProps } from './room-canvas';
import './room.css';
import { probeWebGl, useOwnContext, useWebGl } from './webgl';

export type { RoomPicture } from './room-canvas';

/* Productie — camera intreaga in pagina: three.js vine doar cand se vede camera, un singur context grafic viu, mesaj cand 3D-ul
   nu merge. Fara clase de culoare sau de text din pagina: le pune cine o foloseste (stilurile proprii: room.css). */

function Waiting({ quiet }: { quiet?: boolean }) {
  const t = useTranslations('Production3d.room');
  return (
    <div className="room3d-wait" role={quiet ? undefined : 'status'} aria-hidden={quiet || undefined} data-testid={quiet ? undefined : 'room3d-loading'}>
      {/* conturul unui colt de camera cu un rand de corpuri, cat se incarca scena */}
      <svg viewBox="0 0 120 76" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round" aria-hidden>
        <path d="M60 4v34M60 38 6 58M60 38l54 20" opacity=".45" />
        <path d="M14 34v26l46-17V21zM30 29v25M45 25v24M106 34v26L60 43V21zM90 29v25M75 25v24" />
      </svg>
      {!quiet && <span>{t('loading')}</span>}
    </div>
  );
}

function Message({ title, hint, onRetry }: { title: string; hint: string; onRetry?: () => void }) {
  const t = useTranslations('Production3d');
  return (
    <div className="room3d-message" role="status" data-testid={onRetry ? 'room3d-failed' : 'room3d-no-webgl'}>
      <b>{title}</b>
      <p>{hint}</p>
      {onRetry && <button type="button" onClick={onRetry}>{t('retry')}</button>}
    </div>
  );
}
function Failed({ onRetry }: { onRetry: () => void }) {
  const t = useTranslations('Production3d');
  return <Message title={t('room.failed')} hint={t('failedHint')} onRetry={onRetry} />;
}

class Boundary extends Component<{ onRetry: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: Error) { reportClientError(error, 'locale'); }
  private retry = () => { this.props.onRetry(); this.setState({ failed: false }); };
  render() { return this.state.failed ? <Failed onRetry={this.retry} /> : this.props.children; }
}

/* React tine minte o incarcare esuata: inca o incercare cere o componenta noua */
const load = () => dynamic(() => import('./room-canvas').catch((error: unknown): never => { canvas = load(); throw error; }), { ssr: false, loading: () => null });
let canvas = load();

export interface RoomViewerProps extends Omit<RoomCanvasProps, 'onContext' | 'arrive'> {
  /** numele imaginii pentru cititorul de ecran */
  label: string;
  /** decor: fara nume si fara mesaje (imaginea de pe lista telefonului) */
  quiet?: boolean;
}

export function RoomViewer({ label, quiet = false, onShown, ...props }: RoomViewerProps) {
  const t = useTranslations('Production3d.room'), box = useRef<HTMLDivElement>(null);
  const supported = useWebGl(), free = useOwnContext(box);
  const [Canvas, setCanvas] = useState(() => canvas);
  const [shown, setShown] = useState(false);
  /* browserul poate lua contextul grafic si il da inapoi gol: scena se face din nou */
  const [stage, setStage] = useState({ run: 0, lost: false });
  const restart = useCallback(() => { setShown(false); setStage((s) => ({ run: s.run + 1, lost: false })); }, []);
  const onContext = useCallback((alive: boolean) => { if (alive) restart(); else setStage((s) => ({ ...s, lost: true })); }, [restart]);
  const seen = useCallback(() => { setShown(true); onShown?.(); }, [onShown]);
  if (supported === false) return quiet ? <div className="room3d"><Waiting quiet /></div> : <div className="room3d"><Message title={t('noWebgl')} hint={t('noWebglHint')} /></div>;
  return (
    <div ref={box} className="room3d" data-shown={shown || undefined}>
      {!shown && <Waiting quiet={quiet} />}
      <Boundary onRetry={() => { setCanvas(() => canvas); restart(); }}>
        {free && supported && (
          <div className="room3d-picture" role={quiet ? undefined : 'img'} aria-label={quiet ? undefined : label} aria-hidden={quiet || undefined}>
            <Canvas key={stage.run} {...props} arrive={!quiet} onShown={seen} onContext={onContext} />
          </div>
        )}
        {/* cat browserul refuza inca 3D-ul, mesajul ramane: altfel ar fi o fereastra goala */}
        {stage.lost && !quiet && <Failed onRetry={() => { if (probeWebGl()) restart(); }} />}
      </Boundary>
    </div>
  );
}
