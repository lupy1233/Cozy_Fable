'use client';

import type { BillingOrderDto, PaymentInstructionsDto } from '@marketplace/shared';
import { Check, Copy, FileDown, Landmark } from 'lucide-react';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { useMoney } from '@/hooks/use-money';
import { copyText } from '@/lib/clipboard';
import { formatAmount } from '@/lib/money';
import { toast } from '@/components/ui/toaster';
import { FirmSection } from '../../../_firm/section';
import { Btn, Notice, Pair, Tile } from '../../../admin/_ui';
import { shortRef } from './order-ref';

// Transfer bancar — datele de plata ale unei comenzi PENDING (cand Stripe e dezactivat):
// beneficiar, IBAN, suma si referinta cu "Copiaza", proforma si "Am platit" (E-company-24).
export function BankTransferPanel({
  order,
  bankTransfer,
  billingReady,
  markPaidPending,
  markPaidError,
  onMarkPaid,
  downloadingProforma,
  onDownloadProforma,
}: {
  order: BillingOrderDto;
  bankTransfer: PaymentInstructionsDto['bankTransfer'] | undefined;
  billingReady: boolean;
  markPaidPending: boolean;
  markPaidError: string | null;
  onMarkPaid: (order: BillingOrderDto) => void;
  downloadingProforma: boolean;
  onDownloadProforma: (order: BillingOrderDto) => void;
}) {
  const tb = useTranslations('Billing');
  const format = useFormatter();
  const locale = useLocale();
  const money = useMoney();
  // chitantele vechi nu au campurile (undefined = null)
  const claimedAt = order.paymentClaimedAt ?? null;
  const expiresAt = order.transferExpiresAt ?? null;
  const reference = tb('bankTransfer.referenceValue', { ref: shortRef(order.id) });

  return (
    <FirmSection id="bank-transfer" title={tb('bankTransfer.title')} aside={<Tile icon={Landmark} tone="orange" />} padded>
      <p className="adm-plaintext">
        {tb('bankTransfer.intro', { ref: shortRef(order.id) })} {tb(`orderKind.${order.orderType}.afterTransfer`)}
      </p>
      {/* g4: „ti-am trimis proforma” doar daca e-mailul cu proforma atasata chiar a plecat */}
      <p>{order.proformaEmailedAt ? tb('bankTransfer.emailed') : tb('bankTransfer.emailedNoProforma')}</p>
      {bankTransfer?.iban ? (
        <div className="adm-pairs">
          <Pair name={tb('bankTransfer.beneficiary')}>{bankTransfer.sellerName}</Pair>
          <Pair name={tb('bankTransfer.cui')}>{bankTransfer.cui}</Pair>
          <Pair name={tb('bankTransfer.iban')}>
            <CopyValue label={tb('bankTransfer.iban')} text={bankTransfer.iban} value={bankTransfer.iban.replace(/\s+/g, '')} />
          </Pair>
          <Pair name={tb('bankTransfer.amount')}>
            <CopyValue label={tb('bankTransfer.amount')} text={money(order.totalRon)} value={formatAmount(order.totalRon, locale)} />
          </Pair>
          <Pair name={tb('bankTransfer.reference')}>
            <CopyValue label={tb('bankTransfer.reference')} text={reference} value={reference} />
          </Pair>
        </div>
      ) : (
        <p>{tb('bankTransfer.missing')}</p>
      )}
      {expiresAt && (
        <p>
          {tb('bankTransfer.autoCancelNote', {
            date: format.dateTime(new Date(expiresAt), { dateStyle: 'medium', timeStyle: 'short' }),
          })}
        </p>
      )}
      {order.status === 'PENDING' && (
        <div className="adm-actions">
          {!claimedAt && (
            <Btn variant="primary" disabled={markPaidPending} aria-busy={markPaidPending} onClick={() => onMarkPaid(order)}>
              <Check size={16} /> {tb('bankTransfer.markPaid')}
            </Btn>
          )}
          <Btn disabled={downloadingProforma || !billingReady} aria-busy={downloadingProforma} onClick={() => onDownloadProforma(order)}>
            <FileDown size={16} /> {tb('bankTransfer.downloadProforma')}
          </Btn>
        </div>
      )}
      {order.status === 'PENDING' &&
        (claimedAt ? (
          <Notice tone="green">
            {tb('bankTransfer.markedPaid', {
              date: format.dateTime(new Date(claimedAt), { dateStyle: 'medium', timeStyle: 'short' }),
            })}{' '}
            {tb(`orderKind.${order.orderType}.afterReport`)}
          </Notice>
        ) : (
          <small>{tb('bankTransfer.markPaidHint')}</small>
        ))}
      {markPaidError && (
        <Notice tone="red" role="alert">
          {markPaidError}
        </Notice>
      )}
    </FirmSection>
  );
}

function CopyValue({ text, value, label }: { text: string; value: string; label: string }) {
  const tb = useTranslations('Billing');
  const onCopy = () => {
    void copyText(value).then((ok) => {
      if (ok) toast.success(tb('bankTransfer.copied'));
      else toast.error(tb('bankTransfer.copyFailed'));
    });
  };
  return (
    <span className="adm-copy">
      <span>{text}</span>
      <Btn aria-label={tb('bankTransfer.copyAria', { label })} onClick={onCopy}>
        <Copy size={16} /> {tb('bankTransfer.copy')}
      </Btn>
    </span>
  );
}
