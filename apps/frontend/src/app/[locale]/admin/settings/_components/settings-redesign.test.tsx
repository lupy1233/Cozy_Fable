import { fireEvent, render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { useState, type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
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

// dialogurile verifica valorile cu usePendingOps, care pregateste si cererile de salvare
vi.mock('@/hooks/use-admin', () => {
  const save = () => ({ mutateAsync: vi.fn() });
  return {
    useUpdateSetting: save,
    useUpdatePenaltyRule: save,
    useUpdatePlan: save,
    useUpdatePackage: save,
    useUpdateThreshold: save,
  };
});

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
    expect(within(money).getByText('5,0923 lei / EUR')).toBeTruthy();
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
    expect(screen.getByText(/Nicio categorie găsită pentru „zzzz”/)).toBeTruthy();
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
        <PlansTable plans={plans} data={{ settings: [], rules: [], plans, packages: [], thresholds: [] }} />
        <output data-testid="drafts">{JSON.stringify(drafts)}</output>
      </SettingsDraftProvider>
    );
  }
  const drafts = () => JSON.parse(screen.getByTestId('drafts').textContent ?? '{}');
  const rows = ro.Admin.settings.plansTable.rows;

  beforeEach(() => {
    render(intl(<Harness plans={[plan('s', 'SILVER', 899), plan('p', 'PLATINUM', 2999, true)]} />));
  });

  it('un plan pe coloana; pretul se schimba in dialog si merge in campul de lucru al planului ei', () => {
    expect(within(screen.getByRole('table')).getAllByRole('columnheader')).toHaveLength(3);
    fireEvent.click(screen.getByRole('button', { name: `Platinum · ${rows.priceRon} · 2.999 lei` }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: '3199' } });
    // cat timp dialogul e deschis nu se schimba nimic pe pagina
    expect(drafts()).toEqual({});
    fireEvent.click(within(dialog).getByRole('button', { name: ro.Admin.settings.apply }));
    expect(drafts()).toEqual({ [FIELD.plan('p', 'priceRon')]: '3199' });
    expect(screen.getByText('Anterior 2.999 lei')).toBeTruthy();
  });

  it('o valoare gresita nu se poate aplica; renuntarea nu lasa nimic in urma', () => {
    fireEvent.click(screen.getByRole('button', { name: `Silver · ${rows.includedCredits} · 15` }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: '1,5' } });
    expect(within(dialog).getByText(ro.Admin.settings.problems.integer)).toBeTruthy();
    expect((within(dialog).getByRole('button', { name: ro.Admin.settings.apply }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(dialog).getByRole('button', { name: ro.Admin.ui.cancel }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(drafts()).toEqual({});
  });

  it('avantajele Platinum se schimba pe loc, direct din tabel', () => {
    const cell = (name: string, value: string) => screen.getByRole('button', { name: `${name} · ${rows.portfolio} · ${value}` });
    expect(cell('Platinum', 'Da').getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(cell('Silver', 'Nu'));
    expect(drafts()).toEqual({ [FIELD.plan('s', 'portfolio')]: true });
    fireEvent.click(cell('Silver', 'Da'));
    expect(drafts()).toEqual({});
  });

  it('functia contorizata are comutatorul si limita in acelasi dialog', () => {
    fireEvent.click(screen.getByRole('button', { name: `Silver · ${rows.chat3d} · 30 / lună` }));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('checkbox'));
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: '45' } });
    fireEvent.click(within(dialog).getByRole('button', { name: ro.Admin.settings.apply }));
    expect(drafts()).toEqual({ [FIELD.plan('s', 'chat3d')]: false, [FIELD.plan('s', 'chat3dLimit')]: '45' });
    expect(screen.getByRole('button', { name: `Silver · ${rows.chat3d} · Oprit` })).toBeTruthy();
  });
});
