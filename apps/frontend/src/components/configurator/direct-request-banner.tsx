'use client';

import type { DirectRequestTargetDto } from '@marketplace/shared';
import { Building2, Loader2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { useDetachBrandedForm } from '@/hooks/use-branded-form';
import { cn } from '@/lib/utils';

// PL-3 (D-OR-36): cererea pornita din formularul cu brandul unei firme merge DOAR la acea firma, gratuit pentru ea.
// Pe ciorna clientul o poate trimite in marketplace in schimb; dupa publicare, doar din pagina cererii,
// cat timp firma nu a preluat-o. `brief` = de la camere pana la verificare, pe ecrane mici: doar cui merge cererea
// (schimbarea ramane la pornire si la verificare), ca primul raspuns sa incapa pe ecran.
export function DirectRequestBanner({ target, token, brief = false }: { target: DirectRequestTargetDto; token: string | null; brief?: boolean }) {
  const t = useTranslations('Configurator.direct');
  const detach = useDetachBrandedForm(token ?? '');
  return (
    <section
      aria-label={t('label')}
      className={cn('flex flex-wrap items-center justify-between gap-x-6 gap-y-3 rounded-lg bg-walnut-soft px-4 py-3 max-sm:gap-y-0', brief && 'max-lg:py-2.5')}
    >
      <p className="flex min-w-0 flex-1 basis-72 items-start gap-2.5 text-sm text-ink-2">
        <Building2 aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-walnut" />
        <span>
          {t.rich('onlyTo', { company: target.companyName, b: (c) => <strong>{c}</strong> })}{' '}
          <span className={cn(brief && 'max-lg:hidden')}>{t(token ? 'releaseLater' : 'releaseFromRequest')}</span>
        </span>
      </p>
      {token && (
        <div className={cn('flex flex-col gap-1 max-sm:w-full sm:items-end', brief && 'max-lg:hidden')}>
          {/* pe telefon un link linistit sub text: actiunea principala a ecranului e alta */}
          <Button
            type="button"
            variant="outline"
            size="lg"
            className="max-sm:-mb-2 max-sm:justify-start max-sm:border-0 max-sm:bg-transparent max-sm:pl-[26px] max-sm:pr-0 max-sm:font-semibold max-sm:text-walnut-deep max-sm:underline max-sm:underline-offset-4 max-sm:shadow-none"
            disabled={detach.isPending}
            onClick={() => detach.mutate()}
          >
            {detach.isPending && <Loader2 aria-hidden className="animate-spin" />}
            {t('toMarketplace')}
          </Button>
          {detach.isError && <p role="alert" className="text-xs text-crimson">{t('toMarketplaceFailed')}</p>}
        </div>
      )}
    </section>
  );
}
