import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { useState, type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resolveConstruction } from '@marketplace/pricing';
import type { QuotingDraft } from '@marketplace/shared';
import { api as realApi } from '@/lib/api';
import { MONEY, sampleProduction } from '@/lib/quoting/production-fixture';
import type { QuotingAccessDto, WorkspacePricing } from '@/lib/quoting/types';
import { addCabinet } from '@/lib/quoting/workspace-model';
import { PRODUCTION_START, useQuotingWorkspace } from '@/stores/quoting-workspace-store';
import ro from '../../../../../messages/ro.json';
import { Workspace } from '../workspace';

// docs/23: intrarea si iesirea din pagina Productie, in spatiul de lucru adevarat (doar datele vin din hook-uri inlocuite)
vi.mock('@/components/production3d/cabinet-viewer', () => ({ CabinetViewer: () => <div data-testid="cabinet-viewer" /> }));
vi.mock('@/i18n/routing', () => ({ Link: ({ children, href }: { children: ReactNode; href: string }) => <a href={href}>{children}</a> }));
vi.mock('@/lib/api', async (orig) => ({
  ...(await orig<typeof import('@/lib/api')>()),
  api: vi.fn(async (path: string) => (path.endsWith('/production') ? sampleProduction() : [])),
}));
const h = vi.hoisted(() => ({ save: { state: 'saved', error: null as unknown, retryAt: null, unsaved: false, version: 1, retry: () => {} }, stale: [] as { name: string }[], project: {} as Record<string, unknown> }));
vi.mock('@/hooks/use-quoting', async (orig) => {
  const real = await orig<typeof import('@/hooks/use-quoting')>();
  return {
    ...real,
    useQuotingProject: () => ({ data: { id: 'p1', number: 'OF-0007', title: 'Proiect de probă', status: 'DRAFT', recipeSet: 'v1', draftRevision: 1, ...h.project }, error: null, refetch: vi.fn() }),
    useQuotingCatalog: () => ({ data: { items: [], stalePriceDays: 90 } }),
    useProjectDraft: () => {
      // corpul ciornei e C1 din raspunsul de productie: alegerile de gaurire se scriu pe el
      const [draft, setDraft] = useState(() => {
        const d = addCabinet({ camere: [], corpuri: [], extra: [], ajustari: {} } as unknown as QuotingDraft, 'buc_baza').draft;
        return { ...d, corpuri: d.corpuri.map((c) => ({ ...c, id: 'cab-C1' })) } as QuotingDraft;
      });
      return { draft, edit: (fn: (d: QuotingDraft) => QuotingDraft) => setDraft((d) => fn(d)), save: h.save, heldEdits: false, reloadFromServer: vi.fn() };
    },
    useLivePricing: () => ({
      pricing: {
        source: 'server', engineVersion: 'x', totals: { products: 1500, discount: 0, afterDiscount: 1500, installation: 0, transport: 0, net: 1500, vat: 285, final: 1785 },
        cabinets: [], toComplete: [], warnings: [], draftKey: 'k', projectWarnings: ['Avertizare de preț'], stalePrices: h.stale, workHours: 4, usedSavedDraft: false,
      } as unknown as WorkspacePricing,
      current: true, pricedDraft: null, retry: vi.fn(), busy: false, error: null, retryAt: null, waitUntil: null, path: 'server', lastMs: null, engine: null,
    }),
  };
});

const api = vi.mocked(realApi);
const access = (mode: 'FULL' | 'READ_ONLY'): QuotingAccessDto =>
  ({ mode, readOnlyReason: mode === 'FULL' ? null : 'NO_PLAN', lastExpired: null, permissions: { viewCosts: false, manageCatalog: false }, engineVersion: 'x', today: '2026-12-25', catalogStamp: 'c1' }) as unknown as QuotingAccessDto;
let users = 0;
function show(mode: 'FULL' | 'READ_ONLY' = 'FULL') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const userId = `o${(users += 1)}`;
  qc.setQueryData(['auth', 'me'], { id: userId });
  return render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="ro" messages={ro} timeZone="Europe/Bucharest">
        <Workspace projectId="p1" userId={userId} access={access(mode)} />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  h.save = { state: 'saved', error: null, retryAt: null, unsaved: false, version: 1, retry: () => {} };
  h.stale = [];
  h.project = {};
  useQuotingWorkspace.setState({ projectId: 'p1', selected: new Set(), activeId: null, presenting: false, planner: false, production: false, productionPlace: { ...PRODUCTION_START, tab: 'cabinets' }, panelTab: 'main' });
});

