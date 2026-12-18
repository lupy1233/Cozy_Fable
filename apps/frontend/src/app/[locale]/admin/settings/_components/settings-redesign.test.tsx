import { fireEvent, render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { useState, type ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { AdminPlan } from '@/hooks/use-admin';
import ro from '../../../../../messages/ro.json';
import { PlansTable } from './plans-table';
import { SettingsHome } from './settings-home';
import { FIELD, SettingsDraftProvider, type DraftValue, type Drafts } from './settings-drafts';
import { SETTINGS_THEMES, parseSettingsHash, themeOfSection } from './settings-themes';
import { SECTION_ORDER, listedSettings } from './use-pending-ops';

// 2026-12-18 (PO: „usor de citit / umblat prin setari”): prima pagina pe teme, cautare, tabel de planuri.
vi.mock('@/i18n/routing', () => ({
  Link: ({ children, href, className }: { children: ReactNode; href: string; className?: string }) => (
    <a href={href} className={className}>
      {children}
    </a>
  ),
}));

const intl = (children: ReactNode) => (
  <NextIntlClientProvider locale="ro" messages={ro} timeZone="Europe/Bucharest">
    {children}
  </NextIntlClientProvider>
);

const plan = (id: string, code: string, priceRon: number, platinum = false): AdminPlan =>
  ({
    id,
    code,
    tier: code,
    nameRo: code.charAt(0) + code.slice(1).toLowerCase(),
    nameEn: null,
    priceRon,
    includedCredits: 15,
    isActive: true,
    isFree: false,
    features: {
      MARKETPLACE_ACCESS: { enabled: true, limit: null },
      QUOTING_TOOL: { enabled: true, limit: null },
      AI_SKETCH_READS: { enabled: true, limit: 10 },
      AI_3D_CHAT: { enabled: true, limit: 30 },
      PORTFOLIO_INSPIRATION: { enabled: platinum, limit: null },
      BRANDED_REQUEST_FORM: { enabled: platinum, limit: null },
    },
  }) as AdminPlan;

describe('temele setarilor', () => {
  it('fiecare sectiune sta intr-o singura tema', () => {
    const all = SETTINGS_THEMES.flatMap((t) => t.sections);
    expect(new Set(all).size).toBe(all.length);
    expect([...all].sort()).toEqual([...SECTION_ORDER].sort());
  });

  it('cursul euro sta la „Bani si facturare”, in sectiunea lui', () => {
    const rate = listedSettings([{ key: 'eur_ron_rate', value: '5.09' }])[0];
    expect(rate.section).toBe('currency');
    expect(themeOfSection(rate.section)).toBe('money');
  });

  it('# alege ce se vede: tema, sectiune veche, rand de setare sau prima pagina', () => {
    expect(parseSettingsHash('')).toEqual({ theme: null, anchor: null });
    expect(parseSettingsHash('#money')).toEqual({ theme: 'money', anchor: null });
    // linkurile vechi spre sectiuni raman valabile
    expect(parseSettingsHash('#plans')).toEqual({ theme: 'subscriptions', anchor: 'plans' });
    expect(parseSettingsHash('#fiscal')).toEqual({ theme: 'money', anchor: 'fiscal' });
    expect(parseSettingsHash('#thresholds')).toEqual({ theme: 'sizing', anchor: 'thresholds' });
    expect(parseSettingsHash('#s-eur_ron_rate')).toEqual({ theme: 'money', anchor: 's-eur_ron_rate' });
    expect(parseSettingsHash('#s-o_cheie_noua')).toEqual({ theme: 'tools', anchor: 's-o_cheie_noua' });
    expect(parseSettingsHash('#altceva')).toEqual({ theme: null, anchor: null });
  });
});

describe('prima pagina a setarilor', () => {
  const listed = listedSettings([
    { key: 'eur_ron_rate', value: '5.0923' },
    { key: 'vat_rate', value: '21' },
    { key: 'invoice_series', value: 'CF' },
    { key: 'credit_value_ron', value: '1000' },
    { key: 'trial_duration_days', value: '30' },
  ]);
  const sections = SECTION_ORDER.filter((s) => s !== 'other');
  const renderHome = (pending: Partial<Record<string, number>> = {}) =>
    render(
      intl(
        <SettingsHome
          listed={listed}
          plans={[plan('s', 'SILVER', 899), plan('g', 'GOLD', 1499)]}
          thresholds={[]}
          sections={sections}
          pendingIn={(s) => pending[s] ?? 0}
          fiscalReady={false}
        />,
      ),
    );

  it('fiecare tema are cartonasul ei, cu valorile de acum la vedere', () => {
    renderHome();
    const money = screen.getByText(ro.Admin.settings.themes.money.title).closest('a') as HTMLAnchorElement;
    expect(money.getAttribute('href')).toBe('#money');
    expect(within(money).getByText('5.0923 lei / EUR')).toBeTruthy();
    expect(within(money).getByText('21 %')).toBeTruthy();
    // datele fiscale necompletate se vad pe cartonas
    expect(within(money).getByText(ro.Admin.settings.home.incomplete)).toBeTruthy();
    const subs = screen.getByText(ro.Admin.settings.themes.subscriptions.title).closest('a') as HTMLAnchorElement;
    // un rand pe plan: pretul pe luna si creditele incluse
    expect(within(subs).getByText('899 lei · 15 credite')).toBeTruthy();
    expect(within(subs).getByText('Gold')).toBeTruthy();
  });

  it('modificarile nesalvate se vad pe tema lor', () => {
    renderHome({ claims: 2 });
    const card = screen.getByText(ro.Admin.settings.themes.requests.title).closest('a') as HTMLAnchorElement;
    expect(within(card).getByText('2 modificări nesalvate')).toBeTruthy();
  });

  it('cautarea gaseste o setare fara diacritice si duce la randul ei', () => {
    renderHome();
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'tva' } });
    const results = screen.getByRole('region', { name: ro.Admin.settings.home.results });
    const hit = within(results).getByText(ro.Admin.settings.items.vat_rate.label).closest('a') as HTMLAnchorElement;
    expect(hit.getAttribute('href')).toBe('#s-vat_rate');
  });

  it('cautarea fara rezultat o spune', () => {
    renderHome();
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'zzzz' } });
    expect(screen.getByText('Nicio setare nu se potrivește cu „zzzz”.')).toBeTruthy();
  });
});

