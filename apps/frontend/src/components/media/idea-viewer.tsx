'use client';

import * as DialogPrimitive from '@radix-ui/react-dialog';
import { ChevronLeft, ChevronRight, ImageOff, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState, type CSSProperties, type HTMLAttributes, type KeyboardEvent, type ReactNode, type TouchEvent } from 'react';
import { sheetFrameClass, sheetVeilClass } from '@/components/ui/sheet';
import { cn } from '@/lib/utils';
import { Photo } from './photo';

// IdeaViewer — o poza reala vazuta mare: idei, colectii, lucrarile unei firme.
// Telefon: foaie pe tot ecranul, poza in raportul ei (cel mult 58% din ecran), textul dedesubt. De la 1024px: fereastra
// 1120 x 640, poza intreaga la stanga, coloana de 376px la dreapta care se deruleaza singura.
// Fereastra nu-si schimba marimea si sagetile raman in acelasi loc de la o poza la alta (PO, U3).
// Glisare cu degetul, sagetile tastaturii, vecinii preincarcati. Se randeaza doar cat e deschisa.
export interface ViewerPhoto {
  id?: string;
  title: string;
  imageUrl: string | null;
}

export interface IdeaViewerProps<P extends ViewerPhoto> {
  photos: readonly P[];
  index: number;
  onNavigate: (index: number) => void;
  onClose: () => void;
  /** sub titlu, ex. „de Firma A” */
  byline?: (photo: P) => ReactNode;
  /** etichetele pozei (<ViewerTag>) */
  facts?: (photo: P) => ReactNode;
  /** butoanele: unul de nuc, restul cu contur */
  actions?: (photo: P) => ReactNode;
  /** la capat: idei asemanatoare, notita */
  more?: (photo: P) => ReactNode;
  /** lista mai are pagini neaduse: „3 din 24” ar numara doar ce s-a incarcat, deci nu se scrie */
  partial?: boolean;
}

// de la cat in lateral glisarea trece la poza vecina
const SWIPE_PX = 60;
const DEFAULT_RATIO = 4 / 3;
const TYPES_TEXT = 'input, textarea, select, [contenteditable="true"], [role="menu"], [role="listbox"]';

