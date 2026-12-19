'use client';

import { useTranslations } from 'next-intl';
import { AvailableWithPlan } from '@/components/billing/available-with-plan';
import { BrandedFormEditor } from '@/components/branded-form/branded-form-editor';
import { useEntitlements } from '@/hooks/use-billing';
import { useCompanyBrandedForm, useUpdateCompanyBrandedForm } from '@/hooks/use-branded-form';
import { FirmSection } from '../../_firm/section';
import { Loading } from '../../admin/_ui';

// PL-3 (D-OR-36): formularul de cerere cu brandul firmei (Platinum). Il porneste adminul la cerere; dupa pornire,
// proprietarul (dreptul de editare a profilului) isi schimba logo-ul, culoarea si textele.
export function BrandedFormSection({ canManage }: { canManage: boolean }) {
  const t = useTranslations('BrandedForm.company');
  const entitlements = useEntitlements();
  const hasPlan = entitlements.data?.features?.BRANDED_REQUEST_FORM?.enabled === true;
  const form = useCompanyBrandedForm(hasPlan);
  const save = useUpdateCompanyBrandedForm();
  return (
    <FirmSection id="branded-form" title={t('title')} note={t('description')} padded>
      <div className="adm-embedded" data-testid="branded-form-section">
        {!hasPlan ? (
          <p>
            {t('locked')} <AvailableWithPlan feature="BRANDED_REQUEST_FORM" />
          </p>
        ) : form.isPending ? (
          <Loading rows={3} className="adm-inner" />
        ) : !form.data || !form.data.enabled ? (
          <p>{t('notEnabled')}</p>
        ) : !canManage ? (
          <p>{t('readOnly')}</p>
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
      </div>
    </FirmSection>
  );
}
