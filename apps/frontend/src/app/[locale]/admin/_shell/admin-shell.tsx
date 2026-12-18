'use client';

import { ChevronRight, LucideProvider, Menu, PanelLeft } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Link, usePathname } from '@/i18n/routing';
import { cn } from '@/lib/utils';
import { activeHref } from '../../_components/mobile-nav';
import { ADMIN_AREAS } from '../_components/admin-areas';
import { IconBtn } from '../_ui';
import { AccountButton, LanguageButton, LanguageDialog } from './account';
import { GuideDialog } from './guide-dialog';
import { AdminNotifications } from './notifications';
import { Sidebar } from './sidebar';
import { TrailProvider, useTrail } from './trail';

const NARROW = '(max-width: 1050px)';
const watchNarrow = (cb: () => void) => {
  const mq = window.matchMedia(NARROW);
  mq.addEventListener('change', cb);
  return () => mq.removeEventListener('change', cb);
};
// pe server si la hidratare: ecran lat; CSS-ul ascunde oricum meniul pe ecranele inguste
const useNarrow = () => useSyncExternalStore(watchNarrow, () => window.matchMedia(NARROW).matches, () => false);

// Scheletul consolei (design Ivoriu): meniu fix in stanga, antet lipit sus, continut centrat.
// Pe ecran lat meniul se strange; sub 1051 px e un panou deasupra paginii, cu focusul inchis in el.
export function AdminShell({ signedIn, children }: { signedIn: boolean; children: ReactNode }) {
  return (
    <LucideProvider strokeWidth={1.8}>
      <TrailProvider>
        <ShellFrame signedIn={signedIn}>{children}</ShellFrame>
      </TrailProvider>
    </LucideProvider>
  );
}

function ShellFrame({ signedIn, children }: { signedIn: boolean; children: ReactNode }) {
  const t = useTranslations('Admin');
  const pathname = usePathname();
  const narrow = useNarrow();
  const trail = useTrail();
  const [open, setOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [guide, setGuide] = useState(false);
  const [language, setLanguage] = useState(false);
  const menuRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  const href = activeHref(pathname, ADMIN_AREAS.map((a) => a.href)) ?? '/admin';
  const area = ADMIN_AREAS.find((a) => a.href === href) ?? ADMIN_AREAS[0];
  const menuOpen = open && narrow;

  const close = useCallback(() => setOpen(false), []);
  useEffect(() => close(), [close, pathname, narrow]);
  useEffect(() => {
    if (!menuOpen) return;
    const trigger = menuRef.current;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      // dupa ce antetul iese din „inert”
      requestAnimationFrame(() => trigger?.focus());
    };
  }, [menuOpen, close]);

  return (
    <div className={cn('adm adm-root', menuOpen && 'adm-open', collapsed && !narrow && 'adm-collapsed')}>
      <a className="adm-skip" href="#main" onClick={(e) => { e.preventDefault(); document.getElementById('main')?.focus(); }}>
        {t('shell.skip')}
      </a>
      <Sidebar current={href} isAdmin={signedIn} asDialog={menuOpen} closeRef={closeRef} onClose={close} onGuide={() => { close(); setGuide(true); }} />
      <button type="button" className="adm-shade" tabIndex={-1} aria-label={t('shell.closeMenu')} onClick={close} />
      <header className="adm-top" inert={menuOpen}>
        <div className="adm-topline adm-between">
          <div className="adm-crumb">
            <IconBtn
              ref={menuRef}
              label={t('shell.toggleMenu')}
              aria-expanded={narrow ? menuOpen : !collapsed}
              aria-controls="admin-menu"
              onClick={() => (narrow ? setOpen(true) : setCollapsed((v) => !v))}
            >
              {narrow ? <Menu size={20} /> : <PanelLeft size={20} />}
            </IconBtn>
            <div className="adm-sep" />
            <Link className="adm-parent" href="/admin">
              {t('console')}
            </Link>
            <ChevronRight size={15} />
            <strong>
              <Link href={area.href}>{t(`nav.${area.key}`)}</Link>
            </strong>
            {trail && (
              <span className="adm-flex adm-trail">
                <ChevronRight size={15} />
                <span className="adm-trailtext">{trail}</span>
              </span>
            )}
          </div>
          <div className="adm-flex adm-tools">
            <LanguageButton onOpen={() => setLanguage(true)} />
            {signedIn && (
              <>
                <AdminNotifications />
                <div className="adm-sep" />
                <AccountButton onLanguage={() => setLanguage(true)} />
              </>
            )}
          </div>
        </div>
      </header>
      <main className="adm-main" id="main" tabIndex={-1} inert={menuOpen}>
        {children}
      </main>
      <GuideDialog open={guide} onClose={() => setGuide(false)} area={area.key} />
      <LanguageDialog open={language} onClose={() => setLanguage(false)} />
    </div>
  );
}
