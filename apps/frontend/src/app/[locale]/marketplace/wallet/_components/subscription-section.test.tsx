import type { EntitlementsDto, PlanFeaturesDto, SubscriptionDetailDto, SubscriptionPlanDto } from '@marketplace/shared';
import { render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it } from 'vitest';
import en from '../../../../../messages/en.json';
import ro from '../../../../../messages/ro.json';
import { SubscriptionSection } from './subscription-section';

// PL-1 (D-OR-30): cardurile planurilor arata toate cheile (Ofertare, limitele AI, avantajele Platinum), din datele
// planului; pe un plan fara Ofertare, abonamentul curent spune ce plan o deblocheaza (D-OR-24).
const OFF = { enabled: false, limit: null };
const ON = { enabled: true, limit: null };
const silverF: PlanFeaturesDto = {
  MARKETPLACE_ACCESS: ON,
  QUOTING_TOOL: OFF,
  AI_SKETCH_READS: { enabled: false, limit: 0 },
  AI_3D_CHAT: { enabled: false, limit: 0 },
  PORTFOLIO_INSPIRATION: OFF,
  BRANDED_REQUEST_FORM: OFF,
};
const goldF: PlanFeaturesDto = { ...silverF, QUOTING_TOOL: ON, AI_SKETCH_READS: { enabled: true, limit: 10 }, AI_3D_CHAT: { enabled: true, limit: 30 } };
const platinumF: PlanFeaturesDto = {
  ...goldF,
  AI_SKETCH_READS: { enabled: true, limit: 50 },
  AI_3D_CHAT: { enabled: true, limit: 150 },
  PORTFOLIO_INSPIRATION: ON,
  BRANDED_REQUEST_FORM: ON,
};
const plan = (tier: string, name: string, priceRon: number, credits: number, features: PlanFeaturesDto): SubscriptionPlanDto => ({
  id: tier.toLowerCase(),
  tier,
  nameRo: name,
  nameEn: name,
  priceRon,
  isFree: false,
  vatRate: 21,
  vatRon: Math.round(priceRon * 0.21),
  totalRon: Math.round(priceRon * 1.21),
  includedCredits: credits,
  gatingDelayMinutes: 0,
  features,
});
const PLANS = [plan('SILVER', 'Silver', 899, 15, silverF), plan('GOLD', 'Gold', 1499, 50, goldF), plan('PLATINUM', 'Platinum', 2999, 120, platinumF)];
const silverSub = { planId: 'silver', tier: 'SILVER', status: 'ACTIVE', expiresAt: '2027-01-12T10:00:00.000Z', daysLeft: 30, isTrial: false, gatingDelayMinutes: 0 } as SubscriptionDetailDto;
const ent = (planCode: string, features: PlanFeaturesDto) =>
  ({ planId: planCode.toLowerCase(), planCode, nameRo: null, nameEn: null, isFree: false, isTrial: false, expiresAt: null, gatingDelayMinutes: 0, features, lastExpired: null }) as EntitlementsDto;

const view = (entitlements: EntitlementsDto, locale: 'ro' | 'en' = 'ro') =>
  render(
    <NextIntlClientProvider locale={locale} messages={locale === 'ro' ? ro : en} timeZone="Europe/Bucharest">
      <SubscriptionSection
        subscriptionPending={false}
        subscriptionLoaded
        subscription={silverSub}
        plansPending={false}
        plansLoaded
        plans={PLANS}
        entitlements={entitlements}
        canBuy
        payDisabled={false}
        onBuy={() => undefined}
      />
    </NextIntlClientProvider>,
  );

describe('SubscriptionSection — grila PL-1', () => {
  it('cardurile: Silver fara Ofertare; Gold cu 10 citiri si 30 de raspunsuri 3D; Platinum cu tot', () => {
    view(ent('SILVER', silverF));
    const card = (name: string) => within(screen.getByRole('heading', { name }).closest('article')!);
    expect(card('Silver').getByText('Fără Ofertare')).toBeTruthy();
    expect(card('Silver').queryByText(/citiri de schițe/)).toBeNull();
    expect(card('Gold').getByText('Ofertare: oferte de mobilier cu prețul calculat pe loc')).toBeTruthy();
    expect(card('Gold').getByText('10 citiri de schițe cu AI pe lună')).toBeTruthy();
    expect(card('Gold').getByText('30 de răspunsuri în chatul AI pe 3D pe lună')).toBeTruthy();
    expect(card('Gold').queryByText('Portofoliul firmei în Caietul de idei')).toBeNull();
    expect(card('Platinum').getByText('50 de citiri de schițe cu AI pe lună')).toBeTruthy();
    expect(card('Platinum').getByText('150 de răspunsuri în chatul AI pe 3D pe lună')).toBeTruthy();
    expect(card('Platinum').getByText('Portofoliul firmei în Caietul de idei')).toBeTruthy();
    expect(card('Platinum').getByText('Formular de cerere cu brandul firmei, pentru site-ul vostru')).toBeTruthy();
  });

  it('abonamentul Silver: „Ofertare nu e inclusă… Disponibil cu Gold”; pe Gold nu apare', () => {
    const { unmount } = view(ent('SILVER', silverF));
    expect(screen.getByTestId('subscription-quoting-missing').textContent).toBe('Ofertare nu e inclusă în planul tău. Disponibil cu Gold');
    unmount();
    view(ent('GOLD', goldF));
    expect(screen.queryByTestId('subscription-quoting-missing')).toBeNull();
  });

  it('EN: the same lines in English', () => {
    view(ent('SILVER', silverF), 'en');
    expect(screen.getByTestId('subscription-quoting-missing').textContent).toBe('Quoting is not included in your plan. Available with Gold');
    expect(screen.getByText('10 AI sketch reads per month')).toBeTruthy();
    expect(screen.getByText('150 replies in the AI 3D chat per month')).toBeTruthy();
  });
});
