'use client';

import { UserRound } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { Link, usePathname } from '@/i18n/routing';
import { Button } from '@/components/ui/button';
import { useSessionRole } from '@/hooks/use-auth';
import { loginTarget } from '@/lib/session-lost';
import { cn } from '@/lib/utils';
import { HeaderBar, HeaderLinks, HeaderLogo, LANG_IN_HEADER as LANG } from './header-parts';
import { LangSwitch } from './lang-switch';
import { MobileNav, activeHref, menuRowCls, pageHrefs } from './mobile-nav';
import type { NavPlace } from './section-link';

// Header comun al paginilor publice (landing, parteneri, inspiratie, ghid) pentru vizitatori, firme si admin; clientul
// conectat are AppHeader si aici (site-header.tsx alege). Logo → landing, linkuri publice, login sau "Contul meu" daca e
// sesiune activa. Sticky cu blur (ca AppHeader): navigatia ramane la indemana oricat de jos derulezi.
// Client island: landing-ul ramane server component, dar headerul citeste sesiunea (useMe) — altfel utilizatorul logat
// care revine pe landing vede Login/Register si crede ca a fost deconectat.
// CTA-ul "Cere oferte" e actiunea centrala a platformei: vizibil mereu, inclusiv pe mobil, dar ascuns pentru conturile
// de firma/admin. Pe prima pagina sta linistit (contur) cat se vede butonul mare din primul ecran: un singur buton plin.
// Ordinea (2026-12-28): intai cum merge, ce poti incerca, ce intreaba lumea, apoi firmele. „Cum funcționează”, „Întrebări”
// si „Pentru firme” sunt sectiuni ale primei pagini. Caietul de idei si firmele partenere stau in subsol pana au continut
// pe site-ul live; Ghidul de schita, in meniul de pe telefon si in subsol.
//
// Latimi (audit 2026-08-19, P0): sub `lg` (1024px) logo + linkuri + lang + butoane NU incap si headerul se rupea pe 2-3
// randuri cu scroll orizontal; acolo stau in hamburger. Pe desktop: un singur CTA + "Autentificare" (Laws of UX, Hick,
// 2026-11-08); Inregistrarea e la un click, din pagina de login.
export const PUBLIC_LINKS = [
  { section: 'proces', key: 'howItWorks' },
  { href: '/studio', key: 'studio' },
  { section: 'intrebari', key: 'questions' },
  { section: 'firme', key: 'forCompanies' },
] as const satisfies readonly (NavPlace & { key: string })[];

// Se vede butonul mare din primul ecran (landing-cta.tsx, `main`)? Serverul raspunde „da” pe prima pagina.
function useMainButtonInView(pathname: string): boolean {
  const landing = pathname === '/';
  const [seen, setSeen] = useState(true);
  useEffect(() => {
    const button = landing ? document.querySelector('[data-main-cta]') : null;
    if (!button) {
      setSeen(false);
      return;
    }
    // cei 65px de sus sunt sub bara; daca se aduna mai multe vesti, conteaza ultima
    const io = new IntersectionObserver((news) => setSeen(news[news.length - 1].isIntersecting), { rootMargin: '-65px 0px 0px' });
    io.observe(button);
    return () => io.disconnect();
  }, [landing]);
  return landing && seen;
}

export function PublicHeader() {
  const tn = useTranslations('Nav');
  const pathname = usePathname();
  // in Studio singurul buton plin e al lui: duce cu el mobila desenata, pe cand acesta deschide un formular gol
  const quietCta = useMainButtonInView(pathname) || pathname === '/studio';
  // rol din indiciul de sesiune cat useMe e pending: fara saltul Login/Register → „Contul meu"
  const { role } = useSessionRole();
  const signedIn = role !== null;

  const showCta = !role || role === 'CLIENT';
  const links = PUBLIC_LINKS.map(({ key, ...place }) => ({ ...place, label: tn(key) }));

  return (
    <HeaderBar>
      <div className="flex min-w-0 items-center gap-3 xl:gap-5">
        <HeaderLogo href="/" />
        <HeaderLinks
          places={links}
          current={activeHref(pathname, pageHrefs(links))}
          label={tn('mainNav')}
          linkClassName="px-2 xl:px-2.5"
        />
      </div>
      <div className="flex shrink-0 items-center gap-1.5 sm:gap-2.5">
        <span className={cn('hidden lg:inline-flex', LANG)}>
          <LangSwitch />
        </span>
        {signedIn ? (
          <Button asChild variant="outline" className="hidden h-11 px-4 lg:inline-flex">
            <Link href="/dashboard">{tn('dashboard')}</Link>
          </Button>
        ) : (
          <span className="hidden lg:inline-flex">
            <SignInLink href="/login" />
          </span>
        )}
        {showCta && (
          <Button
            asChild
            variant={quietCta ? 'outline' : 'walnut'}
            className={cn('h-11 border px-4 xl:px-5', quietCta ? 'border-walnut/40 bg-surface/80 text-walnut-deep shadow-none hover:border-walnut/60 hover:bg-surface' : 'border-transparent')}
          >
            <Link href="/requests/new">{tn('createRequest')}</Link>
          </Button>
        )}
        <MobileNav
          className="lg:hidden"
          links={[...links, { href: '/sketch-guide', label: tn('sketchGuide') }]}
          footer={
            <>
              {signedIn ? (
                <Link href="/dashboard" className={menuRowCls}>
                  {tn('dashboard')}
                </Link>
              ) : (
                <>
                  <Link href="/login" className={menuRowCls}>
                    {tn('login')}
                  </Link>
                  <Link href="/register" className={menuRowCls}>
                    {tn('register')}
                  </Link>
                </>
              )}
              <div className={cn('px-3 pt-2', LANG)}>
                <LangSwitch />
              </div>
            </>
          }
        />
      </div>
    </HeaderBar>
  );
}

// Antetul linistit: sigla, limba si intrarea in cont, fara meniu si fara „Cere oferte”. Pentru pagina unei firme
// (/f/[slug]), unde un drum spre toate firmele ar contrazice pagina, si pentru vizitatorul din formularul cererii.
export function QuietHeader() {
  const { role } = useSessionRole();
  return (
    <HeaderBar>
      <HeaderLogo href="/" />
      <div className={cn('flex shrink-0 items-center gap-1 sm:gap-2.5', LANG)}>
        <LangSwitch />
        <SignInLink signedIn={role !== null} />
      </div>
    </HeaderBar>
  );
}

// Unde nu incape cuvantul ramane omuletul, 44 px. Fara `href`, dupa conectare omul revine pe pagina pe care era.
export function SignInLink({ signedIn = false, href }: { signedIn?: boolean; href?: string }) {
  const tn = useTranslations('Nav');
  const pathname = usePathname();
  const label = signedIn ? tn('dashboard') : tn('login');
  return (
    <Button
      asChild
      variant="ghost"
      className="-mr-2 h-11 w-11 px-0 sm:mr-0 sm:w-auto sm:px-3.5 [&_svg]:size-5"
    >
      <Link href={href ?? (signedIn ? '/dashboard' : loginTarget(pathname))} aria-label={label} title={label}>
        <UserRound className="sm:hidden" aria-hidden />
        <span className="hidden sm:inline">{label}</span>
      </Link>
    </Button>
  );
}
