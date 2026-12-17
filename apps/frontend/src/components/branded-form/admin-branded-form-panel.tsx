'use client';

import { useTranslations } from 'next-intl';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useAdminBrandedForm, useUpsertAdminBrandedForm } from '@/hooks/use-branded-form';
import { BrandedFormEditor } from './branded-form-editor';

// PL-3 (D-OR-36): Adminul porneste / opreste formularul cu brandul firmei, alege linkul si poate edita brandul.
// Merge doar daca planul firmei are BRANDED_REQUEST_FORM (se spune pe panou).
export function AdminBrandedFormPanel({ companyId }: { companyId: string }) {
  const t = useTranslations('BrandedForm.admin');
  const form = useAdminBrandedForm(companyId);
  const save = useUpsertAdminBrandedForm(companyId);
  return (
    <Card as="section" padding="none" aria-labelledby="admin-branded-form-title" className="flex flex-col gap-4 px-6 py-5">
      <div>
        <h2 id="admin-branded-form-title" className="heading-section">{t('title')}</h2>
        <p className="text-ui text-muted-foreground">{t('hint')}</p>
      </div>
      {form.isPending ? (
        <Skeleton className="h-40" />
      ) : form.isError ? (
        <p role="alert" className="text-ui text-crimson">{t('loadError')}</p>
      ) : (
        <BrandedFormEditor
          key={form.data?.updatedAt ?? 'new'}
          scope={{ kind: 'admin', companyId }}
          form={form.data ?? null}
          onSave={(input) => save.mutate(input)}
          saving={save.isPending}
          saveError={save.error}
        />
      )}
    </Card>
  );
}
