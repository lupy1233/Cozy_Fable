'use client';

import type { BillingOrderDto } from '@marketplace/shared';
import { useFormatter, useTranslations } from 'next-intl';
import { useMoney } from '@/hooks/use-money';
import { APP_TIME_ZONE } from '@/lib/sla-deadline';
import { FirmSection } from '../../../_firm/section';
import { Badge, Btn, Loading, Notice, type Tone } from '../../../admin/_ui';
import { CreditCard } from '../../../admin/_ui/icons';
import { shortRef } from './order-ref';

// Culoarea spune cine are mutarea: portocaliu = firma mai are de platit, verde = platita, gri = anulata.
const STATUS_TONE: Record<BillingOrderDto['status'], Tone> = { PENDING: 'orange', CONFIRMED: 'green', CANCELLED: '' };

// Istoric comenzi + facturi (doar OWNER/MANAGER): reluarea platii, datele de transfer, factura PDF.
export function OrdersSection({
  pending,
  loaded,
  orders,
  stripeEnabled,
  billingReady,
  checkoutPending,
  checkoutError,
  downloadingId,
  onContinuePayment,
  onShowBankDetails,
  onDownloadInvoice,
  onCancelOrder,
  cancelPendingId = null,
}: {
  pending: boolean;
  loaded: boolean;
  orders: BillingOrderDto[] | undefined;
  stripeEnabled: boolean;
  billingReady: boolean;
  checkoutPending: boolean;
  checkoutError: string | null;
  downloadingId: string | null;
  onContinuePayment: (order: BillingOrderDto) => void;
  onShowBankDetails: (order: BillingOrderDto) => void;
  onDownloadInvoice: (order: BillingOrderDto) => void;
  /** h3: "Anuleaza comanda" (deschide confirmarea); lipsa = fara buton */
  onCancelOrder?: (order: BillingOrderDto) => void;
  cancelPendingId?: string | null;
}) {
  const tb = useTranslations('Billing');
  const format = useFormatter();
  const money = useMoney();

  const sourceLabel = (o: BillingOrderDto) => {
    if (o.status === 'CONFIRMED') {
      const src = o.paymentSource ?? 'admin';
      return tb.has(`source.${src}`) ? tb(`source.${src}`) : tb('source.admin');
    }
    return o.hasStripeSession || stripeEnabled ? tb('source.stripe') : tb('source.admin');
  };

  return (
    <FirmSection id="orders" title={tb('orders')}>
      {checkoutError && (
        <div className="adm-padded">
          <Notice tone="red" role="alert">
            {checkoutError}
          </Notice>
        </div>
      )}
      {pending && <Loading rows={3} className="adm-inner" />}
      {loaded && orders?.length === 0 && <p className="adm-empty">{tb('noOrders')}</p>}
      {orders && orders.length > 0 && (
        <ul className="adm-rows">
          {orders.map((o) => (
            <li key={o.id} className="adm-row adm-wraprow">
              <div className="adm-grow">
                <b>
                  {o.orderType === 'SUBSCRIPTION' ? tb('planLabel', { tier: o.planTier ?? '' }) : tb('packageLabel', { n: o.credits ?? 0 })}
                  {' · '}
                  {money(o.totalRon)}
                </b>
                <small>
                  {format.dateTime(new Date(o.createdAt), { dateStyle: 'medium' })} · {sourceLabel(o)} · #{shortRef(o.id)}
                </small>
                {o.testMode && <small>{tb('testOrder')}</small>}
                {/* h3: termenul anularii automate (doar cand setarea e pornita; chitantele vechi = undefined) */}
                {o.status === 'PENDING' && o.transferExpiresAt && (
                  <small>
                    {tb('orderValidUntil', {
                      date: format.dateTime(new Date(o.transferExpiresAt), { dateStyle: 'medium', timeStyle: 'short', timeZone: APP_TIME_ZONE }),
                    })}
                  </small>
                )}
              </div>
              <div className="adm-actions adm-end">
                <Badge tone={STATUS_TONE[o.status]} dot>
                  {tb(`orderStatus.${o.status}`)}
                </Badge>
                {o.status === 'PENDING' && o.paymentClaimedAt && <Badge tone="blue">{tb('paymentReported')}</Badge>}
                {o.testMode && <Badge tone="orange">{tb('testBadge')}</Badge>}
                {o.status === 'PENDING' && !o.paymentClaimedAt && onCancelOrder && (
                  <Btn
                    variant="dangerLink"
                    disabled={cancelPendingId === o.id}
                    aria-busy={cancelPendingId === o.id}
                    onClick={() => onCancelOrder(o)}
                  >
                    {tb('cancelOrder.action')}
                  </Btn>
                )}
                {o.status === 'PENDING' && stripeEnabled && (
                  <Btn variant="primary" disabled={checkoutPending || !billingReady} onClick={() => onContinuePayment(o)}>
                    <CreditCard size={16} /> {tb('continuePayment')}
                  </Btn>
                )}
                {o.status === 'PENDING' && !stripeEnabled && <Btn onClick={() => onShowBankDetails(o)}>{tb('bankTransfer.show')}</Btn>}
                {o.status === 'CONFIRMED' && o.invoiceLabel && (
                  <Btn disabled={downloadingId === o.id} aria-busy={downloadingId === o.id} onClick={() => onDownloadInvoice(o)}>
                    {tb('invoice')} {o.invoiceLabel}
                  </Btn>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </FirmSection>
  );
}
