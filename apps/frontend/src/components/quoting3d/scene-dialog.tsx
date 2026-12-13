'use client';

import type { SceneView } from '@marketplace/pricing';
import { SCENE_CATEGORY_COLORS } from '@marketplace/pricing';
import dynamic from 'next/dynamic';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Camera, Loader2, X } from 'lucide-react';
import { useDialogFocus } from '@/hooks/use-dialog-focus';
import type { Scene3dStats, ScenePreset, SceneQuality, SceneSnapshotFn } from './scene-canvas';

/* OR-7a — fereastra 3D a ofertei. Firma: camerele, prezentarile, nivelul rapid / calitate, culorile din catalog sau pe
   categorii si captura pentru prezentare. Clientul: doar rotire, zoom si prezentarile camerei (fara alte comenzi). */

// three.js se incarca doar cand fereastra se deschide (ca vizualizatorul piesei, U4)
const SceneCanvas = dynamic(() => import('./scene-canvas'), {
  ssr: false,
  loading: () => <div className="grid h-full place-items-center"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>,
});

function hasWebGl(): boolean {
  try {
    const canvas = document.createElement('canvas');
    return Boolean(canvas.getContext('webgl2') ?? canvas.getContext('webgl'));
  } catch {
    return false;
  }
}

const PRESETS: ScenePreset[] = ['front', 'corner', 'top'];
const CATEGORY_LEGEND = ['PAL', 'MDF', 'GLASS', 'WORKTOP', 'BACK', 'PRODUCT', 'METAL'] as const;

export interface Scene3dDialogProps {
  title: string;
  view: SceneView | null;
  loading?: boolean;
  error?: boolean;
  onRetry?: () => void;
  onClose: () => void;
  /** firma (toate comenzile) sau clientul (rotire, zoom, prezentari) */
  mode: 'firm' | 'client';
  /** numele fisierului capturii, fara extensie */
  fileName?: string;
}

