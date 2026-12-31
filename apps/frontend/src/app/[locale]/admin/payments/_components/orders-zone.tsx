'use client';

import type { AdminBillingOrderItemDto, EInvoiceStatus } from '@marketplace/shared';
import { ChevronRight } from 'lucide-react';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { useMemo, useState } from 'react';
import { toast } from '@/components/ui/toaster';
import { useAdminPayments, useCancelPayment, useConfirmPayment } from '@/hooks/use-billing';
import { useMoney } from '@/hooks/use-money';
import { apiBlob } from '@/lib/api';
import { saveBlob } from '@/lib/download';
import { formatAmount } from '@/lib/money';
import { APP_TIME_ZONE } from '@/lib/sla-deadline';
import { AdminDialog, Badge, Btn, ConfirmDialog, DataTable, LoadFailed, Loading, Notice, Pair, Tags, type Tone } from '../../_ui';
import { EInvoiceDialog } from './e-invoice-dialog';
import { useOrderText } from './order-kind';
import { usePaymentErrorText } from './use-payment-error-text';

export const ORDER_STATUS_FILTERS = ['PENDING', 'CONFIRMED', 'CANCELLED', 'all'] as const;
export type OrderStatusFilter = (typeof ORDER_STATUS_FILTERS)[number];
/** verificarea unei comenzi in asteptare, apoi (daca e cazul) confirmarea anularii ei */
type Open = { step: 'review' | 'cancel'; order: AdminBillingOrderItemDto };

const ORDER_TONE: Record<string, Tone> = { PENDING: 'orange', CONFIRMED: 'green', CANCELLED: '' };
// E-admin-platform-4 — e-Factura (ruta manuala pana la decizia PO)
const E_INVOICE_TONE: Record<EInvoiceStatus, Tone> = {
  PENDING: 'orange',
  UPLOADED: 'blue',
  VALIDATED: 'green',
  REJECTED: 'red',
  NOT_REQUIRED: '',
};

// E-company-24: firma a apasat "Am platit" — de verificat in extrasul bancar
const isFlagged = (o: AdminBillingOrderItemDto) => o.status === 'PENDING' && !!o.paymentClaimedAt;

