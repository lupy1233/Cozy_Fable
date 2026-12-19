'use client';

import {
  COMPANY_MEMBER_ROLES,
  OFFER_FIELD_KEYS,
  type CompanyDto,
  type OfferFieldPermissionEntry,
} from '@marketplace/shared';
import { useTranslations } from 'next-intl';
import { useId, useState, type ReactNode } from 'react';
import { useUpdateOfferPermissions } from '@/hooks/use-company';
import { apiErrorKey } from '@/lib/error-messages';
import { FirmSection } from '../../_firm/section';
import { Btn, DataTable, Notice } from '../../admin/_ui';

export function OfferPermissionsSection({ company, isOwner, children }: { company: CompanyDto; isOwner: boolean; children?: ReactNode }) {
  const t = useTranslations('Company');
  const update = useUpdateOfferPermissions();

  const ownerHintId = useId();
  // Index local editabil: role|field → canEdit
  const initial: Record<string, boolean> = {};
  for (const p of company.offerFieldPermissions) initial[`${p.role}|${p.fieldKey}`] = p.canEdit;
  // h1-2 (PO): proprietarul are mereu toate drepturile — coloana lui e bifata si needitabila
  for (const field of OFFER_FIELD_KEYS) initial[`OWNER|${field}`] = true;
  const [matrix, setMatrix] = useState<Record<string, boolean>>(initial);

  // dirty = matricea locala difera de cea salvata (buton Save activ + avertizare)
  const isDirty = COMPANY_MEMBER_ROLES.some((role) =>
    OFFER_FIELD_KEYS.some(
      (field) => (matrix[`${role}|${field}`] ?? false) !== (initial[`${role}|${field}`] ?? false),
    ),
  );

  const toggle = (role: string, field: string) => {
    if (!isOwner || role === 'OWNER') return;
    setMatrix((m) => ({ ...m, [`${role}|${field}`]: !m[`${role}|${field}`] }));
  };

  const save = () => {
    const permissions: OfferFieldPermissionEntry[] = [];
    for (const role of COMPANY_MEMBER_ROLES) {
      // drepturile proprietarului nu se trimit (serverul le ignora oricum)
      if (role === 'OWNER') continue;
      for (const fieldKey of OFFER_FIELD_KEYS) {
        permissions.push({ role, fieldKey, canEdit: matrix[`${role}|${fieldKey}`] ?? false });
      }
    }
    update.mutate({ permissions });
  };

  const saveError = update.error ? apiErrorKey(update.error) : null;

  return (
    <FirmSection id="permissions" title={t('offerPermissions')} note={t('offerPermissionsHint')}>
      <DataTable
        compact
        label={t('offerPermissions')}
        columns={[{ label: t('field') }, ...COMPANY_MEMBER_ROLES.map((role) => ({ label: t(`roleValue.${role}`) }))]}
        rows={OFFER_FIELD_KEYS.map((field) => ({
          id: field,
          cells: [
            <b key="field">{t(`fieldValue.${field}`)}</b>,
            ...COMPANY_MEMBER_ROLES.map((role) => (
              <input
                key={role}
                type="checkbox"
                className="adm-check"
                disabled={!isOwner || role === 'OWNER'}
                checked={role === 'OWNER' ? true : (matrix[`${role}|${field}`] ?? false)}
                aria-describedby={role === 'OWNER' ? ownerHintId : undefined}
                aria-label={t('permissionAria', { field: t(`fieldValue.${field}`), role: t(`roleValue.${role}`) })}
                onChange={() => toggle(role, field)}
              />
            )),
          ],
        }))}
      />
      <div className="adm-padded adm-stack">
        <small id={ownerHintId}>{t('ownerAlwaysAllowed')}</small>
        {saveError && (
          <Notice tone="red" role="alert">
            {t.has(saveError.key) ? t(saveError.key) : t('apiErrors.INTERNAL_ERROR')}
          </Notice>
        )}
        {isOwner && (
          <div className="adm-actions">
            <Btn variant="primary" onClick={save} disabled={update.isPending || !isDirty}>
              {t('savePermissions')}
            </Btn>
            {isDirty && (
              <Btn variant="link" onClick={() => setMatrix(initial)}>
                {t('discardChanges')}
              </Btn>
            )}
            {isDirty && (
              <small role="status" className="adm-warntext">
                {t('unsavedChanges')}
              </small>
            )}
            {update.isSuccess && !isDirty && (
              <small role="status" className="adm-oktext">
                {t('permissionsSaved')}
              </small>
            )}
          </div>
        )}
      </div>
      {/* OR-4 2b: setarea costurilor din Ofertare (D-OR-26) sta langa permisiunile angajatilor */}
      {children && <div className="adm-foottop">{children}</div>}
    </FirmSection>
  );
}
