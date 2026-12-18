import { fireEvent, render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ro from '../../../messages/ro.json';
import { ADMIN_AREAS } from './_components/admin-areas';

// 2026-12-10 (PO: „sa imi fie mai usor sa inteleg toate actiunile”): tabloul de bord arata toate
// cozile care asteapta o hotarare si ghidul consolei, cu actiunile fiecarei zone.

let kpi: Record<string, unknown>;
let readiness: { eInvoicePendingCount: number } | undefined;
let settings: { key: string; value: string }[] | undefined;

vi.mock('@/hooks/use-admin', () => ({
  useKpi: () => ({ isPending: false, error: null, data: kpi, refetch: vi.fn() }),
  useSettings: () => ({ data: settings }),
}));
vi.mock('@/hooks/use-billing', () => ({
  useBillingReadiness: () => ({ data: readiness }),
}));
vi.mock('@/lib/require-auth', () => ({
  useRequireAuth: () => ({ status: 'ok' }),
  RoleOnlyScreen: () => null,
}));
vi.mock('@/i18n/routing', () => ({
  Link: ({ children, ...rest }: { children: ReactNode; href: string }) => <a {...rest}>{children}</a>,
}));

const q = ro.Admin.desk.queues;

const baseKpi = {
  companiesByStatus: { PENDING_VERIFICATION: 2, APPROVED: 5 },
  requestsByStatus: {},
  activeClaims: 4,
  activeSubscriptions: 3,
  activeSubscriptionsByPlan: [],
  totalCreditsBalance: 100,
  totalCreditsReserved: 10,
  revenueRon: 1500,
  auditEntries: 42,
  pendingPayments: 0,
  openDisputes: 1,
  pendingWithdrawals: 3,
  openProjectCases: 0,
  failedJobs: 5,
};

async function renderPage() {
  const { default: Page } = await import('./page');
  return render(
    <NextIntlClientProvider locale="ro" messages={ro} timeZone="Europe/Bucharest">
      <Page />
    </NextIntlClientProvider>,
  );
}

const row = (label: string) => screen.getByText(label).closest('a') as HTMLAnchorElement;
const h1 = () => screen.getByRole('heading', { level: 1 }).textContent;

describe('tabloul de bord al adminului', () => {
  beforeEach(() => {
    kpi = { ...baseKpi };
    readiness = { eInvoicePendingCount: 4 };
    settings = undefined;
  });

  // titlul aduna cozile cu numar cunoscut (2 + 0 + 1 + 3 + 0 + 4 + 5)
  it('titlul spune cate lucruri asteapta o hotarare, iar scurtatura duce la facturi', async () => {
    await renderPage();
    expect(h1()).toBe('Ai 15 lucruri de rezolvat');
    expect(screen.getByRole('link', { name: 'Vezi cele 4 facturi' }).getAttribute('href')).toBe('/admin/payments#export');
  });

  it('pluralul romanesc: unul, 20 „de”, zero', async () => {
    kpi = { ...baseKpi, companiesByStatus: {}, openDisputes: 1, pendingWithdrawals: 0, failedJobs: 0 };
    readiness = { eInvoicePendingCount: 0 };
    const one = await renderPage();
    expect(h1()).toBe('Ai un lucru de rezolvat');
    // fara facturi de raportat nu apare scurtatura
    expect(screen.queryByText(/^Vezi /)).toBeNull();
    one.unmount();

    kpi = { ...kpi, openDisputes: 20 };
    const twenty = await renderPage();
    expect(h1()).toBe('Ai 20 de lucruri de rezolvat');
    twenty.unmount();

    kpi = { ...kpi, openDisputes: 0 };
    await renderPage();
    expect(h1()).toBe('Totul este la zi');
    expect(screen.getByText(ro.Admin.desk.allClear)).toBeTruthy();
  });

  it('regulile in vigoare arata valorile de acum, cu data cursului BNR si legatura la randul din Setari', async () => {
    settings = [
      { key: 'eur_ron_rate', value: '5.3496' },
      { key: 'eur_ron_rate_date', value: '2026-12-17' },
      { key: 'vat_rate', value: '21' },
      { key: 'credit_value_ron', value: '1000' },
    ];
    await renderPage();
    const section = screen.getByRole('region', { name: ro.Admin.desk.rules });
    const rate = within(section).getByText('5,3496 lei / EUR').closest('a') as HTMLAnchorElement;
    expect(rate.getAttribute('href')).toBe('/admin/settings#s-eur_ron_rate');
    expect(within(rate).getByText('BNR · 17 dec.')).toBeTruthy();
    expect(within(section).getByText('21 %')).toBeTruthy();
    expect(within(section).getByText('1.000 lei')).toBeTruthy();
    // o cheie lipsa din baza nu apare
    expect(within(section).queryByText(ro.Admin.settings.short.trial_duration_days)).toBeNull();
  });

  it('arata toate cele sapte cozi, fiecare cu numarul si cu legatura ei', async () => {
    await renderPage();
    const open: [string, string, string][] = [
      [q.jobs.label, '5', '/admin/jobs'],
      [q.eInvoice.label, '4', '/admin/payments#export'],
      [q.withdrawals.label, '3', '/admin/withdrawals'],
      [q.companies.label, '2', '/admin/companies?status=PENDING_VERIFICATION'],
      [q.disputes.label, '1', '/admin/disputes'],
    ];
    for (const [label, count, href] of open) {
      expect(row(label).getAttribute('href')).toBe(href);
      expect(within(row(label)).getByText(count)).toBeTruthy();
    }
    // ordinea implicita: dupa volum
    const tasks = screen.getByRole('region', { name: ro.Admin.desk.tasks });
    const names = () => [...tasks.querySelectorAll('[data-queue] b')].map((b) => b.textContent);
    expect(names()).toEqual(open.map(([label]) => label));
    fireEvent.change(within(tasks).getByRole('combobox'), { target: { value: 'alpha' } });
    expect(names()).toEqual(open.map(([label]) => label).sort((a, b) => a.localeCompare(b, 'ro')));
    // cozile goale stau in subsol, cu legatura lor
    const footer = tasks.querySelector('footer') as HTMLElement;
    expect([...footer.querySelectorAll('a')].map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      [q.payments.clear, '/admin/payments'],
      [q.cases.clear, '/admin/requests'],
    ]);
    expect(footer.textContent).toContain('La zi cu plățile și cazurile raportate');
  });

  it('un numar necunoscut apare ca linie, nu ca zero, si nu se numara', async () => {
    // server mai vechi (fara campurile noi) + starea facturarii inca neincarcata
    delete kpi.pendingWithdrawals;
    kpi.failedJobs = null;
    readiness = undefined;
    await renderPage();
    expect(h1()).toBe('Ai 3 lucruri de rezolvat');
    for (const label of [q.withdrawals.label, q.jobs.label, q.eInvoice.label]) {
      expect(within(row(label)).getByText('—')).toBeTruthy();
      expect(within(row(label)).getByText(ro.Admin.desk.unknown)).toBeTruthy();
    }
  });

  it('fara nicio coada citita titlul nu spune ca totul e la zi', async () => {
    kpi = { ...baseKpi, companiesByStatus: {}, openDisputes: 0, pendingWithdrawals: null, failedJobs: null };
    readiness = undefined;
    await renderPage();
    expect(h1()).toBe(ro.Admin.desk.unknownTitle);
  });
});
