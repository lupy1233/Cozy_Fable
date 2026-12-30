'use client';

import type { SceneView, SceneViewRoom } from '@marketplace/pricing';
import { useLocale, useTranslations } from 'next-intl';
import { ChevronLeft, ChevronRight, Focus } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState, type ComponentType, type KeyboardEvent, type ReactNode } from 'react';
import { fromOffer, settleRoom } from '@/components/production3d/room-offer';
import { cn } from '@/lib/utils';
import type { SceneCanvasProps } from './scene-canvas';
import type { ScenePreset } from './room-view';
import { SceneStage } from './scene-stage';

/* Oferta in 3D, asa cum o vede clientul: camera cu mobila, numerele corpurilor, numele si marimea celui ales, „doar corpul
   acesta” si glisorul care departeaza corpurile. Nimic despre piese, gauri, feronerie sau costuri: vederea primita de la server
   nu le are. Pe telefon corpul ales sta intr-un card sub imagine (cu inainte / inapoi), pe ecranul mare e o lista. */

/** `cabinet` = indicele corpului din camera (RoomChoice) */
interface Piece { cabinet: number; nr: string; name: string; size: string | null }

function usePieces(view: SceneView, room: SceneViewRoom | undefined): Piece[] {
  const t = useTranslations('Scene3d'), locale = useLocale();
  return useMemo(() => {
    if (!room) return [];
    const cm = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
    const { cabinets } = fromOffer(settleRoom(room, view.materials), view.materials, (m) => ({ color: m.color, roughness: 1, grain: false, glass: false, metal: false }));
    return cabinets.map(({ no, name, size }, cabinet) => ({ cabinet, nr: no, name, size: size && t('clientRoom.pieceSize', { width: cm.format(size[0] / 10), height: cm.format(size[1] / 10), depth: cm.format(size[2] / 10) }) }));
  }, [view, room, t, locale]);
}

const badge = 'grid h-7 min-w-7 shrink-0 place-items-center rounded-full border px-1 text-xs font-semibold tabular-nums', small = 'max-sm:h-6 max-sm:min-w-6 max-sm:text-meta';
const plain = 'border-walnut/60 bg-surface text-walnut-deep', chosen = 'border-walnut bg-walnut text-white';
/* glisorul se trage lin, din 1 in 1; sagetile il muta din 5 in 5 (Home si End le stie browserul) */
const ARROWS: Partial<Record<string, number>> = { ArrowRight: 5, ArrowUp: 5, ArrowLeft: -5, ArrowDown: -5 };
/* 44 px la atingere (telefon, tableta), mai scunde la mouse */
const chip = (active: boolean) => cn('inline-flex min-h-11 items-center justify-center gap-1.5 rounded-full border px-4 text-ui transition-colors lg:[@media(pointer:fine)]:min-h-9', active ? 'border-walnut bg-walnut text-white' : 'border-border-2 bg-surface text-foreground hover:bg-walnut-soft');

export interface ClientSceneProps {
  view: SceneView; rooms: SceneViewRoom[]; roomIndex: number; onRoom: (index: number) => void;
  presets: readonly ScenePreset[]; preset: ScenePreset; nonce: number; onPreset: (p: ScenePreset) => void;
  Canvas: ComponentType<SceneCanvasProps>;
  /** in locul imaginii cand browserul nu poate 3D; numele si marimile raman */
  blocked: ReactNode | null;
  onStats?: SceneCanvasProps['onStats'];
}

