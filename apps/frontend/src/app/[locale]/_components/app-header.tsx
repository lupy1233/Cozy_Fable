'use client';

import { Coins, KeyRound, LogOut, Plus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Link, usePathname } from '@/i18n/routing';
import { useSessionRole } from '@/hooks/use-auth';
import { useThreads } from '@/hooks/use-chat';
import { useWallet } from '@/hooks/use-marketplace';
import { quotingInMenu, useQuotingMenuAccess } from '@/hooks/use-quoting-access';
import { cn } from '@/lib/utils';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { AccountMenu } from './account-menu';
import { HeaderBar, HeaderLinks, HeaderLogo, LANG_IN_HEADER } from './header-parts';
import { rememberAppHeader } from './loaded-header';
import { BellPlaceholder, NotificationBell } from './notification-bell';
import { LangSwitch } from './lang-switch';
import { MobileNav, activeHref, isActivePath, menuRowCls } from './mobile-nav';
import { SignInLink } from './public-header';
import { useSignOut } from './sign-out';

// Link-urile de navigatie principale per rol. Headerul e singura sursa de
// navigatie pentru zonele client/firma (adminul are sidebar propriu).
// Design 2026-11: in meniu stau LOCURILE; actiunea („Cerere noua") e buton.
// Clientul ajunge din cont si la Caietul de idei si la Studio 3D.
// 2026-12-28: pentru client prima legatura se cheama „Acasă” (firmele au in continuare „Panou”).
const NAV_BY_ROLE: Record<string, { href: string; key: string }[]> = {
  CLIENT: [
    { href: '/dashboard', key: 'home' },
    { href: '/requests', key: 'myRequests' },
    { href: '/inspiration', key: 'inspiration' },
    { href: '/studio', key: 'studio' },
  ],
  COMPANY_USER: [
    { href: '/dashboard', key: 'panel' },
    { href: '/marketplace', key: 'marketplace' },
    { href: '/marketplace/claims', key: 'claims' },
    { href: '/marketplace/messages', key: 'messages' },
    { href: '/marketplace/wallet', key: 'wallet' },
    { href: '/company', key: 'company' },
  ],
  ADMIN: [{ href: '/admin', key: 'admin' }],
};

// doar in meniul de pe telefon al clientului
const CLIENT_MORE = [
  { href: '/sketch-guide', key: 'sketchGuide' },
  { href: '/partners', key: 'partners' },
];

// Logo-ul duce "acasa" in functie de rol: clientul pe landing (Pinterest, ghid
// schita, parteneri — Faza D), firma direct in marketplace, adminul in consola.
const HOME_BY_ROLE: Record<string, string> = {
  CLIENT: '/',
  COMPANY_USER: '/marketplace',
  ADMIN: '/admin',
};

// Pe ecranele chestionarului (cerere noua / editare) butonul „Cerere noua" ar concura
// cu „Continua": acolo nu apare.
const isWizardPath = (pathname: string) =>
  pathname.startsWith('/requests/new') || /^\/requests\/[^/]+\/edit(\/|$)/.test(pathname);

// Creditele firmei, mereu la vedere (design 2026-11). Angajatii fara acces la portofel
// primesc eroare de la API → pastila nu apare deloc.
function CreditsPill() {
  const t = useTranslations('Nav');
  const wallet = useWallet();
  if (wallet.isError) return null;
  const value = wallet.data ? String(wallet.data.available) : '—';
  return (
    <Link
      href="/marketplace/wallet"
      aria-label={wallet.data ? t('creditsAria', { count: wallet.data.available }) : t('credits')}
      className="inline-flex h-11 shrink-0 items-center gap-2 rounded-full border border-border-2 bg-surface-2 px-3 transition-colors hover:border-muted-2 lg:h-10"
    >
      {/* eticheta ramane doar pentru cititoarele de ecran: la 1280 px cu meniul firmei
          (6 legaturi) + numele contului nu e loc si pentru „CREDITE" (acoperea „Firma mea") */}
      <Coins className="size-4 text-walnut" aria-hidden />
      <span className="sr-only">{t('credits')}</span>
      <span className="font-mono text-ui font-medium tabular-nums">{value}</span>
    </Link>
  );
}

// Mesaje necitite pe linkul „Mesaje" (suma pe conversatiile cu clientii).
function UnreadMessagesBadge() {
  const t = useTranslations('Nav');
  const threads = useThreads('company');
  const unread = (threads.data ?? []).reduce((sum, th) => sum + th.unreadCount, 0);
  if (unread === 0) return null;
  return (
    <>
      <span
        aria-hidden
        className="grid h-[18px] min-w-[18px] place-items-center rounded-full bg-crimson px-1 font-mono text-meta leading-none text-destructive-foreground"
      >
        {unread > 99 ? '99+' : unread}
      </span>
      <span className="sr-only">{t('unreadCount', { count: unread })}</span>
    </>
  );
}

// „Cererile mele”, la un deget distanta pe telefonul clientului (de la 1024 px in sus e in bara)
function MyRequestsPill({ pathname }: { pathname: string }) {
  const t = useTranslations('Nav');
  const active = isActivePath(pathname, '/requests') && !isWizardPath(pathname);
  return (
    <Link
      href="/requests"
      aria-current={active ? 'page' : undefined}
      className={cn(
        'inline-flex h-11 shrink-0 items-center whitespace-nowrap rounded-full border px-3.5 text-ui font-medium transition-colors lg:hidden',
        active ? 'border-transparent bg-walnut-soft text-walnut-deep' : 'border-border-2 bg-surface text-foreground hover:border-muted-2',
      )}
    >
      {t('myRequests')}
    </Link>
  );
}

