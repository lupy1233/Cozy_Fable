'use client';

import { ChevronRight } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/routing';
import { ADMIN_AREAS, areaActions, type AdminAreaKey } from '../_components/admin-areas';
import { AdminDialog, Tile } from '../_ui';
import { CircleCheck } from '../_ui/icons';

// Ghidul consolei: intai ce se poate face pe pagina deschisa (actiunile si nota ei), apoi toate
// zonele cu explicatia lor. Textele vin din Admin.guide.areas, aceleasi ca indicatiile din meniu.
export function GuideDialog({ open, onClose, area }: { open: boolean; onClose: () => void; area: AdminAreaKey }) {
  const t = useTranslations('Admin');
  const tg = useTranslations('Admin.guide');
  const actions = areaActions(tg, area);
  return (
    <AdminDialog open={open} onClose={onClose} title={t('shell.guide')}>
      {actions.length > 0 && (
        <section className="adm-stack" aria-labelledby="admin-guide-here">
          <h3 id="admin-guide-here">{t('shell.guideHere', { page: t(`nav.${area}`) })}</h3>
          <ul className="adm-checklist">
            {actions.map((action) => (
              <li key={action}>
                <CircleCheck size={16} />
                <span>{action}</span>
              </li>
            ))}
          </ul>
          {tg.has(`areas.${area}.note`) && <small>{tg(`areas.${area}.note`)}</small>}
        </section>
      )}
      <nav aria-label={tg('title')}>
        {ADMIN_AREAS.filter((a) => a.key !== 'dashboard').map(({ key, href, icon }) => (
          <Link key={key} href={href} className="adm-row" onClick={onClose}>
            <Tile icon={icon} tone="green" />
            <div className="adm-grow">
              <b>{t(`nav.${key}`)}</b>
              <small>{tg(`areas.${key}.hint`)}</small>
            </div>
            <span className="adm-arrow">
              <ChevronRight size={18} />
            </span>
          </Link>
        ))}
      </nav>
    </AdminDialog>
  );
}
