'use client';

import type { BillingOrderDto, PurchaseResultDto } from '@marketplace/shared';
import { useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from '@/i18n/routing';
import { RoleOnlyScreen, useRequireAuth } from '@/lib/require-auth';
import { useMyCompany } from '@/hooks/use-company';
import { useSubscription, useWallet } from '@/hooks/use-marketplace';
import { companyCan } from '@/lib/company-permissions';
import { usePenaltyStatus } from '@/hooks/use-penalties';
import {
  useAiMessageHistory,
  useAiMessages,
  useBillingOrders,
  useCancelOrder,
  useCreditHistory,
  useCreditPackages,
  useEntitlements,
  useMarkOrderPaid,
  useOrderCheckout,
  usePaymentInstructions,
  usePurchaseAiMessages,
  usePurchaseCredits,
  usePurchaseSubscription,
  useSubscriptionPlans,
} from '@/hooks/use-billing';
import { ApiError, apiBlob } from '@/lib/api';
import { saveBlob } from '@/lib/download';
import { toast } from '@/components/ui/toaster';
import { FirmLoading } from '../../_firm/firm-loading';
import { Notice, PageHead } from '../../admin/_ui';
import { SectionNav } from '../../company/_components/section-nav';
import { AccessBlocked } from '../_components/access-blocked';
import { SubscriptionStatusNotice } from '../_components/subscription-status-notice';
import { AiMessageHistory } from './_components/ai-message-history';
import { AiMessagesSection, aiMessagesShown } from './_components/ai-messages-section';
import { BankTransferPanel } from './_components/bank-transfer-panel';
import { useBillingErrorText } from './_components/billing-error';
import { CancelOrderDialog } from './_components/cancel-order-dialog';
import { CreditHistorySection } from './_components/credit-history-section';
import { CreditPackagesSection } from './_components/credit-packages-section';
import { CreditWalletSection } from './_components/credit-wallet-section';
import { OpenAtHash } from './_components/open-at-hash';
import { shortRef } from './_components/order-ref';
import { OrdersSection } from './_components/orders-section';
import { PenaltiesSection } from './_components/penalties-section';
import { PurchaseDialog, type PendingPurchase } from './_components/purchase-dialog';
import { SubscriptionSection } from './_components/subscription-section';

export default function WalletPage() {
  const t = useTranslations('Marketplace');
  const tb = useTranslations('Billing');
  const tp = useTranslations('Penalties');
  const router = useRouter();
  const qc = useQueryClient();
  const searchParams = useSearchParams();
  // f4: fara sesiune → login cu intoarcere; alt rol → ecranul de acces
  const auth = useRequireAuth('COMPANY_USER');
  const company = useMyCompany();
  // doar OWNER/MANAGER cumpara si vad comenzile (CompanyManagerGuard); cat timp rolul se incarca = doar citire
  const canBuy = companyCan(company.data, 'BILLING_MANAGE');
  const wallet = useWallet();
  const subscription = useSubscription();
  const penalties = usePenaltyStatus();
  const packages = useCreditPackages();
  const plans = useSubscriptionPlans();
  // E-admin-platform-58: ce include planul activ (acces marketplace)
  const entitlements = useEntitlements();
  const instructions = usePaymentInstructions(canBuy);
  const orders = useBillingOrders(canBuy);
  const purchaseCredits = usePurchaseCredits();
  const purchasePlan = usePurchaseSubscription();
  const purchaseAiMessages = usePurchaseAiMessages();
  const checkout = useOrderCheckout();
  const markPaid = useMarkOrderPaid();
  // h3 (etapa 9): istoricul creditelor (aceleasi roluri ca soldul) + anularea comenzii in asteptare
  const history = useCreditHistory(auth.status === 'ok');
  // D-OR-41: mesajele AI cumparate; null = nimic de aratat (sectiunea, istoricul si intrarea din meniu lipsesc)
  const aiQuery = useAiMessages(auth.status === 'ok');
  const aiMessages = aiMessagesShown(aiQuery.data) ? aiQuery.data : null;
  const aiHistory = useAiMessageHistory(aiMessages !== null);
  const cancelOrder = useCancelOrder();
  const [orderToCancel, setOrderToCancel] = useState<BillingOrderDto | null>(null);
  const errorText = useBillingErrorText();

  const [pending, setPending] = useState<PendingPurchase | null>(null);
  // comanda plasata fara Stripe → panou cu datele de transfer bancar
  const [bankOrder, setBankOrder] = useState<BillingOrderDto | null>(null);
  // E-company-19: factura se descarca prin sesiune (refresh la 401), nu prin <a href> direct
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  async function downloadInvoice(o: BillingOrderDto) {
    setDownloadingId(o.id);
    try {
      const blob = await apiBlob(`/billing/orders/${o.id}/invoice`);
      saveBlob(blob, `factura-${o.invoiceLabel}.pdf`);
    } catch {
      toast.error(tb('invoiceDownloadFailed'));
    } finally {
      setDownloadingId(null);
    }
  }
  // E-company-24: proforma comenzii prin transfer (tot prin sesiune, ca factura)
  const [downloadingProforma, setDownloadingProforma] = useState(false);
  async function downloadProforma(o: BillingOrderDto) {
    setDownloadingProforma(true);
    try {
      const blob = await apiBlob(`/billing/orders/${o.id}/proforma`);
      saveBlob(blob, `proforma-${shortRef(o.id)}.pdf`);
    } catch {
      toast.error(tb('bankTransfer.proformaFailed'));
    } finally {
      setDownloadingProforma(false);
    }
  }
  const handledReturn = useRef(false);
  const pollTimers = useRef<number[]>([]);

  // Intoarcerea din Stripe Checkout (?payment=success|cancelled&order=...): toast + poll scurt
  // (webhook-ul ajunge la cateva secunde dupa redirect) + curatam query-ul din URL.
  // Timerele stau intr-un ref: router.replace schimba searchParams si ar rula cleanup-ul
  // efectului inainte ca poll-ul sa apuce sa revalideze.
  useEffect(() => {
    const payment = searchParams.get('payment');
    if (!payment || handledReturn.current) return;
    handledReturn.current = true;
    // dupa toate efectele primei afisari: la incarcarea paginii, <Toaster /> asculta abia dupa ea, iar mesajul s-ar pierde
    if (payment === 'success') {
      window.setTimeout(() => toast.success(tb('paymentSuccessToast')), 0);
      pollTimers.current = [2000, 5000, 9000].map((ms) =>
        window.setTimeout(() => {
          void qc.invalidateQueries({ queryKey: ['billing'] });
        }, ms),
      );
    } else if (payment === 'cancelled') {
      window.setTimeout(() => toast(tb('paymentCancelledToast')), 0);
    }
    router.replace('/marketplace/wallet');
  }, [searchParams, router, qc, tb]);

  useEffect(() => {
    const timers = pollTimers;
    return () => timers.current.forEach((id) => window.clearTimeout(id));
  }, []);

  if (auth.status === 'loading') {
    return <FirmLoading />;
  }
  if (auth.status === 'wrongRole') return <RoleOnlyScreen role="COMPANY_USER" />;

  // E-admin-platform-58: TVA-ul si totalurile vin calculate din backend (Decimal half-up, ca pe comanda)
  const stripeEnabled = instructions.data?.stripeEnabled ?? true;
  const sub = subscription.data ?? null;
  // E-admin-platform-4: fara date fiscale reale ale platformei, cumpararile sunt oprite (503).
  const billingReady = instructions.data?.billingReady ?? true;
  const stripeTestMode = instructions.data?.stripeMode === 'test';
  const purchases = [purchaseCredits, purchasePlan, purchaseAiMessages];
  const isBusy = purchases.some((p) => p.isPending);
  const payDisabled = isBusy || !billingReady;
  const dialogError = purchases.find((p) => p.error)?.error;
  // firma suspendata / neaprobata: wallet/abonament raspund 403 -> ecran de blocaj (penalizarile raman vizibile)
  const blockedErr = [wallet.error, subscription.error].find(
    (e) => e instanceof ApiError && (e.code === 'COMPANY_SUSPENDED' || e.code === 'COMPANY_NOT_APPROVED'),
  );

  // panoul de transfer apare deasupra comenzilor: il aducem in vedere dupa ce s-a randat
  const showBankOrder = (order: BillingOrderDto) => {
    setBankOrder(order);
    window.setTimeout(() => document.getElementById('bank-transfer')?.scrollIntoView({ behavior: 'smooth' }), 50);
  };

  const onPurchaseResult = (res: PurchaseResultDto) => {
    setPending(null);
    if (res.checkoutUrl) {
      window.location.assign(res.checkoutUrl);
      return;
    }
    showBankOrder(res.order);
  };

  const confirmPurchase = () => {
    switch (pending?.kind) {
      case 'credits':
        return purchaseCredits.mutate(pending.pkg.id, { onSuccess: onPurchaseResult });
      case 'plan':
        return purchasePlan.mutate(pending.plan.id, { onSuccess: onPurchaseResult });
      case 'aiMessages':
        return purchaseAiMessages.mutate(pending.pkg.id, { onSuccess: onPurchaseResult });
    }
  };

  const continuePayment = (order: BillingOrderDto) => {
    checkout.mutate(order.id, { onSuccess: onPurchaseResult });
  };

  // E-company-24: "Am platit" — chitantele vechi nu au campul (undefined = null)
  const confirmTransferSent = (order: BillingOrderDto) => {
    markPaid.mutate(order.id, {
      onSuccess: (res) => {
        setBankOrder(res);
        toast.success(tb('bankTransfer.markPaidToast'));
      },
    });
  };

  // h3 (etapa 9): "Anuleaza comanda" dupa confirmare; panoul de transfer al comenzii se inchide
  const openCancelOrder = (order: BillingOrderDto) => {
    cancelOrder.reset();
    setOrderToCancel(order);
  };
  const confirmCancelOrder = (order: BillingOrderDto) => {
    cancelOrder.mutate(order.id, {
      onSuccess: () => {
        setOrderToCancel(null);
        if (bankOrder?.id === order.id) setBankOrder(null);
        toast.success(tb('cancelOrder.done'));
      },
    });
  };

  const openPurchase = (next: PendingPurchase) => {
    purchases.forEach((p) => p.reset());
    setPending(next);
  };

  const pageHeader = <PageHead title={t('wallet.pageTitle')} note={t('wallet.pageSubtitle')} />;

  if (blockedErr) {
    return (
      <>
        {pageHeader}
        <div className="adm-col">
          <AccessBlocked error={blockedErr} />
          {penalties.data && <PenaltiesSection status={penalties.data} />}
        </div>
      </>
    );
  }

  // sectiunile randate acum = intrarile din navigarea paginii (aceleasi conditii ca mai jos)
  const navItems = [
    { id: 'credits', label: t('wallet.navCredits') },
    { id: 'history', label: tb('history.title') },
    { id: 'subscription', label: t('subscription.title') },
    ...(canBuy ? [{ id: 'packages', label: tb('buyCredits') }] : []),
    ...(aiMessages ? [{ id: 'ai-messages', label: tb('aiMessages.title') }] : []),
    ...(canBuy ? [{ id: 'orders', label: tb('orders') }] : []),
    ...(penalties.data ? [{ id: 'penalties', label: tp('title') }] : []),
  ];

  return (
    <>
      {pageHeader}
      <SectionNav label={t('wallet.sectionsNav')} items={navItems} />
      <OpenAtHash sections={navItems.map((item) => item.id)} />
      <div className="adm-col">
        <SubscriptionStatusNotice />

        {stripeTestMode && (
          <Notice tone="orange" title={tb('testMode.title')}>
            {tb('testMode.body')}
          </Notice>
        )}
        {instructions.data && !billingReady && <Notice tone="orange">{tb('notReady')}</Notice>}

        <CreditWalletSection
          pending={wallet.isPending}
          wallet={wallet.data}
          canBuy={canBuy}
          readOnlyNote={!canBuy && !company.isPending}
        />

        <CreditHistorySection
          pending={history.isPending}
          error={history.isError}
          items={history.data?.pages.flatMap((p) => p.items)}
          hasMore={history.hasNextPage}
          loadingMore={history.isFetchingNextPage}
          onLoadMore={() => void history.fetchNextPage()}
        />

        <SubscriptionSection
          subscriptionPending={subscription.isPending}
          subscriptionLoaded={subscription.isSuccess}
          subscription={sub}
          plansPending={plans.isPending}
          plansLoaded={plans.isSuccess}
          plans={plans.data}
          entitlements={entitlements.data}
          canBuy={canBuy}
          payDisabled={payDisabled}
          onBuy={(plan) => openPurchase({ kind: 'plan', plan })}
        />

        {canBuy && (
          <CreditPackagesSection
            pending={packages.isPending}
            loaded={packages.isSuccess}
            packages={packages.data}
            stripeEnabled={stripeEnabled}
            noSubscription={subscription.isSuccess && !sub}
            payDisabled={payDisabled}
            onBuy={(pkg) => openPurchase({ kind: 'credits', pkg })}
          />
        )}

        {aiMessages && (
          <AiMessagesSection
            data={aiMessages}
            plans={plans.data}
            ordered={(orders.data ?? []).reduce((n, o) => (o.status === 'PENDING' ? n + (o.aiMessages ?? 0) : n), 0)}
            canBuy={canBuy}
            readOnly={!canBuy && !company.isPending}
            payDisabled={payDisabled}
            onBuy={(pkg) => openPurchase({ kind: 'aiMessages', pkg })}
          >
            <AiMessageHistory
              pending={aiHistory.isPending && aiMessages.balance > 0}
              error={aiHistory.isError}
              items={aiHistory.data?.pages.flatMap((p) => p.items)}
              hasMore={aiHistory.hasNextPage}
              loadingMore={aiHistory.isFetchingNextPage}
              onLoadMore={() => void aiHistory.fetchNextPage()}
            />
          </AiMessagesSection>
        )}

        {/* Transfer bancar — doar cand Stripe e dezactivat si s-a plasat / s-a deschis o comanda; dispare cand plata e confirmata */}
        {canBuy && bankOrder && !orders.data?.some((o) => o.id === bankOrder.id && o.status !== 'PENDING') && (
          <BankTransferPanel
            order={bankOrder}
            bankTransfer={instructions.data?.bankTransfer}
            billingReady={billingReady}
            markPaidPending={markPaid.isPending}
            markPaidError={markPaid.error ? errorText(markPaid.error) : null}
            onMarkPaid={confirmTransferSent}
            downloadingProforma={downloadingProforma}
            onDownloadProforma={(o) => void downloadProforma(o)}
          />
        )}

        {canBuy && (
          <OrdersSection
            pending={orders.isPending}
            loaded={orders.isSuccess}
            orders={orders.data}
            stripeEnabled={stripeEnabled}
            billingReady={billingReady}
            checkoutPending={checkout.isPending}
            checkoutError={checkout.error ? errorText(checkout.error) : null}
            downloadingId={downloadingId}
            onContinuePayment={continuePayment}
            onShowBankDetails={showBankOrder}
            onDownloadInvoice={(o) => void downloadInvoice(o)}
            onCancelOrder={openCancelOrder}
            cancelPendingId={cancelOrder.isPending ? (cancelOrder.variables ?? null) : null}
          />
        )}
        {penalties.data && <PenaltiesSection status={penalties.data} />}
      </div>

      {/* Dialog confirmare comanda — totalul CU TVA inainte de plata */}
      {canBuy && (
        <PurchaseDialog
          pending={pending}
          busy={isBusy}
          payDisabled={payDisabled}
          stripeEnabled={stripeEnabled}
          error={dialogError ? errorText(dialogError) : null}
          onClose={() => setPending(null)}
          onConfirm={confirmPurchase}
        />
      )}

      {canBuy && (
        <CancelOrderDialog
          order={orderToCancel}
          busy={cancelOrder.isPending}
          error={cancelOrder.error ? errorText(cancelOrder.error) : null}
          onClose={() => setOrderToCancel(null)}
          onConfirm={confirmCancelOrder}
        />
      )}
    </>
  );
}