// Zona „Comenzi”: filtru pe stare, tabelul comenzilor, verificarea unei plati (confirmare /
// anulare) si starea e-Factura. Platile Stripe se confirma automat prin webhook.
export function OrdersZone({
  status,
  onStatusChange,
  eInvoiceOnly,
  onEInvoiceOnlyChange,
}: {
  status: OrderStatusFilter;
  onStatusChange: (status: OrderStatusFilter) => void;
  /** doar facturile de raportat in e-Factura (filtru pe client, peste comenzile platite) */
  eInvoiceOnly: boolean;
  onEInvoiceOnlyChange: (value: boolean) => void;
}) {
  const t = useTranslations('AdminPayments');
  const format = useFormatter();
  const locale = useLocale();
  const money = useMoney();
  const errorText = usePaymentErrorText();
  const orderText = useOrderText();
  const list = useAdminPayments(status === 'all' ? undefined : status);
  // contorul de pe „In asteptare” (aceeasi cerere ca lista cand filtrul e PENDING)
  const pendingList = useAdminPayments('PENDING');
  const confirm = useConfirmPayment();
  const cancel = useCancelPayment();
  const [open, setOpen] = useState<Open | null>(null);
  const [eInvoiceOrder, setEInvoiceOrder] = useState<AdminBillingOrderItemDto | null>(null);
  // E-company-19: PDF-ul facturii prin sesiune (refresh la 401) + nume factura-{serie}-{numar}.pdf
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  async function downloadInvoice(o: AdminBillingOrderItemDto) {
    setDownloadingId(o.id);
    try {
      const blob = await apiBlob(`/admin/payments/${o.id}/invoice`);
      saveBlob(blob, `factura-${o.invoiceLabel}.pdf`);
    } catch {
      toast.error(t('eInvoice.pdfFailed'));
    } finally {
      setDownloadingId(null);
    }
  }

  const toReportOnly = eInvoiceOnly && status === 'CONFIRMED';
  const rows = useMemo(() => {
    const data = list.data ?? [];
    const visible = toReportOnly ? data.filter((o) => o.eInvoiceStatus === 'PENDING') : data;
    // cele semnalate de firme ca platite stau sus; restul isi pastreaza ordinea de la server
    return [...visible.filter(isFlagged), ...visible.filter((o) => !isFlagged(o))];
  }, [list.data, toReportOnly]);
  const hasInvoiceCol = rows.some((o) => o.status === 'CONFIRMED' || !!o.invoiceLabel);

  const shortId = (o: AdminBillingOrderItemDto) => `#${o.id.slice(0, 8).toUpperCase()}`;
  const fmtDate = (iso: string) => format.dateTime(new Date(iso), { dateStyle: 'medium', timeStyle: 'short', timeZone: APP_TIME_ZONE });
  const vatOf = (o: AdminBillingOrderItemDto) => t('vatIncluded', { base: formatAmount(o.baseAmountRon, locale), rate: o.vatRate });
  const sourceOf = (o: AdminBillingOrderItemDto) => {
    if (o.status === 'CONFIRMED') {
      const src = o.paymentSource ?? 'admin';
      return t.has(`source.${src}`) ? t(`source.${src}`) : src;
    }
    return o.hasStripeSession ? t('source.stripe') : t('source.bank');
  };
  const isBusy = confirm.isPending || cancel.isPending;

  const run = (kind: 'confirm' | 'cancel', order: AdminBillingOrderItemDto) =>
    (kind === 'confirm' ? confirm : cancel).mutate(order.id, {
      onSuccess: () => {
        toast.success(kind === 'confirm' ? t('confirmedToast') : t('cancelledToast'));
        setOpen(null);
      },
      onError: (err) => toast.error(errorText(err)),
    });

  const invoiceCell = (o: AdminBillingOrderItemDto) => (
    <>
      {o.invoiceLabel && <b>{o.invoiceLabel}</b>}
      {o.status === 'CONFIRMED' && o.eInvoiceStatus && (
        <div>
          <Badge tone={E_INVOICE_TONE[o.eInvoiceStatus]}>{t(`eInvoice.status.${o.eInvoiceStatus}`)}</Badge>
          {o.anafUploadId && <small>{o.anafUploadId}</small>}
        </div>
      )}
      {!o.invoiceLabel && !o.eInvoiceStatus && '—'}
    </>
  );
  const actionCell = (o: AdminBillingOrderItemDto) => {
    if (o.status === 'PENDING')
      return (
        <Btn variant="link" disabled={isBusy} aria-label={`${t('review')}: ${o.companyName}, ${shortId(o)}`} onClick={() => setOpen({ step: 'review', order: o })}>
          {t('review')} <ChevronRight size={15} />
        </Btn>
      );
    if (o.status === 'CONFIRMED' && o.invoiceLabel)
      return (
        <span className="adm-actions">
          <Btn
            variant="link"
            disabled={downloadingId === o.id}
            aria-busy={downloadingId === o.id}
            aria-label={`${t('eInvoice.pdf')}: ${o.invoiceLabel}`}
            onClick={() => void downloadInvoice(o)}
          >
            {t('eInvoice.pdf')}
          </Btn>
          {!o.testMode && o.eInvoiceStatus && (
            <Btn variant="link" aria-label={`${t('eInvoice.update')}: ${o.invoiceLabel}`} onClick={() => setEInvoiceOrder(o)}>
              {t('eInvoice.update')}
            </Btn>
          )}
        </span>
      );
    return '—';
  };

  return (
    <>
      <div className="adm-stack">
        <Tags
          label={t('statusFilterLabel')}
          value={status}
          onChange={(v) => {
            onEInvoiceOnlyChange(false);
            onStatusChange(v);
          }}
          options={ORDER_STATUS_FILTERS.map((v) => ({ value: v, label: t(`tabs.${v}`), count: v === 'PENDING' ? pendingList.data?.length : undefined }))}
        />
        {(status === 'PENDING' || status === 'all') && (
          <small>
            {t('stripeNote')} {t('flaggedFirst')}.
          </small>
        )}
        {toReportOnly && <Notice action={<Btn onClick={() => onEInvoiceOnlyChange(false)}>{t('eInvoice.showAllPaid')}</Btn>}>{t('eInvoice.pendingOnly')}</Notice>}
      </div>

      {list.isPending && <Loading rows={8} />}
      {list.isError && <LoadFailed onRetry={() => void list.refetch()}>{errorText(list.error)}</LoadFailed>}
      {list.isSuccess && (
        <DataTable
          label={t('zones.orders')}
          columns={[
            { label: t('col.company') },
            { label: t('col.detail') },
            { label: t('col.total') },
            { label: t('col.payment') },
            { label: t('col.status') },
            ...(hasInvoiceCol ? [{ label: t('col.invoice') }] : []),
            { label: t('col.actions') },
          ]}
          rows={rows.map((o) => ({
            id: o.id,
            cells: [
              <>
                <b>{o.companyName}</b>
                <small>{shortId(o)}</small>
              </>,
              orderText.detail(o),
              <span key="total" title={vatOf(o)}>
                {money(o.totalRon)}
              </span>,
              <>
                {sourceOf(o)}
                <small>{fmtDate(o.createdAt)}</small>
              </>,
              <>
                <span className="adm-actions">
                  <Badge tone={ORDER_TONE[o.status]}>{t(`status.${o.status}`)}</Badge>
                  {o.testMode && <Badge tone="orange">{t('testOrder')}</Badge>}
                </span>
                {isFlagged(o) && o.paymentClaimedAt && <small className="adm-warntext">{t('paymentReported', { date: fmtDate(o.paymentClaimedAt) })}</small>}
              </>,
              ...(hasInvoiceCol ? [invoiceCell(o)] : []),
              actionCell(o),
            ],
          }))}
          empty={<p>{t('empty')}</p>}
        />
      )}

      {eInvoiceOrder && <EInvoiceDialog key={eInvoiceOrder.id} order={eInvoiceOrder} onClose={() => setEInvoiceOrder(null)} />}

      {/* verificarea platii: toate datele comenzii + confirmarea incasarii (ireversibila: emite factura
          si livreaza). Confirmarea manuala exista doar pentru transfer bancar. */}
      {open?.step === 'review' && (
        <AdminDialog
          open
          onClose={() => setOpen(null)}
          title={t('reviewTitle')}
          description={open.order.hasStripeSession ? t('stripeReview') : t('confirmDialogDesc', { delivered: orderText.delivered(open.order) })}
          busy={isBusy}
        >
          <div>
            <Pair name={t('col.company')}>{open.order.companyName}</Pair>
            <Pair name={t('orderId')}>{shortId(open.order)}</Pair>
            <Pair name={t('kind')}>{orderText.kind(open.order)}</Pair>
            <Pair name={t('col.detail')}>{orderText.detail(open.order)}</Pair>
            <Pair name={t('col.total')}>
              {money(open.order.totalRon)}
              <small>{vatOf(open.order)}</small>
            </Pair>
            <Pair name={t('col.payment')}>{sourceOf(open.order)}</Pair>
            <Pair name={t('placedAt')}>{fmtDate(open.order.createdAt)}</Pair>
          </div>
          {open.order.paymentClaimedAt && <Notice>{t('paymentReported', { date: fmtDate(open.order.paymentClaimedAt) })}</Notice>}
          <div className="adm-between adm-wrap">
            <Btn variant="dangerLink" disabled={isBusy} onClick={() => setOpen({ step: 'cancel', order: open.order })}>
              {t('cancel')}
            </Btn>
            {open.order.hasStripeSession ? (
              <Btn onClick={() => setOpen(null)}>{t('back')}</Btn>
            ) : (
              <Btn variant="primary" disabled={isBusy} onClick={() => run('confirm', open.order)}>
                {t('confirmDialogCta')}
              </Btn>
            )}
          </div>
        </AdminDialog>
      )}
      {open?.step === 'cancel' && (
        <ConfirmDialog
          open
          onClose={() => setOpen(null)}
          title={t('cancelDialogTitle')}
          description={t('cancelDialogDesc', { company: open.order.companyName, detail: orderText.detail(open.order) })}
          confirmLabel={t('cancelDialogCta')}
          onConfirm={() => run('cancel', open.order)}
          danger
          busy={isBusy}
        />
      )}
    </>
  );
}
