'use client';

import { Box, CircleCheck, DoorClosed, DoorOpen, Magnet, PanelsTopLeft, Scan, Square, TriangleAlert, type LucideIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useStudioStore } from '@/stores/studio-store';
import { cn } from '@/lib/utils';
import type { CameraView } from './studio-camera';
import { useStudioView } from './studio-view';

const VIEWS: { view: CameraView; icon: LucideIcon; key: string }[] = [
  { view: 'corner', icon: Box, key: '1' },
  { view: 'front', icon: Square, key: '2' },
  { view: 'top', icon: PanelsTopLeft, key: '3' },
  { view: 'fit', icon: Scan, key: 'C' },
];

const action =
  'inline-flex h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-lg px-2.5 text-sm text-foreground transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut max-[374px]:min-w-10 max-[374px]:px-2 sm:h-10 sm:min-w-10';

// Bara vederii: pozitii gata facute ale camerei de filmat, magnetul si usile. Textul apare cand incape langa panouri.
export function StudioViewBar({ checkCount, checksOpen, onChecks, className }: { checkCount: number; checksOpen: boolean; onChecks: () => void; className?: string }) {
  const t = useTranslations('Studio.view');
  const tc = useTranslations('Studio.checks');
  const CheckIcon = checkCount ? TriangleAlert : CircleCheck;
  const look = useStudioView((s) => s.look);
  const allOpen = useStudioView((s) => s.allOpen);
  const setAllOpen = useStudioView((s) => s.setAllOpen);
  const magnet = useStudioStore((s) => s.magnet);
  const setMagnet = useStudioStore((s) => s.setMagnet);
  const pressed = 'bg-walnut-soft text-walnut-deep hover:bg-walnut-soft';
  const Doors = allOpen ? DoorOpen : DoorClosed;
  const doorsLabel = t(allOpen ? 'doorsClose' : 'doorsOpen');
  return (
    <div role="toolbar" aria-label={t('label')} data-testid="studio-view-bar" className={cn('pointer-events-auto flex max-w-full items-center gap-0.5 rounded-xl border border-border-2 bg-surface/95 p-1 shadow-sm backdrop-blur-md', className)}>
      {VIEWS.map(({ view, icon: Icon, key }) => (
        <button key={view} type="button" onClick={() => look(view)} aria-label={t(view)} title={`${t(`${view}Hint`)} (${key})`} className={action}>
          <Icon aria-hidden className="h-4 w-4 shrink-0" />
          <span className="hidden min-[1400px]:inline">{t(view)}</span>
        </button>
      ))}
      <span aria-hidden className="mx-0.5 h-6 w-px bg-border max-[374px]:hidden" />
      <button type="button" aria-pressed={magnet} aria-label={t('magnet')} title={`${t('magnetHint')} (M)`} onClick={() => setMagnet(!magnet)} className={cn(action, magnet && pressed)}>
        <Magnet aria-hidden className="h-4 w-4 shrink-0" />
        <span className="hidden min-[1400px]:inline">{t('magnet')}</span>
      </button>
      <button type="button" aria-pressed={allOpen} aria-label={doorsLabel} title={`${t('doorsHint')} (O)`} onClick={() => setAllOpen(!allOpen)} className={cn(action, allOpen && pressed)}>
        <Doors aria-hidden className="h-4 w-4 shrink-0" />
        <span className="hidden min-[1400px]:inline">{doorsLabel}</span>
      </button>
      <button type="button" aria-expanded={checksOpen} aria-controls="studio-checks" aria-label={tc('count', { count: checkCount })} title={tc('count', { count: checkCount })} onClick={onChecks} className={cn(action, checksOpen && pressed)}>
        <CheckIcon aria-hidden className={cn('h-4 w-4 shrink-0', checkCount ? 'text-[#b7791f]' : 'text-sage')} />
        <span className="hidden min-[1400px]:inline">{tc('label')}</span>
        {checkCount > 0 && <span className="font-mono text-meta tabular-nums">{checkCount}</span>}
      </button>
    </div>
  );
}
