'use client';

import { Lock } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/routing';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import type { QuotingAccessDto } from '@/lib/quoting/types';

// OR-4 (D-OR-12) — abonament expirat sau plan fara unealta: proiectele raman de citit si de exportat, editarea se opreste.
// Cu editari pastrate (expirat in timpul lucrului), linkul se deschide in alta fila: fila aceasta tine editarile si le
// salveaza singura dupa reactivare (held-edits-lost-on-banner-renew-path)
export function ReadOnlyBanner({ access, newTab = false }: { access: QuotingAccessDto; newTab?: boolean }) {
  const t = useTranslations('Quoting.access');
  const renew = access.readOnlyReason !== 'PLAN_WITHOUT_FEATURE';
  return (
    <Alert
      tone="amber"
      icon={<Lock />}
      title={t(renew ? 'readOnlyExpiredTitle' : 'readOnlyPlanTitle')}
      action={
        <Button asChild size="sm" variant="outline">
          <Link href="/marketplace/wallet#subscription" {...(newTab ? { target: '_blank', rel: 'noopener' } : {})} data-testid="quoting-renew">
            {t(renew ? 'renew' : 'changePlan')}
          </Link>
        </Button>
      }
      className="py-2"
      data-testid="quoting-read-only"
    >
      {t('readOnlyBody')}
    </Alert>
  );
}

// firma fara unealta si fara proiecte: ce include planul, nu un 403 gol (docs/19 §5.2)
export function NoAccessScreen() {
  const t = useTranslations('Quoting.access');
  return (
    <EmptyState
      icon={Lock}
      title={t('noneTitle')}
      hint={t('noneBody')}
      action={
        <Button asChild variant="walnut">
          <Link href="/marketplace/wallet#subscription">{t('seePlans')}</Link>
        </Button>
      }
    />
  );
}
