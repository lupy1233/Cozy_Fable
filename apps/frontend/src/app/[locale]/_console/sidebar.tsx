'use client';

import { X, type LucideIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { ReactNode, RefObject } from 'react';
import { Link } from '@/i18n/routing';
import { cn } from '@/lib/utils';
import { Badge, IconBtn } from '../admin/_ui';
import { BookOpen } from '../admin/_ui/icons';
import { Brand } from './brand';

export interface ConsoleNavItem {
  href: string;
  label: string;
  /** explicatia zonei, aratata la trecerea cu mouse-ul */
  hint?: string;
  icon: LucideIcon;
  /** contorul randului (<NavCount>) */
  count?: ReactNode;
}

export interface ConsoleNavGroup {
  key: string;
  title?: string;
  items: readonly ConsoleNavItem[];
}

// Contorul unui rand de meniu: portocaliu = asteapta ceva de la tine, rosu = a esuat.
export function NavCount({ count, label, tone = 'orange' }: { count: number; label: string; tone?: 'orange' | 'red' }) {
  if (count <= 0) return null;
  return (
    <Badge tone={tone}>
      <span aria-hidden>{count > 99 ? '99+' : count}</span>
      <span className="sr-only">{label}</span>
    </Badge>
  );
}

export function Sidebar({
  name,
  homeHref,
  navLabel,
  guideLabel,
  nav,
  current,
  asDialog,
  closeRef,
  onClose,
  onGuide,
}: {
  name: string;
  homeHref: string;
  navLabel: string;
  guideLabel: string;
  nav: readonly ConsoleNavGroup[];
  current: string;
  /** pe ecrane inguste meniul e un panou deasupra paginii */
  asDialog: boolean;
  closeRef: RefObject<HTMLButtonElement | null>;
  onClose: () => void;
  onGuide: () => void;
}) {
  const t = useTranslations('Admin.shell');
  return (
    <aside className="adm-side" id="console-menu" aria-label={t('menu')} {...(asDialog ? { role: 'dialog', 'aria-modal': true } : null)}>
      <div className="adm-brand">
        <Brand href={homeHref} subtitle={name} />
        <IconBtn ref={closeRef} label={t('closeMenu')} className="adm-closemenu" onClick={onClose}>
          <X size={20} />
        </IconBtn>
      </div>
      <nav aria-label={navLabel}>
        {nav.flatMap((group) => [
          group.title && (
            <div key={group.key} className="adm-eyebrow">
              {group.title}
            </div>
          ),
          ...group.items.map(({ href, label, hint, icon: Icon, count }) => (
            <Link
              key={href}
              href={href}
              onClick={onClose}
              aria-current={href === current ? 'page' : undefined}
              title={hint}
              className={cn('adm-nav', href === current && 'adm-active')}
            >
              <Icon size={18} />
              {label}
              {count}
            </Link>
          )),
        ])}
      </nav>
      <div className="adm-foot">
        <button type="button" className="adm-nav" onClick={onGuide}>
          <BookOpen size={18} />
          {guideLabel}
        </button>
      </div>
    </aside>
  );
}
