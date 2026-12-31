import { Check, Move, RotateCw, Smartphone, X } from 'lucide-react';
import { useEffect, useRef, useState, useSyncExternalStore, type PointerEvent, type ReactNode } from 'react';
import type { Phase, Visit } from '@/lib/ar/live/visit';
import './live-view.css';

/* Ce scrie si ce se poate apasa peste camera telefonului (Android). Traieste in radacina lui, in afara paginii: textele vin gata
   traduse. O propozitie sus, butoane mari jos, iar intre ele ecranul intreg, pe care omul atinge, trage si intoarce mobila. */

export type LiveTexts = Record<'title' | 'find' | 'private' | 'slow' | 'loading' | 'aim' | 'carry' | 'move' | 'real' | 'size' | 'lost' | 'put' | 'again' | 'turn' | 'done' | 'close', string>;

export function LiveView({ live, text, details }: { live: Visit; text: LiveTexts; /** randul tehnic, doar la incercari (?ar=1) */ details: boolean }) {
  const { phase, ready, lost, slow, tip } = useSyncExternalStore(live.watch, live.read), box = useRef<HTMLDivElement>(null), open = phase !== 'opening';
  useEffect(() => { if (open) box.current?.focus({ preventScroll: true }); }, [open]);
  /* pana cand telefonul deschide camera, omul vede pagina si intrebarea telefonului */
  if (!open) return null;

  const [say, more] = ((): [string | null, string?] => {
    if (lost) return [text.lost];
    if (phase === 'finding') return [text.find, slow ? text.slow : text.private];
    if (phase === 'carrying') return [text.carry];
    if (phase === 'aiming') return [ready ? text.aim : text.loading];
    return tip === 'move' ? [text.move, text.real] : [tip === 'size' ? text.size : null];
  })();
  const touch = (what: Parameters<Visit['touch']>[0]) => (e: PointerEvent<HTMLDivElement>) => {
    if (what === 'down') e.currentTarget.setPointerCapture?.(e.pointerId);
    live.touch(what, e);
  };
  return (
    <div ref={box} className="ar-live" role="dialog" aria-modal="true" aria-label={text.title} tabIndex={-1} data-testid="ar-live" data-phase={phase}>
      <div className="ar-live-touch" data-testid="ar-touch" onPointerDown={touch('down')} onPointerMove={touch('move')} onPointerUp={touch('up')} onPointerCancel={touch('cancel')} onContextMenu={(e) => e.preventDefault()} />
      {phase === 'finding' && <span className="ar-live-hand" aria-hidden="true"><Smartphone strokeWidth={1.4} /><i /></span>}
      <div role="status" className="ar-live-say">{say && <p key={say}>{say}{more && <small>{more}</small>}</p>}</div>
      <div className="ar-live-bar">{barOf(phase, ready, live, text)}</div>
      {details && <Details live={live} />}
    </div>
  );
}

function barOf(phase: Phase, ready: boolean, live: Visit, text: LiveTexts): ReactNode {
  const button = (id: string, label: string, icon: ReactNode, press: () => void, main = false) => (
    <button key={id} type="button" data-testid={`ar-${id}`} className={main ? 'ar-live-main' : undefined} onClick={press}>{icon}{label}</button>
  );
  const put = button('put', text.put, <Check aria-hidden="true" />, () => live.put(), true), close = button('close', text.close, <X aria-hidden="true" />, () => live.close());
  if (phase === 'placed') {
    return [
      button('move', text.again, <Move aria-hidden="true" />, () => live.carry()),
      button('turn', text.turn, <RotateCw aria-hidden="true" />, () => live.turn()),
      button('done', text.done, <Check aria-hidden="true" />, () => live.close(), true),
    ];
  }
  return phase === 'carrying' ? put : phase === 'aiming' && ready ? [close, put] : close;
}

function Details({ live }: { live: Visit }) {
  const [line, setLine] = useState('');
  useEffect(() => { const t = setInterval(() => setLine(live.report()), 500); return () => clearInterval(t); }, [live]);
  return <output className="ar-live-details">{line}</output>;
}
