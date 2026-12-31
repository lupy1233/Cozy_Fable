'use client';

import { Box, Camera, CircleCheck, DoorClosed, DoorOpen, Ellipsis, HelpCircle, Magnet, MoonStar, PanelsTopLeft, Scan, Square, Sun, Sunrise, TriangleAlert, type LucideIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, type ReactNode } from 'react';
import { useStudioStore } from '@/stores/studio-store';
import { cn } from '@/lib/utils';
import type { Daytime } from './daylight';
import type { CameraView } from './studio-camera';
import { useStudioView } from './studio-view';
import { barAction, barSheet } from './toolbar-style';

const VIEWS: { view: CameraView; icon: LucideIcon; key: string }[] = [
  { view: 'corner', icon: Box, key: '1' },
  { view: 'front', icon: Square, key: '2' },
  { view: 'top', icon: PanelsTopLeft, key: '3' },
  { view: 'fit', icon: Scan, key: 'C' },
];
const LIGHT: Record<Daytime, LucideIcon> = { morning: Sunrise, day: Sun, evening: MoonStar };

interface Checks { checkCount: number; checksOpen: boolean; onChecks: () => void }

// Lumina de dimineata, de zi sau de seara: o apasare trece la urmatoarea. Butonul nu se strange sub latimea lui „Seara”, ca bara sa
// nu sara sub deget.
function LightButton() {
  const t = useTranslations('Studio.light');
  const daytime = useStudioView((s) => s.daytime);
  const next = useStudioView((s) => s.nextLight);
  const face = (time: Daytime) => {
    const Icon = LIGHT[time];
    return (
      <span aria-hidden className={cn('col-start-1 row-start-1 flex items-center justify-center gap-1.5', time !== daytime && 'invisible')}>
        <Icon className="size-4 shrink-0" />
        <span className="hidden min-[390px]:inline">{t(time)}</span>
      </span>
    );
  };
  return (
    <button type="button" onClick={next} aria-label={t('now', { time: t(daytime) })} title={`${t('hint')} (L)`} data-testid="studio-light" className={cn(barAction, 'grid max-sm:px-2', daytime !== 'day' && 'text-walnut-deep')}>
      {face(daytime)}
      {daytime !== 'evening' && face('evening')}
    </button>
  );
}

// Bara vederii: pozitii gata facute ale camerei de filmat si lumina. Pe calculator are si restul: magnetul, usile, verificarile;
// pe telefon acestea stau in „Mai multe”, fiecare cu numele ei.
export function StudioViewBar({ checkCount, checksOpen, onChecks, moreOpen, onMore, className }: Checks & { moreOpen: boolean; onMore: () => void; className?: string }) {
  const t = useTranslations('Studio.view');
  const tc = useTranslations('Studio.checks');
  const look = useStudioView((s) => s.look);
  const allOpen = useStudioView((s) => s.allOpen);
  const setAllOpen = useStudioView((s) => s.setAllOpen);
  const magnet = useStudioStore((s) => s.magnet);
  const setMagnet = useStudioStore((s) => s.setMagnet);
  const CheckIcon = checkCount ? TriangleAlert : CircleCheck, Doors = allOpen ? DoorOpen : DoorClosed;
  const doorsLabel = t(allOpen ? 'doorsClose' : 'doorsOpen');
  const wide = cn(barAction, 'max-lg:hidden');
  return (
    <div role="toolbar" aria-label={t('label')} data-testid="studio-view-bar" className={cn('pointer-events-auto flex max-w-full items-center p-0.5 lg:gap-0.5 lg:p-1', barSheet, className)}>
      {VIEWS.map(({ view, icon: Icon, key }) => (
        <button key={view} type="button" onClick={() => look(view)} aria-label={t(view)} title={`${t(`${view}Hint`)} (${key})`} className={cn(barAction, 'max-sm:px-2', view === 'fit' && 'max-lg:hidden')}>
          <Icon aria-hidden className="size-4 shrink-0 max-lg:hidden" />
          <span className="lg:max-[1399.98px]:hidden">{t(view)}</span>
        </button>
      ))}
      <span aria-hidden className="mx-0.5 h-6 w-px bg-border" />
      <LightButton />
      <button type="button" aria-expanded={moreOpen} aria-controls="studio-more" aria-label={t('more')} title={t('more')} onClick={onMore} className={cn(barAction, 'lg:hidden')}>
        <Ellipsis aria-hidden className="size-5 shrink-0" />
        {checkCount > 0 && <span aria-hidden className="-ml-1 size-2 rounded-full bg-[#b7791f]" />}
      </button>
      <span aria-hidden className="mx-0.5 h-6 w-px bg-border max-lg:hidden" />
      <button type="button" aria-pressed={magnet} aria-label={t('magnet')} title={`${t('magnetHint')} (M)`} onClick={() => setMagnet(!magnet)} className={wide}>
        <Magnet aria-hidden className="size-4 shrink-0" />
        <span className="hidden min-[1400px]:inline">{t('magnet')}</span>
      </button>
      <button type="button" aria-pressed={allOpen} aria-label={doorsLabel} title={`${t('doorsHint')} (O)`} onClick={() => setAllOpen(!allOpen)} className={wide}>
        <Doors aria-hidden className="size-4 shrink-0" />
        <span className="hidden min-[1400px]:inline">{doorsLabel}</span>
      </button>
      <button type="button" aria-expanded={checksOpen} aria-controls="studio-checks" aria-label={tc('count', { count: checkCount })} title={tc('count', { count: checkCount })} onClick={onChecks} className={wide}>
        <CheckIcon aria-hidden className={cn('size-4 shrink-0', checkCount ? 'text-[#b7791f]' : 'text-sage')} />
        <span className="hidden min-[1400px]:inline">{tc('label')}</span>
        {checkCount > 0 && <span className="text-xs font-semibold tabular-nums">{checkCount}</span>}
      </button>
    </div>
  );
}

