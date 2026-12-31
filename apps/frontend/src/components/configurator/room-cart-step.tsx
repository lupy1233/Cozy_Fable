'use client';

import {
  compareRoomTypes,
  MAX_REQUEST_ROOMS,
  ROOM_KIND,
  ROOM_TYPES,
  type RoomType,
} from '@marketplace/shared';
import { ArrowLeft, ArrowRight, Minus, Plus, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Tabs } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';
import { isStudioRoom, roomHasAnswers, useConfiguratorStore, type RoomInstance } from '@/stores/configurator-store';
import { CartBasketStrip, useCartSummary } from './cart-basket';
import { DesignHelpConfirmDialog } from './design-help-dialog';
import { roomInstanceLabels } from './room-payload';
import { useRoomRemoval } from './room-removal';
import { RoomTilePicture } from './room-thumb';
import { StickyActionBar } from './sticky-action-bar';
import { useDirectCompany } from './wizard-frame';
import type { AttachmentTarget } from '@/hooks/use-requests';

// Grilele vin din ROOM_KIND (room-meta): camerele in tab-ul principal, piesele
// ghidate in tab-ul "Piese individuale". PIECES (formular liber) e cartonasul
// separat "Alta piesa", mereu ultimul, cap 1 instanta.
const GRID_ROOM_TYPES = ROOM_TYPES.filter((rt) => ROOM_KIND[rt] === 'room').sort(compareRoomTypes);
const GRID_PIECE_TYPES = ROOM_TYPES.filter(
  (rt) => ROOM_KIND[rt] === 'piece' && rt !== 'PIECES',
).sort(compareRoomTypes);

// plafonul tehnic vine din schema partajata (aceeasi validare ca backend-ul)
const MAX_ROOMS = MAX_REQUEST_ROOMS;

const stepButton =
  'grid h-11 w-11 shrink-0 place-items-center rounded-full text-walnut transition-colors hover:bg-walnut-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-walnut disabled:pointer-events-none disabled:opacity-40';
// comanda sta pe coltul pozei: neadaugat „+”, adaugat „− 1 +” in acelasi loc („+” ramane sub deget)
const control = 'absolute bottom-2 right-2 flex h-11 items-center rounded-full bg-surface shadow';

// Cartonasul unei camere / piese: poza, numele si ce cuprinde. Neadaugat: tot cartonasul e tinta
// de click (butonul "Adauga {tip}" ramane singurul cu numele asta, pentru tastatura si cititoare de ecran).
// Adaugat: contur nuc si pasul −/+ in locul butonului; inaltimea nu se schimba, deci randul nu sare.
function CartTile({
  roomType,
  count,
  disableAdd,
  onAdd,
  onRemove,
  single,
}: {
  roomType: RoomType;
  count: number;
  disableAdd: boolean;
  onAdd: () => void;
  onRemove: () => void;
  // "Alta piesa": o singura instanta — fara pas −/+, doar "Elimina"
  single?: boolean;
}) {
  const t = useTranslations('Configurator');
  const name = t(`rooms.type.${roomType}`);
  const selected = count > 0;
  const cardAdds = !selected && !disableAdd;

  return (
    <div
      data-cart-tile={roomType}
      data-selected={selected ? '' : undefined}
      onClick={cardAdds ? onAdd : undefined}
      className={cn(
        'relative flex flex-col overflow-hidden rounded-xl bg-surface',
        selected ? 'shadow-[0_0_0_2px_hsl(var(--walnut))]' : 'shadow-[0_0_0_1px_hsl(var(--border)),0_1px_2px_rgba(46,33,20,0.05)]',
        cardAdds && 'lift-card cursor-pointer',
      )}
    >
      <div className="relative">
        {/* mobila se aseaza deasupra comenzii din colt, nu sub ea */}
        <RoomTilePicture roomType={roomType} className="h-36 rounded-none [--cover-b:30px] sm:h-44 sm:[--cover-b:36px]" />
        {selected ? (
          <span className={cn(control, 'text-walnut')}>
            <button
              type="button"
              onClick={onRemove}
              aria-label={single ? t('cart.removePieces') : t('cart.removeOne', { type: name })}
              className={stepButton}
            >
              <Minus aria-hidden className="h-4 w-4" />
            </button>
            {!single && (
              <>
                <span className="min-w-6 text-center text-base font-semibold tabular-nums text-foreground">{count}</span>
                <button
                  type="button"
                  disabled={disableAdd}
                  onClick={onAdd}
                  aria-label={t('cart.addOne', { type: name })}
                  className={stepButton}
                >
                  <Plus aria-hidden className="h-4 w-4" />
                </button>
              </>
            )}
          </span>
        ) : (
          <button
            type="button"
            disabled={disableAdd}
            aria-label={single ? t('cart.addPieces') : t('cart.addOne', { type: name })}
            onClick={(e) => {
              // cartonasul adauga si el la click: fara asta s-ar adauga de doua ori
              e.stopPropagation();
              onAdd();
            }}
            className={cn(
              control,
              'min-w-11 justify-center gap-1.5 px-3.5 text-sm font-semibold text-walnut transition-colors hover:bg-walnut hover:text-on-walnut focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut disabled:pointer-events-none disabled:opacity-50',
            )}
          >
            <Plus aria-hidden className="h-4 w-4" strokeWidth={2.5} />
            <span className="hidden sm:inline">{t('cart.add')}</span>
          </button>
        )}
      </div>

      <div className="px-3 pb-3 pt-2.5 sm:px-4 sm:pb-4 sm:pt-3">
        <div className="text-sm font-semibold leading-snug sm:text-base">{name}</div>
        <div className="mt-0.5 line-clamp-2 min-h-8 text-xs text-muted-foreground sm:min-h-0 sm:text-ui">{t(`rooms.desc.${roomType}`)}</div>
      </div>
    </div>
  );
}

