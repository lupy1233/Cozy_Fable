import { render, screen, within } from '@testing-library/react';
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
  Link: ({ children, href, className }: { children: ReactNode; href: string; className?: string }) => (
    <a href={href} className={className}>
      {children}
    </a>
  ),
}));

const q = ro.Admin.queues;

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

function queueCard(label: string) {
  return screen.getByText(label).closest('a') as HTMLAnchorElement;
}

describe('tabloul de bord al adminului', () => {
  beforeEach(() => {
    kpi = { ...baseKpi };
    readiness = { eInvoicePendingCount: 4 };
    settings = undefined;
  });

  // design 2026-12-18: fraza de sus aduna cozile cu numar cunoscut (2 + 0 + 1 + 3 + 0 + 4 + 5)
  it('titlul spune cate lucruri asteapta o hotarare', async () => {
    await renderPage();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Ai 15 lucruri de hotărât');
  });

  it('cand toate cozile sunt goale, titlul spune ca nu e nimic de hotarat', async () => {
    kpi = { ...baseKpi, companiesByStatus: {}, openDisputes: 0, pendingWithdrawals: 0, failedJobs: 0 };
    readiness = { eInvoicePendingCount: 0 };
    await renderPage();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Nimic de hotărât acum');
  });

  it('regulile in vigoare arata valorile de acum, cu data cursului BNR si link la randul din Setari', async () => {
    settings = [
      { key: 'eur_ron_rate', value: '5.0923' },
      { key: 'eur_ron_rate_date', value: '2026-12-17' },
      { key: 'vat_rate', value: '21' },
      { key: 'credit_value_ron', value: '1000' },
    ];
    await renderPage();
    const section = screen.getByRole('heading', { name: ro.Admin.home.rulesTitle }).closest('section') as HTMLElement;
    const rate = within(section).getByText('5.0923 lei / EUR').closest('a') as HTMLAnchorElement;
    expect(rate.getAttribute('href')).toBe('/admin/settings#s-eur_ron_rate');
    expect(within(rate).getByText('De la BNR, din 17 decembrie')).toBeTruthy();
    expect(within(section).getByText('21 %')).toBeTruthy();
    // o cheie lipsa din baza nu apare
    expect(within(section).queryByText(ro.Admin.settings.items.trial_duration_days.label)).toBeNull();
  });

  it('arata toate cele sapte cozi, fiecare cu numarul si cu legatura ei', async () => {
    await renderPage();
    const expected: [string, string, string][] = [
      [q.companies.label, '2', '/admin/companies'],
      [q.payments.label, '0', '/admin/payments'],
      [q.disputes.label, '1', '/admin/disputes'],
      [q.withdrawals.label, '3', '/admin/withdrawals'],
      [q.cases.label, '0', '/admin/requests'],
      [q.eInvoice.label, '4', '/admin/payments#export'],
      [q.jobs.label, '5', '/admin/jobs'],
    ];
    for (const [label, count, href] of expected) {
      const card = queueCard(label);
      expect(card.getAttribute('href')).toBe(href);
      // cozile goale nu au card: stau in randul „Nimic de rezolvat la:”, doar cu numele
      if (count !== '0') expect(within(card).getByText(count)).toBeTruthy();
    }
    // coada cu ceva de facut isi spune actiunea; cea goala e in randul discret
    expect(within(queueCard(q.withdrawals.label)).getByText(q.withdrawals.cta)).toBeTruthy();
    const clearRow = screen.getByText(q.clearAt).parentElement as HTMLElement;
    expect(within(clearRow).getAllByRole('link').map((a) => a.textContent)).toEqual([q.payments.label, q.cases.label]);
  });

  it('un numar necunoscut apare ca linie, nu ca zero', async () => {
    // server mai vechi (fara campurile noi) + starea facturarii inca neincarcata
    delete kpi.pendingWithdrawals;
    kpi.failedJobs = null;
    readiness = undefined;
    await renderPage();
    for (const label of [q.withdrawals.label, q.jobs.label, q.eInvoice.label]) {
      const card = queueCard(label);
      expect(within(card).getByText('—')).toBeTruthy();
      expect(within(card).getByText(q.unknown)).toBeTruthy();
      expect(within(card).getByText(/^Vezi /)).toBeTruthy();
    }
  });

  it('ghidul consolei descrie fiecare zona, cu actiunile ei si cu legatura spre pagina', async () => {
    await renderPage();
    const guide = screen.getByRole('region', { name: ro.Admin.guide.title });
    const areas = ADMIN_AREAS.filter((a) => a.key !== 'dashboard');
    expect(areas.length).toBe(13);
    const guideAreas = ro.Admin.guide.areas as unknown as Record<string, { hint: string; actions: Record<string, string> }>;
    const nav = ro.Admin.nav as Record<string, string>;
    for (const area of areas) {
      const texts = guideAreas[area.key];
      expect(Object.keys(texts.actions).length).toBeGreaterThan(0);
      expect(within(guide).getByText(texts.hint)).toBeTruthy();
      for (const action of Object.values(texts.actions)) {
        expect(within(guide).getByText(action)).toBeTruthy();
      }
      const link = within(guide).getByRole('link', { name: `${ro.Admin.guide.open}: ${nav[area.key]}` });
      expect(link.getAttribute('href')).toBe(area.href);
    }
  });
});
