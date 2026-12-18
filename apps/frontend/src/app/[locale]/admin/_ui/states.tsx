'use client';

import { CircleAlert, Info, TriangleAlert } from 'lucide-react';
import { CircleCheck } from './icons';
import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import { useLoadingTimeout } from '@/hooks/use-loading-timeout';
import { cn } from '@/lib/utils';
import { Btn } from './button';

// Starile unei zone: se incarca (rezerva inaltimea), eroare cu reincercare, gol, mesaj.

export function Loading({ rows = 5, className }: { rows?: number; className?: string }) {
  const t = useTranslations('Admin.ui');
  // dupa 15 s cere reincarcarea, ca in restul aplicatiei
  const { timedOut } = useLoadingTimeout(true);
  return (
    <div className={cn('adm-card adm-loading', className)} role="status" aria-busy>
      <span className="sr-only">{t('loading')}</span>
      {Array.from({ length: rows }, (_, i) => (
        <span key={i} className="adm-bone" style={{ width: `${92 - ((i * 17) % 40)}%` }} />
      ))}
      {timedOut && (
        <div className="adm-flex adm-wrap">
          <small>{t('slow')}</small>
          <Btn onClick={() => window.location.reload()}>{t('reload')}</Btn>
        </div>
      )}
    </div>
  );
}

export function LoadFailed({ onRetry, children }: { onRetry?: () => void; children?: ReactNode }) {
  const t = useTranslations('Admin.ui');
  return (
    <Notice tone="red" role="alert" action={onRetry && <Btn onClick={onRetry}>{t('retry')}</Btn>}>
      {children ?? t('loadFailed')}
    </Notice>
  );
}

export function Empty({ title, children }: { title: ReactNode; children?: ReactNode }) {
  return (
    <div className="adm-card adm-empty">
      <h3>{title}</h3>
      {children}
    </div>
  );
}

const NOTICE_ICON = { orange: TriangleAlert, red: CircleAlert, green: CircleCheck, blue: Info } as const;

export function Notice({
  tone = 'blue',
  title,
  action,
  children,
  ...rest
}: {
  tone?: keyof typeof NOTICE_ICON;
  title?: ReactNode;
  action?: ReactNode;
  children?: ReactNode;
  role?: 'alert' | 'status';
  className?: string;
  'data-testid'?: string;
}) {
  const Icon = NOTICE_ICON[tone];
  return (
    <div {...rest} className={cn('adm-notice', `adm-${tone}`, rest.className)}>
      <Icon size={19} />
      <div className="adm-grow">
        {title && <b>{title}</b>}
        {children && <div>{children}</div>}
      </div>
      {action}
    </div>
  );
}

export function Pager({ page, pages, onPage, info }: { page: number; pages: number; onPage: (page: number) => void; info?: ReactNode }) {
  const t = useTranslations('Admin.list');
  const tr = useTranslations('Admin.requests');
  if (pages <= 1 && page <= 1 && !info) return null;
  return (
    <nav className="adm-between adm-wrap adm-pager" aria-label={t('pagination')}>
      <small aria-live="polite">{info}</small>
      {(pages > 1 || page > 1) && (
        <div className="adm-flex">
          <Btn disabled={page <= 1} onClick={() => onPage(Math.max(1, page - 1))}>
            {t('prev')}
          </Btn>
          <small>{tr('pageOf', { page, pages })}</small>
          <Btn disabled={page >= pages} onClick={() => onPage(Math.min(pages, page + 1))}>
            {t('next')}
          </Btn>
        </div>
      )}
    </nav>
  );
}