// fila „Corpuri” se deschide pe toata camera; desenul piesei si alegerile de gaurire sunt la corp
const oneCabinet = async () => userEvent.click(await screen.findByRole('radio', { name: 'Corp' }));

describe('Producție in spatiul de lucru', () => {
  it('butonul din bara o deschide in locul listei; Esc si „Înapoi la proiect” o inchid si intorc focusul pe buton', async () => {
    show();
    expect(screen.queryByTestId('production-view')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Producție' }));
    expect(screen.getByTestId('production-view')).toBeInTheDocument();
    expect(screen.queryByTestId('workspace-topbar')).toBeNull();
    expect(screen.queryByTestId('side-panel')).toBeNull();
    expect(screen.getByTestId('production-exit')).toHaveFocus();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    expect(screen.queryByTestId('production-view')).toBeNull();
    expect(screen.getByTestId('production-open')).toHaveFocus();
    await userEvent.click(screen.getByTestId('production-open'));
    await userEvent.click(screen.getByTestId('production-exit'));
    expect(screen.queryByTestId('production-view')).toBeNull();
    expect(screen.getByTestId('production-open')).toHaveFocus();
  });

  it('primul Esc inchide desenul piesei, al doilea pagina', async () => {
    show();
    await userEvent.click(screen.getByTestId('production-open'));
    await oneCabinet();
    await userEvent.click((await screen.findAllByTestId('part-open'))[0]);
    expect(screen.getByTestId('part-detail')).toBeInTheDocument();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(screen.queryByTestId('part-detail')).toBeNull();
    expect(screen.getByTestId('production-view')).toBeInTheDocument();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(screen.queryByTestId('production-view')).toBeNull();
  });

  it('Ctrl+Z si Ctrl+Shift+Z anuleaza si refac alegerile de gaurire, si fara planificatorul 3D; dintr-un camp, nu', async () => {
    show();
    await userEvent.click(screen.getByTestId('production-open'));
    await oneCabinet();
    const on = () => within(screen.getByTestId('choice-hinge-1')).getAllByRole('radio').find((r) => r.getAttribute('aria-checked') === 'true')?.textContent;
    await screen.findByTestId('choice-hinge-1');
    expect(on()).toBe('stânga');
    await userEvent.click(within(screen.getByTestId('choice-hinge-1')).getByRole('radio', { name: 'dreapta' }));
    expect(on()).toBe('dreapta');
    fireEvent.keyDown(screen.getByTestId('production-search'), { key: 'z', ctrlKey: true });
    expect(on()).toBe('dreapta');
    fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true });
    expect(on()).toBe('stânga');
    fireEvent.keyDown(document.body, { key: 'Z', ctrlKey: true, shiftKey: true });
    expect(on()).toBe('dreapta');
    // la inchiderea paginii istoria ei se goleste: alegerea nu dispare mai tarziu, dintr-un Ctrl+Z dat in alta parte
    await userEvent.click(screen.getByTestId('production-exit'));
    await userEvent.click(screen.getByTestId('production-open'));
    await oneCabinet();
    await screen.findByTestId('choice-hinge-1');
    fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true });
    expect(on()).toBe('dreapta');
  });

  it('dupa Ctrl+Z se vede imediat partea dinaintea alegerii, nu abia dupa recalculare', async () => {
    const before = api.getMockImplementation()!;
    let slow = 0;
    // serverul: partea ceruta de ciorna; fara alegere, regula (stanga)
    api.mockImplementation(async (path: string, init?: RequestInit) => {
      if (!path.endsWith('/production')) return before(path, init);
      const draft = JSON.parse(String(init?.body ?? '{}')).draft as QuotingDraft | undefined;
      const side = (draft?.corpuri[0] as { production?: { hinges?: ('LEFT' | 'RIGHT')[] } } | undefined)?.production?.hinges?.[0] ?? 'LEFT';
      if (slow) await new Promise((r) => setTimeout(r, slow));
      const dto = sampleProduction();
      dto.model.cabinets[0].doors[0].hinge = side;
      return dto;
    });
    show();
    await userEvent.click(screen.getByTestId('production-open'));
    await oneCabinet();
    const on = () => within(screen.getByTestId('choice-hinge-1')).getAllByRole('radio').find((r) => r.getAttribute('aria-checked') === 'true')?.textContent;
    await screen.findByTestId('choice-hinge-1');
    await userEvent.click(within(screen.getByTestId('choice-hinge-1')).getByRole('radio', { name: 'dreapta' }));
    await waitFor(() => expect(screen.getByTestId('production-view')).not.toHaveAttribute('data-stale'), { timeout: 8000 });
    expect(on()).toBe('dreapta');
    slow = 5000;
    fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true });
    expect(on()).toBe('stânga');
    fireEvent.keyDown(document.body, { key: 'y', ctrlKey: true });
    expect(on()).toBe('dreapta');
    api.mockImplementation(before);
  }, 15000);

  it('Esc cu corpul pe tot ecranul nu inchide pagina', async () => {
    show();
    await userEvent.click(screen.getByTestId('production-open'));
    Object.defineProperty(document, 'fullscreenElement', { value: document.body, configurable: true });
    try {
      fireEvent.keyDown(document.body, { key: 'Escape' });
      expect(screen.getByTestId('production-view')).toBeInTheDocument();
    } finally {
      Reflect.deleteProperty(document, 'fullscreenElement');
    }
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(screen.queryByTestId('production-view')).toBeNull();
  });

  it('Esc consumat de 3D-ul intins peste pagina (asculta pe window) nu inchide Producția; urmatorul Esc, da', async () => {
    show();
    await userEvent.click(screen.getByTestId('production-open'));
    const viewerEscape = (e: KeyboardEvent) => e.preventDefault();
    window.addEventListener('keydown', viewerEscape);
    try {
      fireEvent.keyDown(document.body, { key: 'Escape' });
      expect(screen.getByTestId('production-view')).toBeInTheDocument();
    } finally {
      window.removeEventListener('keydown', viewerEscape);
    }
    // alta tasta nu mosteneste inchiderea amanata
    fireEvent.keyDown(document.body, { key: 'a' });
    expect(screen.getByTestId('production-view')).toBeInTheDocument();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(screen.queryByTestId('production-view')).toBeNull();
  });

  it('avertizarile de pret nu trec in pagina Productie; conflictul de salvare si doar citirea, da', async () => {
    h.save = { ...h.save, state: 'conflict', unsaved: true };
    show('READ_ONLY');
    expect(screen.getByTestId('workspace-notices').textContent).toContain('Avertizare de preț');
    await userEvent.click(screen.getByTestId('production-open'));
    await screen.findByTestId('production-totals');
    const notices = screen.getByTestId('workspace-notices');
    expect(notices.textContent).not.toContain('Avertizare de preț');
    expect(screen.getByTestId('save-conflict')).toBeInTheDocument();
    expect(within(screen.getByTestId('production-view')).queryAllByText(MONEY)).toEqual([]);
  });

  it('„corpurile se fac acum dupa regulile firmei” e despre ciorna: pe o versiune, cu cotele ei inghetate, nu se spune', async () => {
    h.project = { construction: resolveConstruction(), updatedAt: '2026-12-20T09:00:00.000Z' };
    show();
    expect(screen.getByTestId('new-rules')).toBeInTheDocument();
    await userEvent.click(screen.getByTestId('production-open'));
    expect(screen.getByTestId('new-rules')).toBeInTheDocument();
    act(() => useQuotingWorkspace.setState((s) => ({ productionPlace: { ...s.productionPlace, source: 1 } })));
    expect(screen.queryByTestId('new-rules')).toBeNull();
  });

  it('iesirea din proiect inchide pagina: la revenire se vede spatiul de lucru', async () => {
    const first = show();
    await userEvent.click(screen.getByTestId('production-open'));
    first.unmount();
    expect(useQuotingWorkspace.getState().production).toBe(false);
    show();
    expect(screen.queryByTestId('production-view')).toBeNull();
  });
});
