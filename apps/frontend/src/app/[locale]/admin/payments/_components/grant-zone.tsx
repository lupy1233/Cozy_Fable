'use client';

import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { useMemo, useState, type FormEvent } from 'react';
import { toast } from '@/components/ui/toaster';
import { useAdminPlans } from '@/hooks/use-admin';
import { useGrantSubscription } from '@/hooks/use-billing';
import { useAdminCompanies } from '@/hooks/use-company';
import { useMoney } from '@/hooks/use-money';
import { planDisplayName } from '@/lib/plan-label';
import { APP_TIME_ZONE } from '@/lib/sla-deadline';
import { Btn, Card, CheckField, ConfirmDialog, FormField, Head, SelectInput, TextArea, TextInput } from '../../_ui';
import { usePaymentErrorText } from './use-payment-error-text';

// Zona „Acorda abonament”: acordare/prelungire manuala (vanzare asistata, compensatii).
// Nu se creeaza comanda si nu se emite factura; inainte de trimitere, un dialog spune ce urmeaza.
export function GrantZone() {
  const t = useTranslations('AdminPayments');
  const format = useFormatter();
  const locale = useLocale();
  const money = useMoney();
  const errorText = usePaymentErrorText();
  const companies = useAdminCompanies('APPROVED');
  const plans = useAdminPlans();
  const grant = useGrantSubscription();

  const [companyId, setCompanyId] = useState('');
  const [planId, setPlanId] = useState('');
  const [days, setDays] = useState(30);
  const [includeCredits, setIncludeCredits] = useState(false);
  const [note, setNote] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);

  // E-admin-platform-58: planurile gratuite (0 lei) se acorda tot de aici
  const activePlans = useMemo(() => (plans.data ?? []).filter((p) => p.isActive), [plans.data]);
  const company = companies.data?.find((c) => c.id === companyId);
  const plan = activePlans.find((p) => p.id === planId);
  const canSubmit = !!companyId && !!planId && days >= 1 && days <= 366 && !grant.isPending;

  const submit = () => {
    if (!canSubmit) return;
    grant.mutate(
      { companyId, planId, days, includeCredits, note: note.trim() || undefined },
      {
        onSuccess: (res) => {
          toast.success(
            t('grant.success', {
              company: res.companyName,
              date: format.dateTime(new Date(res.expiresAt), { dateStyle: 'medium', timeZone: APP_TIME_ZONE }),
            }),
          );
          setNote('');
          setConfirmOpen(false);
        },
        onError: (err) => toast.error(errorText(err)),
      },
    );
  };

  return (
    <>
      <Card aria-labelledby="grant-title">
        <Head id="grant-title" title={t('grant.title')} />
        <form
          className="adm-padded adm-stack"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            if (canSubmit) setConfirmOpen(true);
          }}
        >
          <p>{t('grant.hint')}</p>
          <div className="adm-formgrid">
            <FormField label={t('grant.company')}>
              <SelectInput value={companyId} onChange={(e) => setCompanyId(e.target.value)}>
                <option value="">{t('grant.pickCompany')}</option>
                {companies.data?.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} · {c.cui}
                  </option>
                ))}
              </SelectInput>
            </FormField>
            <FormField label={t('grant.plan')}>
              <SelectInput value={planId} onChange={(e) => setPlanId(e.target.value)}>
                <option value="">{t('grant.pickPlan')}</option>
                {activePlans.map((p) => (
                  <option key={p.id} value={p.id}>
                    {planDisplayName(p, locale)} · {p.isFree ? t('grant.freePlan') : money(p.priceRon)} · {t('packageLabel', { n: p.includedCredits })}
                  </option>
                ))}
              </SelectInput>
            </FormField>
            <FormField label={t('grant.days')}>
              <TextInput type="number" min={1} max={366} value={days} onChange={(e) => setDays(Number(e.target.value) || 0)} />
            </FormField>
          </div>
          <div>
            <CheckField label={t('grant.includeCredits')} checked={includeCredits} onChange={(e) => setIncludeCredits(e.target.checked)} />
            <small>{t('grant.includeCreditsHint')}</small>
          </div>
          <FormField label={t('grant.note')}>
            <TextArea rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
          </FormField>
          <div className="adm-actions adm-end">
            <Btn type="submit" variant="primary" disabled={!canSubmit}>
              {t('grant.review')}
            </Btn>
          </div>
        </form>
      </Card>

      {/* Confirmare: ce primeste firma si ce NU se intampla (fara comanda, fara factura) */}
      <ConfirmDialog
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        title={t('grant.confirmTitle')}
        description={`${t('grant.confirmDesc', { company: company?.name ?? '', plan: plan ? planDisplayName(plan, locale) : '', days })} ${
          includeCredits ? t('grant.confirmWithCredits', { n: plan?.includedCredits ?? 0 }) : t('grant.confirmNoCredits')
        }`}
        confirmLabel={t('grant.confirmCta')}
        onConfirm={submit}
        busy={grant.isPending}
        disabled={!canSubmit}
      >
        <small>{t('grant.hint')}</small>
      </ConfirmDialog>
    </>
  );
}
