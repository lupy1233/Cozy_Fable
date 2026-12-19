'use client';

import {
  INSPIRATION_COLORS,
  companyInspirationSubmissionSchema,
  type CompanyInspirationSubmissionDto,
  type InspirationColor,
  type Material,
  type PortfolioItemDto,
  type RoomType,
} from '@marketplace/shared';
import { useTranslations } from 'next-intl';
import { useState, type FormEvent } from 'react';
import { AvailableWithPlan } from '@/components/billing/available-with-plan';
import { INSPIRATION_ROOM_TYPES } from '@/components/configurator/inspiration-room-types';
import { useEntitlements } from '@/hooks/use-billing';
import {
  useCompanyInspirationSubmissions,
  useSubmitCompanyInspiration,
  useUpdateCompanyInspiration,
  useWithdrawCompanyInspiration,
} from '@/hooks/use-company-inspiration';
import { Link } from '@/i18n/routing';
import { apiErrorKey } from '@/lib/error-messages';
import { AdminDialog, Badge, Btn, DialogActions, FormField, MultiTags, Notice, SelectInput, TextInput } from '../../admin/_ui';

// PL-3 (D-OR-36): „Firma isi selecteaza lucrari din portofoliu” pentru Caietul de idei (un fel de Pinterest), cu
// aprobarea adminului. O lucrare = o poza = un cartonas; firma alege camera si etichetele cartonasului.
const MATERIALS_FOR_TAGS: Material[] = ['PAL', 'MDF_INFOLIAT', 'MDF_VOPSIT', 'MDF_FURNIR', 'LEMN_MASIV'];

export interface PortfolioInspirationState {
  // planul firmei include portofoliul in Caiet
  enabled: boolean;
  byItem: Map<string, CompanyInspirationSubmissionDto>;
}

export function usePortfolioInspiration(): PortfolioInspirationState {
  const entitlements = useEntitlements();
  const enabled = entitlements.data?.features?.PORTFOLIO_INSPIRATION?.enabled === true;
  const submissions = useCompanyInspirationSubmissions();
  const byItem = new Map<string, CompanyInspirationSubmissionDto>();
  for (const s of submissions.data ?? []) if (s.portfolioItemId) byItem.set(s.portfolioItemId, s);
  return { enabled, byItem };
}

// Banda de sub titlul sectiunii: ce inseamna Caietul de idei si, fara plan, ce plan il deblocheaza
export function PortfolioInspirationIntro({ enabled }: { enabled: boolean }) {
  const t = useTranslations('Company.inspiration');
  return (
    <p data-testid="portfolio-inspiration-intro">
      {enabled ? t('introEnabled') : t('introLocked')}{' '}
      {!enabled && <AvailableWithPlan feature="PORTFOLIO_INSPIRATION" />}
      {enabled && (
        <Link href="/inspiration" className="adm-textlink">
          {t('openIdeaBook')}
        </Link>
      )}
    </p>
  );
}

function statusBadge(sub: CompanyInspirationSubmissionDto, t: ReturnType<typeof useTranslations>) {
  if (sub.reviewStatus === 'PENDING') return <Badge tone="orange">{t('statusPending')}</Badge>;
  if (sub.reviewStatus === 'REJECTED') return <Badge tone="red">{t('statusRejected')}</Badge>;
  return sub.publiclyVisible ? <Badge tone="green">{t('statusVisible')}</Badge> : <Badge>{t('statusHidden')}</Badge>;
}

// Randul de pe cardul lucrarii: starea in Caiet + actiunile (trimite / modifica / scoate)
export function PortfolioInspirationRow({
  item,
  state,
  canManage,
}: {
  item: PortfolioItemDto;
  state: PortfolioInspirationState;
  canManage: boolean;
}) {
  const t = useTranslations('Company.inspiration');
  const tErr = useTranslations('Company');
  const sub = state.byItem.get(item.id);
  const [open, setOpen] = useState(false);
  const withdraw = useWithdrawCompanyInspiration();
  if (!sub && (!state.enabled || !canManage)) return null;

  return (
    <div className="adm-stack adm-tight" data-testid={`portfolio-inspiration-${item.id}`}>
      {sub && (
        <span className="adm-flex adm-wrap">
          {statusBadge(sub, t)}
          <small>{t('inIdeaBook')}</small>
        </span>
      )}
      {sub?.reviewStatus === 'REJECTED' && sub.rejectionReason && (
        <small className="adm-error">{t('rejectedReason', { reason: sub.rejectionReason })}</small>
      )}
      {sub && sub.reviewStatus === 'APPROVED' && !sub.publiclyVisible && <small>{t('hiddenByPlan')}</small>}
      {canManage && (
        <span className="adm-flex adm-wrap">
          {state.enabled && (
            <Btn
              variant="link"
              disabled={!sub && !item.imageUrl}
              title={!sub && !item.imageUrl ? t('needsImage') : undefined}
              onClick={() => setOpen(true)}
            >
              {sub ? t('editAction') : t('submitAction')}
            </Btn>
          )}
          {sub && (
            <Btn variant="dangerLink" disabled={withdraw.isPending} onClick={() => withdraw.mutate(sub.id)}>
              {t('withdrawAction')}
            </Btn>
          )}
        </span>
      )}
      {withdraw.error && (
        <small role="alert" className="adm-error">
          {errorText(withdraw.error, tErr)}
        </small>
      )}
      {open && <InspirationSubmitDialog item={item} existing={sub ?? null} onClose={() => setOpen(false)} />}
    </div>
  );
}

