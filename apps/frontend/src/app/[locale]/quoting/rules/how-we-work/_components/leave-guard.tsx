'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { ActionConfirmDialog } from '@/app/[locale]/_components/action-confirm-dialog';

/** Raspunsuri scrise si nesalvate: la reincarcare intreaba browserul, iar o legatura spre alta pagina a site-ului se opreste si intreaba aici.
    Daca raspunsul s-a salvat cat era fereastra deschisa, drumul continua singur. */
export function LeaveGuard({ names, onLeave }: { names: readonly string[]; onLeave: () => void }) {
  const t = useTranslations('Quoting.howWeWork.leaveSite');
  const locale = useLocale();
  const on = names.length > 0;
  const [link, setLink] = useState<HTMLAnchorElement | null>(null);
  const leaving = useRef(false);

  useEffect(() => {
    if (!on) return;
    leaving.current = false;
    const stop = (e: BeforeUnloadEvent) => {
      if (!leaving.current) e.preventDefault();
    };
    const ask = (e: MouseEvent) => {
      const a = e.target instanceof Element ? e.target.closest<HTMLAnchorElement>('a[href]') : null;
      /* o fila noua si locurile din aceeasi pagina nu pierd nimic; la alt site intreaba browserul */
      if (leaving.current || !a || e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || (a.target && a.target !== '_self') || a.hasAttribute('download')) return;
      if (a.origin !== window.location.origin || a.pathname === window.location.pathname) return;
      e.preventDefault();
      e.stopPropagation();
      setLink(a);
    };
    window.addEventListener('beforeunload', stop);
    window.addEventListener('click', ask, true);
    return () => {
      window.removeEventListener('beforeunload', stop);
      window.removeEventListener('click', ask, true);
    };
  }, [on]);

  const go = () => {
    if (!link) return;
    leaving.current = true;
    setLink(null);
    onLeave();
    if (link.isConnected) link.click();
    else window.location.assign(link.href);
  };
  const latest = useRef(go);
  latest.current = go;
  useEffect(() => {
    if (link && !on) latest.current();
  }, [link, on]);

  return (
    <ActionConfirmDialog
      open={link !== null && on}
      onOpenChange={(open) => !open && setLink(null)}
      title={<span className="block pr-7">{t('title')}</span>}
      tone="danger"
      confirmLabel={t('confirm')}
      cancelLabel={t('stay')}
      pendingLabel={t('confirm')}
      pending={false}
      error={null}
      onConfirm={go}
    >
      <p data-testid="leave-text">{t('text', { count: names.length, list: new Intl.ListFormat(locale, { type: 'conjunction' }).format(names.map((n) => t('name', { name: n }))) })}</p>
    </ActionConfirmDialog>
  );
}
