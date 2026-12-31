'use client';

import type { AiMessagePackageDto, BillingOrderType, CreditPackageDto, SubscriptionPlanDto } from '@marketplace/shared';
import { Landmark, ShieldCheck } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import { useMoney } from '@/hooks/use-money';
import { planDisplayName } from '@/lib/plan-label';
import { firmRulesChunk } from '../../../_components/firm-rules-link';
import { AdminDialog, Btn, DialogActions, Notice, Pair } from '../../../admin/_ui';

// Ce urmeaza sa cumpere firma — dialogul de confirmare arata totalul CU TVA inainte de comanda.
export type PendingPurchase =
  | { kind: 'credits'; pkg: CreditPackageDto }
  | { kind: 'plan'; plan: SubscriptionPlanDto }
  | { kind: 'aiMessages'; pkg: AiMessagePackageDto };

type Amounts = { priceRon: number; vatRate: number; vatRon: number; totalRon: number };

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

  // tot ce tine de felul cumpararii, intr-un singur loc: un fel nou nu compileaza pana nu are textele lui
  const about = (p: PendingPurchase): { orderType: BillingOrderType; what: string; amounts: Amounts; terms: ReactNode } => {
    const creditRules = tb.rich('rulesNotice', { rules: firmRulesChunk('settlement', true) });
    switch (p.kind) {
      case 'credits':
        return { orderType: 'CREDIT_PACKAGE', what: tb('confirmCreditsDesc', { n: p.pkg.credits }), amounts: p.pkg, terms: creditRules };
      case 'plan':
        return {
          orderType: 'SUBSCRIPTION',
          what: tb('confirmPlanDesc', { tier: planDisplayName(p.plan, locale), n: p.plan.includedCredits }),
          amounts: p.plan,
          terms: creditRules,
        };
      case 'aiMessages':
        return {
          orderType: 'AI_MESSAGE_PACKAGE',
          what: tb('confirmAiMessagesDesc', { n: p.pkg.messages }),
          amounts: p.pkg,
          terms: tb('aiMessages.terms'),
        };
    }
  };
  const chosen = pending && about(pending);

  return (
    <AdminDialog
      open={pending !== null}
      onClose={onClose}
      busy={busy}
      title={tb('confirmTitle')}
      description={chosen?.what}
    >
      {chosen && <PriceBreakdown amounts={chosen.amounts} />}
      <small className="adm-flexnote">
        {stripeEnabled ? <ShieldCheck size={18} /> : <Landmark size={18} />}
        <span>
          {stripeEnabled ? tb('confirmStripeHint') : tb('confirmBankHint')}
          {stripeEnabled && chosen && ` ${tb(`orderKind.${chosen.orderType}.afterCard`)}`}
        </span>
      </small>
      {chosen && <small>{chosen.terms}</small>}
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
function PriceBreakdown({ amounts }: { amounts: Amounts }) {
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
