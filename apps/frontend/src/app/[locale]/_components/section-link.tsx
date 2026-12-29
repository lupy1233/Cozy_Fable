'use client';

import type { ComponentPropsWithoutRef, MouseEvent } from 'react';
import { useEffect } from 'react';
import { Link, usePathname } from '@/i18n/routing';

// Legaturi spre o sectiune a primei pagini, bune din orice pagina: „Cum funcționează” → /ro#proces. Pagina are nevoie doar
// de id pe sectiune, de `scroll-mt-20` si de un titlu in ea. Dupa salt, locul de citit (tastatura, cititorul de ecran)
// trece pe titlul sectiunii, fara sa mai miste pagina.
export type SectionId = 'proces' | 'firme' | 'intrebari' | 'siguranta';

export function focusSection(id: string): boolean {
  const section = document.getElementById(id);
  const title = section?.querySelector<HTMLElement>('h1, h2, h3') ?? section;
  if (!title) return false;
  if (!title.hasAttribute('tabindex')) title.setAttribute('tabindex', '-1');
  // titlul nu e un buton: primeste citirea, nu un chenar
  title.style.outline = 'none';
  title.focus({ preventScroll: true });
  return true;
}

const plainClick = (e: MouseEvent) => e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;

export function SectionLink({
  id,
  onClick,
  ...props
}: { id: SectionId } & Omit<ComponentPropsWithoutRef<typeof Link>, 'href' | 'id' | 'locale'>) {
  const pathname = usePathname();
  return (
    <Link
      // obiect, nu „/#proces”: asa iese /ro#proces, aceeasi adresa cu prima pagina (/ro/ e alta cale pentru Next)
      href={{ pathname: '/', hash: id }}
      onClick={(e) => {
        onClick?.(e);
        const section = pathname === '/' && !e.defaultPrevented && plainClick(e) ? document.getElementById(id) : null;
        if (!section) return;
        // Suntem deja pe prima pagina: saltul se face aici, pe loc. Prin Next ar cere intai pagina de la server, iar a doua
        // apasare pe aceeasi ancora n-ar mai face nimic. pushState e cel al lui Next (pastreaza starea), deci Inapoi merge
        e.preventDefault();
        if (window.location.hash !== `#${id}`) window.history.pushState(null, '', `#${id}`);
        section.scrollIntoView();
        focusSection(id);
      }}
      {...props}
    />
  );
}

// venirea din alta pagina, cu #sectiune in adresa (il cheama HeaderBar, deci orice antet)
export function useSectionArrival(): void {
  const pathname = usePathname();
  useEffect(() => {
    const id = window.location.hash.slice(1);
    if (pathname !== '/' || !id) return;
    const timer = setTimeout(() => focusSection(id), 60);
    return () => clearTimeout(timer);
  }, [pathname]);
}

// un loc din meniu: o pagina sau o sectiune a primei pagini
export type NavPlace = { href: string; section?: undefined } | { section: SectionId; href?: undefined };

export function NavPlaceLink({
  place,
  ...props
}: { place: NavPlace } & Omit<ComponentPropsWithoutRef<typeof Link>, 'href' | 'id' | 'locale'>) {
  return place.section ? <SectionLink id={place.section} {...props} /> : <Link href={place.href as string} {...props} />;
}
