'use client';

import { ArrowRight, ChevronRight, Coins } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import { Link } from '@/i18n/routing';
import { useSessionRole } from '@/hooks/use-auth';
import { useThreads } from '@/hooks/use-chat';
import { useMyCompany } from '@/hooks/use-company';
import { useWallet } from '@/hooks/use-marketplace';
import { quotingInMenu, useQuotingMenuAccess } from '@/hooks/use-quoting-access';
import { AccountButton } from '../_console/account';
import { ConsoleNotifications } from '../_console/notifications';
import { ConsoleShell } from '../_console/shell';
import { NavCount } from '../_console/sidebar';
import { FIRM_RULES_PATH } from '../_components/firm-rules-link';
import { AdminDialog, Tile } from '../admin/_ui';
import { CircleCheck } from '../admin/_ui/icons';
import { FIRM_GROUPS, type FirmAreaKey } from './firm-areas';

// Consola firmei: acelasi schelet ca la admin, cu zonele firmei. Datele contului (credite, necitite,
// firma) se cer abia cu sesiunea confirmata, ca vizitatorul cu cookie expirat sa nu loveasca API-ul.
export function FirmShell({ workspace, children }: { workspace?: boolean; children: ReactNode }) {
  const t = useTranslations('Firm');
  const tn = useTranslations('Nav');
  const { user } = useSessionRole();
  const signedIn = user?.role === 'COMPANY_USER';
  // „Ofertare” doar cand firma are unealta (plan) si membrul are acces (permisiuni)
  const quoting = quotingInMenu(useQuotingMenuAccess(signedIn).data);
  const groups = FIRM_GROUPS.map((g) => ({
    ...g,
    // pe paginile Ofertarii zona ramane in meniu cat se afla accesul, altfel firul paginii ar minti
    areas: g.areas.filter((a) => a.key !== 'quoting' || quoting || workspace),
  }));
  const nav = groups.map((g) => ({
    key: g.key,
    title: g.key === 'home' ? undefined : t(`groups.${g.key}`),
    items: g.areas.map(({ key, href, icon }) => ({
      href,
      icon,
      label: tn(key),
      hint: t(`areas.${key}.hint`),
      count: key === 'messages' && signedIn && <UnreadMessages />,
    })),
  }));
  const areas = groups.flatMap((g) => g.areas);
  return (
    <ConsoleShell
      name={t('console')}
      homeHref="/dashboard"
      navLabel={tn('mainNav')}
      guideLabel={t('guide')}
      nav={nav}
      workspace={workspace}
      tools={
        signedIn
          ? (openLanguage) => (
              <>
                <Credits />
                <ConsoleNotifications role="COMPANY_USER" />
                <div className="adm-sep" />
                <FirmAccount onLanguage={openLanguage} />
              </>
            )
          : undefined
      }
      guide={({ open, onClose, current }) => (
        <FirmGuide open={open} onClose={onClose} areas={areas} area={(areas.find((a) => a.href === current) ?? areas[0]).key} />
      )}
    >
      {children}
    </ConsoleShell>
  );
}

// Creditele firmei, mereu la vedere. Angajatii fara acces la portofel primesc eroare de la API →
// pastila nu apare deloc.
function Credits() {
  const t = useTranslations('Nav');
  const wallet = useWallet();
  if (wallet.isError) return null;
  const available = wallet.data?.available;
  return (
    <Link
      href="/marketplace/wallet"
      className="adm-tag adm-credits"
      title={t('credits')}
      aria-label={available === undefined ? t('credits') : t('creditsAria', { count: available })}
    >
      <Coins size={16} />
      {available ?? '—'}
    </Link>
  );
}

// Mesaje necitite (suma pe conversatiile cu clientii)
function UnreadMessages() {
  const t = useTranslations('Nav');
  const unread = (useThreads('company').data ?? []).reduce((sum, th) => sum + th.unreadCount, 0);
  return <NavCount count={unread} label={t('unreadCount', { count: unread })} />;
}

function FirmAccount({ onLanguage }: { onLanguage: () => void }) {
  const t = useTranslations('Nav');
  const company = useMyCompany();
  return <AccountButton onLanguage={onLanguage} org={company.data?.name} link={{ href: '/company', label: t('company') }} />;
}

// Ghidul firmei: ce se poate face pe pagina deschisa, apoi toate zonele si regulile platformei.
function FirmGuide({ open, onClose, areas, area }: { open: boolean; onClose: () => void; areas: readonly (typeof FIRM_GROUPS)[number]['areas'][number][]; area: FirmAreaKey }) {
  const t = useTranslations('Firm');
  const tn = useTranslations('Nav');
  const ta = useTranslations('Admin.shell');
  const actions: string[] = [];
  for (let i = 0; t.has(`areas.${area}.actions.${i}`); i++) actions.push(t(`areas.${area}.actions.${i}`));
  return (
    <AdminDialog open={open} onClose={onClose} title={t('guide')}>
      {actions.length > 0 && (
        <section className="adm-stack" aria-labelledby="firm-guide-here">
          <h3 id="firm-guide-here">{ta('guideHere', { page: tn(area) })}</h3>
          <ul className="adm-checklist">
            {actions.map((action) => (
              <li key={action}>
                <CircleCheck size={16} />
                <span>{action}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <nav aria-label={t('guide')}>
        {areas.map(({ key, href, icon }) => (
          <Link key={key} href={href} className="adm-row" onClick={onClose}>
            <Tile icon={icon} tone="green" />
            <div className="adm-grow">
              <b>{tn(key)}</b>
              <small>{t(`areas.${key}.hint`)}</small>
            </div>
            <span className="adm-arrow">
              <ChevronRight size={18} />
            </span>
          </Link>
        ))}
      </nav>
      <Link href={FIRM_RULES_PATH} className="adm-link" onClick={onClose}>
        {tn('firmRules')} <ArrowRight size={16} />
      </Link>
    </AdminDialog>
  );
}