describe('tabelul planurilor', () => {
  function Harness({ plans }: { plans: AdminPlan[] }) {
    const [drafts, setDrafts] = useState<Drafts>({});
    const setField = (field: string, value: DraftValue, server: DraftValue) =>
      setDrafts((d) => {
        const next = { ...d };
        if (value === server) delete next[field];
        else next[field] = value;
        return next;
      });
    return (
      <SettingsDraftProvider value={{ drafts, setField, problems: {}, failures: {}, busy: false }}>
        <PlansTable plans={plans} />
        <output data-testid="drafts">{JSON.stringify(drafts)}</output>
      </SettingsDraftProvider>
    );
  }

  it('un plan pe coloana; o valoare schimbata merge in campul de lucru al planului ei', () => {
    render(intl(<Harness plans={[plan('s', 'SILVER', 899), plan('p', 'PLATINUM', 2999, true)]} />));
    const table = screen.getByRole('table');
    expect(within(table).getAllByRole('columnheader')).toHaveLength(3);
    const price = screen.getByRole('textbox', { name: `${ro.Admin.settings.fields.planPrice} · Platinum` });
    fireEvent.change(price, { target: { value: '3199' } });
    expect(JSON.parse(screen.getByTestId('drafts').textContent ?? '{}')).toEqual({ [FIELD.plan('p', 'priceRon')]: '3199' });
    expect(screen.getByText('Salvat: 2999')).toBeTruthy();
  });

  it('comutatoarele Platinum arata starea fiecarui plan', () => {
    render(intl(<Harness plans={[plan('s', 'SILVER', 899), plan('p', 'PLATINUM', 2999, true)]} />));
    const label = ro.Admin.settings.fields.portfolioInspiration;
    expect(screen.getByRole('switch', { name: `${label} · Silver` }).getAttribute('aria-checked')).toBe('false');
    expect(screen.getByRole('switch', { name: `${label} · Platinum` }).getAttribute('aria-checked')).toBe('true');
  });
});
