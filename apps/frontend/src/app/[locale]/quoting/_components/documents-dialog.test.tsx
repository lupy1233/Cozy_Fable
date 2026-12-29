import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api';
import en from '../../../../messages/en.json';
import ro from '../../../../messages/ro.json';
import { DocumentsButton } from './documents-dialog';

// OR-4 2b — panoul de versiuni si documente: necesarul cu preturi doar pentru cine vede costurile (D-OR-26), inghetarea
// doar in FULL cu ciorna salvata, in doar citire generare si descarcare dar nu stergere (D-OR-27), limita (D-OR-28).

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

const P = 'p1';
const version = (n: number) => ({ id: `v${n}`, versionNo: n, createdAt: '2026-12-10T10:00:00Z', totals: { products: 100, net: 100, vat: 19, final: 119 } });
const doc = (kind: string, id = `d-${kind}`) => ({ id, versionNo: 1, kind, filename: `P-1-v1-${kind}.csv`, mimeType: 'text/csv', sizeBytes: 10, createdByUserId: 'u', createdAt: '2026-12-10T10:00:00Z', updatedAt: '2026-12-10T10:00:00Z' });

async function setup(opts: { readOnly?: boolean; viewCosts?: boolean; draftSaved?: boolean; used?: number; items?: unknown[] } = {}, messages = ro, locale = 'ro') {
  handler = (path, init) => {
    const m = init?.method ?? 'GET';
    if (path === `/quoting/projects/${P}/versions` && m === 'GET') return [version(2), version(1)];
    if (path === `/quoting/projects/${P}/versions` && m === 'POST') return version(3);
    if (path === `/quoting/projects/${P}/documents`) return { items: opts.items ?? [], used: opts.used ?? (opts.items?.length ?? 0), limit: 50 };
    if (path.includes('/documents') && m === 'POST') return { ...doc('cut_list_csv'), url: 'https://storage.example.test/x' };
    if (path.endsWith('/download')) return { ...doc('cut_list_csv'), url: 'https://storage.example.test/x' };
    return {};
  };
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  lastQc = qc;
  qc.setQueryData(['auth', 'me'], { id: 'u1' });
  const r = render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale={locale} messages={messages} timeZone="Europe/Bucharest">
        <DocumentsButton projectId={P} readOnly={opts.readOnly ?? false} viewCosts={opts.viewCosts ?? true} draftSaved={opts.draftSaved ?? true} />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  await userEvent.click(screen.getByTestId('documents-open'));
  return r;
}
let lastQc: QueryClient;
const kinds = ro.Quoting.documents.kinds;

