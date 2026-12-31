'use client';

import type { StudioPiece, StudioRoom, StudioScene } from '@marketplace/shared';
import { Html } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { CircleCheck, TriangleAlert, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { cn } from '@/lib/utils';
import type { RoomCheck, RoomCheckKind } from './room-checks';
import { isDragging, useStudioDrag } from './studio-drag';

const TEXT: Record<RoomCheckKind, string> = {
  DOOR_BLOCKED: 'doorBlocked',
  WINDOW_COVERED: 'windowCovered',
  OUTLET_COVERED: 'outletCovered',
  LEAF_BLOCKED: 'leafBlocked',
  DRAWER_BLOCKED: 'drawerBlocked',
  NARROW_PASSAGE: 'narrowPassage',
  UNREACHABLE: 'unreachable',
};

function useCheckText(scene: StudioScene, pieces: Record<string, StudioPiece>) {
  const t = useTranslations('Studio.checks');
  const nameOf = (id?: string) => {
    const placement = scene.placements.find((p) => p.id === id);
    return placement ? pieces[placement.pieceId]?.name ?? '' : '';
  };
  return (check: RoomCheck) => {
    const hitsWall = (check.kind === 'LEAF_BLOCKED' || check.kind === 'DRAWER_BLOCKED') && !check.otherId;
    const door = check.kind === 'UNREACHABLE' && !check.placementId;
    return t(`${TEXT[check.kind]}${hitsWall ? 'Wall' : door ? 'Door' : ''}`, { name: nameOf(check.placementId), other: nameOf(check.otherId), cm: check.cm ?? 0 });
  };
}

type Point = { x: number; y: number; z: number };

// Un perete intreg sta intre camera de filmat (aflata in afara) si locul din camera?
export function behindWall(from: Point, to: Point, room: Pick<StudioRoom, 'widthM' | 'depthM' | 'wallHeightM'>): boolean {
  return (['x', 'z'] as const).some((axis) => {
    const other = axis === 'x' ? 'z' : 'x';
    const plane = Math.sign(from[axis]) * ((axis === 'x' ? room.widthM : room.depthM) / 2);
    if (Math.abs(from[axis]) <= Math.abs(plane)) return false;
    const t = (plane - from[axis]) / (to[axis] - from[axis]);
    return Math.abs(from[other] + t * (to[other] - from[other])) <= (other === 'x' ? room.widthM : room.depthM) / 2
      && from.y + t * (to.y - from.y) < room.wallHeightM;
  });
}

// Semnele mici din camera: deasupra piesei sau pe podea, la trecerea ingusta. Nu prind apasarile si dispar cat timp se trage ceva.
// Cu peretii intregi, un semn acoperit de perete nu pluteste peste el (lista din panou il spune oricum).
export function CheckMarkers({ checks, room, cutaway }: { checks: readonly RoomCheck[]; room: StudioRoom; cutaway: boolean }) {
  const dragging = useStudioDrag(isDragging);
  const [covered, setCovered] = useState('');
  useFrame(({ camera }) => {
    const next = cutaway ? '' : checks.filter((c) => behindWall(camera.position, c.at, room)).map((c) => c.id).join('\n');
    if (next !== covered) setCovered(next);
  });
  if (dragging) return null;
  const hidden = new Set(covered.split('\n'));
  // un singur semn pe piesa, oricate observatii are
  const seen = new Set<string>();
  const shown = checks.filter((c) => {
    if (hidden.has(c.id)) return false;
    if (!c.placementId) return true;
    if (seen.has(c.placementId)) return false;
    seen.add(c.placementId);
    return true;
  });
  return (
    <group>
      {shown.map((c) => (
        <Html key={c.id} center position={[c.at.x, c.at.y, c.at.z]} zIndexRange={[4, 0]} style={{ pointerEvents: 'none' }}>
          <span data-testid="studio-check-marker" className="inline-flex h-6 min-w-6 items-center justify-center gap-1 whitespace-nowrap rounded-full border border-white bg-[#b7791f] px-1.5 text-xs font-semibold tabular-nums text-white shadow">
            {c.cm !== undefined ? `${c.cm} cm` : '!'}
          </span>
        </Html>
      ))}
    </group>
  );
}

export function StudioChecksPanel({ checks, scene, pieces, onSelect, onClose, className }: {
  checks: readonly RoomCheck[];
  scene: StudioScene;
  pieces: Record<string, StudioPiece>;
  onSelect: (placementId: string) => void;
  onClose: () => void;
  className?: string;
}) {
  const t = useTranslations('Studio.checks');
  const tStudio = useTranslations('Studio');
  const text = useCheckText(scene, pieces);
  return (
    <section id="studio-checks" aria-label={t('title')} className={cn('pointer-events-auto flex w-[min(380px,100%)] flex-col rounded-xl border border-border-2 bg-surface/95 shadow-sheet backdrop-blur-md', className)}>
      <div className="flex items-center justify-between gap-2 border-b border-border py-1.5 pl-4 pr-1.5">
        <h2 className="heading-card">{t('title')}</h2>
        <button type="button" onClick={onClose} aria-label={tStudio('close')} className="grid h-11 w-11 place-items-center rounded-full text-muted-foreground hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut sm:h-9 sm:w-9">
          <X aria-hidden className="h-4 w-4" />
        </button>
      </div>
      <div className="max-h-[34dvh] overflow-y-auto p-3 text-sm leading-relaxed" role="status">
        {checks.length === 0 ? (
          <p className="flex items-start gap-2 text-sage-ink"><CircleCheck aria-hidden className="mt-0.5 h-4 w-4 shrink-0" />{t('none')}</p>
        ) : (
          <>
            <ul className="flex flex-col gap-1">
              {checks.map((c) => {
                const body = <><TriangleAlert aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-[#b7791f]" /><span>{text(c)}</span></>;
                const row = 'flex w-full items-start gap-2 rounded-md px-1.5 py-1.5 text-left';
                return (
                  <li key={c.id}>
                    {c.placementId
                      ? <button type="button" onClick={() => onSelect(c.placementId!)} className={cn(row, 'hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut max-sm:min-h-11')}>{body}</button>
                      : <span className={row}>{body}</span>}
                  </li>
                );
              })}
            </ul>
            <p className="mt-2 border-t border-dashed border-border-2 px-1.5 pt-2 text-xs text-muted-foreground">{t('hint')}</p>
          </>
        )}
      </div>
    </section>
  );
}
