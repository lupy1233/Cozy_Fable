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
import { AlertTriangle, BookOpen, Loader2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState, type FormEvent } from 'react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Field } from '@/components/ui/field';
import { FilterChips } from '@/components/ui/filter-chips';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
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
    <p className="flex flex-wrap items-center gap-x-1.5 text-sm text-muted-foreground" data-testid="portfolio-inspiration-intro">
      <BookOpen aria-hidden className="size-4 text-walnut" />
      {enabled ? t('introEnabled') : t('introLocked')}{' '}
      {!enabled && <AvailableWithPlan feature="PORTFOLIO_INSPIRATION" className="text-walnut" />}
      {enabled && (
        <Link href="/inspiration" className="font-medium text-walnut underline-offset-2 hover:underline">
          {t('openIdeaBook')}
        </Link>
      )}
    </p>
  );
}

function statusBadge(sub: CompanyInspirationSubmissionDto, t: ReturnType<typeof useTranslations>) {
  if (sub.reviewStatus === 'PENDING') return <Badge tone="amber">{t('statusPending')}</Badge>;
  if (sub.reviewStatus === 'REJECTED') return <Badge tone="crimson">{t('statusRejected')}</Badge>;
  return sub.publiclyVisible ? <Badge tone="sage">{t('statusVisible')}</Badge> : <Badge tone="muted">{t('statusHidden')}</Badge>;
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
    <div className="flex flex-col gap-1.5 border-t border-background pt-2" data-testid={`portfolio-inspiration-${item.id}`}>
      {sub && (
        <span className="flex flex-wrap items-center gap-1.5 text-xs">
          {statusBadge(sub, t)}
          <span className="text-muted-foreground">{t('inIdeaBook')}</span>
        </span>
      )}
      {sub?.reviewStatus === 'REJECTED' && sub.rejectionReason && (
        <p className="text-xs text-crimson">{t('rejectedReason', { reason: sub.rejectionReason })}</p>
      )}
      {sub && sub.reviewStatus === 'APPROVED' && !sub.publiclyVisible && <p className="text-xs text-muted-foreground">{t('hiddenByPlan')}</p>}
      {canManage && (
        <span className="flex flex-wrap gap-x-3">
          {state.enabled && (
            <Button
              type="button"
              variant="ghost"
              className="h-9 justify-start px-2 text-walnut"
              disabled={!sub && !item.imageUrl}
              title={!sub && !item.imageUrl ? t('needsImage') : undefined}
              onClick={() => setOpen(true)}
            >
              {sub ? t('editAction') : t('submitAction')}
            </Button>
          )}
          {sub && (
            <Button
              type="button"
              variant="ghost"
              className="h-9 justify-start px-2 text-crimson"
              disabled={withdraw.isPending}
              onClick={() => withdraw.mutate(sub.id)}
            >
              {t('withdrawAction')}
            </Button>
          )}
        </span>
      )}
      {withdraw.error && (
        <p role="alert" className="text-xs text-crimson">
          {errorText(withdraw.error, tErr)}
        </p>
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
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{existing ? t('editTitle') : t('submitTitle')}</DialogTitle>
          <DialogDescription>{t('dialogHint')}</DialogDescription>
        </DialogHeader>
        <form noValidate onSubmit={onSubmit} className="flex flex-col gap-3.5">
          <Field label={t('cardTitle')} error={errors.title}>
            <Input className="h-11" maxLength={150} value={title} aria-invalid={errors.title ? true : undefined} onChange={(e) => setTitle(e.target.value)} />
          </Field>
          <Field label={t('roomType')} error={errors.roomType}>
            <Select
              className="h-11"
              value={roomType}
              aria-invalid={errors.roomType ? true : undefined}
              onChange={(e) => setRoomType(e.target.value as RoomType | '')}
            >
              <option value="">{t('roomTypePlaceholder')}</option>
              {INSPIRATION_ROOM_TYPES.map((r) => (
                <option key={r} value={r}>
                  {tc(`rooms.type.${r}`)}
                </option>
              ))}
            </Select>
          </Field>
          <fieldset className="m-0 border-0 p-0">
            <legend className="mb-2 p-0 text-ui font-medium">{ti('filters.color')}</legend>
            <FilterChips<InspirationColor>
              multiple
              label={ti('filters.color')}
              value={colors}
              onChange={setColors}
              options={INSPIRATION_COLORS.map((c) => ({ value: c, label: ti(`colors.${c}`) }))}
            />
          </fieldset>
          <fieldset className="m-0 border-0 p-0">
            <legend className="mb-2 p-0 text-ui font-medium">{ti('filters.material')}</legend>
            <FilterChips<Material>
              multiple
              label={ti('filters.material')}
              value={materials}
              onChange={setMaterials}
              options={MATERIALS_FOR_TAGS.map((m) => ({ value: m, label: tc(`common.materials.${m}.label`) }))}
            />
          </fieldset>
          <p className="text-xs text-muted-foreground">{t('reviewNote')}</p>
          {error && (
            <Alert tone="crimson" icon={<AlertTriangle />} role="alert">
              {errorText(error, tErr)}
            </Alert>
          )}
          <DialogFooter className="mt-2">
            <Button type="button" variant="outline" size="lg" disabled={busy} onClick={onClose}>
              {tErr('cancel')}
            </Button>
            <Button type="submit" size="lg" disabled={busy}>
              {busy && <Loader2 aria-hidden className="animate-spin" />}
              {existing ? t('saveEdit') : t('submitConfirm')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
