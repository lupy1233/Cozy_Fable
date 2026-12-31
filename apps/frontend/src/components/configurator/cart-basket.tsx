'use client';

import { ROOM_KIND, type RoomType } from '@marketplace/shared';
import { motion } from 'framer-motion';
import { ShoppingBasket, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useMemo } from 'react';
import { cn } from '@/lib/utils';
import { useConfiguratorStore } from '@/stores/configurator-store';
import { roomScreens } from './room-screens';
import { useRoomRemoval } from './room-removal';
import { RoomThumb } from './room-thumb';
import type { AttachmentTarget } from '@/hooks/use-requests';

// Cosul cererii (pasul "Camere"): ce a adaugat clientul, grupat pe tip.
// Doua infatisari ale acelorasi date:
//  - CartBasket: panoul din coloana dreapta (de la lg), pe locul pe care il ia
//    apoi "Fisa cererii" — asezarea paginii nu sare cand incep intrebarile;
//  - CartBasketStrip: randul de sub taburi, pe ecrane mici.
// Ordinea e cea din store (ROOM_ORDER), adica ordinea in care vin intrebarile.

interface BasketLine {
  roomType: RoomType;
  count: number;
  // cate sectiuni are chestionarul unei instante (0 = flux necunoscut)
  sections: number;
  // b8: toate camerele de acest tip sunt bifate "am nevoie de ajutor"
  allHelp: boolean;
}

function useBasketLines(): { rooms: BasketLine[]; pieces: BasketLine[]; total: number } {
  const instances = useConfiguratorStore((s) => s.roomInstances);
  const hasOwnProject = useConfiguratorStore((s) => s.details.hasOwnProject === true);
  return useMemo(() => {
    const lines = new Map<RoomType, BasketLine>();
    for (const room of instances) {
      const line = lines.get(room.roomType);
      if (line) {
        line.count += 1;
        line.allHelp = line.allHelp && room.needsDesignHelp === true;
        continue;
      }
      let sections = 0;
      try {
        sections = roomScreens(room, hasOwnProject).length;
      } catch {
        sections = 0;
      }
      lines.set(room.roomType, { roomType: room.roomType, count: 1, sections, allHelp: room.needsDesignHelp === true });
    }
    const all = [...lines.values()];
    return {
      rooms: all.filter((l) => ROOM_KIND[l.roomType] === 'room'),
      pieces: all.filter((l) => ROOM_KIND[l.roomType] === 'piece'),
      total: instances.length,
    };
  }, [instances, hasOwnProject]);
}