// „Mai multe”, pe telefon: ce nu incape in bara, cu tot cu nume.
export function StudioMorePanel({ checkCount, onChecks, onPhoto, onTour, onClose }: Omit<Checks, 'checksOpen'> & { onPhoto: () => void; onTour: () => void; onClose: () => void }) {
  const t = useTranslations('Studio');
  const look = useStudioView((s) => s.look);
  const allOpen = useStudioView((s) => s.allOpen);
  const setAllOpen = useStudioView((s) => s.setAllOpen);
  const magnet = useStudioStore((s) => s.magnet);
  const setMagnet = useStudioStore((s) => s.setMagnet);
  const box = useRef<HTMLDivElement>(null);
  // o apasare in alta parte inchide panoul; butonul „Mai multe” isi face singur treaba
  useEffect(() => {
    const away = (e: PointerEvent) => {
      const at = e.target as Element;
      if (!box.current?.contains(at) && !at.closest?.('[aria-controls="studio-more"]')) onClose();
    };
    window.addEventListener('pointerdown', away, true);
    return () => window.removeEventListener('pointerdown', away, true);
  }, [onClose]);
  // dupa alegere panoul se inchide; magnetul ramane la vedere, ca sa se vada cum s-a schimbat
  const item = (Icon: LucideIcon, text: ReactNode, onClick: () => void, pressed?: boolean) => (
    <button type="button" aria-pressed={pressed} onClick={() => { onClick(); if (pressed === undefined) onClose(); }} className={cn(barAction, 'w-full justify-start gap-2.5 px-3 text-left leading-tight')}>
      <Icon aria-hidden className="size-4 shrink-0 text-walnut" />
      <span className="min-w-0">{text}</span>
    </button>
  );
  return (
    <div ref={box} id="studio-more" role="group" aria-label={t('view.more')} className={cn('pointer-events-auto grid w-full max-w-md grid-cols-2 gap-0.5 p-1.5 lg:hidden motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-2', barSheet)}>
      {item(Scan, t('view.fit'), () => look('fit'))}
      {item(Camera, t('photo.save'), onPhoto)}
      {item(allOpen ? DoorOpen : DoorClosed, t(allOpen ? 'view.doorsClose' : 'view.doorsOpen'), () => setAllOpen(!allOpen))}
      {item(checkCount ? TriangleAlert : CircleCheck, <>{t('checks.label')}{checkCount > 0 && ` (${checkCount})`}</>, onChecks)}
      {item(Magnet, t('view.magnet'), () => setMagnet(!magnet), magnet)}
      {item(HelpCircle, t('tutorial.replay'), onTour)}
    </div>
  );
}