function errorText(err: unknown, t: ReturnType<typeof useTranslations>) {
  const { key } = apiErrorKey(err);
  return t.has(key) ? t(key) : t('apiErrors.INTERNAL_ERROR');
}

function InspirationSubmitDialog({
  item,
  existing,
  onClose,
}: {
  item: PortfolioItemDto;
  existing: CompanyInspirationSubmissionDto | null;
  onClose: () => void;
}) {
  const t = useTranslations('Company.inspiration');
  const tErr = useTranslations('Company');
  const tc = useTranslations('Configurator');
  const ti = useTranslations('Inspiration');
  const submit = useSubmitCompanyInspiration();
  const update = useUpdateCompanyInspiration();
  const busy = submit.isPending || update.isPending;
  const [title, setTitle] = useState(existing?.title ?? item.title);
  const [roomType, setRoomType] = useState<RoomType | ''>(existing?.roomType ?? '');
  const [colors, setColors] = useState<InspirationColor[]>(existing?.colors ?? []);
  const [materials, setMaterials] = useState<Material[]>(existing?.materials ?? []);
  const [errors, setErrors] = useState<{ title?: string; roomType?: string }>({});
  const error = submit.error ?? update.error;

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    const parsed = companyInspirationSubmissionSchema.safeParse({ portfolioItemId: item.id, title, roomType: roomType || undefined, colors, materials });
    if (!parsed.success) {
      const issues = parsed.error.flatten().fieldErrors;
      setErrors({ title: issues.title ? t('titleError') : undefined, roomType: issues.roomType ? t('roomTypeError') : undefined });
      return;
    }
    setErrors({});
    const { portfolioItemId, ...input } = parsed.data;
    const done = { onSuccess: onClose };
    if (existing) update.mutate({ id: existing.id, input }, done);
    else submit.mutate({ portfolioItemId, ...input }, done);
  };

  return (
    <AdminDialog open onClose={onClose} busy={busy} title={existing ? t('editTitle') : t('submitTitle')} description={t('dialogHint')}>
      <form noValidate onSubmit={onSubmit} className="adm-stack">
        <FormField label={t('cardTitle')} error={errors.title}>
          <TextInput maxLength={150} value={title} onChange={(e) => setTitle(e.target.value)} />
        </FormField>
        <FormField label={t('roomType')} error={errors.roomType}>
          <SelectInput value={roomType} onChange={(e) => setRoomType(e.target.value as RoomType | '')}>
            <option value="">{t('roomTypePlaceholder')}</option>
            {INSPIRATION_ROOM_TYPES.map((r) => (
              <option key={r} value={r}>
                {tc(`rooms.type.${r}`)}
              </option>
            ))}
          </SelectInput>
        </FormField>
        <fieldset className="adm-fieldset">
          <legend>{ti('filters.color')}</legend>
          <MultiTags<InspirationColor>
            label={ti('filters.color')}
            value={colors}
            onChange={setColors}
            options={INSPIRATION_COLORS.map((c) => ({ value: c, label: ti(`colors.${c}`) }))}
          />
        </fieldset>
        <fieldset className="adm-fieldset">
          <legend>{ti('filters.material')}</legend>
          <MultiTags<Material>
            label={ti('filters.material')}
            value={materials}
            onChange={setMaterials}
            options={MATERIALS_FOR_TAGS.map((m) => ({ value: m, label: tc(`common.materials.${m}.label`) }))}
          />
        </fieldset>
        <small>{t('reviewNote')}</small>
        {error && (
          <Notice tone="red" role="alert">
            {errorText(error, tErr)}
          </Notice>
        )}
        <DialogActions onCancel={onClose} cancelLabel={tErr('cancel')} busy={busy}>
          <Btn type="submit" variant="primary" disabled={busy} aria-busy={busy}>
            {existing ? t('saveEdit') : t('submitConfirm')}
          </Btn>
        </DialogActions>
      </form>
    </AdminDialog>
  );
}
