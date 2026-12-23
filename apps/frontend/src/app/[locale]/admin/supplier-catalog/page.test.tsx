import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ro from '@/messages/ro.json';
import { ApiError } from '@/lib/api';
import AdminSupplierCatalogPage from './page';

vi.mock('@/i18n/routing', () => ({ Link: () => null }));
const api = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api', async (orig) => ({ ...(await orig<typeof import('@/lib/api')>()), api }));

const t = ro.AdminSupplierCatalog;
const role = (code: string, group: string, defaultUnit: string, nameRo: string, activeItems = 0) => ({ id: code, code, group, nameRo, nameEn: code, defaultUnit, isActive: true, activeItems });
const ROLES = [role('CARCASS_SHEET', 'SHEET', 'SHEET', 'Placă corp', 1), role('HINGE', 'HARDWARE', 'PIECE', 'Balama'), role('SILICONE', 'CONSUMABLE', 'PIECE', 'Silicon')];
const ITEM = {
  id: 'i1', roleCode: 'CARCASS_SHEET', group: 'SHEET', supplierName: 'Furnizor test', supplierCode: 'P-1', nameRo: 'Placă test', nameEn: null, unit: 'SHEET', price: 200, currency: 'RON',
  attributes: { widthMm: 2800 }, colorHex: null, grain: null, status: 'ESTIMATED', sourceUrl: null, priceUpdatedAt: '2026-12-01T10:00:00.000Z', priceCheckedAt: null, isActive: true,
};
let write: (path: string, init: { method: string; body?: string }) => unknown;

const show = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <NextIntlClientProvider locale="ro" messages={ro} timeZone="Europe/Bucharest">
        <AdminSupplierCatalogPage />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
// butoanele se activeaza dupa ce vin rolurile
const press = async (name: string) => {
  const button = await screen.findByRole('button', { name });
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);
};
const writes = () => api.mock.calls.filter(([, init]) => init?.method);

describe('Catalogul comun din Admin', () => {
  beforeEach(() => {
    write = () => ITEM;
    api.mockReset();
    api.mockImplementation(async (path: string, init?: { method: string; body?: string }) => {
      if (init?.method) return write(path, init);
      return path.endsWith('/roles') ? ROLES : { items: [ITEM], total: 1, page: 1, pageSize: 25 };
    });
  });

  it('arata articolul cu rol, pret si stare, si ce roluri lipsesc', async () => {
    show();
    expect(await screen.findByText('Placă test')).toBeInTheDocument();
    expect(screen.getByText('200,00 RON')).toBeInTheDocument();
    const starters = await screen.findByTestId('starter-roles');
    expect(within(starters).getAllByRole('button').map((b) => b.textContent)).toEqual(['+ Balama']);
    expect(within(screen.getByTestId('missing-roles')).getByText('+ Silicon')).toBeInTheDocument();
  });

  it('butonul unui rol lipsa deschide formularul cu rolul ales; „adauga altul” pastreaza furnizorul', async () => {
    show();
    fireEvent.click(await screen.findByRole('button', { name: '+ Balama' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByLabelText(t.form.role)).toHaveValue('HINGE');
    fireEvent.click(within(dialog).getByRole('button', { name: t.form.save }));
    expect(within(dialog).getAllByText(t.form.problems.required)).toHaveLength(3);
    expect(writes()).toHaveLength(0);
    fireEvent.change(within(dialog).getByLabelText(t.form.nameRo), { target: { value: 'Balama test' } });
    fireEvent.change(within(dialog).getByLabelText(t.form.supplier), { target: { value: 'Furnizor test' } });
    fireEvent.change(within(dialog).getByLabelText(t.form.price), { target: { value: '4,5' } });
    fireEvent.click(within(dialog).getByRole('button', { name: t.form.saveAnother }));
    await waitFor(() => expect(within(dialog).getByLabelText(t.form.nameRo)).toHaveValue(''));
    expect(within(dialog).getByLabelText(t.form.supplier)).toHaveValue('Furnizor test');
    const [path, init] = writes()[0];
    expect([path, init.method]).toEqual(['/admin/supplier-catalog/items', 'POST']);
    expect(JSON.parse(init.body)).toMatchObject({ roleCode: 'HINGE', group: 'HARDWARE', unit: 'PIECE', listPrice: 4.5, currency: 'RON' });
  });

  it('modificarea trimite PATCH; codul dublu spune ce s-a intamplat si formularul ramane', async () => {
    write = () => Promise.reject(new ApiError('CONCURRENT_MODIFICATION', 409, 'x'));
    show();
    await press(`${t.edit} — Placă test`);
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(t.form.price), { target: { value: '210' } });
    fireEvent.click(within(dialog).getByRole('button', { name: t.form.save }));
    expect(await within(dialog).findByText(t.apiErrors.CONCURRENT_MODIFICATION)).toBeInTheDocument();
    expect(writes()[0]).toMatchObject(['/admin/supplier-catalog/items/i1', { method: 'PATCH' }]);
    expect(within(dialog).getByLabelText(t.form.price)).toHaveValue('210');
  });

  it('importul arata diferentele si aplica doar dupa confirmare', async () => {
    write = (path) =>
      path.endsWith('/apply')
        ? { count: 1 }
        : {
            id: 'b1', status: 'PREVIEW', summary: { rows: 2, create: 1, update: 0, unchanged: 0, error: 1, priceChanges: 1 },
            diff: [
              { rowNo: 2, action: 'CREATE', target: 'SUPPLIER_ITEM', key: { supplierName: 'Furnizor test', supplierCode: 'N-1' }, changes: ['new'], before: null, after: { nameRo: 'Articol nou', listPrice: 5, currency: 'RON' }, errors: [] },
              { rowNo: 3, action: 'ERROR', target: null, key: { supplierName: 'Furnizor test', supplierCode: 'N-2' }, changes: [], before: null, after: null, errors: ['roleCode is required'] },
            ],
          };
    show();
    await press(t.importExport);
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(dialog.querySelector('input[type=file]')!, { target: { files: [new File(['a;b\n1;2\n'], 'preturi.csv')] } });
    expect(await within(dialog).findByText('Articol nou')).toBeInTheDocument();
    expect(within(dialog).getByText('roleCode is required')).toBeInTheDocument();
    expect(writes().map(([p]) => p)).toEqual(['/admin/supplier-catalog/imports']);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Aplică 1 schimbare' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(writes().map(([p]) => p)).toEqual(['/admin/supplier-catalog/imports', '/admin/supplier-catalog/imports/b1/apply']);
  });
});