// numarul din coltul tabului: cate camere / piese sunt deja in cos. Decorativ
// (aria-hidden) — numele tabului ramane curat, iar totalul il spune cosul.
function TabCount({ count }: { count: number }) {
  if (count === 0) return null;
  return (
    <span
      aria-hidden
      className="ml-2 inline-grid h-5 min-w-5 place-items-center rounded-full bg-walnut px-1.5 text-xs font-semibold tabular-nums text-on-walnut"
    >
      {count}
    </span>
  );
}

export function RoomCartStep({
  onBack,
  onContinue,
  uploadTarget,
}: {
  // inapoi la pasul "Cum pornim?" (PO r9)
  onBack: () => void;
  onContinue: () => void;
  // b6: unde stau fisierele camerelor (ciorna sau cererea editata)
  uploadTarget?: AttachmentTarget;
}) {
  const t = useTranslations('Configurator');
  const direct = useDirectCompany() !== undefined;
  const rooms = useConfiguratorStore((s) => s.roomInstances);
  const addRoom = useConfiguratorStore((s) => s.addRoom);
  // b6: scoaterea unei camere cu raspunsuri cere confirmare
  const removal = useRoomRemoval(uploadTarget);
  const setRoomDesignHelp = useConfiguratorStore((s) => s.setRoomDesignHelp);

  const startMode = useConfiguratorStore((s) => s.startMode);
  const designHelp = startMode === 'DESIGN_HELP';
  const legacyPaidNote = useConfiguratorStore((s) => s.legacyPaidDesignNote === true);
  const dismissLegacyPaidNote = useConfiguratorStore((s) => s.dismissLegacyPaidDesignNote);
  const labels = roomInstanceLabels(rooms, (rt) => t(`rooms.type.${rt}`));
  // b8-3: camera cu raspunsuri asteapta confirmarea inainte de bifa
  const [pendingHelp, setPendingHelp] = useState<string | null>(null);
  const toggleHelp = (room: RoomInstance, value: boolean) => {
    if (value && roomHasAnswers(room)) {
      setPendingHelp(room.localId);
      return;
    }
    setRoomDesignHelp(room.localId, value);
  };

  const [tab, setTab] = useState<'rooms' | 'pieces'>('rooms');
  const summary = useCartSummary();

  const countOf = (rt: RoomType) => rooms.filter((r) => r.roomType === rt).length;
  const total = rooms.length;
  const roomCount = rooms.filter((r) => ROOM_KIND[r.roomType] === 'room').length;
  const full = total >= MAX_ROOMS;

  return (
    <div className="flex flex-col gap-2.5 sm:gap-6">
      <div>
        <h2 className="section-title">{t('cart.title')}</h2>
        {/* pe telefon camerele se vad fara derulare; cu proiectare, fraza despre pret ramane */}
        <p className={cn('mt-1.5 text-sm text-muted-foreground sm:text-lead', !designHelp && 'max-sm:hidden')}>
          {designHelp ? t(direct ? 'direct.texts.cartDesignHelp' : 'cart.designHelpSubtitle') : t('cart.subtitle')}
        </p>
      </div>

      <Tabs
        panelId="request-cart-options"
        label={t('cart.title')}
        className="mb-0"
        current={tab}
        onChange={(v) => setTab(v as 'rooms' | 'pieces')}
        tabs={[
          {
            value: 'rooms',
            label: (
              <>
                {t('cart.tabRooms')}
                <TabCount count={roomCount} />
              </>
            ),
          },
          {
            value: 'pieces',
            label: (
              <>
                {t('cart.tabPieces')}
                <TabCount count={total - roomCount} />
              </>
            ),
          },
        ]}
      />

      {/* cosul cererii: vizibil pe ambele taburi (feedback PO 2026-07-31). De la lg
          sta in coloana din dreapta (CartBasket, randat de wizard); aici e un singur
          rand, pentru ecranele mici */}
      <CartBasketStrip className="lg:hidden" onRemove={removal.requestRemove} />

      <div
        id="request-cart-options"
        role="tabpanel"
        aria-labelledby={`request-cart-options-tab-${tab}`}
        tabIndex={0}
        className="grid grid-cols-2 gap-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut focus-visible:ring-offset-4 md:grid-cols-3 md:gap-4"
      >
        {(tab === 'rooms' ? GRID_ROOM_TYPES : GRID_PIECE_TYPES).map((rt) => (
          <CartTile
            key={rt}
            roomType={rt}
            count={countOf(rt)}
            disableAdd={full}
            onAdd={() => addRoom(rt)}
            onRemove={() => removal.requestRemove(rt)}
          />
        ))}
        {/* formular liber — o singura instanta, mereu ultima in flux */}
        {tab === 'pieces' && (
          <CartTile
            roomType="PIECES"
            single
            count={countOf('PIECES')}
            disableAdd={full}
            onAdd={() => addRoom('PIECES')}
            onRemove={() => removal.requestRemove('PIECES')}
          />
        )}
      </div>

      {/* b8 (PO g0-8): bifa de ajutor pe fiecare camera din cos; nu exista in
          "Am deja un proiect". Camera bifata sare intrebarile. */}
      {startMode !== 'OWN_PROJECT' && rooms.length > 0 && (
        <fieldset className="flex flex-col gap-2 rounded-lg bg-surface-2 p-4 shadow-well max-sm:mt-4 sm:p-5" data-cart-design-help>
          <legend className="sr-only">{t('cart.designHelpLegend')}</legend>
          <p className="heading-card" aria-hidden>{t('cart.designHelpLegend')}</p>
          <p className="text-ui text-muted-foreground">{t(direct ? 'direct.texts.cartDesignHelpHint' : 'cart.designHelpHint')}</p>
          {/* m3: ciorna veche cu bifa "Include proiectare cu plata" — o singura data */}
          {legacyPaidNote && (
            <div data-legacy-paid-design className="flex items-start gap-2 rounded-lg bg-amber-soft py-1 pl-3.5 text-sm text-ink-2">
              <p className="min-w-0 flex-1 py-2">{t('cart.legacyPaidDesign')}</p>
              <button
                type="button"
                onClick={dismissLegacyPaidNote}
                aria-label={t('cart.legacyPaidDesignClose')}
                className="grid h-11 w-11 shrink-0 place-items-center rounded-md hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut"
              >
                <X aria-hidden className="h-4 w-4" />
              </button>
            </div>
          )}
          <ul className="mt-1 flex flex-col gap-1.5">
            {rooms.map((room) => {
              const label = labels.get(room.localId) ?? '';
              const checked = room.needsDesignHelp === true;
              // piesa din Studio 3D e deja configurata: fara bifa de ajutor
              if (isStudioRoom(room)) {
                return (
                  <li key={room.localId} data-design-help-studio className="flex min-h-12 items-center gap-3 rounded-lg border border-dashed border-border-2 px-3.5 py-2 text-sm">
                    <span className="min-w-0 flex-1">
                      <span className="font-medium">{label}</span>
                      <span className="block text-ui text-muted-foreground">{t('cart.designHelpStudio')}</span>
                    </span>
                  </li>
                );
              }
              return (
                <li key={room.localId}>
                  <label
                    className={cn(
                      'flex min-h-12 cursor-pointer items-center gap-3 rounded-lg border px-3.5 py-2 text-sm transition-colors',
                      checked ? 'border-walnut bg-walnut-soft' : 'border-border bg-surface hover:border-border-2',
                    )}
                  >
                    <input
                      type="checkbox"
                      className="h-5 w-5 shrink-0 accent-walnut"
                      checked={checked}
                      onChange={(e) => toggleHelp(room, e.target.checked)}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="font-medium">{label}</span>
                      <span className={cn('block text-ui', checked ? 'text-ink-2' : 'text-muted-foreground')}>{t(ROOM_KIND[room.roomType] === 'piece' ? 'cart.designHelpPiece' : 'cart.designHelpRoom')}</span>
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        </fieldset>
      )}

      {/* b8-2 (PO): modul se schimba intr-un singur loc — pasul de pornire */}
      {startMode && (
        <p className="flex flex-wrap items-center gap-x-2 text-sm max-sm:mt-2" data-cart-mode>
          <span className="text-muted-foreground">{t('cart.modeLabel')}</span>
          <span className="font-medium">{t(`start.${startMode}.title`)}</span>
          <button
            type="button"
            onClick={onBack}
            className="inline-flex min-h-11 items-center rounded-sm px-1 font-semibold text-walnut underline underline-offset-4 hover:text-walnut-deep focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut"
          >
            {t('cart.modeChange')}
          </button>
        </p>
      )}

      {removal.dialog}

      <DesignHelpConfirmDialog
        open={pendingHelp !== null}
        rooms={pendingHelp ? [labels.get(pendingHelp) ?? ''] : []}
        wholeRequest={false}
        onCancel={() => setPendingHelp(null)}
        onConfirm={() => {
          if (pendingHelp) setRoomDesignHelp(pendingHelp, true);
          setPendingHelp(null);
        }}
      />

      {/* j1: bara se lipeste jos — "{camere} · {piese} · Incepe →" mereu la indemana. Aici si de la lg: catalogul are doua
          ecrane, iar „Incepe” ar sta sub toate cartonasele */}
      <StickyActionBar className="flex-nowrap sm:flex-wrap lg:sticky lg:bottom-0 lg:z-10 lg:-mx-7 lg:-mb-7 lg:rounded-b-xl lg:bg-surface/95 lg:px-7 lg:py-4 lg:backdrop-blur">
        <Button type="button" variant="outline" size="xl" className="shrink-0 px-4 text-sm" onClick={onBack}>
          <ArrowLeft aria-hidden />
          {t('nav.back')}
        </Button>
        <div className="flex min-w-0 flex-wrap items-center justify-end gap-x-4 gap-y-1 sm:gap-y-2">
          <span className="min-w-0 text-right text-xs text-muted-foreground sm:text-ui" data-cart-summary>{summary}</span>
          <Button type="button" variant="walnut" size="xl" disabled={total === 0} onClick={onContinue}>
            {designHelp ? t('nav.continue') : t('nav.startQuestions')}
            <ArrowRight aria-hidden />
          </Button>
        </div>
      </StickyActionBar>
    </div>
  );
}
