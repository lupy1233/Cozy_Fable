import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ClaimEstimateDto } from '@marketplace/shared';
import { ESTIMATE_FLAGS, ESTIMATE_EXCLUSION_REASONS, ESTIMATE_ROOM_METHODS } from '@marketplace/shared';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api';
import en from '../../messages/en.json';
import ro from '../../messages/ro.json';
import { ClaimEstimateCard } from './claim-estimate';

// OR-8a — „Estimare cu prețurile tale” pe fisa de lucru (date inventate).
const calls: string[] = [];
let handler: (path: string) => unknown;
vi.mock('@/lib/api', async (orig) => {
  const real = await orig<typeof import('@/lib/api')>();
  return {
    ...real,
    api: vi.fn(async (path: string) => {
      calls.push(path);
      const r = handler(path);
      if (r instanceof Error) throw r;
      return r;
    }),
  };
});

const SLOT = '22222222-2222-4222-8222-222222222222';
const ESTIMATE: ClaimEstimateDto = {
  claimSlotId: SLOT,
  requestVersion: 1,
  mappingVersion: 'or8a-1',
  engineVersion: 'x',
  confidence: 'LOW',
  volume: {
    mappingVersion: 'or8a-1', requestVersion: 1, status: 'PARTIAL', cabinets: 10, linearM: { lower: 3.6, upper: 3, tall: 0 }, fronts: 14, referenceHours: 15.5,
    rooms: [
      { roomId: 'r1', roomType: 'KITCHEN', covered: true, method: 'kitchenAnswers', reason: null, cabinets: 10, flags: ['CORNER_DEDUCTED'] },
      { roomId: 'r2', roomType: 'BEDROOM', covered: false, method: null, reason: 'NO_MEASURES', cabinets: 0, flags: [] },
    ],
    flags: ['CORNER_DEDUCTED', 'DEFAULT_CEILING'],
  },
  sale: { net: { low: 12000, high: 18500 }, final: { low: 14000, high: 22500 } },
  rangeUnavailable: false,
  toComplete: 2,
  frontGroups: ['SHEET'],
} as ClaimEstimateDto;
const WITH_COSTS = { ...ESTIMATE, costs: { low: { cost: 8000, labour: 2000 }, high: { cost: 11000, labour: 2000 }, hours: 15.5 } };

function access(mode: 'FULL' | 'READ_ONLY' | 'NONE') {
  return { mode, readOnlyReason: null, lastExpired: null, permissions: { viewCosts: false, manageCatalog: false }, engineVersion: 'x', today: '2026-12-14', catalogStamp: 'c1' };
}

function setup(opts: { mode?: 'FULL' | 'READ_ONLY' | 'NONE'; estimate?: unknown; claimStatus?: string; messages?: typeof ro; locale?: string } = {}) {
  handler = (path) => {
    if (path === '/quoting/access') return access(opts.mode ?? 'FULL');
    if (path.endsWith('/estimate')) return opts.estimate ?? ESTIMATE;
    return {};
  };
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  qc.setQueryData(['auth', 'me'], { id: 'u1' });
  render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale={opts.locale ?? 'ro'} messages={opts.messages ?? ro} timeZone="Europe/Bucharest">
        <ClaimEstimateCard claimSlotId={SLOT} claimStatus={opts.claimStatus ?? 'ACTIVE'} />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  calls.length = 0;
});

