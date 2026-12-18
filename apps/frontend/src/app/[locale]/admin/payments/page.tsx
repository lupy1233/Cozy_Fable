'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { PageHead, Tags } from '../_ui';
import { AccountingCards } from './_components/accounting-cards';
import { GrantZone } from './_components/grant-zone';
import { OrdersZone, type OrderStatusFilter } from './_components/orders-zone';
import { SubscriptionsZone } from './_components/subscriptions-zone';

const ZONES = ['orders', 'subscriptions', 'grant', 'export'] as const;
type Zone = (typeof ZONES)[number];
const isZone = (value: string): value is Zone => (ZONES as readonly string[]).includes(value);

// Plati + abonamente: patru zone, fiecare cu treaba ei. Platile Stripe se confirma automat prin
// webhook; confirmarea manuala e DOAR pentru transfer bancar (comenzi PENDING fara sesiune Stripe).
export default function AdminPaymentsPage() {
  const t = useTranslations('AdminPayments');
  const [zone, setZone] = useState<Zone>('orders');
  // filtrele zonei „Comenzi” stau aici ca rezumatul e-Factura sa poata deschide lista „de raportat”
  const [status, setStatus] = useState<OrderStatusFilter>('PENDING');
  const [eInvoiceOnly, setEInvoiceOnly] = useState(false);

  // zona curenta se tine si in #hash (link direct, ex. /admin/payments#subscriptions)
  useEffect(() => {
    const fromHash = () => {
      const hash = window.location.hash.slice(1);
      if (isZone(hash)) setZone(hash);
    };
    fromHash();
    window.addEventListener('hashchange', fromHash);
    return () => window.removeEventListener('hashchange', fromHash);
  }, []);

  const changeZone = (next: Zone) => {
    setZone(next);
    window.history.replaceState(null, '', `#${next}`);
  };
  // „Vezi facturile” din rezumatul e-Factura → comenzile platite, doar cele de raportat
  const showToReport = () => {
    setStatus('CONFIRMED');
    setEInvoiceOnly(true);
    changeZone('orders');
    window.scrollTo({ top: 0 });
  };

  return (
    <>
      <PageHead title={t('title')} note={t('subtitle')} />
      <div className="adm-col">
        <Tags label={t('zones.label')} value={zone} onChange={changeZone} options={ZONES.map((z) => ({ value: z, label: t(`zones.${z}`) }))} />
        {zone === 'orders' && (
          <OrdersZone status={status} onStatusChange={setStatus} eInvoiceOnly={eInvoiceOnly} onEInvoiceOnlyChange={setEInvoiceOnly} />
        )}
        {zone === 'subscriptions' && <SubscriptionsZone />}
        {zone === 'grant' && <GrantZone />}
        {zone === 'export' && <AccountingCards onShowToReport={showToReport} />}
      </div>
    </>
  );
}
