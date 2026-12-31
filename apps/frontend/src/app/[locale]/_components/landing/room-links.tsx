'use client';

import { type MouseEvent, type ReactNode, useEffect, useRef } from 'react';
import { useRouter } from '@/i18n/routing';
import { takeChosenRooms, useChosenRooms } from '@/stores/chosen-rooms';
import { REQUEST_HREF, useLandingAction } from './landing-cta';
import { handOverRooms } from './room-handover';

const opensForm = (link: Element | null) => link?.getAttribute('href')?.split(/[?#]/)[0].endsWith(REQUEST_HREF) ?? false;

// Cadrul primei pagini. Camerele alese in casa pleaca pe ORICE drum din pagina spre formular: butonul casei, „Cere oferte”
// din antet (si „Cerere nouă” din antetul clientului), meniul de pe telefon, banda, subsolul. De aceea predarea sta aici si
// prinde apasarea inaintea legaturii; butoanele nu stiu de camere. Fara camere alese, legaturile raman legaturi obisnuite.
export function RoomLinks({ className, children }: { className?: string; children: ReactNode }) {
  const router = useRouter();
  // firma si adminul nu publica cereri: legaturile lor raman neatinse
  const { canAsk } = useLandingAction();
  const leaving = useRef(false);
  const delivered = useRef(false);

  // ce a intrat in cerere se uita abia la plecare: pana se deschide formularul, casa ramane aprinsa si butonul nu sare
  useEffect(
    () => () => {
      if (delivered.current) takeChosenRooms();
    },
    [],
  );

  const carry = (e: MouseEvent) => {
    const { rooms } = useChosenRooms.getState();
    // fila noua, fereastra noua: linkul obisnuit
    if (!canAsk || rooms.length === 0 || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    if (!opensForm((e.target as Element).closest('a[href]'))) return;
    e.preventDefault();
    if (leaving.current) return;
    leaving.current = true;
    const go = () => {
      leaving.current = false;
      router.push(REQUEST_HREF);
    };
    // a doua apasare cat se deschide formularul: camerele sunt deja in cerere
    if (delivered.current) return go();
    handOverRooms(rooms)
      .then((done) => {
        delivered.current = done;
      })
      .catch(() => undefined) // memoria formularului nu s-a incarcat: formularul se deschide gol, ca de pe orice alt buton
      .finally(go);
  };

  return (
    <div className={className} onClickCapture={carry}>
      {children}
    </div>
  );
}
