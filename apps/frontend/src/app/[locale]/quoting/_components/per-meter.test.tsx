import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ENGINE_VERSION, estimatePerMeterV2 } from '@marketplace/pricing';
import type { QuotingDraft } from '@marketplace/shared';
import { ApiError } from '@/lib/api';
import type { LocalEngine } from '@/lib/quoting/price-local';
import { plainWarning } from '@/lib/quoting/warnings';
import baseCatalog from '../../../../../../../packages/pricing/test/fixtures/catalog.snapshot.json';
import ro from '../../../../messages/ro.json';
import { PerMeterButton } from './per-meter';

// OR-4 etapa 2a — dialogul estimarii pe metru: cine vede costurile calculeaza in browser (si vede costul); ceilalti primesc
// de la server doar pretul de vanzare si orele. Enter calculeaza, Ctrl+Enter adauga in proiect.
const serverCalls = vi.hoisted(() => ({ calls: [] as unknown[], response: null as unknown, hang: false }));
vi.mock('@/hooks/use-quoting', async (orig) => ({
  ...(await orig<typeof import('@/hooks/use-quoting')>()),
  calculateEstimateOnServer: vi.fn(async (...args: unknown[]) => {
    serverCalls.calls.push(args);
    // asteptarea bugetului: tine pana la renuntare (dialogul inchis)
    if (serverCalls.hang) {
      const signal = (args[3] as { signal?: AbortSignal } | undefined)?.signal;
      await new Promise((_r, reject) => signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError'))));
    }
    if (serverCalls.response instanceof Error) throw serverCalls.response;
    return serverCalls.response;
  }),
}));

const wrap = ({ children }: { children: ReactNode }) => (
  <NextIntlClientProvider locale="ro" messages={ro} timeZone="Europe/Bucharest">
    {children}
  </NextIntlClientProvider>
);
const cat = JSON.parse(JSON.stringify(baseCatalog)) as { pal: { id: string }[]; blaturi?: { id: string }[] };
const engine: LocalEngine = { catalog: cat, resolved: undefined, warnings: [], today: '2026-07-22', engineVersion: ENGINE_VERSION };
const draft = { camere: [], corpuri: [], extra: [], ajustari: {}, materiale: { palId: cat.pal[0].id, palFrontId: cat.pal[0].id, blatId: cat.blaturi?.[0]?.id } } as unknown as QuotingDraft;

beforeEach(() => {
  serverCalls.calls.length = 0;
  serverCalls.response = null;
  serverCalls.hang = false;
});
const saleRes = (extra: Record<string, unknown> = {}) => ({
  engineVersion: ENGINE_VERSION,
  sales: { totals: { products: 9000, discount: 0, afterDiscount: 9000, installation: 0, transport: 0, net: 9000, vat: 1710, final: 10710 }, cabinets: [], warnings: [] },
  cabinets: [],
  workHours: 12.5,
  ...extra,
});
const signalOf = (i: number) => (serverCalls.calls[i] as unknown[])[3] as { signal: AbortSignal };

async function openAndType(metres: string) {
  await userEvent.click(screen.getByTestId('per-meter-open'));
  const input = screen.getByTestId('per-meter-metres');
  await userEvent.clear(input);
  await userEvent.type(input, metres);
  return input;
}

describe('estimarea pe metru (dialogul)', () => {
  it('cine vede costurile: Enter calculeaza in browser (fara server), arata costul; Ctrl+Enter adauga in proiect', async () => {
    const onInsert = vi.fn();
    render(<PerMeterButton draft={draft} readOnly={false} engine={engine} projectId="p1" userId="u1" onInsert={onInsert} />, { wrapper: wrap });
    const input = await openAndType('4,2');
    fireEvent.keyDown(input, { key: 'Enter' });
    await screen.findByTestId('per-meter-result');
    expect(serverCalls.calls).toHaveLength(0);
    expect(screen.getByTestId('per-meter-final').textContent).toMatch(/lei/);
    expect(screen.getByTestId('per-meter-cost')).toBeTruthy();
    expect(screen.getByTestId('per-meter-ratio').textContent).toContain('țintă');
    expect(screen.getByTestId('per-meter-built').textContent).toContain('ai cerut 4,2 m');
    fireEvent.keyDown(input, { key: 'Enter', ctrlKey: true });
    expect(onInsert).toHaveBeenCalledTimes(1);
    expect(onInsert.mock.calls[0][0]).toMatchObject({ ok: true, roomType: 'bucatarie', requestedMetres: 4.2 });
    expect(screen.queryByTestId('per-meter-dialog')).toBeNull();
  });

  it('cine nu vede costurile: pretul vine de la server (ciorna estimarii), fara cost si fara raport; orele raman', async () => {
    serverCalls.response = {
      engineVersion: ENGINE_VERSION,
      sales: { totals: { products: 9000, discount: 0, afterDiscount: 9000, installation: 0, transport: 0, net: 9000, vat: 1710, final: 10710 }, cabinets: [], warnings: [] },
      cabinets: [],
      workHours: 12.5,
    };
    render(<PerMeterButton draft={draft} readOnly={false} engine={null} projectId="p1" userId="u1" onInsert={vi.fn()} />, { wrapper: wrap });
    await openAndType('3');
    await userEvent.selectOptions(screen.getByTestId('per-meter-room'), 'dormitor');
    await userEvent.click(screen.getByTestId('per-meter-calculate'));
    await screen.findByTestId('per-meter-result');
    expect(serverCalls.calls).toHaveLength(1);
    const [projectId, userId, sent] = serverCalls.calls[0] as [string, string, QuotingDraft];
    expect([projectId, userId]).toEqual(['p1', 'u1']);
    expect(sent.camere[0].tip).toBe('dormitor');
    expect(sent.materiale).toEqual(draft.materiale);
    expect(screen.getByTestId('per-meter-final').textContent).toContain('10.710,00');
    expect(screen.getByTestId('per-meter-hours').textContent).toContain('12,5');
    expect(screen.queryByTestId('per-meter-cost')).toBeNull();
    expect(screen.queryByTestId('per-meter-ratio')).toBeNull();
  });

  it('lungime gresita: motivul, fara calcul; schimbarea intrarii sterge rezultatul vechi; doar citire: butonul oprit', async () => {
    const { unmount } = render(<PerMeterButton draft={draft} readOnly={false} engine={engine} projectId="p1" userId="u1" onInsert={vi.fn()} />, { wrapper: wrap });
    const input = await openAndType('0,3');
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(screen.getByTestId('per-meter-error').textContent).toBe('Scrie lungimea în metri, între 0,6 și 30 (ex. 3 sau 4,2).');
    await userEvent.clear(input);
    await userEvent.type(input, '3');
    fireEvent.keyDown(input, { key: 'Enter' });
    await screen.findByTestId('per-meter-result');
    await userEvent.type(input, '5');
    await waitFor(() => expect(screen.queryByTestId('per-meter-result')).toBeNull());
    expect((screen.getByTestId('per-meter-insert') as HTMLButtonElement).disabled).toBe(true);
    unmount();
    render(<PerMeterButton draft={draft} readOnly engine={null} projectId="p1" userId="u1" onInsert={vi.fn()} />, { wrapper: wrap });
    expect((screen.getByTestId('per-meter-open') as HTMLButtonElement).disabled).toBe(true);
  });

  const READ_ONLY = 'Proiectul e acum doar de citit (abonamentul a expirat sau planul nu include Ofertare): estimarea pe metru nu e disponibilă.';

  it('runda 1 2a (B): abonamentul expira cu dialogul deschis — rezultatul se sterge, nu se mai calculeaza, mesajul spune de ce', async () => {
    serverCalls.response = saleRes();
    const props = { draft, engine: null, projectId: 'p1', userId: 'u1', onInsert: vi.fn() };
    const { rerender } = render(<PerMeterButton {...props} readOnly={false} />, { wrapper: wrap });
    const input = await openAndType('3');
    fireEvent.keyDown(input, { key: 'Enter' });
    await screen.findByTestId('per-meter-result');
    rerender(<PerMeterButton {...props} readOnly />);
    await waitFor(() => expect(screen.queryByTestId('per-meter-result')).toBeNull());
    expect(screen.getByTestId('per-meter-read-only').textContent).toBe(READ_ONLY);
    expect((screen.getByTestId('per-meter-calculate') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(screen.getByTestId('per-meter-error').textContent).toBe(READ_ONLY);
    expect(serverCalls.calls).toHaveLength(1);
  });

  it('runda 2 2a: o eroare veche pe ecran — la trecerea in doar citire se vede explicatia; la reactivare, nicio eroare', async () => {
    serverCalls.response = new ApiError('QUOTING_CALCULATE_RATE_LIMITED' as never, 429, 'prea des', { retryAfterSec: 7 });
    const props = { draft, engine: null, projectId: 'p1', userId: 'u1', onInsert: vi.fn() };
    const { rerender } = render(<PerMeterButton {...props} readOnly={false} />, { wrapper: wrap });
    const input = await openAndType('3');
    fireEvent.keyDown(input, { key: 'Enter' });
    await screen.findByTestId('per-meter-error');
    rerender(<PerMeterButton {...props} readOnly />);
    expect(screen.getByTestId('per-meter-read-only').textContent).toBe(READ_ONLY);
    expect(screen.queryByTestId('per-meter-error')).toBeNull();
    rerender(<PerMeterButton {...props} readOnly={false} />);
    expect(screen.queryByTestId('per-meter-error')).toBeNull();
    expect(screen.queryByTestId('per-meter-read-only')).toBeNull();
  });

  it('runda 2 2a: cine nu vede costurile vede si avertizarile corpurilor estimarii (materialul neales), o data, in forma clara', async () => {
    // textul adevarat al motorului pentru materialul neales (estimarea fara materialele proiectului)
    const raw = estimatePerMeterV2('bucatarie', 3, cat as never, { today: engine.today } as never);
    if (!raw.ok) throw new Error('estimare');
    const unset = raw.engineWarnings.find((w) => w.includes('(nesetat)')) as string;
    expect(unset).toBeTruthy();
    const cabinet = (id: string) => ({ cabinetId: id, quantity: 1, zone: 'base', carcass: null, front: null, layout: null, warnings: [unset], workHours: 1, contents: { pieces: [], hardware: [], consumables: [] } });
    serverCalls.response = saleRes({ cabinets: [cabinet('a'), cabinet('b')], projectWarnings: [] });
    render(<PerMeterButton draft={draft} readOnly={false} engine={null} projectId="p1" userId="u1" onInsert={vi.fn()} />, { wrapper: wrap });
    const input = await openAndType('3');
    fireEvent.keyDown(input, { key: 'Enter' });
    await screen.findByTestId('per-meter-result');
    const items = [...screen.getByTestId('per-meter-warnings').querySelectorAll('li')].map((li) => li.textContent);
    expect(items).toEqual([plainWarning(unset)]);
    expect(items[0]).toContain('nu e ales');
    expect(items[0]).not.toContain('(nesetat)');
  });

  it('runda 1 2a (B): serverul refuza (403 doar citire) sau raspunde cu proiectul salvat — fara rezultat, mesajul de doar citire', async () => {
    serverCalls.response = new ApiError('SUBSCRIPTION_INACTIVE' as never, 403, 'expirat', { readOnly: true });
    render(<PerMeterButton draft={draft} readOnly={false} engine={null} projectId="p1" userId="u1" onInsert={vi.fn()} />, { wrapper: wrap });
    const input = await openAndType('3');
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(screen.getByTestId('per-meter-error').textContent).toBe(READ_ONLY));
    expect(screen.queryByTestId('per-meter-result')).toBeNull();
    // un raspuns calculat pe proiectul salvat (usedSavedDraft) nu e o estimare
    serverCalls.response = saleRes({ usedSavedDraft: true });
    await userEvent.click(screen.getByTestId('per-meter-calculate'));
    await waitFor(() => expect(serverCalls.calls).toHaveLength(2));
    await waitFor(() => expect(screen.getByTestId('per-meter-error').textContent).toBe(READ_ONLY));
    expect(screen.queryByTestId('per-meter-result')).toBeNull();
  });

  it('runda 1 2a (C): „Închide” in asteptarea bugetului opreste calculul (nimic nu pleaca); inchiderea paginii la fel', async () => {
    serverCalls.hang = true;
    const { unmount } = render(<PerMeterButton draft={draft} readOnly={false} engine={null} projectId="p1" userId="u1" onInsert={vi.fn()} />, { wrapper: wrap });
    await openAndType('3');
    await userEvent.click(screen.getByTestId('per-meter-calculate'));
    await waitFor(() => expect(serverCalls.calls).toHaveLength(1));
    expect(signalOf(0).signal.aborted).toBe(false);
    await userEvent.click(screen.getByTestId('per-meter-close'));
    expect(signalOf(0).signal.aborted).toBe(true);
    await waitFor(() => expect(screen.queryByTestId('per-meter-dialog')).toBeNull());
    // redeschis: calculeaza din nou; pagina inchisa in asteptare → oprit
    await userEvent.click(screen.getByTestId('per-meter-open'));
    await userEvent.click(screen.getByTestId('per-meter-calculate'));
    await waitFor(() => expect(serverCalls.calls).toHaveLength(2));
    unmount();
    expect(signalOf(1).signal.aborted).toBe(true);
  });

  it('runda 1 2a (C): dupa „Adaugă în proiect” dialogul redeschis nu arata estimarea veche', async () => {
    const onInsert = vi.fn();
    render(<PerMeterButton draft={draft} readOnly={false} engine={engine} projectId="p1" userId="u1" onInsert={onInsert} />, { wrapper: wrap });
    const input = await openAndType('3');
    fireEvent.keyDown(input, { key: 'Enter' });
    await screen.findByTestId('per-meter-result');
    await userEvent.click(screen.getByTestId('per-meter-insert'));
    expect(onInsert).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByTestId('per-meter-dialog')).toBeNull());
    await userEvent.click(screen.getByTestId('per-meter-open'));
    expect(screen.getByTestId('per-meter-dialog')).toBeTruthy();
    expect(screen.queryByTestId('per-meter-result')).toBeNull();
    expect((screen.getByTestId('per-meter-insert') as HTMLButtonElement).disabled).toBe(true);
  });

  it('runda 1 2a (C): doua clicuri pe „Adaugă în proiect” inainte de redesenare adauga o singura camera', async () => {
    const onInsert = vi.fn();
    render(<PerMeterButton draft={draft} readOnly={false} engine={engine} projectId="p1" userId="u1" onInsert={onInsert} />, { wrapper: wrap });
    const input = await openAndType('3');
    fireEvent.keyDown(input, { key: 'Enter' });
    await screen.findByTestId('per-meter-result');
    const btn = screen.getByTestId('per-meter-insert') as HTMLButtonElement;
    // in acelasi lot React (ca doua clicuri rapide in timpul animatiei de inchidere): acelasi rezultat vazut de ambele
    act(() => {
      btn.click();
      btn.click();
    });
    expect(onInsert).toHaveBeenCalledTimes(1);
  });

  it('runda 1 2a (D): preturile vechi ale corpurilor estimarii — o singura linie, fara textul repetat pe corpuri', async () => {
    const late: LocalEngine = { ...engine, today: '2031-07-22' };
    render(<PerMeterButton draft={draft} readOnly={false} engine={late} projectId="p1" userId="u1" onInsert={vi.fn()} stalePriceDays={180} />, { wrapper: wrap });
    const input = await openAndType('3');
    fireEvent.keyDown(input, { key: 'Enter' });
    await screen.findByTestId('per-meter-result');
    const lines = screen.getAllByTestId('per-meter-stale');
    expect(lines).toHaveLength(1);
    expect(lines[0].textContent).toMatch(/prețuri neactualizate de peste 180 de zile: .+\. Spune-i proprietarului/);
    expect(screen.queryByTestId('per-meter-warnings')?.textContent ?? '').not.toMatch(/neactualizat/);
  });
});
