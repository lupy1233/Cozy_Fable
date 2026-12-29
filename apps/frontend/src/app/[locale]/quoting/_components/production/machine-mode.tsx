'use client';

import { X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { playerMove, type PlayerMove } from './player-parts';
import './players.css';

// docs/23 — modul la masina: tableta de langa fierastrau sau de langa masina de gaurit. Peste tot ecranul, negru pe alb,
// cifre mari, trei butoane; ecranul ramane aprins, iar un cititor de coduri de bare (care scrie ca o tastatura) duce la
// piesa de pe eticheta. Cat e deschis, tastele sunt ale lui: Esc iese doar de aici, nu si din „Producție”.

/* ------------------------------ cititorul de coduri ------------------------------ */
/** in modul acesta literele nu au alt rost, deci merge si un cititor Bluetooth lent, si un cod scris de mana; dupa o pauza
    mai lunga incepe alt cod */
const SCAN_GAP_MS = 1000;
const SCAN_MIN = 3;
/** aduna tastele unui cod terminat cu Enter. Raspunsul: true = tasta a fost a cititorului, nu a paginii */
export function createCodeReader(onCode: (text: string) => void): (key: string, at: number) => boolean {
  let text = '';
  let last = -Infinity;
  return (key, at) => {
    const quick = at - last <= SCAN_GAP_MS;
    // spatiul nu e in coduri: apasa butonul pe care e focusul, ca peste tot
    if (key.length === 1 && key !== ' ') {
      text = quick ? text + key : key;
      last = at;
      return text.length > 1;
    }
    // Shift vine intre litere (C mare); nu rupe codul
    if (key === 'Shift') return false;
    const code = key === 'Enter' && quick && text.length >= SCAN_MIN ? text : '';
    text = '';
    last = -Infinity;
    if (!code) return false;
    onCode(code);
    return true;
  };
}

/* ------------------------------ ecranul aprins ------------------------------ */
/** true = ramane aprins; false = browserul nu poate sau refuza; null = inca nu se stie */
export function useAwake(): boolean | null {
  const [awake, setAwake] = useState<boolean | null>(null);
  useEffect(() => {
    let lock: WakeLockSentinel | null = null;
    let left = false;
    // browserul lasa blocarea cand fila nu se vede; la intoarcere se cere iar
    const ask = async () => {
      if (document.visibilityState === 'hidden') return;
      try {
        const next = await navigator.wakeLock.request('screen');
        if (left) return void next.release();
        lock = next;
        setAwake(true);
      } catch {
        if (!left) setAwake(false);
      }
    };
    void ask();
    document.addEventListener('visibilitychange', ask);
    return () => {
      left = true;
      document.removeEventListener('visibilitychange', ask);
      void lock?.release().catch(() => undefined);
    };
  }, []);
  return awake;
}

/* ------------------------------ ecranul intreg ------------------------------ */
/** se cere chiar din apasare (browserul nu il da altfel); pe iPhone sau refuzat, modul ramane peste toata pagina */
export function askFullScreen(): void {
  const page = document.documentElement;
  if (!page.requestFullscreen || document.fullscreenElement) return;
  page.requestFullscreen({ navigationUI: 'hide' }).then(
    // inchis pana sa raspunda browserul
    () => !document.querySelector('.adm-pr-pl-machine') && leaveFullScreen(),
    () => undefined,
  );
}
function leaveFullScreen(): void {
  if (document.fullscreenElement === document.documentElement) void document.exitFullscreen?.().catch(() => undefined);
}

export interface MachineModeProps {
  title: ReactNode;
  /** unde e omul: „Tăietura 6 din 30” */
  count: ReactNode;
  notices?: ReactNode;
  nextRef: RefObject<HTMLButtonElement | null>;
  onExit: () => void;
  onMove: (move: PlayerMove) => void;
  /** codul citit; false = nu e in calculul asta */
  onCode: (text: string) => boolean;
  children: ReactNode;
}

export function MachineMode({ title, count, notices, nextRef, onExit, onMove, onCode, children }: MachineModeProps) {
  const t = useTranslations('Quoting.production.machine');
  const root = useRef<HTMLDivElement>(null);
  const awake = useAwake();
  const [unknown, setUnknown] = useState<string | null>(null);
  const run = useRef({ onExit, onMove, onCode });
  run.current = { onExit, onMove, onCode };
  const exit = useCallback(() => run.current.onExit(), []);

  // iesirea din ecranul intreg (Esc, gestul tabletei) inchide si modul; cat fila e ascunsa, iese sistemul, nu omul
  useEffect(() => {
    let was = !!document.fullscreenElement;
    const changed = () => {
      if (document.fullscreenElement) was = true;
      else if (was && !document.hidden) exit();
    };
    document.addEventListener('fullscreenchange', changed);
    return () => {
      document.removeEventListener('fullscreenchange', changed);
      leaveFullScreen();
    };
  }, [exit]);

  // focusul intra pe „Înainte”; la iesire il ia inapoi playerul din pagina
  useEffect(() => nextRef.current?.focus({ preventScroll: true }), [nextRef]);

  // pe `window`, inaintea tuturor: ce foloseste modul la masina nu mai ajunge la pagina de dedesubt
  useEffect(() => {
    const read = createCodeReader((text) => setUnknown(run.current.onCode(text) ? null : text));
    const onKey = (e: KeyboardEvent) => {
      const mine = () => {
        e.preventDefault();
        e.stopPropagation();
      };
      if (!e.ctrlKey && !e.altKey && !e.metaKey && read(e.key, e.timeStamp)) return mine();
      if (e.key === 'Escape') {
        mine();
        return exit();
      }
      const move = playerMove(e, true);
      if (move) {
        mine();
        return run.current.onMove(move);
      }
      if (e.key !== 'Tab') return;
      // focusul nu iese in pagina acoperita
      const stops = [...(root.current?.querySelectorAll<HTMLElement>('button, a[href]') ?? [])];
      if (!stops.length) return;
      const at = stops.indexOf(document.activeElement as HTMLElement);
      const to = e.shiftKey ? (at <= 0 ? stops.length - 1 : at - 1) : at < 0 || at === stops.length - 1 ? 0 : at + 1;
      e.preventDefault();
      stops[to].focus();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [exit]);

  useEffect(() => {
    if (!unknown) return;
    const timer = window.setTimeout(() => setUnknown(null), 6000);
    return () => window.clearTimeout(timer);
  }, [unknown]);

  return createPortal(
    <div ref={root} role="dialog" aria-modal="true" aria-label={t('open')} data-full="page" data-testid="machine-mode" className="adm adm-pr-pl-machine">
      <div className="adm-pr-pl-mtop">
        <button type="button" className="adm-pr-pl-exit" onClick={exit} data-testid="machine-exit">
          <X aria-hidden />
          <span>{t('exit')}</span>
        </button>
        <span className="adm-pr-pl-mtitle">{title}</span>
        <span className="adm-pr-pl-mcount">{count}</span>
      </div>
      <div className="adm-pr-pl-mnotes">
        {notices}
        {awake === false && <p data-testid="machine-awake">{t('awakeNo')}</p>}
        <p role="status" className="adm-pr-pl-unknown" data-testid="machine-unknown">
          {unknown ? t('unknown', { code: unknown }) : ''}
        </p>
      </div>
      {children}
    </div>,
    document.body,
  );
}