export function IdeaViewer<P extends ViewerPhoto>({ photos, index, onNavigate, onClose, byline, facts, actions, more, partial = false }: IdeaViewerProps<P>) {
  const t = useTranslations('Inspiration');
  const content = useRef<HTMLDivElement>(null);
  const opener = useRef<Element | null>(null);
  const [dir, setDir] = useState<1 | -1>(1);
  const [dragX, setDragX] = useState<number | null>(null);
  const touch = useRef<{ x: number; y: number; horizontal: boolean | null } | null>(null);
  // telefon: dupa ce textul s-a derulat, poza urca sub butonul de inchidere, iar sageata din dreapta ar ajunge sub el
  const [scrolled, setScrolled] = useState(false);
  // raportul fiecarei poze, aflat la incarcare; pana atunci scena isi tine raportul de dinainte (textul nu sare)
  const [ratios, setRatios] = useState<Record<string, number>>({});
  const [ratio, setRatio] = useState(DEFAULT_RATIO);

  const photo = photos[index];
  const src = photo?.imageUrl ?? '';
  const known = ratios[src];
  useEffect(() => {
    if (known) setRatio(known);
  }, [known]);
  // o idee asemanatoare se alege de jos: poza noua se vede de la inceput
  useEffect(() => {
    content.current?.querySelectorAll('[data-viewer-scroll]').forEach((el) => {
      el.scrollTop = 0;
    });
  }, [index]);
  if (!photo) return null;

  const hasPrev = index > 0;
  const hasNext = index < photos.length - 1;

  const learn = (url: string, img: HTMLImageElement) => {
    if (!img.naturalWidth || !img.naturalHeight || ratios[url]) return;
    // panoramele si pozele foarte inalte se opresc la o limita, altfel n-ar mai ramane loc de text
    const r = Math.min(2.2, Math.max(0.6, img.naturalWidth / img.naturalHeight));
    setRatios((all) => ({ ...all, [url]: r }));
  };
  const go = (delta: 1 | -1) => {
    if (delta === 1 ? !hasNext : !hasPrev) return;
    setDir(delta);
    setDragX(null);
    onNavigate(index + delta);
  };

  // tastele din campuri si din meniurile deschise peste fereastra (randate in alta parte a paginii) raman ale lor
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    if (e.defaultPrevented || !content.current?.contains(target) || target.closest(TYPES_TEXT)) return;
    if (e.key === 'ArrowLeft') go(-1);
    else if (e.key === 'ArrowRight') go(1);
  };

  const onTouchStart = (e: TouchEvent) => {
    touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY, horizontal: null };
  };
  const onTouchMove = (e: TouchEvent) => {
    const start = touch.current;
    if (!start) return;
    const dx = e.touches[0].clientX - start.x;
    const dy = e.touches[0].clientY - start.y;
    if (start.horizontal === null && (Math.abs(dx) > 8 || Math.abs(dy) > 8)) start.horizontal = Math.abs(dx) > Math.abs(dy);
    // la capete poza cedeaza doar putin
    if (start.horizontal) setDragX((dx > 0 && !hasPrev) || (dx < 0 && !hasNext) ? dx / 4 : dx);
  };
  const onTouchEnd = () => {
    const horizontal = touch.current?.horizontal;
    touch.current = null;
    if (horizontal && dragX !== null && dragX <= -SWIPE_PX && hasNext) go(1);
    else if (horizontal && dragX !== null && dragX >= SWIPE_PX && hasPrev) go(-1);
    else setDragX(null);
  };

  const many = photos.length > 1;
  const position = partial ? null : t('viewerPosition', { index: index + 1, total: photos.length });
  // telefon: masurate de sus (scena are cel putin 31dvh), deci poti atinge „urmatoarea” de mai multe ori la rand
  const arrow =
    'absolute top-[calc(31dvh-56px)] z-[2] grid size-11 place-items-center rounded-full bg-surface text-foreground shadow-lg transition-colors hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut aria-disabled:cursor-default aria-disabled:opacity-40 lg:top-1/2 lg:size-12 lg:-translate-y-1/2';

  return (
    <DialogPrimitive.Root open onOpenChange={(open) => !open && onClose()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className={sheetVeilClass} />
        <div className={sheetFrameClass}>
          <DialogPrimitive.Content
            ref={content}
            aria-describedby={undefined}
            onKeyDown={onKeyDown}
            // o lista desfasurata in fereastra (colectiile din `actions`): Escape o inchide intai pe ea. Aici, nu in lista:
            // Radix asculta tasta pe document, inaintea oricarui element din fereastra
            onEscapeKeyDown={(e) => {
              const list = content.current?.querySelector<HTMLElement>('button[aria-expanded="true"]');
              if (!list) return;
              e.preventDefault();
              list.click();
              list.focus();
            }}
            // focusul sta pe fereastra, nu pe X: pe telefon nu apare niciun inel la deschidere
            onOpenAutoFocus={(e) => {
              e.preventDefault();
              opener.current = document.activeElement;
              content.current?.focus();
            }}
            // fereastra nu are un DialogTrigger, deci Radix n-ar sti unde sa intoarca focusul
            onCloseAutoFocus={(e) => {
              e.preventDefault();
              if (opener.current instanceof HTMLElement) opener.current.focus();
            }}
            className="pointer-events-auto relative flex h-dvh w-full flex-col overflow-hidden bg-surface shadow-lg outline-none data-[state=open]:animate-sheetIn sm:h-[min(88dvh,860px)] sm:max-w-[640px] sm:rounded-xl sm:data-[state=open]:animate-riseIn lg:grid lg:h-[min(76dvh,640px)] lg:max-w-[1120px] lg:grid-cols-[minmax(0,1fr)_376px]"
          >
            <p className="sr-only" aria-live="polite">
              {position && `${position}. `}
              {photo.title}
            </p>
            <div
              data-viewer-scroll=""
              onScroll={(e) => e.target === e.currentTarget && setScrolled(e.currentTarget.scrollTop > 40)}
              className="min-h-0 flex-1 overflow-y-auto overscroll-contain lg:contents"
            >
              <div
                data-viewer-stage=""
                className="relative max-h-[58dvh] min-h-[31dvh] w-full touch-pan-y overflow-hidden bg-surface-3 shadow-well transition-[aspect-ratio] duration-200 [aspect-ratio:var(--photo-ratio)] lg:h-full lg:max-h-none lg:min-h-0 lg:[aspect-ratio:auto]"
                style={{ '--photo-ratio': String(ratio) } as CSSProperties}
                onTouchStart={onTouchStart}
                onTouchMove={onTouchMove}
                onTouchEnd={onTouchEnd}
                onTouchCancel={onTouchEnd}
              >
                {/* cheia noua reia animatia de intrare, din partea catre care mergem */}
                <div
                  key={photo.id ?? `${index}-${src}`}
                  className={cn('absolute inset-0', dragX === null && (dir === 1 ? 'lightbox-slide-left' : 'lightbox-slide-right'))}
                  style={dragX === null ? { transition: 'transform 220ms ease-out' } : { transform: `translateX(${dragX}px)` }}
                >
                  {src ? (
                    <Photo
                      src={src}
                      alt={photo.title}
                      draggable={false}
                      onLoad={(e) => learn(src, e.currentTarget)}
                      fallback={<Unavailable title={photo.title} label={t('imageUnavailable')} />}
                      className="h-full w-full object-contain"
                    />
                  ) : (
                    <Unavailable title={photo.title} label={t('imageUnavailable')} />
                  )}
                </div>
                {[photos[index - 1], photos[index + 1]].map(
                  (p) =>
                    p?.imageUrl && (
                      // eslint-disable-next-line @next/next/no-img-element -- doar preincarcarea vecinilor
                      <img key={p.id ?? p.imageUrl} src={p.imageUrl} alt="" aria-hidden className="hidden" onLoad={(e) => learn(p.imageUrl!, e.currentTarget)} />
                    ),
                )}
                {many && (
                  <>
                    {position && (
                      <span aria-hidden className="absolute left-3 top-3 inline-flex h-7 items-center rounded-full bg-surface/90 px-3 text-xs tabular-nums text-ink-2 shadow-sm lg:left-4 lg:top-4">
                        {position}
                      </span>
                    )}
                    <button type="button" aria-label={t('prevPin')} aria-disabled={!hasPrev || undefined} onClick={() => go(-1)} className={cn(arrow, 'left-3 lg:left-4', scrolled && 'max-lg:invisible')}>
                      <ChevronLeft aria-hidden className="size-5" />
                    </button>
                    <button type="button" aria-label={t('nextPin')} aria-disabled={!hasNext || undefined} onClick={() => go(1)} className={cn(arrow, 'right-3 lg:right-4', scrolled && 'max-lg:invisible')}>
                      <ChevronRight aria-hidden className="size-5" />
                    </button>
                  </>
                )}
              </div>
              <div data-viewer-scroll="" className="px-5 pb-8 pt-4 lg:h-full lg:overflow-y-auto lg:overscroll-contain lg:px-6 lg:pb-6 lg:pt-6">
                <DialogPrimitive.Title className="break-words font-serif text-xl leading-7 lg:pr-11">{photo.title}</DialogPrimitive.Title>
                {byline && <div className="mt-0.5 text-sm text-muted-foreground">{byline(photo)}</div>}
                {facts && <div className="mt-3.5 flex flex-wrap items-center gap-2">{facts(photo)}</div>}
                {actions && <div className="mt-5 flex flex-col gap-2.5">{actions(photo)}</div>}
                {more && <div className="mt-7">{more(photo)}</div>}
              </div>
            </div>
            <DialogPrimitive.Close className="absolute right-3 top-3 z-[3] grid size-11 place-items-center rounded-full bg-surface text-foreground shadow-lg transition-colors hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut lg:shadow-none">
              <X aria-hidden className="size-5" />
              <span className="sr-only">{t('close')}</span>
            </DialogPrimitive.Close>
          </DialogPrimitive.Content>
        </div>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

function Unavailable({ title, label }: { title: string; label: string }) {
  return (
    <span role="img" aria-label={`${title}. ${label}`} className="flex h-full w-full flex-col items-center justify-center gap-2 p-6 text-center text-sm text-muted-foreground">
      <ImageOff aria-hidden className="size-7" />
      {label}
    </span>
  );
}

/** o eticheta din `facts`; cu `onClick` filtreaza pagina, altfel e doar text */
export function ViewerTag({ onClick, className, children, ...props }: Omit<HTMLAttributes<HTMLElement>, 'onClick'> & { onClick?: () => void }) {
  const look = 'inline-flex items-center rounded-full border border-border-2 bg-surface px-3.5 text-ui text-ink-2';
  if (!onClick) {
    return (
      <span className={cn(look, 'h-8 border-border bg-surface-2', className)} {...props}>
        {children}
      </span>
    );
  }
  return (
    <button type="button" onClick={onClick} className={cn(look, 'min-h-11 transition-colors hover:border-walnut hover:text-walnut-deep lg:min-h-9', className)} {...props}>
      {children}
    </button>
  );
}
