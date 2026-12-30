'use client';

import type { Piece3dKind, PieceConfig3d } from '@marketplace/shared';
import { Pointer, X } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { retireCanvas } from '@/components/production3d/webgl';
import { formatDimension } from '@/lib/dimension-format';
import { cn } from '@/lib/utils';
import { isNarrow, type EditorLayout } from './editor-layout';
import { PieceCanvas } from './piece-canvas';
import { pieceSizeBox, SizeLayer, type SizeKey } from './size-lines';
import type { SnapshotFn, ZoneRef } from './zone-ref';

// Modelul 3D al editorului: scena, marimile scrise pe ea si motivele ("am lasat 2 sertare...").
// Un singur element, in acelasi loc din pagina la orice latime: scena nu se reporneste niciodata.

// telefon: modelul, partile si prima comanda incap deasupra barei cu butoane (393x659, 375x667)
const HEIGHT: Record<EditorLayout, string> = {
  phone: 'h-[clamp(7.25rem,calc(100svh-28.75rem),46svh)]',
  tablet: 'h-[clamp(13rem,42svh,24rem)]',
  // telefonul tinut pe lat: tot modelul se vede intre antet si bara cu butoane
  wide: 'h-[clamp(20rem,calc(100svh-28.5rem),34rem)] [@media(max-height:479px)]:h-[clamp(9rem,calc(100svh-9.5rem),20rem)]',
  large: 'h-[clamp(20rem,calc(100svh-29.5rem),36rem)] [@media(max-height:479px)]:h-[clamp(9rem,calc(100svh-9.5rem),20rem)]',
};

// fara randul de parti (pat, masa, bancuta...) modelul ia si locul lui
const TALL = 'h-[clamp(10.5rem,calc(100svh-25.5rem),50svh)]';

// d4: contextul 3D se testeaza o data si se inchide pe loc; three cere WebGL 2
export function hasWebGl(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    gl?.getExtension?.('WEBGL_lose_context')?.loseContext();
    return Boolean(gl);
  } catch {
    return false;
  }
}

function Reasons({ lines }: { lines: readonly string[] }) {
  const t = useTranslations('Configurator.config3d');
  const key = lines.join('\n');
  const [closed, setClosed] = useState('');
  if (!key && closed) setClosed('');
  const open = key !== '' && closed !== key;
  return (
    // peste marginea de jos a scenei: motivul apare fara sa mute glisorul de sub deget
    <div className={open ? 'absolute inset-x-1.5 bottom-1.5 z-[2] flex items-start rounded-lg bg-surface/95 pl-3 shadow-sheet' : 'sr-only'}>
      <ReasonList lines={lines} className="min-w-0 flex-1 py-2.5 text-foreground" />
      {open && (
        <button type="button" aria-label={t('gotIt')} onClick={() => setClosed(key)}
          className="grid h-11 w-11 shrink-0 place-items-center rounded-lg text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-walnut">
          <X aria-hidden className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}

// b7: ce s-a scos din alegerile clientului si de ce; revine singur cand regula nu mai e incalcata.
// Regiunea live sta montata mereu (goala fara motive), ca motivele noi sa fie anuntate.
export function ReasonList({ lines, className }: { lines: readonly string[]; className?: string }) {
  return (
    <div role="status" aria-live="polite" data-testid="cleanup-reasons" className={cn('text-xs leading-snug', className)}>
      {lines.length > 0 && (
        <ul className="flex flex-col gap-0.5">
          {lines.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

interface EditorStageProps {
  kind: Piece3dKind;
  config: PieceConfig3d;
  layout: EditorLayout;
  tall?: boolean;
  showSizes: boolean;
  activeSize?: SizeKey | null;
  // lipsa = piesa nu are curatare cu motive (mobilierul le spune langa camp)
  reasons?: readonly string[];
  // indemnul scurt de peste model, pana la prima apasare
  hint?: string;
  activeZone?: ZoneRef | null;
  openZones?: ReadonlySet<string>;
  onZoneClick?: (zone: ZoneRef) => void;
  onFrontSettled?: (key: string, open: boolean) => void;
  onSnapshotReady: (fn: SnapshotFn) => void;
}

// Restul paginii se redeseneaza des (ciorna salvata, imaginea urcata); scena doar cand i se schimba
// ceva: in repaus nu cere niciun cadru. Functiile primite trebuie sa fie stabile (useSteady).
const sameStage = (a: EditorStageProps, b: EditorStageProps) => {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]) as Set<keyof EditorStageProps>;
  return [...keys].every((key) => (key === 'reasons' ? a.reasons?.join('\n') === b.reasons?.join('\n') : Object.is(a[key], b[key])));
};

export const EditorStage = memo(function EditorStage({
  kind, config, layout, tall = false, showSizes, activeSize = null, reasons, hint, activeZone, openZones, onZoneClick, onFrontSettled, onSnapshotReady,
}: EditorStageProps) {
  const t = useTranslations('Configurator.config3d');
  const locale = useLocale();
  const box = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  // un singur context WebGL viu in pagina: la plecare se inchide pe loc. Efect obisnuit, nu de
  // asezare: curatarea parintelui (captura luata la iesirea de pe ecran) ruleaza inaintea lui.
  useEffect(() => {
    const el = box.current;
    return () => el?.querySelectorAll('canvas').forEach(retireCanvas);
  }, []);
  const sizeBox = useMemo(() => pieceSizeBox(config, kind), [config, kind]);
  const dim = (m: number) => formatDimension(m, { unit: 'cm', locale });
  const round = config.table?.shape === 'ROUND';
  const sizes: { key: SizeKey; name: string; value: string }[] = [
    { key: 'width', name: round ? t('diameter') : t('width'), value: dim(config.widthM) },
    { key: 'height', name: t('height'), value: dim(config.heightM) },
    // masa rotunda: diametrul o singura data
    ...(round ? [] : [{ key: 'depth' as const, name: t('depth'), value: dim(config.depthM) }]),
  ];
  return (
    <div ref={box} data-testid="scene-3d" role="group" aria-label={t('modelLabel')}
      className={cn('relative overflow-hidden rounded-xl border border-border-2 bg-surface-2', tall && layout === 'phone' ? TALL : HEIGHT[layout])}>
      <PieceCanvas
        kind={kind}
        config={config}
        activeZone={activeZone}
        openZones={openZones}
        onZoneClick={onZoneClick}
        onFrontSettled={onFrontSettled}
        onSnapshotReady={onSnapshotReady}
        className="h-full w-full"
        compact={isNarrow(layout)}
        sizes={{ box: sizeBox, layer, watch: `${activeSize}:${showSizes}` }}
      />
      <SizeLayer layer={layer} sizes={sizes} active={activeSize} shown={showSizes} />
      {hint && (
        // coltul liber: jos pe telefon (marimile sunt ascunse atunci), sus pe lat (jos stau marimile);
        // pe cele mai mici telefoane ar acoperi piesa, iar desenul de sub ea spune acelasi lucru
        <p className={cn('pointer-events-none absolute left-2 z-[1] flex max-w-[calc(100%-4.5rem)] items-center gap-1.5 rounded-full bg-surface/90 px-2.5 py-1 text-xs leading-tight text-ink-2 shadow-sm', isNarrow(layout) ? 'bottom-2 max-[359px]:hidden' : 'top-2')}>
          <Pointer aria-hidden className="h-3.5 w-3.5 shrink-0 text-walnut" />
          {hint}
        </p>
      )}
      {reasons && <Reasons lines={reasons} />}
    </div>
  );
}, sameStage);