describe('ClaimEstimateCard (OR-8a)', () => {
  it('intervalul fara si cu TVA, increderea, corpurile de completat; „Pe ce se bazează” cu camerele si presupunerile', async () => {
    setup();
    const range = await screen.findByTestId('claim-estimate-range');
    expect(range.textContent).toContain('12.000,00 lei');
    expect(range.textContent).toContain('18.500,00 lei');
    expect(range.textContent).toContain('cu TVA');
    expect(screen.getByTestId('claim-estimate-confidence').textContent).toBe(ro.Quoting.estimate.confidence.LOW);
    expect(screen.queryByTestId('claim-estimate-costs')).toBeNull();
    expect(screen.getByText(/2 corpuri au prețul de completat/)).toBeInTheDocument();
    const basis = screen.getByTestId('claim-estimate-basis');
    expect(within(basis).getByText(ro.Quoting.estimate.basis)).toBeInTheDocument();
    expect(within(basis).getByTestId('claim-estimate-covered').textContent).toContain(ro.Quoting.estimate.method.kitchenAnswers);
    expect(within(basis).getByTestId('claim-estimate-excluded').textContent).toContain(ro.Quoting.estimate.reason.NO_MEASURES);
    expect(within(basis).getByTestId('claim-estimate-flags').textContent).toContain(ro.Quoting.estimate.flags.DEFAULT_CEILING);
    expect(calls).toContain(`/quoting/claims/${SLOT}/estimate`);
  });

  it('cine vede costurile: costul de productie, manopera si orele', async () => {
    setup({ estimate: WITH_COSTS });
    const costs = await screen.findByTestId('claim-estimate-costs');
    expect(costs.textContent).toContain('8.000,00 lei');
    expect(costs.textContent).toContain('15,5 ore');
  });

  it('nimic acoperit: mesajul, fara interval', async () => {
    setup({ estimate: { ...ESTIMATE, sale: null, toComplete: 0, volume: { ...ESTIMATE.volume, status: 'FAILED', cabinets: 0, rooms: [ESTIMATE.volume.rooms[1]], flags: [] } } });
    expect(await screen.findByTestId('claim-estimate-nothing')).toBeInTheDocument();
    expect(screen.queryByTestId('claim-estimate-range')).toBeNull();
  });

  it('piscina ocupata (503): mesajul si „Încearcă din nou” cere din nou', async () => {
    setup({ estimate: new ApiError('QUOTING_ENGINE_BUSY' as never, 503, 'busy') });
    const busy = await screen.findByTestId('claim-estimate-busy');
    handler = (path) => (path.endsWith('/estimate') ? ESTIMATE : access('FULL'));
    await userEvent.click(within(busy).getByRole('button'));
    expect(await screen.findByTestId('claim-estimate-range')).toBeInTheDocument();
  });

  it('403 (locul pierdut): nimic afisat', async () => {
    setup({ estimate: new ApiError('QUOTING_REQUEST_NOT_CLAIMED' as never, 403, 'x') });
    await waitFor(() => expect(calls.some((c) => c.endsWith('/estimate'))).toBe(true));
    await waitFor(() => expect(screen.queryByTestId('claim-estimate')).toBeNull());
  });

  it('Silver / doar citire / locul eliberat: nimic cerut, nimic afisat', async () => {
    for (const o of [{ mode: 'NONE' as const }, { mode: 'READ_ONLY' as const }, { claimStatus: 'WITHDRAWN' }]) {
      calls.length = 0;
      setup(o);
      await waitFor(() => expect(calls).toContain('/quoting/access'));
      expect(calls.some((c) => c.endsWith('/estimate'))).toBe(false);
      expect(screen.queryByTestId('claim-estimate')).toBeNull();
      document.body.innerHTML = '';
    }
  });

  it('textele RO + EN exista pentru fiecare metoda, motiv si semn', async () => {
    setup({ messages: en as unknown as typeof ro, locale: 'en' });
    expect(await screen.findByText(en.Quoting.estimate.title)).toBeInTheDocument();
    for (const m of [ro, en]) {
      for (const x of ESTIMATE_ROOM_METHODS) expect([x, typeof (m.Quoting.estimate.method as Record<string, string>)[x]]).toEqual([x, 'string']);
      for (const x of ESTIMATE_EXCLUSION_REASONS) expect([x, typeof (m.Quoting.estimate.reason as Record<string, string>)[x]]).toEqual([x, 'string']);
      for (const x of ESTIMATE_FLAGS) expect([x, typeof (m.Quoting.estimate.flags as Record<string, string>)[x]]).toEqual([x, 'string']);
    }
    expect(Object.keys(en.Quoting.estimate).sort()).toEqual(Object.keys(ro.Quoting.estimate).sort());
  });
  it('timpul depasit (503 TIMEOUT): mesajul dupa cod, fara reincercare; 429: „ocupat”, cu reincercare', async () => {
    setup({ estimate: new ApiError('QUOTING_ENGINE_TIMEOUT' as never, 503, 'x') });
    const err = await screen.findByTestId('claim-estimate-error');
    expect(err.textContent).toContain(ro.Quoting.apiErrors.QUOTING_ENGINE_TIMEOUT);
    expect(within(err).queryByRole('button')).toBeNull();
    document.body.innerHTML = '';
    setup({ estimate: new ApiError('RATE_LIMITED' as never, 429, 'x') });
    const busy = await screen.findByTestId('claim-estimate-busy');
    expect(busy.textContent).toContain(ro.Quoting.estimate.busy);
    expect(within(busy).getByRole('button')).toBeEnabled();
  });
  it('motorul a respins propunerea: mesajul propriu, volumul ramane', async () => {
    setup({ estimate: { ...ESTIMATE, sale: null, rangeUnavailable: true } });
    expect((await screen.findByTestId('claim-estimate-nothing')).textContent).toBe(ro.Quoting.estimate.rangeUnavailable);
    expect(screen.getByTestId('claim-estimate-basis')).toBeInTheDocument();
  });
  it('reincercarea: cat ruleaza cererea butonul nu se mai poate apasa; un singur apel', async () => {
    setup({ estimate: new ApiError('QUOTING_ENGINE_BUSY' as never, 503, 'busy') });
    const busy = await screen.findByTestId('claim-estimate-busy');
    let release: (v: unknown) => void = () => {};
    const pending = new Promise((r) => (release = r));
    handler = (path) => (path.endsWith('/estimate') ? pending : access('FULL'));
    const before = calls.filter((c) => c.endsWith('/estimate')).length;
    const btn = within(busy).getByRole('button');
    await userEvent.click(btn);
    // cat ruleaza: butonul e dezactivat sau alerta a disparut (scheletul de incarcare) — nu se mai poate apasa
    await waitFor(() => expect(!btn.isConnected || (btn as HTMLButtonElement).disabled).toBe(true));
    if (btn.isConnected) await userEvent.click(btn);
    expect(calls.filter((c) => c.endsWith('/estimate')).length).toBe(before + 1);
    release(ESTIMATE);
    expect(await screen.findByTestId('claim-estimate-range')).toBeInTheDocument();
  });
});
