import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { EstimateReportDto } from '@marketplace/shared';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../../../../../messages/en.json';
import ro from '../../../../../messages/ro.json';
import { EstimateReport } from './estimate-report';

vi.mock('@/i18n/routing', () => ({ Link: () => null }));

// OR-8a — raportul din Admin → Marime proiect: volumul langa scorul de azi, fara lei (cereri de proba inventate).
const calls: string[] = [];
let data: EstimateReportDto;
vi.mock('@/lib/api', async (orig) => {
  const real = await orig<typeof import('@/lib/api')>();
  return { ...real, api: vi.fn(async (path: string) => (calls.push(path), data)) };
});

const vol = (cabinets: number, hours: number | null, status: 'OK' | 'PARTIAL' | 'FAILED' = 'OK') => ({
  mappingVersion: 'or8a-1', requestVersion: 1, status, cabinets, linearM: { lower: 3, upper: 2.4, tall: 0.6 }, fronts: 12, referenceHours: hours, rooms: [], flags: [],
});

beforeEach(() => {
  calls.length = 0;
  data = {
    mappingVersion: 'or8a-1',
    sampleSize: 2,
    pending: 1,
    rows: [
      { requestId: 'a', publishedAt: '2026-12-10T10:00:00.000Z', roomTypes: ['KITCHEN'], score: { size: 'SMALL', creditCost: 2, baseScore: 14 }, volume: vol(10, 15.5) },
      { requestId: 'b', publishedAt: '2026-12-09T10:00:00.000Z', roomTypes: ['BEDROOM'], score: null, volume: null },
    ],
    bySize: [
      { size: 'SMALL', count: 1, medianCabinets: 10, medianLinearM: 6, medianHours: 15.5 },
      { size: 'MEDIUM', count: 0, medianCabinets: null, medianLinearM: null, medianHours: null },
      { size: 'LARGE', count: 0, medianCabinets: null, medianLinearM: null, medianHours: null },
    ],
  } as EstimateReportDto;
});

function setup(messages: typeof ro = ro, locale = 'ro') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale={locale} messages={messages} timeZone="Europe/Bucharest">
        <EstimateReport />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

describe('EstimateReport (OR-8a)', () => {
  it('se cere doar la apasare; arata medianele pe S/M/L si randurile, cu volumele lipsa marcate; fara lei', async () => {
    setup();
    expect(calls).toEqual([]);
    await userEvent.click(screen.getByTestId('estimate-report-load'));
    const rows = await screen.findAllByTestId('estimate-report-row');
    expect(calls).toEqual(['/admin/sizing/estimate-report']);
    expect(rows).toHaveLength(2);
    expect(within(rows[0]).getAllByRole('cell').map((c) => c.textContent).slice(3)).toEqual(['14', '2', '10', '6', '15,5', ro.Admin.sizing.report.statusValue.OK]);
    expect(within(rows[1]).getAllByRole('cell').map((c) => c.textContent).slice(2)).toEqual(Array(7).fill('—'));
    expect(screen.getAllByTestId('estimate-report-size')).toHaveLength(3);
    expect(screen.getByTestId('estimate-report-pending')).toBeInTheDocument();
    // nicio suma in lei in tabele (textul de ajutor spune chiar „Fără lei”)
    for (const table of screen.getAllByRole('table')) expect(table.textContent).not.toMatch(/lei|RON/);
  });

  it('textele EN au aceleasi chei', () => {
    expect(Object.keys(en.Admin.sizing.report).sort()).toEqual(Object.keys(ro.Admin.sizing.report).sort());
    setup(en as unknown as typeof ro, 'en');
    expect(screen.getByText(en.Admin.sizing.report.title)).toBeInTheDocument();
  });
});