describe('DocumentsPanel (OR-4 2b)', () => {
  beforeEach(() => {
    calls.length = 0;
    toastError.mockReset();
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    vi.spyOn(window, 'open').mockReturnValue(null);
  });

  it('cine vede costurile: toate cele 8 feluri; generarea trimite felul pe versiunea aleasa (implicit cea mai noua)', async () => {
    await setup();
    await screen.findAllByTestId('documents-version');
    expect(screen.getByText(kinds.supplier_needs_priced_csv)).toBeInTheDocument();
    expect(within(screen.getByTestId('documents-kinds')).getAllByRole('button')).toHaveLength(8);
    await userEvent.click(screen.getByTestId('documents-generate-cut_list_csv'));
    await waitFor(() => expect(calls.some((c) => c.path === `/quoting/projects/${P}/versions/2/documents` && c.init?.method === 'POST')).toBe(true));
    const post = calls.find((c) => c.path.endsWith('/versions/2/documents'))!;
    expect(JSON.parse(String(post.init!.body))).toEqual({ kind: 'cut_list_csv' });
    await userEvent.click(screen.getAllByTestId('documents-version')[1]);
    await userEvent.click(screen.getByTestId('documents-generate-labels_pdf'));
    await waitFor(() => expect(calls.some((c) => c.path.endsWith('/versions/1/documents'))).toBe(true));
  });

  it('doua seturi cu coduri diferite: cel de productie sta primul si spune ca el merge la fierastrau; cel din oferta isi spune numele', async () => {
    await setup();
    await screen.findAllByTestId('documents-version');
    const groups = within(screen.getByTestId('documents-kinds')).getAllByRole('region');
    expect(groups.map((g) => g.getAttribute('aria-label'))).toEqual([ro.Quoting.documents.groups.production, ro.Quoting.documents.groups.offer]);
    expect(within(groups[0]).getAllByRole('button').map((b) => b.getAttribute('data-testid'))).toEqual(['documents-generate-production_sheets_pdf', 'documents-generate-production_labels_pdf']);
    expect(groups[0]).toHaveTextContent(ro.Quoting.documents.groups.productionHint);
    expect(groups[1]).toHaveTextContent('Planul de tăiere din ofertă (estimare)');
    expect(groups[1]).toHaveTextContent('Etichetele din ofertă (coduri R1, R2…)');
  });

  it('lista de debitare din oferta spune ca la taiere merge cea din „Producție”; doar ea, si fara buton in plus', async () => {
    await setup();
    await screen.findAllByTestId('documents-version');
    const hint = screen.getByTestId('documents-cut-list-hint');
    expect(hint).toHaveTextContent('La tăiere folosește lista din „Producție”: unele piese au acolo alte cote.');
    expect(within(hint.parentElement!.parentElement!).getByRole('button')).toHaveAttribute('data-testid', 'documents-generate-cut_list_csv');
    expect(within(screen.getByTestId('documents-kinds')).getAllByRole('button')).toHaveLength(8);
  });

  it('D-OR-26: fara costuri, necesarul cu preturi nu apare deloc', async () => {
    await setup({ viewCosts: false });
    await screen.findAllByTestId('documents-version');
    expect(screen.queryByText(kinds.supplier_needs_priced_csv)).not.toBeInTheDocument();
    expect(screen.queryByTestId('documents-generate-supplier_needs_priced_csv')).not.toBeInTheDocument();
    expect(within(screen.getByTestId('documents-kinds')).getAllByRole('button')).toHaveLength(7);
  });

  it('inghetarea: doar cu ciorna salvata; trimite Idempotency-Key', async () => {
    const { unmount } = await setup({ draftSaved: false });
    expect(screen.getByTestId('documents-freeze')).toBeDisabled();
    expect(screen.getByTestId('documents-freeze-blocked')).toHaveTextContent(ro.Quoting.documents.freezeUnsaved);
    unmount();
    await setup();
    await userEvent.click(screen.getByTestId('documents-freeze'));
    await waitFor(() => expect(calls.some((c) => c.path === `/quoting/projects/${P}/versions` && c.init?.method === 'POST')).toBe(true));
    const post = calls.find((c) => c.init?.method === 'POST')!;
    expect((post.init!.headers as Record<string, string>)['Idempotency-Key']).toBeTruthy();
  });

  it('D-OR-27, doar citire: nu se ingheata si nu se sterge; generarea si descarcarea raman', async () => {
    await setup({ readOnly: true, items: [doc('cut_list_csv')] });
    expect(screen.getByTestId('documents-freeze')).toBeDisabled();
    expect(screen.getByTestId('documents-freeze-blocked')).toHaveTextContent(ro.Quoting.documents.freezeReadOnly);
    await screen.findByTestId('documents-item');
    expect(screen.queryByTestId('documents-delete')).not.toBeInTheDocument();
    expect(screen.getByTestId('documents-generate-offer_pdf')).toBeEnabled();
    await userEvent.click(screen.getByTestId('documents-download'));
    await waitFor(() => expect(calls.some((c) => c.path.endsWith('/d-cut_list_csv/download'))).toBe(true));
  });

  it('D-OR-28: arata locurile ocupate; refuzul la limita are mesajul lui', async () => {
    await setup({ used: 50, items: [doc('cut_list_csv')] });
    expect(await screen.findByTestId('documents-used')).toHaveTextContent('50 din 50');
    handler = () => new ApiError('QUOTING_PROJECT_FILES_LIMIT', 409, 'limit', { limit: 50 });
    await screen.findAllByTestId('documents-version');
    await userEvent.click(screen.getByTestId('documents-generate-supplier_needs_csv'));
    await waitFor(() => expect(toastError).toHaveBeenCalled());
    expect(toastError.mock.calls[0][0]).toContain(ro.Quoting.apiErrors.QUOTING_PROJECT_FILES_LIMIT);
  });

  it('documentul se deschide intr-o fila noua, deschisa la clic; spatiul de lucru ramane pe loc; la eroare fila se inchide', async () => {
    const tab = { opener: {} as unknown, closed: false, location: { href: '' }, close: vi.fn() };
    const open = vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window);
    await setup();
    await screen.findAllByTestId('documents-version');
    await userEvent.click(screen.getByTestId('documents-generate-cut_list_csv'));
    expect(open).toHaveBeenCalledWith('', '_blank');
    expect(tab.opener).toBeNull();
    await waitFor(() => expect(tab.location.href).toBe('https://storage.example.test/x'));
    expect(HTMLAnchorElement.prototype.click).not.toHaveBeenCalled();
    const failed = { ...tab, location: { href: '' }, close: vi.fn() };
    open.mockReturnValue(failed as unknown as Window);
    handler = () => new ApiError('DOCUMENT_RENDER_FAILED', 503, 'x');
    await userEvent.click(screen.getByTestId('documents-generate-offer_pdf'));
    await waitFor(() => expect(failed.close).toHaveBeenCalled());
    expect(failed.location.href).toBe('');
    open.mockRestore();
  });

  it('refuzul QUOTING_COSTS_VIEW (setarea oprita intre timp) reciteste /quoting/access', async () => {
    await setup();
    await screen.findAllByTestId('documents-version');
    const inv = vi.spyOn(lastQc, 'invalidateQueries');
    handler = () => new ApiError('FORBIDDEN', 403, 'x', { permission: 'QUOTING_COSTS_VIEW' });
    await userEvent.click(screen.getByTestId('documents-generate-supplier_needs_priced_csv'));
    await waitFor(() => expect(inv.mock.calls.some(([o]) => JSON.stringify(o?.queryKey) === JSON.stringify(['quoting', 'access']))).toBe(true));
  });

  it('are text in engleza', async () => {
    await setup({}, en, 'en');
    expect(await screen.findByText(en.Quoting.documents.kinds.offer_pdf)).toBeInTheDocument();
  });
});