export default function Scene3dDialog({ title, view, loading, error, onRetry, onClose, mode, fileName = 'oferta-3d' }: Scene3dDialogProps) {
  const t = useTranslations('Scene3d');
  const dialogRef = useDialogFocus(onClose);
  const [webgl] = useState(() => hasWebGl());
  const [roomIndex, setRoomIndex] = useState(0);
  const [preset, setPreset] = useState<ScenePreset>('corner');
  const [presetNonce, setPresetNonce] = useState(0);
  const [quality, setQuality] = useState<SceneQuality>('quality');
  const [byCategory, setByCategory] = useState(false);
  const snapshot = useRef<SceneSnapshotFn | null>(null);
  const firm = mode === 'firm';

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);

  const rooms = useMemo(() => view?.rooms.filter((r) => r.panels.length > 0) ?? [], [view]);
  const shown = useMemo<SceneView | null>(() => (view ? { rooms, materials: view.materials } : null), [view, rooms]);
  const room = rooms[roomIndex] ?? rooms[0];
  useEffect(() => {
    if (roomIndex >= rooms.length) setRoomIndex(0);
  }, [roomIndex, rooms.length]);

  const onSnapshot = useCallback((fn: SceneSnapshotFn) => {
    snapshot.current = fn;
  }, []);
  // masurarea pe placa video (raportul OR-7a): doar in dezvoltare, nu in productie
  const onStats = useCallback((s: Scene3dStats) => {
    if (process.env.NODE_ENV !== 'production') (window as unknown as { __scene3d?: Scene3dStats }).__scene3d = s;
  }, []);

  const capture = () => {
    const url = snapshot.current?.();
    if (!url) return;
    const a = document.createElement('a');
    a.href = url;
    a.download = `${fileName}-${roomIndex + 1}.png`;
    a.click();
  };

  const pick = (p: ScenePreset) => {
    setPreset(p);
    setPresetNonce((n) => n + 1);
  };

  const chip = (active: boolean) =>
    `inline-flex min-h-9 items-center rounded-full border px-3 text-xs transition-colors max-lg:min-h-11 ${active ? 'border-walnut bg-walnut text-white' : 'border-border-2 bg-surface text-foreground hover:bg-walnut-soft'}`;

  return createPortal(
    <div ref={dialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title} onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-2 backdrop-blur-sm sm:p-4" data-testid="scene3d-dialog">
      <div onClick={(e) => e.stopPropagation()} className="flex h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl bg-surface shadow-xl">
        <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-2">
          <div className="min-w-0">
            <h3 className="truncate font-serif text-lg leading-tight">{title}</h3>
            <p className="text-xs text-muted-foreground">{t(firm ? 'hintFirm' : 'hintClient')}</p>
          </div>
          <button type="button" onClick={onClose} aria-label={t('close')} data-testid="scene3d-close"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-walnut-soft hover:text-walnut">
            <X className="h-4 w-4" />
          </button>
        </div>

        {rooms.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2" data-testid="scene3d-toolbar">
            {rooms.length > 1 && (
              <div className="flex flex-wrap gap-1" role="tablist" aria-label={t('rooms')}>
                {rooms.map((r, i) => (
                  <button key={i} type="button" role="tab" aria-selected={i === roomIndex} className={chip(i === roomIndex)}
                    onClick={() => { setRoomIndex(i); setPresetNonce((n) => n + 1); }} data-testid={`scene3d-room-${i}`}>
                    {r.name}
                  </button>
                ))}
              </div>
            )}
            <div className="flex gap-1" role="group" aria-label={t('views')}>
              {PRESETS.map((p) => (
                <button key={p} type="button" className={chip(preset === p)} aria-pressed={preset === p} onClick={() => pick(p)} data-testid={`scene3d-preset-${p}`}>
                  {t(`preset.${p}`)}
                </button>
              ))}
            </div>
            {firm && (
              <>
                <div className="flex gap-1" role="group" aria-label={t('quality.label')}>
                  {(['fast', 'quality'] as const).map((q) => (
                    <button key={q} type="button" className={chip(quality === q)} aria-pressed={quality === q} onClick={() => setQuality(q)} data-testid={`scene3d-quality-${q}`}>
                      {t(`quality.${q}`)}
                    </button>
                  ))}
                </div>
                <div className="flex gap-1" role="group" aria-label={t('colors.label')}>
                  <button type="button" className={chip(!byCategory)} aria-pressed={!byCategory} onClick={() => setByCategory(false)} data-testid="scene3d-colors-catalog">
                    {t('colors.catalog')}
                  </button>
                  <button type="button" className={chip(byCategory)} aria-pressed={byCategory} onClick={() => setByCategory(true)} data-testid="scene3d-colors-category">
                    {t('colors.category')}
                  </button>
                </div>
                <button type="button" className={`${chip(false)} gap-1.5 sm:ml-auto`} onClick={capture} disabled={!webgl} data-testid="scene3d-capture">
                  <Camera className="h-3.5 w-3.5" aria-hidden />
                  {t('capture')}
                </button>
              </>
            )}
          </div>
        )}

        <div className="relative min-h-0 flex-1 bg-[#f7f3ec]">
          {loading ? (
            <div className="grid h-full place-items-center"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
          ) : error ? (
            <div className="grid h-full place-items-center p-6 text-center text-sm text-muted-foreground" role="alert">
              <div className="space-y-3">
                <p>{t('error')}</p>
                {onRetry && <button type="button" className={chip(false)} onClick={onRetry}>{t('retry')}</button>}
              </div>
            </div>
          ) : !shown || !room ? (
            <div className="grid h-full place-items-center p-6 text-center text-sm text-muted-foreground" data-testid="scene3d-empty">{t('empty')}</div>
          ) : !webgl ? (
            <div className="grid h-full place-items-center p-6 text-center text-sm text-muted-foreground" data-testid="scene3d-no-webgl">{t('noWebgl')}</div>
          ) : (
            <SceneCanvas view={shown} roomIndex={Math.min(roomIndex, rooms.length - 1)} preset={preset} presetNonce={presetNonce}
              quality={firm ? quality : 'quality'} byCategory={firm && byCategory} onSnapshot={onSnapshot} onStats={onStats} />
          )}
          {room && (
            <div className="pointer-events-none absolute bottom-2 left-2 right-2 flex flex-wrap items-end justify-between gap-2 text-xs">
              {room.approximate ? (
                <span className="rounded-md bg-surface/90 px-2 py-1 text-muted-foreground shadow-sm" data-testid="scene3d-approximate">{t('approximate')}</span>
              ) : <span />}
              {firm && byCategory && (
                <span className="flex flex-wrap gap-2 rounded-md bg-surface/90 px-2 py-1 shadow-sm" data-testid="scene3d-legend">
                  {CATEGORY_LEGEND.map((k) => (
                    <span key={k} className="inline-flex items-center gap-1">
                      <span className="h-3 w-3 rounded-sm" style={{ background: SCENE_CATEGORY_COLORS[k] }} aria-hidden />
                      {t(`kind.${k}`)}
                    </span>
                  ))}
                </span>
              )}
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
