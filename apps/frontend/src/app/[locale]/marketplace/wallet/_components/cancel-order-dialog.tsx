'use client';

import type { BillingOrderDto } from '@marketplace/shared';
import { useTranslations } from 'next-intl';
import { useMoney } from '@/hooks/use-money';
import { AdminDialog, Btn, DialogActions, Notice } from '../../../admin/_ui';
import { shortRef } from './order-ref';

// h3 (etapa 9): confirmarea "Anuleaza comanda" (comanda in asteptare, nemarcata "Am platit").
export function CancelOrderDialog({
  order,
  busy,
  error,
  onClose,
  onConfirm,
}: {
  order: BillingOrderDto | null;
  /** anularea e in curs: dialogul nu se inchide */
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onConfirm: (order: BillingOrderDto) => void;
}) {
  const tb = useTranslations('Billing');
  const money = useMoney();

  return (
    <AdminDialog
      open={order !== null}
      onClose={onClose}
      busy={busy}
      title={tb('cancelOrder.title')}
      description={
        order
          ? tb('cancelOrder.body', {
              what:
                order.orderType === 'SUBSCRIPTION'
                  ? tb('planLabel', { tier: order.planTier ?? '' })
                  : tb('packageLabel', { n: order.credits ?? 0 }),
              total: money(order.totalRon),
              ref: shortRef(order.id),
            })
          : undefined
      }
    >
      <p>{tb('cancelOrder.note')}</p>
      {error && (
        <Notice tone="red" role="alert">
          {error}
        </Notice>
      )}
      <DialogActions onCancel={onClose} cancelLabel={tb('cancelOrder.keep')} busy={busy}>
        <Btn variant="danger" disabled={busy || !order} aria-busy={busy} onClick={() => order && onConfirm(order)}>
          {tb('cancelOrder.confirm')}
        </Btn>
      </DialogActions>
    </AdminDialog>
  );
}