// "2 camere · o piesa" — totalul cosului, pe feluri (o piesa nu e o camera)
export function useCartSummary(): string {
  const t = useTranslations('Configurator');
  const { rooms, pieces } = useBasketLines();
  const sum = (lines: BasketLine[]) => lines.reduce((n, l) => n + l.count, 0);
  const roomCount = sum(rooms);
  const pieceCount = sum(pieces);
  const parts = [
    roomCount > 0 ? t('cart.countRooms', { count: roomCount }) : null,
    pieceCount > 0 ? t('cart.countPieces', { count: pieceCount }) : null,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(' · ') : t('cart.summaryEmpty');
}

const appear = {
  initial: { opacity: 0, scale: 0.94 },
  animate: { opacity: 1, scale: 1 },
  transition: { duration: 0.16, ease: 'easeOut' as const },
};

export function CartBasket({ className, uploadTarget }: { className?: string; uploadTarget?: AttachmentTarget }) {
  const t = useTranslations('Configurator');
  const { rooms, pieces, total } = useBasketLines();
  const summary = useCartSummary();
  // b6: "×" scoate intai o camera goala; una cu raspunsuri cere confirmare
  const removal = useRoomRemoval(uploadTarget);
  const designHelp = useConfiguratorStore((s) => s.startMode === 'DESIGN_HELP');

  const groups = [
    { key: 'rooms', label: t('cart.tabRooms'), lines: rooms },
    { key: 'pieces', label: t('cart.tabPieces'), lines: pieces },
  ].filter((g) => g.lines.length > 0);

  return (
    <aside
      aria-label={t('cart.basketTitle')}
      className={cn('flex flex-col gap-4 rounded-xl bg-surface p-5 shadow sm:p-6', className)}
    >
      <div className="flex flex-col gap-0.5">
        <h2 className="heading-section">{t('cart.basketTitle')}</h2>
        {total > 0 && <p className="text-sm text-muted-foreground">{summary}</p>}
      </div>

      {total === 0 ? (
        <div className="picture-ground flex flex-col items-center gap-3 rounded-lg px-5 py-9 text-center">
          <span className="grid h-12 w-12 place-items-center rounded-full bg-surface text-walnut shadow-sm">
            <ShoppingBasket aria-hidden className="h-5 w-5" />
          </span>
          <p className="text-sm text-ink-2">{t('cart.basketEmpty')}</p>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {groups.map((group) => (
            <div key={group.key} className="flex flex-col gap-1">
              {groups.length > 1 && <p className="text-ui text-muted-foreground">{group.label}</p>}
              <ul className="flex flex-col divide-y divide-border">
                {group.lines.map((line) => {
                  const name = t(`rooms.type.${line.roomType}`);
                  return (
                    <motion.li
                      key={line.roomType}
                      layout="position"
                      {...appear}
                      className="flex items-center gap-3 py-2.5"
                    >
                      <RoomThumb roomType={line.roomType} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold">{name}</span>
                        <span className="block truncate text-ui text-muted-foreground">
                          {designHelp || line.allHelp
                            ? t('sheet.withDesigner')
                            : line.sections > 0
                              ? t('sheet.someQuestions')
                              : t(`rooms.desc.${line.roomType}`)}
                        </span>
                      </span>
                      {line.count > 1 && (
                        <span className="shrink-0 rounded-full bg-walnut-soft px-2.5 py-0.5 text-ui font-semibold tabular-nums text-walnut-deep">
                          ×&thinsp;{line.count}
                        </span>
                      )}
                      <button
                        type="button"
                        aria-label={t('cart.basketRemove', { type: name })}
                        onClick={() => removal.requestRemove(line.roomType)}
                        className="-mr-2 grid h-11 w-11 shrink-0 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-walnut-soft hover:text-walnut-deep focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut"
                      >
                        <X aria-hidden className="h-4 w-4" />
                      </button>
                    </motion.li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      )}

      {removal.dialog}

      {total > 0 && !designHelp && (
        <p className="border-t border-border pt-4 text-ui text-muted-foreground">
          {t('cart.basketNext')}
        </p>
      )}
    </aside>
  );
}

// Pe ecrane mici: un singur rand (44px), gol sau plin, care se deruleaza lateral — catalogul de dedesubt nu sare cand
// adaugi ceva. Totalul e in bara de jos, langa „Incepe”. onRemove vine de la pasul de cos (acelasi dialog, b6).
export function CartBasketStrip({ className, onRemove }: { className?: string; onRemove: (roomType: RoomType) => void }) {
  const t = useTranslations('Configurator');
  const { rooms, pieces, total } = useBasketLines();
  const lines = [...rooms, ...pieces];

  if (total === 0) {
    return (
      <p className={cn('flex min-h-11 items-center gap-2.5 text-ui text-muted-foreground', className)}>
        <ShoppingBasket aria-hidden className="h-5 w-5 shrink-0 text-walnut" />
        {t('cart.basketEmpty')}
      </p>
    );
  }
  return (
    <ul
      aria-label={t('cart.basketTitle')}
      className={cn(
        '-mx-5 flex gap-2 overflow-x-auto px-5 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 [&::-webkit-scrollbar]:hidden',
        className,
      )}
    >
      {lines.map((line) => {
        const name = t(`rooms.type.${line.roomType}`);
        return (
          <motion.li
            key={line.roomType}
            layout="position"
            {...appear}
            className="flex h-11 shrink-0 items-center gap-2 whitespace-nowrap rounded-full bg-walnut-soft pl-1.5 text-sm font-medium text-walnut-deep"
          >
            <RoomThumb roomType={line.roomType} className="size-8 rounded-full" />
            {line.count > 1 && <span className="tabular-nums">{line.count}&thinsp;×</span>}
            <span>{name}</span>
            <button
              type="button"
              aria-label={t('cart.basketRemove', { type: name })}
              onClick={() => onRemove(line.roomType)}
              className="grid h-11 w-11 place-items-center rounded-full transition-colors hover:bg-walnut/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-walnut"
            >
              <X aria-hidden className="h-4 w-4" />
            </button>
          </motion.li>
        );
      })}
    </ul>
  );
}
