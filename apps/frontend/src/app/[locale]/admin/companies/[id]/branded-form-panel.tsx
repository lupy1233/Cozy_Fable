'use client';

import { useTranslations } from 'next-intl';
import { BrandedFormEditor } from '@/components/branded-form/branded-form-editor';
import { useAdminBrandedForm, useUpsertAdminBrandedForm } from '@/hooks/use-branded-form';
import { Card, Head, LoadFailed, Loading } from '../../_ui';

// PL-3 (D-OR-36): Adminul porneste / opreste formularul cu brandul firmei, alege linkul si poate edita brandul.
// Merge doar daca planul firmei are BRANDED_REQUEST_FORM (se spune pe panou). Editorul e cel din contul firmei.
export function BrandedFormPanel({ companyId }: { companyId: string }) {
  const t = useTranslations('BrandedForm.admin');
  const form = useAdminBrandedForm(companyId);
  const save = useUpsertAdminBrandedForm(companyId);
  return (
    <Card aria-labelledby="admin-branded-form-title">
      <Head id="admin-branded-form-title" title={t('title')} />
      <div className="adm-padded adm-stack">
        <p>{t('hint')}</p>
        {form.isPending ? (
          <Loading rows={4} className="adm-inner" />
        ) : form.isError ? (
          <LoadFailed onRetry={() => void form.refetch()}>{t('loadError')}</LoadFailed>
        ) : (
          <div className="adm-embedded">
            <BrandedFormEditor
              key={form.data?.updatedAt ?? 'new'}
              scope={{ kind: 'admin', companyId }}
              form={form.data ?? null}
              onSave={(input) => save.mutate(input)}
              saving={save.isPending}
              saveError={save.error}
            />
          </div>
        )}
      </div>
    </Card>
  );
}
