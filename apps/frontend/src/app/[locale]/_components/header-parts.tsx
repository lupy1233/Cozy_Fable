import { type ReactNode, useEffect, useState } from 'react';
import { CozyHomeLogo } from '@/components/brand/logo';
import { Link, usePathname } from '@/i18n/routing';
import { cn } from '@/lib/utils';
import styles from './header.module.css';
import { NavPlaceLink, useSectionArrival, type NavPlace } from './section-link';

// Partile comune ale celor doua antete (PublicHeader si AppHeader).

// Bara: 65 px pe orice ecran si in orice stare (64 + linia de jos), ca pagina sa nu sara intre prima pagina, cont si
// formular. Pe masura asta se bazeaza tot ce se lipeste sub antet. Bara e si ancora panoului MobileNav (absolute top-full).
// Pe prima pagina, cat esti chiar sus, bara e stravezie (header.module.css); serverul o trimite asa.
export function HeaderBar({ children }: { children: ReactNode }) {
  // venirea pe prima pagina cu #sectiune in adresa: citirea trece pe titlul sectiunii
  useSectionArrival();
  const landing = usePathname() === '/';
  const atTop = useAtTop(landing);
  return (
    <header
      data-at-top={(landing && atTop) || undefined}
      className={cn(
        'sticky top-0 z-30 border-b border-border bg-surface/90 backdrop-blur-md backdrop-saturate-150 has-[[data-menu-open]]:z-[45]',
        landing && styles.landing,
      )}
    >
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-2 px-4 sm:gap-3 sm:px-6">{children}</div>
    </header>
  );
}

function useAtTop(watch: boolean): boolean {
  const [atTop, setAtTop] = useState(true);
  useEffect(() => {
    if (!watch) return;
    const read = () => setAtTop(window.scrollY <= 8);
    read();
    window.addEventListener('scroll', read, { passive: true });
    return () => window.removeEventListener('scroll', read);
  }, [watch]);
  return atTop;
}

// Casa ramane la marginea paginii, dar tinta de atins are 44 px. Numele scris dispare pe telefoanele foarte inguste
// (sub 360 px nu incape langa „Cere oferte”) si, cu `compact`, pe orice telefon; numele legaturii ramane.
export function HeaderLogo({ href, compact = false }: { href: string; compact?: boolean }) {
  return (
    <Link href={href} aria-label="Cozy Home" className="-ml-1.5 inline-flex h-11 shrink-0 items-center rounded-md px-1.5">
      <CozyHomeLogo compactOnMobile={compact} className="max-[359px]:[&>span]:hidden" />
    </Link>
  );
}

// Comutatorul de limba in antet: „RO / EN” in scrisul paginii, la fel pe cel public, al clientului si din formular. Se pune
// pe parintele lui LangSwitch; pe ecranele de conectare comutatorul ramane cum e.
export const LANG_IN_HEADER = '[&_button]:font-sans [&_button]:text-ui [&_button]:uppercase';

export type HeaderPlace = NavPlace & { label: string; badge?: ReactNode };

// legaturile din bara, de la 1024 px in sus (mai jos stau in MobileNav)
export function HeaderLinks({
  places,
  current,
  label,
  className,
  linkClassName,
}: {
  places: readonly HeaderPlace[];
  // href-ul paginii deschise (activeHref)
  current: string | null;
  label: string;
  className?: string;
  linkClassName?: string;
}) {
  return (
    <nav aria-label={label} className={cn('hidden items-center lg:flex', className)}>
      {places.map(({ label: text, badge, ...place }) => {
        const active = place.href !== undefined && place.href === current;
        return (
          <NavPlaceLink
            key={text}
            place={place}
            aria-current={active ? 'page' : undefined}
            className={cn(
              // pastila ramane joasa, dar tinta de atins (tableta culcata, 1024px) are 44px
              'relative inline-flex items-center gap-1.5 whitespace-nowrap rounded-full py-2 text-ui transition-colors after:absolute after:inset-x-0 after:-inset-y-1.5 xl:py-2.5 xl:text-sm',
              linkClassName,
              active
                ? 'bg-walnut-soft font-medium text-walnut-deep'
                : 'text-muted-foreground hover:bg-secondary hover:text-foreground',
            )}
          >
            {text}
            {badge}
          </NavPlaceLink>
        );
      })}
    </nav>
  );
}
