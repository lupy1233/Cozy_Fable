'use client';

import { MessageCircle, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { forwardRef, useEffect, useRef, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { BELOW_LG, useMediaQuery } from '@/components/ui/use-media-query';
import { cn } from '@/lib/utils';

// Conversatia de langa oferta. De la 1024px sta in pagina, lipita sub antet; pe telefon si pe tableta e o foaie care urca peste
// oferta si se inchide exact unde citeai. ChatPanel e montat o singura data, mereu in acelasi loc: un mesaj inceput ramane scris
// si dupa inchidere, iar „citit” se marcheaza abia cand conversatia chiar se vede (foaia inchisa are display: none).
//
//   <ChatSheet open={open} onClose={close} label={t('conversationWith', { company })} className="lg:sticky lg:top-[137px]">
//     <ChatPanel key={thread.id} … title={<ChatSheetTitle>{…}</ChatSheetTitle>} {...chatFill} />
//   </ChatSheet>
//   <ChatSheetButton unread={n} onClick={() => setOpen(true)} />        in bara de jos a ofertei; dispare de la 1024px

export interface ChatSheetProps {
  /** conteaza doar sub 1024px */
  open: boolean;
  onClose: () => void;
  /** numele conversatiei, „Conversația cu Firma A”: al sectiunii din pagina sau al ferestrei */
  label: string;
  /** false = conversatia sta deschisa in pagina si pe telefon (firma care inca nu are oferta) */
  sheet?: boolean;
  /** locul ei in pagina, de la 1024px (sau peste tot, cu sheet={false}) */
  className?: string;
  children: ReactNode;
}

/** marimea lui ChatPanel in foaie si in coloana: umple caseta, doar mesajele se deruleaza */
export const chatFill = {
  className: 'h-full max-lg:rounded-b-none max-lg:rounded-t-2xl max-lg:border-0 max-lg:pb-[env(safe-area-inset-bottom)] max-lg:shadow-none',
  messagesClassName: 'max-h-none min-h-0 flex-1 overscroll-contain',
} as const;

/** titlul lasa loc pentru X-ul foii */
export function ChatSheetTitle({ children }: { children: ReactNode }) {
  return <span className="block max-lg:pr-11">{children}</span>;
}

const REACHABLE = 'button:not([disabled]), input:not([disabled]):not([type="file"]), textarea:not([disabled]), a[href]';

export const ChatSheet = forwardRef<HTMLElement, ChatSheetProps>(function ChatSheet({ open, onClose, label, sheet = true, className, children }, ref) {
  const t = useTranslations('Accessibility');
  const narrow = useMediaQuery(BELOW_LG);
  const shown = sheet && open && narrow;
  const panel = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;

  // focusul intra in foaie (pe ea, nu in camp: tastatura telefonului n-ar lasa loc mesajelor), ramane in ea si se intoarce la
  // butonul care a deschis-o
  useEffect(() => {
    const el = panel.current;
    if (!shown || !el) return;
    const opener = document.activeElement;
    el.focus({ preventScroll: true });
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        close.current();
        return;
      }
      if (e.key !== 'Tab') return;
      const all = Array.from(el.querySelectorAll<HTMLElement>(REACHABLE)).filter((x) => x.getClientRects().length > 0);
      const at = all.indexOf(document.activeElement as HTMLElement);
      const next = e.shiftKey ? (at <= 0 ? all.length - 1 : null) : at < 0 || at === all.length - 1 ? 0 : null;
      if (next === null) return;
      e.preventDefault();
      all[next]?.focus();
    };
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('keydown', key);
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, [shown]);

  // cat e deschisa foaia, pagina de sub ea nu se misca
  useEffect(() => {
    if (!shown) return;
    const before = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = before;
    };
  }, [shown]);

  // tastatura iPhone-ului acopera pagina fara s-o micsoreze: foaia ia inaltimea care chiar se vede, deci campul ramane deasupra
  useEffect(() => {
    const view = window.visualViewport, el = panel.current;
    if (!shown || !view || !el) return;
    const fit = () => {
      const covered = window.innerHeight - view.height > 80;
      el.style.top = `${Math.round(view.offsetTop + (covered ? 0 : 24))}px`;
      el.style.height = `${Math.round(view.height - (covered ? 0 : 24))}px`;
    };
    fit();
    view.addEventListener('resize', fit);
    view.addEventListener('scroll', fit);
    return () => {
      view.removeEventListener('resize', fit);
      view.removeEventListener('scroll', fit);
      el.style.top = '';
      el.style.height = '';
    };
  }, [shown]);

  return (
    <section
      ref={ref}
      // cat e foaie, numele il poarta fereastra
      aria-label={shown ? undefined : label}
      className={cn(sheet && (shown ? 'max-lg:fixed max-lg:inset-0 max-lg:z-50 max-lg:bg-foreground/45' : 'max-lg:hidden'), className)}
      // atingerea in afara foii o inchide; Escape si butonul fac acelasi lucru de la tastatura
      onClick={shown ? (e) => { if (e.target === e.currentTarget) onClose(); } : undefined}
    >
      <div
        ref={panel}
        {...(shown ? { role: 'dialog', 'aria-modal': true, 'aria-label': label, tabIndex: -1 } : {})}
        className={cn('h-full outline-none', shown && 'max-lg:absolute max-lg:inset-x-0 max-lg:bottom-0 max-lg:top-6 max-lg:h-auto max-lg:animate-sheetIn sm:max-lg:left-auto sm:max-lg:w-[460px]')}
      >
        {shown && (
          <button
            type="button"
            onClick={onClose}
            className="absolute right-2 top-2 grid size-11 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut"
          >
            <X aria-hidden className="size-5" />
            <span className="sr-only">{t('close')}</span>
          </button>
        )}
        {children}
      </div>
    </section>
  );
});

/** „Mesaje”, cu cate sunt noi; pe calculator conversatia se vede deja langa oferta */
export function ChatSheetButton({ unread = 0, onClick, className }: { unread?: number; onClick: () => void; className?: string }) {
  const t = useTranslations('Quotes');
  return (
    <Button type="button" variant="outline" size="xl" onClick={onClick} className={cn('relative px-4 text-sm lg:hidden', className)}>
      <MessageCircle aria-hidden className="text-walnut" />
      {t('openMessages')}
      {unread > 0 && (
        <span className="grid h-5 min-w-5 place-items-center rounded-full bg-crimson px-1 text-xs font-semibold leading-none text-primary-foreground tabular-nums">
          <span aria-hidden>{unread}</span>
          <span className="sr-only">{t('unreadMessages', { n: unread })}</span>
        </span>
      )}
    </Button>
  );
}
