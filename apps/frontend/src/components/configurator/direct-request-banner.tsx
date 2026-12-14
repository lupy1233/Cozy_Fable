'use client';

import type { DirectRequestTargetDto } from '@marketplace/shared';
import { Building2, Loader2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { useDetachBrandedForm } from '@/hooks/use-branded-form';

// PL-3 (D-OR-36): cererea pornita din formularul cu brandul unei firme merge DOAR la acea firma, gratuit pentru ea.
// Pe ciorna clientul o poate trimite in marketplace in schimb; dupa publicare, doar din pagina cererii,
// cat timp firma nu a preluat-o.
export function DirectRequestBanner({ target, token }: { target: DirectRequestTargetDto; token: string | null }) {
  const t = useTranslations('Configurator.direct');
  const detach = useDetachBrandedForm(token ?? '');
  return (
    <section
      aria-label={t('label')}
      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-walnut/30 bg-walnut/5 px-4 py-3"
    >
      <p className="flex min-w-0 items-start gap-2 text-sm">
        <Building2 aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-walnut" />
        <span>
          {t.rich('onlyTo', { company: target.companyName, b: (c) => <strong>{c}</strong> })}{' '}
          <span className="text-muted-foreground">{t(token ? 'releaseLater' : 'releaseFromRequest')}</span>
        </span>
      </p>
      {token && (
        <div className="flex flex-col items-end gap-1">
          <Button type="button" variant="outline" size="sm" className="min-h-11" disabled={detach.isPending} onClick={() => detach.mutate()}>
            {detach.isPending && <Loader2 aria-hidden className="mr-1.5 h-4 w-4 animate-spin" />}
            {t('toMarketplace')}
          </Button>
          {detach.isError && <p role="alert" className="text-xs text-crimson">{t('toMarketplaceFailed')}</p>}
        </div>
      )}
    </section>
  );
}
