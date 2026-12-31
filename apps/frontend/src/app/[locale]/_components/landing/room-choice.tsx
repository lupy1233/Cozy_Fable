'use client';

import type { RoomType } from '@marketplace/shared';
import { Check } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';
import { useChosenRooms } from '@/stores/chosen-rooms';
import { LandingCta } from './landing-cta';
import { prepareHandOver } from './room-handover';
import s from './rooms.module.css';

export type RoomOption = { type: RoomType; name: string; picture: ReactNode };

// Partea vie a alegerii camerelor: sapte comutatoare si butonul care spune ce urmeaza („Cere oferte pentru bucatarie”).
// Imaginile si numele vin gata randate de pe server (room-picker.tsx). Alegerea sta in stores/chosen-rooms.ts, iar drumul
// spre formular il face cadrul paginii (room-links.tsx). Fara script butonul ramane un link obisnuit.
export function RoomChoice({
  rooms,
  className,
  frameClassName,
  ctaClassName,
  ctaButtonClassName,
}: {
  rooms: readonly RoomOption[];
  className?: string;
  frameClassName?: string;
  ctaClassName?: string;
  ctaButtonClassName?: string;
}) {
  const t = useTranslations('LandingV2.rooms');
  const chosen = useChosenRooms((c) => c.rooms);
  const toggle = useChosenRooms((c) => c.toggle);
  // o cerere inceputa nu se atinge: butonul spune din timp ca o continua, iar camera se adauga acolo
  const [started, setStarted] = useState(false);
  const asked = useRef(false);
  const any = chosen.length > 0;

  useEffect(() => {
    if (!any || asked.current) return;
    asked.current = true;
    prepareHandOver().then(setStarted, () => undefined);
  }, [any]);

  const n = chosen.length;
  // fara nicio camera aleasa butonul isi pastreaza numele obisnuit
  const [label, note] = !any
    ? [undefined, t('estimate')]
    : started
      ? [t('continue'), t('continueNote', { n })]
      : [t('choose', { n, room: t(`names.${chosen[0]}`) }), t('ready', { n })];

  return (
    <div className={cn('flex flex-col', className)}>
      <div className={cn(s.house, frameClassName)}>
        <Roof />
        <div role="group" aria-label={t('group')} className={cn(s.rooms, s.floors)}>
          {rooms.map(({ type, name, picture }) => {
            const on = chosen.includes(type);
            return (
              <button key={type} type="button" aria-pressed={on} onClick={() => toggle(type)} className={cn(s.room, s[type])}>
                <span className={s.view}>{picture}</span>
                <span className={s.name}>
                  {/* cercul gol spune ca fiecare camera e un comutator */}
                  <span aria-hidden className={s.mark}>
                    {on && <Check strokeWidth={3.2} />}
                  </span>
                  {name}
                </span>
              </button>
            );
          })}
        </div>
      </div>
      <LandingCta
        note={note}
        label={label}
        // deasupra umbrei casei, care inchide putin fondul: de aceea si randul mic e mai inchis
        className={cn('relative z-[1]', ctaClassName)}
        buttonClassName={ctaButtonClassName}
        noteClassName="text-ink-2/80"
      />
    </div>
  );
}

// Acoperisul casei din sigla: peretele de sub el (cu umbra streasinii), grinda de nuc in doua ape, hornul si firul de fum.
// Formele sunt in rooms.module.css: grosimea grinzii ramane aceeasi pe orice latime.
function Roof() {
  return (
    <div aria-hidden className={s.roof}>
      <span className={s.chimney}>
        <svg viewBox="0 0 16 40" fill="none" className={s.smoke}>
          <path d="M8 39c-5-4 4-8 0-13s4-8 0-13 3-7 0-12" stroke="hsl(var(--brass))" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      </span>
      <span className={s.gable}>
        <span className={s.shade} />
      </span>
      <span className={s.beam} />
    </div>
  );
}
