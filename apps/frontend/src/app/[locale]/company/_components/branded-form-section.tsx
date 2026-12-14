'use client';

import { useTranslations } from 'next-intl';
import { AvailableWithPlan } from '@/components/billing/available-with-plan';
import { BrandedFormEditor } from '@/components/branded-form/branded-form-editor';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useEntitlements } from '@/hooks/use-billing';
import { useCompanyBrandedForm, useUpdateCompanyBrandedForm } from '@/hooks/use-branded-form';
import { CompanySection } from './company-section';

// PL-3 (D-OR-36): formularul de cerere cu brandul firmei (Platinum). Il porneste adminul la cerere; dupa pornire,
// proprietarul (dreptul de editare a profilului) isi schimba logo-ul, culoarea si textele.
export function BrandedFormSection({ canManage }: { canManage: boolean }) {
  const t = useTranslations('BrandedForm.company');
  const entitlements = useEntitlements();
  const hasPlan = entitlements.data?.features?.BRANDED_REQUEST_FORM?.enabled === true;
  const form = useCompanyBrandedForm(hasPlan);
  const save = useUpdateCompanyBrandedForm();
  return (
    <CompanySection id="branded-form" title={t('title')} description={t('description')}>
      <Card padding="lg" className="flex flex-col gap-4" data-testid="branded-form-section">
        {!hasPlan ? (
          <p className="text-sm text-muted-foreground">
            {t('locked')} <AvailableWithPlan feature="BRANDED_REQUEST_FORM" className="text-walnut" />
          </p>
        ) : form.isPending ? (
          <Skeleton className="h-32" />
        ) : !form.data || !form.data.enabled ? (
          <p className="text-sm text-muted-foreground">{t('notEnabled')}</p>
        ) : !canManage ? (
          <p className="text-sm text-muted-foreground">{t('readOnly')}</p>
        ) : (
          <BrandedFormEditor
            key={form.data.updatedAt}
            scope={{ kind: 'company' }}
            form={form.data}
            onSave={({ slug: _slug, enabled: _enabled, ...settings }) => save.mutate(settings)}
            saving={save.isPending}
            saveError={save.error}
          />
        )}
      </Card>
    </CompanySection>
  );
}
