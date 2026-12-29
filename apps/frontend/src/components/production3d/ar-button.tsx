'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useId, useMemo, useRef, useState, type ComponentType, type ReactNode } from 'react';
import { standsOnFloor, type ArWhat } from '@/lib/ar/ar-what';
import { whenCalm } from '@/lib/ar/calm';
import { useLiveAr } from '@/lib/ar/live/way';
import { openQuickLook, useArSupport } from '@/lib/ar/support';
import { reportClientError } from '@/lib/monitoring';

/* „Vezi in camera ta” — butonul care arata mobila la marimea ei in camera omului: pe iPhone si iPad cu Quick Look (un fisier facut
   aici), pe Android cu camera deschisa din pagina (components/ar, adus doar pe un telefon care poate). Fara nimic din aspectul
   paginii: butonul il deseneaza cine il foloseste. Unde nu se poate (alt telefon, calculator, corp suspendat, mobila prea multa),
   componenta nu deseneaza nimic; un buton care nu face nimic nu exista. */

export interface ArButtonControl {
  id: string;
  type: 'button';
  onClick: () => void;
  'aria-busy': true | undefined;
  'data-testid': 'ar-open';
  'data-state': 'preparing' | 'ready';
}
export interface ArButtonProps {
  what: ArWhat;
  /** se pune asa cum e pe un <button>; `label` devine „Se pregateste” doar dupa apasare, cat mai e de asteptat */
  render: (button: ArButtonControl, text: { label: string; hint: string }) => ReactNode;
}

/** o piesa aleasa din mai multe: butonul ei nu se confunda cu cel al camerei intregi */
export const labelOf = (what: ArWhat): 'open' | 'openPiece' => ('studio' in what && what.only != null ? 'openPiece' : 'open');

/* acelasi obiect cat timp mobila e aceeasi, oricate desenari face pagina; null = nimic de pus pe podea */
function useSubject(what: ArWhat, on: boolean): ArWhat | null {
  const room = 'room' in what ? what.room : null, cabinet = 'room' in what ? (what.cabinet ?? null) : null;
  const model = 'model' in what ? what.model : null, cabinetId = 'model' in what ? what.cabinetId : '', visuals = 'model' in what ? what.visuals : undefined;
  const placements = 'studio' in what ? what.studio.placements : null, pieces = 'studio' in what ? what.studio.pieces : null, only = 'studio' in what ? (what.only ?? null) : null;
  const kind = 'piece' in what ? what.piece.kind : null, config = 'piece' in what ? what.piece.config : null;
  return useMemo<ArWhat | null>(() => {
    const own: ArWhat | null = !on ? null : room ? { room, cabinet } : model ? { model, cabinetId, visuals } : placements && pieces ? { studio: { placements, pieces }, only } : kind && config ? { piece: { kind, config } } : null;
    return own && standsOnFloor(own) ? own : null;
  }, [on, room, cabinet, model, cabinetId, visuals, placements, pieces, only, kind, config]);
}

/* partea pentru Android nu vine decat pe un telefon care a raspuns ca poate; fara retea, ramane fara buton */
type Live = ComponentType<ArButtonProps>;
function useLiveButton(on: boolean): Live | null {
  const [Live, setLive] = useState<Live | null>(null);
  useEffect(() => { if (on) import('@/components/ar/live-button').then((m) => setLive(() => m.LiveButton), () => {}); }, [on]);
  return Live;
}

export function ArButton({ what, render }: ArButtonProps) {
  const supported = useArSupport(), live = useLiveAr(), subject = useSubject(what, supported || live), LiveButton = useLiveButton(live);
  if (!subject) return null;
  return live ? LiveButton && <LiveButton what={subject} render={render} /> : <FileButton what={subject} render={render} />;
}

/* ------------------------------ iPhone si iPad: un fisier, deschis de Quick Look ------------------------------ */
/* Fisierul se face dinainte, cand pagina e linistita, ca apasarea sa il deschida pe loc, din acelasi gest: dupa o munca lunga,
   Safari poate sa nu o mai tina drept apasare. */

