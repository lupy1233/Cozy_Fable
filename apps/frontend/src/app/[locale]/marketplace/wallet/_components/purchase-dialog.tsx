'use client';

import type { CreditPackageDto, SubscriptionPlanDto } from '@marketplace/shared';
import { Landmark, ShieldCheck } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useMoney } from '@/hooks/use-money';
import { planDisplayName } from '@/lib/plan-label';
import { firmRulesChunk } from '../../../_components/firm-rules-link';
import { AdminDialog, Btn, DialogActions, Notice, Pair } from '../../../admin/_ui';

// Ce urmeaza sa cumpere firma — dialogul de confirmare arata totalul CU TVA inainte de comanda.
export type PendingPurchase =
  | { kind: 'credits'; pkg: CreditPackageDto }
  | { kind: 'plan'; plan: SubscriptionPlanDto };

export function PurchaseDialog({
  pending,
  busy,
  payDisabled,
  stripeEnabled,
  error,
  onClose,
  onConfirm,
}: {
  pending: PendingPurchase | null;
  /** comanda se plaseaza: dialogul nu se inchide */
  busy: boolean;
  payDisabled: boolean;
  stripeEnabled: boolean;
  error: string | null;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const tb = useTranslations('Billing');
  const locale = useLocale();

  return (
    <AdminDialog
      open={pending !== null}
      onClose={onClose}
      busy={busy}
      title={tb('confirmTitle')}
      description={
        pending?.kind === 'credits'
          ? tb('confirmCreditsDesc', { n: pending.pkg.credits })
          : pending?.kind === 'plan'
            ? tb('confirmPlanDesc', { tier: planDisplayName(pending.plan, locale), n: pending.plan.includedCredits })
            : undefined
      }
    >
      {pending && <PriceBreakdown amounts={pending.kind === 'credits' ? pending.pkg : pending.plan} />}
      <small className="adm-flexnote">
        {stripeEnabled ? <ShieldCheck size={18} /> : <Landmark size={18} />}
        {stripeEnabled ? tb('confirmStripeHint') : tb('confirmBankHint')}
      </small>
      <small>{tb.rich('rulesNotice', { rules: firmRulesChunk('settlement', true) })}</small>
      {error && (
        <Notice tone="red" role="alert">
          {error}
        </Notice>
      )}
      <DialogActions onCancel={onClose} cancelLabel={tb('cancel')} busy={busy}>
        <Btn variant="primary" disabled={payDisabled} onClick={onConfirm}>
          {stripeEnabled ? tb('confirmButton') : tb('confirmButtonBank')}
        </Btn>
      </DialogActions>
    </AdminDialog>
  );
}

// E-admin-platform-58: baza/TVA/total vin din backend (aceeasi formula ca la comanda)
function PriceBreakdown({ amounts }: { amounts: { priceRon: number; vatRate: number; vatRon: number; totalRon: number } }) {
  const tb = useTranslations('Billing');
  const money = useMoney();
  return (
    <div className="adm-pairs">
      <Pair name={tb('breakdown.base')}>{money(amounts.priceRon)}</Pair>
      <Pair name={tb('breakdown.vat', { rate: amounts.vatRate })}>{money(amounts.vatRon)}</Pair>
      <Pair name={<b>{tb('breakdown.total')}</b>}>{money(amounts.totalRon)}</Pair>
    </div>
  );
}
