import type { AdminBillingOrderItemDto, BillingOrderType } from '@marketplace/shared';
import { BILLING_ORDER_TYPES } from '@marketplace/shared';
import { fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import en from '../../../../../messages/en.json';
import ro from '../../../../../messages/ro.json';
import { useOrderText } from './order-kind';
import { OrdersZone } from './orders-zone';

// D-OR-41: comanda de mesaje AI are textele ei in tabel, la verificare si la anulare (inainte orice nu era abonament se citea drept credite).
const order = (orderType: BillingOrderType, over: Partial<AdminBillingOrderItemDto>): AdminBillingOrderItemDto =>
  ({
    id: `${orderType.toLowerCase()}-order`,
    orderType,
    status: 'PENDING',
    companyName: `Firma ${orderType}`,
    planTier: null,
    credits: null,
    aiMessages: null,
    baseAmountRon: 100,
    vatRate: 21,
    totalRon: 121,
    createdAt: '2026-12-30T09:00:00.000Z',
    paymentClaimedAt: null,
    hasStripeSession: false,
    ...over,
  }) as AdminBillingOrderItemDto;

const ORDERS: Record<BillingOrderType, AdminBillingOrderItemDto> = {
  SUBSCRIPTION: order('SUBSCRIPTION', { planTier: 'GOLD' }),
  CREDIT_PACKAGE: order('CREDIT_PACKAGE', { credits: 100 }),
  AI_MESSAGE_PACKAGE: order('AI_MESSAGE_PACKAGE', { aiMessages: 150 }),
};
const idle = vi.hoisted(() => () => ({ mutate: vi.fn(), isPending: false }));
vi.mock('@/hooks/use-billing', () => ({
  useAdminPayments: () => ({ data: Object.values(ORDERS), isSuccess: true, isPending: false, isError: false, refetch: vi.fn() }),
  useConfirmPayment: idle,
  useCancelPayment: idle,
  useUpdateEInvoice: idle,
}));

const intl = (locale: 'ro' | 'en') =>
  function Provider({ children }: { children: ReactNode }) {
    return (
      <NextIntlClientProvider locale={locale} messages={locale === 'ro' ? ro : en} timeZone="Europe/Bucharest">
        {children}
      </NextIntlClientProvider>
    );
  };

// ce scrie la fiecare fel: felul, comanda si ce primeste firma
const TEXT: Record<'ro' | 'en', Record<BillingOrderType, [string, string, string]>> = {
  ro: {
    SUBSCRIPTION: ['Abonament', 'Abonament GOLD', 'abonamentul'],
    CREDIT_PACKAGE: ['Pachet de credite', '100 de credite', 'creditele'],
    AI_MESSAGE_PACKAGE: ['Mesaje AI', 'Pachet de 150 de mesaje AI', 'mesajele AI'],
  },
  en: {
    SUBSCRIPTION: ['Subscription', 'GOLD subscription', 'the subscription'],
    CREDIT_PACKAGE: ['Credit package', '100 credits', 'the credits'],
    AI_MESSAGE_PACKAGE: ['AI messages', 'Pack of 150 AI messages', 'the AI messages'],
  },
};

describe('Plati → felurile de comanda', () => {
  it.each(['ro', 'en'] as const)('%s: fiecare fel are numele, detaliul si livrarea lui', (locale) => {
    const text = renderHook(() => useOrderText(), { wrapper: intl(locale) }).result.current;
    for (const type of BILLING_ORDER_TYPES) {
      const o = ORDERS[type];
      expect([text.kind(o), text.detail(o), text.delivered(o)], type).toEqual(TEXT[locale][type]);
    }
  });

  it.each(BILLING_ORDER_TYPES)('%s: tabelul, verificarea si anularea spun ce s-a comandat', (type) => {
    render(<OrdersZone status="PENDING" onStatusChange={vi.fn()} eInvoiceOnly={false} onEInvoiceOnlyChange={vi.fn()} />, { wrapper: intl('ro') });
    const [kind, detail, delivered] = TEXT.ro[type];
    const row = screen.getByText(ORDERS[type].companyName).closest('tr') as HTMLElement;
    expect(within(row).getByText(detail)).toBeInTheDocument();

    fireEvent.click(within(row).getByRole('button', { name: /^Verifică/ }));
    const review = within(screen.getByRole('dialog', { name: ro.AdminPayments.reviewTitle }));
    expect(review.getByText(`firma primește ${delivered}.`, { exact: false })).toBeInTheDocument();
    expect(review.getByText(ro.AdminPayments.kind).closest('.adm-pair')).toHaveTextContent(`${ro.AdminPayments.kind}${kind}`);
    expect(review.getByText(ro.AdminPayments.col.detail).closest('.adm-pair')).toHaveTextContent(`${ro.AdminPayments.col.detail}${detail}`);

    fireEvent.click(review.getByRole('button', { name: ro.AdminPayments.cancel }));
    const cancel = within(screen.getByRole('dialog', { name: ro.AdminPayments.cancelDialogTitle }));
    expect(cancel.getByText(`${ORDERS[type].companyName} · ${detail}.`, { exact: false })).toBeInTheDocument();
  });
});
