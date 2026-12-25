import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ImportPreviewDto } from '@marketplace/shared';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api';
import en from '../../messages/en.json';
import ro from '../../messages/ro.json';
import { ImportFromRequestButton } from './import-from-request';

// OR-5a — butonul „Adaugă în ofertă piesele clientului” si dialogul in doi pasi (date inventate).
const calls: { path: string; init?: RequestInit }[] = [];
let handler: (path: string, init?: RequestInit) => unknown;
vi.mock('@/lib/api', async (orig) => {
  const real = await orig<typeof import('@/lib/api')>();
  return {
    ...real,
    api: vi.fn(async (path: string, init?: RequestInit) => {
      calls.push({ path, init });
      const r = handler(path, init);
      if (r instanceof Error) throw r;
      return r;
    }),
  };
});
const toastError = vi.fn();
vi.mock('@/components/ui/toaster', () => ({ toast: { error: (m: string) => toastError(m), success: vi.fn(), message: vi.fn() } }));
const billing = vi.hoisted(() => ({ plans: [] as unknown[] }));
vi.mock('@/hooks/use-billing', () => ({ useSubscriptionPlans: () => ({ data: billing.plans }) }));
vi.mock('@/i18n/routing', () => ({
  Link: ({ children, href, ...rest }: { children: ReactNode; href: string }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const ON = { enabled: true, limit: null };
const OFF = { enabled: false, limit: null };
const features = (q: boolean) => ({ MARKETPLACE_ACCESS: ON, QUOTING_TOOL: q ? ON : OFF, AI_SKETCH_READS: OFF, AI_3D_CHAT: OFF, PORTFOLIO_INSPIRATION: OFF, BRANDED_REQUEST_FORM: OFF });
const GRID = [
  { id: 'p1', tier: 'SILVER', nameRo: 'Silver', nameEn: 'Silver', priceRon: 899, features: features(false) },
  { id: 'p2', tier: 'GOLD', nameRo: 'Gold', nameEn: 'Gold', priceRon: 1499, features: features(true) },
];

const SLOT = '11111111-1111-4111-8111-111111111111';
const cab = (parte: string, tip: string, semne: string[] = [], sale: number | null = 1000) => ({ parte, tip, nume: tip, latime: 2400, inaltime: 2300, adancime: 600, cantitate: 1, semne, zonesSummary: null, sale });
const piece = (key: string, kind: string, status: string, extra: Record<string, unknown> = {}) => ({
  key, kind, title: kind, sceneName: 'Dormitor', description: '', status, problem: null, fingerprint: 'a'.repeat(16), cabinets: [cab('main', 'dor_dulap', ['decor', 'plinth'])], sale: 1000, ...extra,
});
const PREVIEW: ImportPreviewDto = {
  projectId: null,
  requestVersion: 1,
  totalSale: 2500,
  pieces: [
    piece('room:a', 'WARDROBE', 'NEW'),
    piece('room:b', 'BED', 'NEW', { sale: 1500, cabinets: [cab('main', 'mob_pat', [], 1500)] }),
    piece('room:c', 'SOFA', 'ADDED', { cabinets: [cab('main', 'prod_canapea', ['product'], null)], sale: 0 }),
    piece('room:d', 'DESK', 'NEW', { problem: 'TOO_COMPLEX', sale: null }),
  ],
} as unknown as ImportPreviewDto;

function access(mode: 'FULL' | 'READ_ONLY' | 'NONE', reason?: string) {
  return { mode, readOnlyReason: reason ?? (mode === 'READ_ONLY' ? 'NO_ACTIVE_SUBSCRIPTION' : mode === 'NONE' ? 'PLAN_WITHOUT_FEATURE' : null), lastExpired: null, permissions: { viewCosts: false, manageCatalog: false }, engineVersion: 'x', today: '2026-12-13', catalogStamp: null };
}

function setup(opts: { mode?: 'FULL' | 'READ_ONLY' | 'NONE'; reason?: string; previews?: ImportPreviewDto[]; claimStatus?: string; importResult?: unknown; messages?: typeof ro; locale?: string } = {}) {
  let previews = 0;
  handler = (path, init) => {
    if (path === '/quoting/access') return access(opts.mode ?? 'FULL', opts.reason);
    if (path.endsWith('/import-preview')) {
      previews++;
      return opts.previews?.[Math.min(previews, opts.previews.length) - 1] ?? PREVIEW;
    }
    if (path.endsWith('/import') && init?.method === 'POST') return opts.importResult ?? { id: 'proj-1', projectId: 'proj-1', batchId: 'b1', added: 2, updated: 0, cabinets: 2, draftRevision: 2 };
    if (path.includes('/undo')) return { projectId: 'proj-1', removed: 2, draftRevision: 3 };
    return {};
  };
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  qc.setQueryData(['auth', 'me'], { id: 'u1' });
  render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale={opts.locale ?? 'ro'} messages={opts.messages ?? ro} timeZone="Europe/Bucharest">
        <ImportFromRequestButton claimSlotId={SLOT} claimStatus={opts.claimStatus ?? 'ACTIVE'} />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  return { previews: () => previews };
}

beforeEach(() => {
  calls.length = 0;
  toastError.mockReset();
  billing.plans = GRID;
});

describe('ImportFromRequestButton (OR-5a)', () => {
  it('firma fara unealta (Silver, D-OR-24): butonul inactiv, cu „Disponibil cu Gold”; nimic calculat', async () => {
    setup({ mode: 'NONE' });
    const btn = await screen.findByTestId('import-from-request-open');
    expect(btn).toBeDisabled();
    expect(screen.getByTestId('available-with-QUOTING_TOOL').textContent).toBe('Disponibil cu Gold');
    expect(calls.some((c) => c.path.includes('import-preview'))).toBe(false);
  });

  it('abonamentul expirat: inactiv, cu motivul', async () => {
    setup({ mode: 'READ_ONLY' });
    expect(await screen.findByTestId('import-from-request-open')).toBeDisabled();
    expect(screen.getByText(ro.Quoting.import.readOnly)).toBeInTheDocument();
  });

  it('revizie: Silver cu proiecte vechi (doar citire din cauza planului) vede tot „Disponibil cu Gold”', async () => {
    setup({ mode: 'READ_ONLY', reason: 'PLAN_WITHOUT_FEATURE' });
    expect(await screen.findByTestId('import-from-request-open')).toBeDisabled();
    expect(screen.getByTestId('available-with-QUOTING_TOOL').textContent).toBe('Disponibil cu Gold');
    expect(screen.queryByText(ro.Quoting.import.readOnly)).toBeNull();
  });

  it('preluarea care nu mai ocupa locul: butonul lipseste', async () => {
    setup({ claimStatus: 'WITHDRAWN' });
    await waitFor(() => expect(calls.some((c) => c.path === '/quoting/access')).toBe(true));
    expect(screen.queryByTestId('import-from-request-open')).toBeNull();
  });

  it('pasul 1 → pasul 2: piesele noi bifate, cele adaugate / blocate nu se pot bifa; „Adaugă” trimite cheile si amprentele', async () => {
    setup();
    await userEvent.click(await screen.findByTestId('import-from-request-open'));
    const rows = await screen.findAllByTestId('import-piece');
    expect(rows.map((r) => r.getAttribute('data-status'))).toEqual(['NEW', 'NEW', 'ADDED', 'NEW']);
    const boxes = rows.map((r) => within(r).getByRole('checkbox') as HTMLInputElement);
    expect(boxes.map((b) => [b.checked, b.disabled])).toEqual([
      [true, false],
      [true, false],
      [false, true],
      [false, true],
    ]);
    // semnele: „De verificat: decorul”, „Alege: produsul”
    expect(within(rows[0]).getByTestId('import-flags').textContent).toContain(`${ro.Quoting.import.check}: ${ro.Quoting.import.flags.decor}`);
    expect(within(rows[2]).getByTestId('import-flags').textContent).toContain(`${ro.Quoting.import.choose}: ${ro.Quoting.import.flags.product}`);
    expect(within(rows[3]).getByText(ro.Quoting.import.problems.TOO_COMPLEX)).toBeInTheDocument();
    expect(screen.getByTestId('import-total').textContent).toMatch(/2\.500,00/);
    // debifat patul: totalul scade, „Adaugă 1 piesă”
    await userEvent.click(boxes[1]);
    expect(screen.getByTestId('import-total').textContent).toMatch(/1\.000,00/);
    await userEvent.click(screen.getByTestId('import-submit'));
    await screen.findByTestId('import-done');
    const post = calls.find((c) => c.path === `/quoting/claims/${SLOT}/import`)!;
    expect(JSON.parse(String(post.init!.body))).toEqual({ keys: ['room:a'], fingerprints: Object.fromEntries(PREVIEW.pieces.map((p) => [p.key, p.fingerprint])) });
    expect(new Headers(post.init!.headers).get('Idempotency-Key')).toMatch(/^[0-9a-f-]{36}$/);
    expect(screen.getByTestId('import-open-project').getAttribute('href')).toBe('/quoting/proj-1');
    // revizie: dupa import lista nu se recere (ar consuma un calcul din contorul membrului)
    await new Promise((r) => setTimeout(r, 50));
    expect(calls.filter((c) => c.path.endsWith('/import-preview'))).toHaveLength(1);
    // importul se poate anula din dialog
    await userEvent.click(screen.getByTestId('import-undo'));
    await waitFor(() => expect(calls.some((c) => c.path === '/quoting/projects/proj-1/import/b1/undo')).toBe(true));
  });

  it('cererea schimbata intre timp (409): lista se reciteste si omul afla de ce', async () => {
    const s = setup({ importResult: new ApiError('QUOTING_IMPORT_SOURCE_CHANGED', 409, 'changed') });
    await userEvent.click(await screen.findByTestId('import-from-request-open'));
    await screen.findAllByTestId('import-piece');
    await userEvent.click(screen.getByTestId('import-submit'));
    await screen.findByTestId('import-changed');
    expect(s.previews()).toBe(2);
    expect(toastError).not.toHaveBeenCalled();
  });

  it('revizie: dupa 409 bifele se refac pe lista noua; o piesa care nu se mai poate bifa nu se trimite', async () => {
    const second = { ...PREVIEW, pieces: [{ ...PREVIEW.pieces[0], status: 'CHANGED', fingerprint: 'fp-new' }, { ...PREVIEW.pieces[1], status: 'ADDED' }, PREVIEW.pieces[2], PREVIEW.pieces[3]] } as unknown as ImportPreviewDto;
    let n = 0;
    const s = setup({ previews: [PREVIEW, second] });
    const base = handler;
    handler = (path, init) => {
      if (path.endsWith('/import') && init?.method === 'POST' && n++ === 0) throw new ApiError('QUOTING_IMPORT_SOURCE_CHANGED', 409, 'changed');
      return base(path, init);
    };
    await userEvent.click(await screen.findByTestId('import-from-request-open'));
    await screen.findAllByTestId('import-piece');
    await userEvent.click(screen.getByTestId('import-submit'));
    await screen.findByTestId('import-changed');
    expect(s.previews()).toBe(2);
    await waitFor(() => expect((within(screen.getAllByTestId('import-piece')[1]).getByRole('checkbox') as HTMLInputElement).checked).toBe(false));
    await userEvent.click(screen.getByTestId('import-submit'));
    await screen.findByTestId('import-done');
    const posts = calls.filter((c) => c.path === `/quoting/claims/${SLOT}/import`);
    expect(JSON.parse(String(posts.at(-1)!.init!.body)).keys).toEqual(['room:a']);
  });

  it('camera schimbata de client si aranjata altfel de firma: un rand in lista si dupa import; altfel nimic', async () => {
    const room = 'Dormitor mare';
    const s = setup({ previews: [{ ...PREVIEW, roomChanged: [room] }], importResult: { id: 'proj-1', projectId: 'proj-1', batchId: 'b1', added: 0, updated: 1, cabinets: 1, draftRevision: 3, roomChanged: [room] } });
    await userEvent.click(await screen.findByTestId('import-from-request-open'));
    const text = 'Clientul a schimbat camera „Dormitor mare”. Camera ta rămâne cum ai aranjat-o.';
    expect((await screen.findByTestId('import-room-changed')).textContent).toBe(text);
    await userEvent.click(screen.getByTestId('import-submit'));
    await screen.findByTestId('import-done');
    expect(screen.getByTestId('import-room-changed').textContent).toBe(text);
    expect(s.previews()).toBe(1);
  });

  it('fara camera schimbata nu apare niciun rand', async () => {
    setup();
    await userEvent.click(await screen.findByTestId('import-from-request-open'));
    await screen.findAllByTestId('import-piece');
    expect(screen.queryByTestId('import-room-changed')).toBeNull();
  });

  it('textele EN exista pentru fiecare cheie folosita', async () => {
    setup({ messages: en as unknown as typeof ro, locale: 'en' });
    await userEvent.click(await screen.findByTestId('import-from-request-open'));
    await screen.findAllByTestId('import-piece');
    expect(screen.getByText(en.Quoting.import.title)).toBeInTheDocument();
    expect(Object.keys(en.Quoting.import).sort()).toEqual(Object.keys(ro.Quoting.import).sort());
    for (const k of ['flags', 'flagHints', 'status', 'problems', 'workspace'] as const) {
      expect([k, Object.keys(en.Quoting.import[k]).sort()]).toEqual([k, Object.keys(ro.Quoting.import[k]).sort()]);
    }
  });
  it('OR-8a (D-OR-33): bucataria propusa din raspunsuri are insigna „Propunere — de verificat” si semnul ei; restul nu', async () => {
    const kitchen = piece('room:k', 'KITCHEN', 'NEW', { origin: 'kitchenAnswers', sceneName: null, cabinets: [cab('k-0', 'buc_chiuveta', ['proposal']), cab('k-1', 'buc_sertare', ['proposal'])], sale: 2000 });
    setup({ previews: [{ ...PREVIEW, pieces: [kitchen, { ...PREVIEW.pieces[0], origin: 'piece3d' }] } as unknown as ImportPreviewDto] });
    await userEvent.click(await screen.findByTestId('import-from-request-open'));
    const rows = await screen.findAllByTestId('import-piece');
    expect(within(rows[0]).getByTestId('import-proposal').textContent).toBe(ro.Quoting.import.originProposal);
    expect(within(rows[0]).getByTestId('import-proposal').getAttribute('title')).toBe(ro.Quoting.import.flagHints.proposal);
    expect(within(rows[0]).getByTestId('import-flags').textContent).toContain(`${ro.Quoting.import.check}: ${ro.Quoting.import.flags.proposal}`);
    expect(within(rows[1]).queryByTestId('import-proposal')).toBeNull();
  });
});
