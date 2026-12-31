import { cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import type { AiMessagePackageDto, CreditPackageDto, SubscriptionPlanDto } from '@marketplace/shared';
import { describe, expect, it, vi } from 'vitest';
import en from '../../../../../messages/en.json';
import ro from '../../../../../messages/ro.json';
import { PurchaseDialog, type PendingPurchase } from './purchase-dialog';

vi.mock('@/i18n/routing', () => ({
  Link: ({ children, href }: { children: ReactNode; href: string }) => <a href={href}>{children}</a>,
}));

// Confirmarea, pentru fiecare fel de cumparare: ce se cumpara, totalul cu TVA, ce urmeaza dupa plata si conditiile lui.
const amounts = { priceRon: 100, vatRate: 21, vatRon: 21, totalRon: 121 };
const credits: PendingPurchase = { kind: 'credits', pkg: { id: 'c', credits: 10, ...amounts } as CreditPackageDto };
const plan: PendingPurchase = {
  kind: 'plan',
  plan: { id: 'p', tier: 'GOLD', nameRo: 'Gold', nameEn: 'Gold', includedCredits: 10, ...amounts } as SubscriptionPlanDto,
};
const messages = (n: number): PendingPurchase => ({ kind: 'aiMessages', pkg: { id: 'm', messages: n, ...amounts } as AiMessagePackageDto });

function show(pending: PendingPurchase | null, { stripeEnabled = false, locale = 'ro' as 'ro' | 'en' } = {}) {
  render(
    <NextIntlClientProvider locale={locale} messages={locale === 'ro' ? ro : en} timeZone="Europe/Bucharest">
      <PurchaseDialog pending={pending} busy={false} payDisabled={false} stripeEnabled={stripeEnabled} error={null} onClose={vi.fn()} onConfirm={vi.fn()} />
    </NextIntlClientProvider>,
  );
}
const B = ro.Billing;

describe('PurchaseDialog', () => {
  it.each([
    ['credite', credits, 'Pachet de 10 credite pentru firma ta.', B.orderKind.CREDIT_PACKAGE.afterCard],
    ['abonament', plan, 'Abonament Gold pentru 30 de zile, cu 10 credite incluse.', B.orderKind.SUBSCRIPTION.afterCard],
    ['mesaje AI', messages(50), 'Pachet de 50 de mesaje AI pentru firma ta.', B.orderKind.AI_MESSAGE_PACKAGE.afterCard],
  ])('%s, cu cardul: ce se cumpara, TVA-ul si ce urmeaza dupa plata', (_, pending, what, after) => {
    show(pending, { stripeEnabled: true });
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent(what);
    expect(dialog).toHaveTextContent('Preț fără TVA100,00 leiTVA 21%21,00 leiTotal de plată121,00 lei');
    expect(dialog).toHaveTextContent(`${B.confirmStripeHint} ${after}`);
    expect(screen.getByRole('button', { name: B.confirmButton })).toBeEnabled();
  });

  it('creditele si abonamentul trimit la regulile creditelor; mesajele AI au conditiile lor, fara credite', () => {
    for (const pending of [credits, plan]) {
      show(pending);
      expect(screen.getByRole('dialog')).toHaveTextContent('Cum se rezervă, se consumă și se restituie creditele');
      expect(screen.getByRole('dialog')).not.toHaveTextContent(B.aiMessages.terms);
      cleanup();
    }
    show(messages(50));
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent(B.aiMessages.terms);
    expect(dialog).toHaveTextContent(B.confirmBankHint);
    expect(dialog).not.toHaveTextContent(/credit/i);
  });

  it.each([
    ['ro', 1, 'Pachet de 1 mesaj AI pentru firma ta.'],
    ['ro', 2, 'Pachet de 2 mesaje AI pentru firma ta.'],
    ['ro', 20, 'Pachet de 20 de mesaje AI pentru firma ta.'],
    ['en', 1, 'Pack of 1 AI message for your company.'],
    ['en', 20, 'Pack of 20 AI messages for your company.'],
  ] as const)('pluralele (%s, %i)', (locale, n, text) => {
    show(messages(n), { locale });
    expect(screen.getByRole('dialog')).toHaveTextContent(text);
  });

  it('nimic ales: dialogul e inchis', () => {
    show(null);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