/* o apasare venita inainte de fisier se tine minte atat; mai tarziu, deschiderea ar surprinde */
const ASKED_MS = 4000;
const AGAIN_MS = 2000;
/* adresa fisierului mai traieste putin dupa ce butonul dispare: telefonul poate fi inca la citirea lui */
const KEEP_MS = 60_000;

/* fila paginii in care sta butonul e deschisa? (Productia tine filele vizitate in pagina, ascunse) */
const inView = (id: string): boolean => document.visibilityState === 'visible' && !document.getElementById(id)?.closest('[hidden]');
const nameOf = (what: ArWhat): 'fileRoom' | 'fileCabinet' | 'filePiece' => ('room' in what ? (what.cabinet == null ? 'fileRoom' : 'fileCabinet') : 'model' in what ? 'fileCabinet' : 'studio' in what && what.only == null ? 'fileRoom' : 'filePiece');

function FileButton({ what: subject, render }: ArButtonProps) {
  const t = useTranslations('Production3d.ar'), id = useId();
  /* url null = fisierul nu se poate face */
  const [file, setFile] = useState<{ of: ArWhat; url: string | null } | null>(null);
  const [asked, setAsked] = useState<ArWhat | null>(null);
  /* apasarea nu mai asteapta momentul linistit: porneste fisierul pe loc */
  const begin = useRef(() => {});
  const url = file && file.of === subject ? file.url : undefined, name = `${t(nameOf(subject))}.usdz`;

  useEffect(() => {
    const stop = new AbortController();
    let made: string | null = null, tries = 0, timer = 0;
    const build = async () => {
      try {
        const { makeArFile } = await import('@/lib/ar/ar-file');
        const bytes = await makeArFile(subject, { signal: stop.signal });
        if (stop.signal.aborted) return;
        if (bytes) made = URL.createObjectURL(new Blob([bytes], { type: 'model/vnd.usdz+zip' }));
        setFile({ of: subject, url: made });
      } catch (error) {
        if (stop.signal.aborted) return;
        /* reteaua poate pierde bucata de program: inca o incercare, apoi butonul se retrage */
        if (tries++ === 0) { timer = window.setTimeout(() => void build(), AGAIN_MS); return; }
        reportClientError(error instanceof Error ? error : new Error(String(error)), 'locale');
        setFile({ of: subject, url: null });
      }
    };
    const forget = whenCalm(id, () => begin.current());
    begin.current = () => { begin.current = () => {}; forget(); clearTimeout(timer); void build(); };
    return () => {
      begin.current = () => {};
      stop.abort();
      forget();
      clearTimeout(timer);
      if (made) { const old = made; setTimeout(() => URL.revokeObjectURL(old), KEEP_MS); }
    };
  }, [subject, id]);

  /* apasarea venita inainte de fisier: il deschide cand e gata, daca omul mai e aici */
  useEffect(() => {
    if (!asked) return;
    const forget = () => setAsked(null);
    if (asked !== subject || url !== undefined) {
      if (url && asked === subject && inView(id)) openQuickLook(url, name);
      forget();
      return;
    }
    const timer = setTimeout(forget, ASKED_MS), away = () => { if (document.visibilityState !== 'visible') forget(); };
    document.addEventListener('visibilitychange', away);
    return () => { clearTimeout(timer); document.removeEventListener('visibilitychange', away); };
  }, [asked, subject, url, id, name]);

  if (url === null) return null;
  const waiting = asked === subject && !url;
  return render(
    {
      id, type: 'button', 'aria-busy': waiting || undefined, 'data-testid': 'ar-open', 'data-state': url ? 'ready' : 'preparing',
      onClick: () => { if (url) openQuickLook(url, name); else { setAsked(subject); begin.current(); } },
    },
    { label: t(waiting ? 'preparing' : labelOf(subject)), hint: t('hint') },
  );
}