// Aceeasi inaltime si acelasi prag pentru nav (lg) ca PublicHeader, ca headerul sa nu
// "sara" la trecerea landing ↔ cont. Rolul vine din indiciul de sesiune (cookie mm_session,
// randat pe server) cat useMe e pending, deci navigatia rolului apare de la primul paint,
// fara saltul „header minimal → meniu complet". Datele firmei (credite, necitite) se cer
// abia cand sesiunea e confirmata (user), ca vizitatorul cu cookie expirat sa nu loveasca API-ul.
//
// Clientul pe telefon (2026-12-28): casa, „Cererile mele”, clopotelul si UN meniu; contul lui (parola, deconectarea) sta
// in meniu, nu in al doilea meniu alaturi. Vizitatorul din formular are limba si intrarea in cont.
export function AppHeader() {
  const t = useTranslations('Nav');
  const pathname = usePathname();
  const { role, user } = useSessionRole();
  const { signOut, pending: leaving, dialog: signOutDialog } = useSignOut();

  const isClient = role === 'CLIENT';
  let links = role ? (NAV_BY_ROLE[role] ?? []) : [];
  const homeHref = role ? (HOME_BY_ROLE[role] ?? '/') : '/';
  const firmSession = role === 'COMPANY_USER' && !!user;
  // OR-4 2d: „Ofertare” dupa „Preluări”, doar cand firma are unealta (plan) si membrul are acces (permisiuni)
  const quoting = useQuotingMenuAccess(firmSession);
  if (firmSession && quotingInMenu(quoting.data)) {
    const at = links.findIndex((l) => l.key === 'claims') + 1;
    links = [...links.slice(0, at), { href: '/quoting', key: 'quoting' }, ...links.slice(at)];
  }
  const showCta = isClient && !isWizardPath(pathname);
  const current = activeHref(
    pathname,
    links.map((l) => l.href),
  );

  return (
    <HeaderBar>
      <div className="flex min-w-0 items-center gap-2.5">
        <HeaderLogo href={homeHref} compact={role !== null} />
        {/* sub lg linkurile se muta in meniul hamburger */}
        <HeaderLinks
          places={links.map((l) => ({ href: l.href, label: t(l.key), badge: firmSession && l.key === 'messages' && <UnreadMessagesBadge /> }))}
          current={current}
          label={t('mainNav')}
          className="gap-0.5"
          linkClassName="px-1.5 xl:px-2.5"
        />
      </div>
      <div className="flex shrink-0 items-center gap-1 sm:gap-2.5">
        {isClient && <MyRequestsPill pathname={pathname} />}
        {firmSession && <CreditsPill />}
        <span className={cn(role ? 'hidden sm:inline-flex' : 'inline-flex', LANG_IN_HEADER)}>
          <LangSwitch />
        </span>
        {/* B6: clopotelul DOAR pentru sesiuni active — vizitatorii nelogati
            nu au notificari (si nici API-ul nu i-ar servi) */}
        {user ? <NotificationBell /> : role ? <BellPlaceholder /> : null}
        {role ? (
          <div className={isClient ? 'hidden lg:block' : undefined}>
            <AccountMenu role={role} />
          </div>
        ) : (
          <SignInLink />
        )}
        {showCta && (
          <Button asChild variant={pathname === '/studio' ? 'outline' : 'walnut'} className="hidden h-10 px-4 lg:inline-flex">
            <Link href="/requests/new">
              <Plus aria-hidden />
              {t('newRequest')}
            </Link>
          </Button>
        )}
        {links.length > 0 && (
          <MobileNav
            className="lg:hidden"
            action={
              showCta && (
                <Button asChild variant="walnut" className="h-12 w-full text-base">
                  <Link href="/requests/new">
                    <Plus aria-hidden />
                    {t('newRequest')}
                  </Link>
                </Button>
              )
            }
            links={[...links, ...(isClient ? CLIENT_MORE : [])].map((l) => ({ href: l.href, label: t(l.key) }))}
            footer={
              <>
                {isClient && (
                  <>
                    {user && (
                      <div className="flex items-center gap-3 px-3 pb-2 pt-1">
                        <Avatar name={user.name} size={40} />
                        <div className="min-w-0">
                          <p className="truncate font-medium">{user.name}</p>
                          <p className="truncate text-sm text-muted-foreground">{user.email}</p>
                        </div>
                      </div>
                    )}
                    <Link href="/change-password" className={menuRowCls}>
                      <KeyRound className="size-[18px] text-muted-foreground" aria-hidden />
                      {t('changePassword')}
                    </Link>
                    <button type="button" disabled={leaving} onClick={signOut} className={cn(menuRowCls, 'text-crimson disabled:opacity-50')}>
                      <LogOut className="size-[18px]" aria-hidden />
                      {t('logout')}
                    </button>
                  </>
                )}
                <div className={cn('px-3 sm:hidden', isClient && 'pt-2', LANG_IN_HEADER)}>
                  <LangSwitch />
                </div>
              </>
            }
          />
        )}
      </div>
      {isClient && signOutDialog}
    </HeaderBar>
  );
}

rememberAppHeader(AppHeader);
