'use client';

import { Lock } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/routing';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { AvailableWithPlan } from '@/components/billing/available-with-plan';
import { unsavedSummary } from '@/lib/quoting/saver-registry';
import type { QuotingAccessDto } from '@/lib/quoting/types';

// OR-4 (D-OR-12) — abonament expirat sau plan fara unealta: proiectele raman de citit si de exportat, editarea se opreste.
// Cu editari pastrate (expirat in timpul lucrului), linkul se deschide in alta fila: fila aceasta tine editarile si le
// salveaza singura dupa reactivare (held-edits-lost-on-banner-renew-path). Pe orice pagina Ofertare (lista sau un proiect),
// editarile pastrate ale ORICARUI proiect din fila conteaza: plata cu cardul ar parasi fila si s-ar pierde (runda 1 2a in
// lista: heldbody-left-project-renew-same-tab; runda 2 2a in alt proiect: renew-from-other-project-workspace-same-tab)
export function ReadOnlyBanner({ access, newTab = false }: { access: QuotingAccessDto; newTab?: boolean }) {
  const t = useTranslations('Quoting.access');
  const renew = access.readOnlyReason !== 'PLAN_WITHOUT_FEATURE';
  const openNew = newTab || unsavedSummary().projects > 0;
  return (
    <Alert
      tone="amber"
      icon={<Lock />}
      title={t(renew ? 'readOnlyExpiredTitle' : 'readOnlyPlanTitle')}
      action={
        <Button asChild size="sm" variant="outline">
          <Link href="/marketplace/wallet#subscription" {...(openNew ? { target: '_blank', rel: 'noopener' } : {})} data-testid="quoting-renew">
            {t(renew ? 'renew' : 'changePlan')}
          </Link>
        </Button>
      }
      className="py-2"
      data-testid="quoting-read-only"
    >
      {t('readOnlyBody')}
      {/* PL-1 (D-OR-16): plan activ fara Ofertare → ce plan o deblocheaza (cel mai ieftin, din Admin) */}
      {!renew && (
        <>
          {' '}
          <AvailableWithPlan feature="QUOTING_TOOL" />
        </>
      )}
    </Alert>
  );
}

// firma fara unealta si fara proiecte: ce include planul, nu un 403 gol (docs/19 §5.2); PL-1: „Disponibil cu Gold” (D-OR-24)
export function NoAccessScreen() {
  const t = useTranslations('Quoting.access');
  return (
    <EmptyState
      icon={Lock}
      title={t('noneTitle')}
      hint={
        <>
          {t('noneBody')}
          <br />
          <AvailableWithPlan feature="QUOTING_TOOL" className="text-foreground" />
        </>
      }
      action={
        <Button asChild variant="walnut">
          <Link href="/marketplace/wallet#subscription">{t('seePlans')}</Link>
        </Button>
      }
    />
  );
}