export function ClientScene({ view, rooms, roomIndex, onRoom, presets, preset, nonce, onPreset, Canvas, blocked, onStats }: ClientSceneProps) {
  const t = useTranslations('Scene3d'), sliderId = useId();
  const room = rooms[roomIndex], pieces = usePieces(view, room);
  const [selected, setSelected] = useState<number | null>(null);
  const [only, setOnly] = useState(false);
  const [apart, setApart] = useState(0);
  const numbers = useRef<HTMLDivElement>(null), list = useRef<HTMLOListElement>(null);
  const pick = (cabinet: number | null) => { setSelected(cabinet); if (cabinet === null) setOnly(false); };
  const enter = (i: number) => { onRoom(i); onPreset('corner'); pick(null); setApart(0); };
  const current = selected === null ? null : pieces[selected] ?? null;
  const step = (by: number) => pick(selected === null ? (by > 0 ? 0 : pieces.length - 1) : (selected + by + pieces.length) % pieces.length);
  const nudge = (e: KeyboardEvent) => {
    const by = ARROWS[e.key];
    if (!by) return;
    e.preventDefault();
    setApart((x) => Math.max(0, Math.min(100, x + by)));
  };
  /* corpul ales in imagine se vede si in lista */
  useEffect(() => {
    if (selected === null) return;
    const row = list.current?.querySelector<HTMLElement>(`[data-row="${selected}"]`);
    if (row?.offsetParent) row.scrollIntoView?.({ block: 'nearest' });
  }, [selected]);

  const onlyButton = (id: string, className?: string) => (
    <button type="button" aria-pressed={only} onClick={() => setOnly((x) => !x)} className={cn(chip(only), className)} data-testid={id}>
      <Focus className="h-4 w-4" aria-hidden />
      {t('client.only')}
    </button>
  );

  return (
    // telefonul tinut pe lat: cardul corpului sta langa imagine, altfel din ea ramane o fasie
    <div className="flex min-h-0 flex-1 flex-col [@media(min-width:560px)_and_(max-width:1023px)_and_(max-height:480px)]:flex-row lg:flex-row" data-testid="scene3d-client">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <div className="relative min-h-0 flex-1 bg-surface-2">
          {blocked ?? (
            <SceneStage Canvas={Canvas} label={t('client.picture', { room: room?.name ?? '', count: pieces.length })} view={view} roomIndex={roomIndex} preset={preset} presetNonce={nonce} quality="quality" byCategory={false} onStats={onStats} smooth
              apart={apart / 100} choice={{ selected, isolate: only, onSelect: pick }} labels={numbers}>
              {/* numerele se aseaza la fiecare cadru (RoomStage); pentru cititorul de ecran sunt lista si cardul */}
              <div ref={numbers} aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden" data-testid="scene3d-numbers">
                {pieces.map((p) => (
                  <span key={`${roomIndex}-${p.cabinet}`} data-cabinet={p.cabinet} style={{ visibility: 'hidden' }} className={cn(badge, small, 'absolute left-0 top-0 shadow-sm', p.cabinet === selected ? chosen : plain)}>{p.nr}</span>
                ))}
              </div>
            </SceneStage>
          )}
          <div className="pointer-events-none absolute inset-2 flex flex-col items-center justify-between gap-2 sm:items-start lg:inset-3" data-testid="scene3d-toolbar">
            {rooms.length > 1 ? (
              <div className="pointer-events-auto flex max-w-full gap-1 overflow-x-auto rounded-full bg-surface/90 p-1 shadow-sm backdrop-blur-sm" role="tablist" aria-label={t('rooms')}>
                {rooms.map((r, i) => (
                  <button key={i} type="button" role="tab" aria-selected={i === roomIndex} className={cn(chip(i === roomIndex), 'max-w-48 shrink-0')} onClick={() => enter(i)} data-testid={`scene3d-room-${i}`}>
                    <span className="truncate">{r.name}</span>
                  </button>
                ))}
              </div>
            ) : <span />}
            {!blocked && (
              <div className="pointer-events-auto flex gap-1 rounded-full bg-surface/90 p-1 shadow-sm backdrop-blur-sm" role="group" aria-label={t('views')}>
                {presets.map((p) => (
                  <button key={p} type="button" className={chip(preset === p)} aria-pressed={preset === p} onClick={() => onPreset(p)} data-testid={`scene3d-preset-${p}`}>
                    {t(`preset.${p}`)}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
        {!blocked && (
          <div className="flex items-center gap-4 border-t border-border px-4 lg:px-5">
            <label htmlFor={sliderId} className="shrink-0 text-ui font-medium">{t('client.apart')}</label>
            <input id={sliderId} type="range" min={0} max={100} step={1} value={apart} onChange={(e) => setApart(Number(e.currentTarget.value))} onKeyDown={nudge} aria-valuetext={`${apart} %`}
              className="box-content min-w-0 flex-1 py-[13px] accent-walnut lg:max-w-md" data-testid="scene3d-apart" />
          </div>
        )}
      </div>

      {/* telefon si tableta in picioare: corpul ales, cu inainte / inapoi */}
      <section aria-label={t('client.pieces')} className="border-t border-border px-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-1 [@media(min-width:560px)_and_(max-width:1023px)_and_(max-height:480px)]:flex [@media(min-width:560px)_and_(max-width:1023px)_and_(max-height:480px)]:w-60 [@media(min-width:560px)_and_(max-width:1023px)_and_(max-height:480px)]:shrink-0 [@media(min-width:560px)_and_(max-width:1023px)_and_(max-height:480px)]:flex-col [@media(min-width:560px)_and_(max-width:1023px)_and_(max-height:480px)]:justify-center [@media(min-width:560px)_and_(max-width:1023px)_and_(max-height:480px)]:border-l [@media(min-width:560px)_and_(max-width:1023px)_and_(max-height:480px)]:border-t-0 lg:hidden" data-testid="scene3d-card">
        <div className="flex items-center gap-1">
          <button type="button" onClick={() => step(-1)} aria-label={t('client.previous')} disabled={!pieces.length} className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-walnut hover:bg-walnut-soft disabled:opacity-40" data-testid="scene3d-previous">
            <ChevronLeft className="h-5 w-5" aria-hidden />
          </button>
          <div aria-live="polite" className="flex min-h-14 min-w-0 flex-1 items-center justify-center gap-2">
            {current ? (
              <>
                <span className={cn(badge, chosen)}>{current.nr}</span>
                <span className="min-w-0">
                  <span className="line-clamp-3 text-sm font-semibold" data-testid="scene3d-name">{current.name}</span>
                  {current.size && <span className="block text-xs tabular-nums text-muted-foreground">{current.size}</span>}
                </span>
              </>
            ) : <span className="text-center text-ui text-muted-foreground">{t('client.tap')}</span>}
          </div>
          <button type="button" onClick={() => step(1)} aria-label={t('client.next')} disabled={!pieces.length} className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-walnut hover:bg-walnut-soft disabled:opacity-40" data-testid="scene3d-next">
            <ChevronRight className="h-5 w-5" aria-hidden />
          </button>
        </div>
        <div className="flex min-h-11 items-center justify-center">
          {current && !blocked ? onlyButton('scene3d-only') : <Notes approximate={!!room?.approximate} />}
        </div>
      </section>

      {/* ecran mare: toate corpurile */}
      <aside aria-label={t('client.pieces')} className="hidden w-80 shrink-0 flex-col border-l border-border lg:flex" data-testid="scene3d-list">
        <div className="border-b border-border px-5 py-3">
          <h4 className="font-serif text-base leading-tight">{t('client.pieces')}</h4>
          <p className="mt-0.5 text-xs text-muted-foreground">{t('client.piecesHint')}</p>
        </div>
        <ol ref={list} className="min-h-0 flex-1 overflow-y-auto p-2">
          {pieces.map((p) => {
            const on = p.cabinet === selected;
            return (
              <li key={p.cabinet} data-row={p.cabinet} className={cn('rounded-lg', on && 'bg-walnut-soft')}>
                <button type="button" aria-pressed={on} onClick={() => pick(on ? null : p.cabinet)} className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left hover:bg-walnut-soft" data-testid={`scene3d-piece-${p.cabinet}`}>
                  <span className={cn(badge, on ? chosen : plain)}>{p.nr}</span>
                  <span className="min-w-0">
                    <span className="block text-sm font-medium leading-snug">{p.name}</span>
                    {p.size && <span className="block text-xs tabular-nums text-muted-foreground">{p.size}</span>}
                  </span>
                </button>
                {on && !blocked && <div className="px-3 pb-3 pl-[3.25rem]">{onlyButton('scene3d-only-list')}</div>}
              </li>
            );
          })}
        </ol>
        <div className="border-t border-border px-5 py-3"><Notes approximate={!!room?.approximate} /></div>
      </aside>
    </div>
  );
}

function Notes({ approximate }: { approximate: boolean }) {
  const t = useTranslations('Scene3d');
  return (
    <p className="text-balance text-center text-xs text-muted-foreground lg:text-left">
      {approximate && <span data-testid="scene3d-approximate">{t('approximateClient')} </span>}
      {t('client.note')}
    </p>
  );
}
