'use client';

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Menu, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { usePathname } from '@/i18n/routing';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { NavPlaceLink, type NavPlace } from './section-link';

// Meniu de navigatie pentru mobil: buton hamburger + coala sub header, cu un val inchis peste pagina.
// Headerul care il gazduieste trebuie sa fie pozitionat (relative/sticky): coala si valul se ancoreaza cu absolute la
// baza lui (nu `fixed`: backdrop-filter-ul antetului prinde elementele fixe). Se inchide la alegerea unei legaturi, la
// schimbarea rutei, la o apasare in afara, la Escape (focusul revine pe buton) si cand tastatura iese din el.

export type MobileNavLink = NavPlace & { label: string };

// randurile din meniu (48 px); si pentru ce pune gazda in `footer`
export const menuRowCls =
  'flex min-h-12 w-full items-center gap-3 rounded-md px-3 text-left text-base text-foreground transition-colors hover:bg-secondary';

// Starea activa a unui link: ruta exacta SAU un copil al ei (/inspiration
// ramane activ pe /inspiration/boards). pathname vine FARA prefixul de limba
// (usePathname din @/i18n/routing), deci hrefs se compara direct.
export function isActivePath(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(href + '/');
}

// Dintre mai multe linkuri care potrivesc (ex. /marketplace si
// /marketplace/claims pe /marketplace/claims/abc) activ e cel mai specific.
export function activeHref(pathname: string, hrefs: readonly string[]): string | null {
  let best: string | null = null;
  for (const h of hrefs) {
    if (isActivePath(pathname, h) && (best === null || h.length > best.length)) best = h;
  }
  return best;
}

export const pageHrefs = (places: readonly NavPlace[]): string[] => places.flatMap((p) => (p.href === undefined ? [] : [p.href]));

export function MobileNav({
  links,
  action,
  footer,
  className,
}: {
  links: readonly MobileNavLink[];
  /** Primul lucru din meniu (butonul „Cerere nouă” al clientului). */
  action?: ReactNode;
  /** Zona optionala de sub linkuri (ex. login) — separata cu hairline. */
  footer?: ReactNode;
  className?: string;
}) {
  const t = useTranslations('Nav');
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const current = activeHref(pathname, pageHrefs(links));

  // inchide panoul cand ruta se schimba
  useEffect(() => setOpen(false), [pathname]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      // un Escape folosit deja de o fereastra deschisa din meniu (intrebarea de la deconectare) nu inchide si meniul
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      setOpen(false);
      button.current?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  return (
    <div
      className={className}
      // cat e deschis, HeaderBar urca peste bannerul de cookie-uri (altfel acoperea „Autentificare” si limba)
      data-menu-open={open || undefined}
      onBlur={(e) => {
        const to = e.relatedTarget as HTMLElement | null;
        if (open && to && !e.currentTarget.contains(to) && !to.closest('[role="dialog"]')) setOpen(false);
      }}
    >
      <Button
        ref={button}
        variant="ghost"
        size="icon"
        aria-label={t('menu')}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => setOpen((v) => !v)}
        className="-mr-2 h-11 w-11 [&_svg]:size-6"
      >
        {open ? <X /> : <Menu />}
      </Button>
      {open && (
        <>
          <div
            aria-hidden
            onClick={() => setOpen(false)}
            className="absolute inset-x-0 top-full z-40 h-[calc(100dvh-100%)] touch-none animate-in bg-foreground/35 fade-in-0"
          />
          <nav
            id={panelId}
            aria-label={t('mainNav')}
            onClick={(e) => {
              if ((e.target as HTMLElement).closest('a')) setOpen(false);
            }}
            className="absolute inset-x-0 top-full z-40 max-h-[calc(100dvh-100%)] animate-in overflow-y-auto overscroll-contain rounded-b-xl border-b border-border bg-surface px-4 pb-5 pt-3 shadow-lg fade-in-0 slide-in-from-top-1 sm:px-6"
          >
            {action && <div className="mb-2">{action}</div>}
            <ul className="flex flex-col">
              {links.map(({ label, ...place }) => {
                const active = place.href !== undefined && place.href === current;
                return (
                  <li key={label}>
                    <NavPlaceLink
                      place={place}
                      aria-current={active ? 'page' : undefined}
                      className={cn(menuRowCls, active && 'bg-walnut-soft font-medium text-walnut-deep hover:bg-walnut-soft')}
                    >
                      {label}
                    </NavPlaceLink>
                  </li>
                );
              })}
            </ul>
            {footer && <div className="mt-3 border-t border-border-2 pt-3">{footer}</div>}
          </nav>
        </>
      )}
    </div>
  );
}
