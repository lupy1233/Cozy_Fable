'use client';

import { ChevronRight, LucideProvider, Menu, PanelLeft } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Link, usePathname } from '@/i18n/routing';
import { cn } from '@/lib/utils';
import { IconBtn } from '../admin/_ui';
import { activeHref } from '../_components/mobile-nav';
import { LanguageButton, LanguageDialog } from './account';
import { Sidebar, type ConsoleNavGroup } from './sidebar';
import { TrailProvider, useTrail } from './trail';

const NARROW = '(max-width: 1050px)';
const watchNarrow = (cb: () => void) => {
  const mq = window.matchMedia(NARROW);
  mq.addEventListener('change', cb);
  return () => mq.removeEventListener('change', cb);
};
// pe server si la hidratare: ecran lat; CSS-ul ascunde oricum meniul pe ecranele inguste
const useNarrow = () => useSyncExternalStore(watchNarrow, () => window.matchMedia(NARROW).matches, () => false);

export interface ConsoleShellProps {
  /** numele consolei: sub marca din meniu si prima treapta a firului paginii */
  name: string;
  homeHref: string;
  navLabel: string;
  guideLabel: string;
  nav: readonly ConsoleNavGroup[];
  /** uneltele din antet, dupa limba (notificari, cont); apar doar cu sesiune confirmata */
  tools?: (openLanguage: () => void) => ReactNode;
  guide: (props: { open: boolean; onClose: () => void; current: string }) => ReactNode;
  /** spatii de lucru proprii (Ofertare): meniul porneste strans, continutul ocupa toata fereastra */
  workspace?: boolean;
  children: ReactNode;
}

// Scheletul consolelor (design Ivoriu), comun pentru admin si pentru firma: meniu fix in stanga,
// antet lipit sus, continut centrat. Pe ecran lat meniul se strange; sub 1051 px e un panou
// deasupra paginii, cu focusul inchis in el.
export function ConsoleShell(props: ConsoleShellProps) {
  return (
    <LucideProvider strokeWidth={1.8}>
      <TrailProvider>
        <Frame {...props} />
      </TrailProvider>
    </LucideProvider>
  );
}

function Frame({ name, homeHref, navLabel, guideLabel, nav, tools, guide, workspace = false, children }: ConsoleShellProps) {
  const t = useTranslations('Admin.shell');
  const pathname = usePathname();
  const narrow = useNarrow();
  const trail = useTrail();
  const [open, setOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(workspace);
  const [guideOpen, setGuideOpen] = useState(false);
  const [language, setLanguage] = useState(false);
  const menuRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  const items = nav.flatMap((g) => g.items);
  const current = activeHref(pathname, items.map((i) => i.href)) ?? homeHref;
  const area = items.find((i) => i.href === current) ?? items[0];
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

  const openLanguage = () => setLanguage(true);
  return (
    <div className={cn('adm adm-root', menuOpen && 'adm-open', collapsed && !narrow && 'adm-collapsed', workspace && 'adm-workspace')}>
      <a className="adm-skip" href="#main" onClick={(e) => { e.preventDefault(); document.getElementById('main')?.focus(); }}>
        {t('skip')}
      </a>
      <Sidebar
        name={name}
        homeHref={homeHref}
        navLabel={navLabel}
        guideLabel={guideLabel}
        nav={nav}
        current={current}
        asDialog={menuOpen}
        closeRef={closeRef}
        onClose={close}
        onGuide={() => { close(); setGuideOpen(true); }}
      />
      <button type="button" className="adm-shade" tabIndex={-1} aria-label={t('closeMenu')} onClick={close} />
      <header className="adm-top" inert={menuOpen}>
        <div className="adm-topline adm-between">
          <div className="adm-crumb">
            <IconBtn
              ref={menuRef}
              label={t('toggleMenu')}
              aria-expanded={narrow ? menuOpen : !collapsed}
              aria-controls="console-menu"
              onClick={() => (narrow ? setOpen(true) : setCollapsed((v) => !v))}
            >
              {narrow ? <Menu size={20} /> : <PanelLeft size={20} />}
            </IconBtn>
            <div className="adm-sep" />
            <Link className="adm-parent" href={homeHref}>
              {name}
            </Link>
            <ChevronRight size={15} />
            <strong>
              <Link href={area.href}>{area.label}</Link>
            </strong>
            {trail && (
              <span className="adm-flex adm-trail">
                <ChevronRight size={15} />
                <span className="adm-trailtext">{trail}</span>
              </span>
            )}
          </div>
          <div className="adm-flex adm-tools">
            <LanguageButton onOpen={openLanguage} />
            {tools?.(openLanguage)}
          </div>
        </div>
      </header>
      <main className="adm-main" id="main" tabIndex={-1} inert={menuOpen}>
        {children}
      </main>
      {guide({ open: guideOpen, onClose: () => setGuideOpen(false), current })}
      <LanguageDialog open={language} onClose={() => setLanguage(false)} />
    </div>
  );
}
