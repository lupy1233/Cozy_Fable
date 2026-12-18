'use client';

import { ArrowRight, Download, FileText, ReceiptText } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useMemo, useState } from 'react';
import { useAdminPayments } from '@/hooks/use-billing';
import { Btn, Card, LoadFailed, Loading, Pair, Tile } from '../../_ui';
import { usePaymentErrorText } from './use-payment-error-text';

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api/v1';

// Starile urmarite in rezumat (NOT_REQUIRED = comenzi fara factura fiscala, nu se raporteaza).
const SUMMARY_STATUSES = ['PENDING', 'UPLOADED', 'VALIDATED', 'REJECTED'] as const;
type SummaryStatus = (typeof SUMMARY_STATUSES)[number];

function currentMonth(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

// Cele doua carduri pentru contabil: starea e-Factura si exportul lunar.
export function AccountingCards({ onShowToReport }: { onShowToReport: () => void }) {
  return (
    <div className="adm-two">
      <EInvoiceSummary onShowToReport={onShowToReport} />
      <MonthlyExport />
    </div>
  );
}

// Rezumat e-Factura: numarat pe client din comenzile platite deja incarcate (aceeasi cerere
// ca filtrul „Platite”). Butonul duce la lista filtrata.
function EInvoiceSummary({ onShowToReport }: { onShowToReport: () => void }) {
  const t = useTranslations('AdminPayments');
  const td = useTranslations('Admin.desk');
  const errorText = usePaymentErrorText();
  const paid = useAdminPayments('CONFIRMED');
  const counts = useMemo(() => {
    const c: Record<SummaryStatus, number> = { PENDING: 0, UPLOADED: 0, VALIDATED: 0, REJECTED: 0 };
    for (const o of paid.data ?? []) {
      if (o.eInvoiceStatus && o.eInvoiceStatus !== 'NOT_REQUIRED') c[o.eInvoiceStatus] += 1;
    }
    return c;
  }, [paid.data]);

  return (
    <Card aria-labelledby="e-invoice-title" className="adm-padded adm-stack">
      <Tile icon={ReceiptText} tone="orange" />
      <h2 id="e-invoice-title">{t('eInvoice.summaryTitle')}</h2>
      {paid.isPending && <Loading rows={3} className="adm-inner" />}
      {paid.isError && <LoadFailed onRetry={() => void paid.refetch()}>{errorText(paid.error)}</LoadFailed>}
      {paid.isSuccess && (
        <>
          <p>{t('eInvoice.summary', { n: counts.PENDING, total: paid.data.length })}</p>
          {counts.PENDING > 0 && (
            <div>
              <Btn variant="primary" onClick={onShowToReport}>
                {td('seeInvoices', { count: counts.PENDING })} <ArrowRight size={17} />
              </Btn>
            </div>
          )}
          <div>
            {SUMMARY_STATUSES.filter((s) => s !== 'PENDING' && counts[s] > 0).map((s) => (
              <Pair key={s} name={t(`eInvoice.status.${s}`)}>
                {counts[s]}
              </Pair>
            ))}
          </div>
        </>
      )}
    </Card>
  );
}

// Registrul lunar (CSV) pentru contabil — facturile confirmate din luna aleasa (Europe/Bucharest).
function MonthlyExport() {
  const t = useTranslations('AdminPayments');
  const [month, setMonth] = useState(currentMonth);
  const valid = /^\d{4}-(0[1-9]|1[0-2])$/.test(month);
  return (
    <Card aria-labelledby="export-title" className="adm-padded adm-stack">
      <Tile icon={FileText} tone="green" />
      <h2 id="export-title">{t('eInvoice.exportTitle')}</h2>
      <label>
        {t('eInvoice.month')}
        <input type="month" className="adm-subnav adm-month" value={month} onChange={(e) => setMonth(e.target.value)} />
      </label>
      <small>{t('eInvoice.exportHint')}</small>
      <div>
        <a className="adm-btn" href={valid ? `${API}/admin/billing/e-invoice-export?month=${month}` : undefined} aria-disabled={!valid}>
          <Download size={16} />
          {t('eInvoice.exportButton')}
        </a>
      </div>
    </Card>
  );
}
