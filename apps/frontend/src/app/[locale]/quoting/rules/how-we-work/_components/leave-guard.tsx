'use client';

import { useLocale, useTranslations } from 'next-intl';
import { ActionConfirmDialog } from '@/app/[locale]/_components/action-confirm-dialog';
import { useLeaveGuard } from '@/hooks/use-leave-guard';

/** Raspunsuri scrise si nesalvate: intreaba inainte de a pleca de pe pagina (`useLeaveGuard`). */
export function LeaveGuard({ names, onLeave }: { names: readonly string[]; onLeave: () => void }) {
  const t = useTranslations('Quoting.howWeWork.leaveSite');
  const locale = useLocale();
  const { asking, stay, leave } = useLeaveGuard(names.length > 0, onLeave);

  return (
    <ActionConfirmDialog
      open={asking}
      onOpenChange={(open) => !open && stay()}
      title={<span className="block pr-7">{t('title')}</span>}
      tone="danger"
      confirmLabel={t('confirm')}
      cancelLabel={t('stay')}
      pendingLabel={t('confirm')}
      pending={false}
      error={null}
      onConfirm={leave}
    >
      <p data-testid="leave-text">{t('text', { count: names.length, list: new Intl.ListFormat(locale, { type: 'conjunction' }).format(names.map((n) => t('name', { name: n }))) })}</p>
    </ActionConfirmDialog>
  );
}
