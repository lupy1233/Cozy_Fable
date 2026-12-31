'use client';

import type { CompanyDto } from '@marketplace/shared';
import { useTranslations } from 'next-intl';
import { useId } from 'react';
import { Card } from '@/components/ui/card';
import { useUpdateQuotingSettings } from '@/hooks/use-company';
import { apiErrorKey } from '@/lib/error-messages';
import { useQuotingErrorText } from './error-text';

// OR-4 2b (D-OR-26, PO 2026-12-12): „angajatii obisnuiti vad costurile” in Ofertare, pornita implicit. O schimba doar
// proprietarul si managerul; catalogul, regulile si procentele raman oricum doar la ei. Se salveaza la bifare.
export function QuotingCostsSetting({ company, canManage }: { company: CompanyDto; canManage: boolean }) {
  const t = useTranslations('Company');
  const update = useUpdateQuotingSettings();
  const hintId = useId();
  const saveError = update.error ? apiErrorKey(update.error) : null, failure = useQuotingErrorText();
  const checked = update.isPending && update.variables ? update.variables.managedSeeCosts : company.quotingManagedSeeCosts;

  return (
    <Card padding="lg" className="flex flex-col gap-2">
      <p className="text-sm font-semibold">{t('quotingCostsTitle')}</p>
      <label className="flex items-start gap-3 text-sm">
        <input
          type="checkbox"
          className="mt-0.5 size-[18px] shrink-0 accent-walnut disabled:cursor-not-allowed disabled:opacity-60"
          checked={checked}
          disabled={!canManage || update.isPending}
          aria-describedby={hintId}
          onChange={(e) => update.mutate({ managedSeeCosts: e.target.checked })}
        />
        <span>{t('quotingCostsLabel')}</span>
      </label>
      <p id={hintId} className="text-ui text-muted-foreground">
        {t(checked ? 'quotingCostsHintOn' : 'quotingCostsHintOff')} {!canManage && t('quotingCostsOnlyManagers')}
      </p>
      {saveError && (
        <p role="alert" className="text-sm text-crimson">
          {/* cererea nu a plecat (fara semnal): textul despre retea, ca pe celelalte pagini */}
          {update.error instanceof TypeError ? failure(update.error) : t.has(saveError.key) ? t(saveError.key) : t('apiErrors.INTERNAL_ERROR')}
        </p>
      )}
      {update.isSuccess && !update.isPending && (
        <span role="status" className="text-ui font-medium text-sage-ink">
          {t('quotingCostsSaved')}
        </span>
      )}
    </Card>
  );
}
