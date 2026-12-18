'use client';

import { X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { RefObject } from 'react';
import { Link } from '@/i18n/routing';
import { useKpi } from '@/hooks/use-admin';
import { cn } from '@/lib/utils';
import { ADMIN_GROUP_ORDER, adminAreasIn, adminCount, type AdminCountKey } from '../_components/admin-areas';
import { Badge, IconBtn } from '../_ui';
import { Brand } from './brand';
import { BookOpen } from '../_ui/icons';

// Contorul unui rand de meniu, din KPI-ul existent (aceeasi cerere ca tabloul de bord); se monteaza
// doar pentru admin. Sarcinile esuate sunt rosii, restul portocalii.
function NavCount({ countKey }: { countKey: AdminCountKey }) {
  const t = useTranslations('Admin');
  const count = adminCount(useKpi().data, countKey) ?? 0;
  if (count <= 0) return null;
  return (
    <Badge tone={countKey === 'failedJobs' ? 'red' : 'orange'}>
      <span aria-hidden>{count > 99 ? '99+' : count}</span>
      <span className="sr-only">{t('navPending', { count })}</span>
    </Badge>
  );
}

export function Sidebar({
  current,
  isAdmin,
  asDialog,
  closeRef,
  onClose,
  onGuide,
}: {
  current: string;
  isAdmin: boolean;
  /** pe ecrane inguste meniul e un panou deasupra paginii */
  asDialog: boolean;
  closeRef: RefObject<HTMLButtonElement | null>;
  onClose: () => void;
  onGuide: () => void;
}) {
  const t = useTranslations('Admin');
  return (
    <aside className="adm-side" id="admin-menu" aria-label={t('shell.menu')} {...(asDialog ? { role: 'dialog', 'aria-modal': true } : null)}>
      <div className="adm-brand">
        <Brand subtitle={t('console')} />
        <IconBtn ref={closeRef} label={t('shell.closeMenu')} className="adm-closemenu" onClick={onClose}>
          <X size={20} />
        </IconBtn>
      </div>
      <nav aria-label={t('navHeading')}>
        {ADMIN_GROUP_ORDER.flatMap((group) => [
          group && (
            <div key={group} className="adm-eyebrow">
              {t(`navGroups.${group}`)}
            </div>
          ),
          ...adminAreasIn(group).map(({ key, href, icon: Icon, count }) => (
            <Link
              key={key}
              href={href}
              onClick={onClose}
              aria-current={href === current ? 'page' : undefined}
              title={t(`guide.areas.${key}.hint`)}
              className={cn('adm-nav', href === current && 'adm-active')}
            >
              <Icon size={18} />
              {t(`nav.${key}`)}
              {count && isAdmin && <NavCount countKey={count} />}
            </Link>
          )),
        ])}
      </nav>
      <div className="adm-foot">
        <button type="button" className="adm-nav" onClick={onGuide}>
          <BookOpen size={18} />
          {t('shell.guide')}
        </button>
      </div>
    </aside>
  );
}
