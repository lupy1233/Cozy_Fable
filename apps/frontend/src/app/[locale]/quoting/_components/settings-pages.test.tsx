import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { newFirmSections } from '@marketplace/pricing';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api';
import type { CatalogOverviewDto, CatalogOverviewItem, QuotingAccessDto } from '@/lib/quoting/types';
import en from '../../../../messages/en.json';
import ro from '../../../../messages/ro.json';
import { importFileToCsv } from '@/lib/quoting/catalog-file';
import { CatalogSettings, roleCandidates } from './catalog-settings';
import { invalidPaths, parseHinges, parseHolidays, parseNumberList, parseRecord, RulesSettings, ruleValue } from './rules-settings';
import { fracToPercent, percentToFrac } from './settings-fields';
import { editingFrom, inputFrom, TemplatesSettings } from './templates-settings';

// OR-4 2c — paginile catalogului, regulilor si sabloanelor: cine poate schimba (QUOTING_CATALOG_MANAGE + unealta activa),
// cine vede preturile (D-OR-26), sectiunile trimise intregi, procentele rotunjite, importul cu previzualizare (D-OR-10),
// sabloanele curatate la salvare.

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
vi.mock('@/i18n/routing', () => ({ Link: ({ children, href }: { children: ReactNode; href: string }) => <a href={href}>{children}</a> }));

const access = (o: { mode?: 'FULL' | 'READ_ONLY'; viewCosts?: boolean; manageCatalog?: boolean } = {}) =>
  ({
    mode: o.mode ?? 'FULL',
    permissions: { viewCosts: o.viewCosts ?? true, manageCatalog: o.manageCatalog ?? true },
    catalogStamp: 's1',
  }) as unknown as QuotingAccessDto;

function renderWith(node: ReactNode, messages = ro, locale = 'ro') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const inv = vi.spyOn(qc, 'invalidateQueries');
  render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale={locale} messages={messages} timeZone="Europe/Bucharest">
        {node}
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  return { qc, inv };
}
const bodyOf = (path: string, method: string) => {
  const c = [...calls].reverse().find((x) => x.path === path && (x.init?.method ?? 'GET') === method);
  return c?.init?.body ? JSON.parse(String(c.init.body)) : undefined;
};

beforeEach(() => {
  calls.length = 0;
});

/* ------------------------------ ajutoarele ------------------------------ */
describe('conversiile si cititoarele (OR-4 2c)', () => {
  it('procentele: fractie ↔ procent fara zgomot de virgula mobila', () => {
    expect(fracToPercent(0.07)).toBe(7);
    expect(fracToPercent(0.1 + 0.2)).toBe(30);
    expect(percentToFrac(7)).toBe(0.07);
    expect(percentToFrac(19.5)).toBe(0.195);
    expect(fracToPercent(undefined)).toBeNull();
  });

  it('listele, perechile „cheie = numar”, balamalele si zilele libere', () => {
    expect(parseNumberList('300; 350 400')).toEqual([300, 350, 400]);
    expect(parseNumberList('300; x')).toBeUndefined();
    expect(parseRecord('buc_baza = 1,5\nsertar = 2', 100)).toEqual({ buc_baza: 1.5, sertar: 2 });
    expect(parseRecord('fara egal', 100)).toBeUndefined();
    expect(parseRecord('a = 200', 100)).toBeUndefined();
    expect(parseHinges('900 = 2\n* = 4')).toEqual([{ maxHeightMm: 900, hinges: 2 }, { maxHeightMm: null, hinges: 4 }]);
    expect(parseHinges('')).toBeUndefined();
    expect(parseHolidays('2027-01-01\n2027-12-25')).toEqual(['2027-01-01', '2027-12-25']);
    expect(parseHolidays('')).toBeNull();
    expect(parseHolidays('01.01.2027')).toBeUndefined();
  });

  it('o cheie lipsa din sectiunea stocata se arata cu valoarea implicita; validarea locala foloseste schemele din shared', () => {
    const s = { ...newFirmSections(), simple: {} } as never;
    expect(ruleValue(s, 'simple', 'vatRate')).toBe(newFirmSections().simple.vatRate);
    expect(invalidPaths({ simple: { vatRate: 2 } } as never)).toEqual(['simple.vatRate']);
    expect(invalidPaths({ simple: { vatRate: 0.21 } } as never)).toEqual([]);
  });
});

/* ------------------------------ regulile ------------------------------ */
function rulesHandler(sections = newFirmSections()) {
  handler = (path, init) => {
    const m = init?.method ?? 'GET';
    if (path === '/companies/me') return { quotingManagedSeeCosts: true, permissions: ['QUOTING_CATALOG_MANAGE'] };
    if (path === '/quoting/rules' && m === 'GET') return { sections, schemaVersion: 1, updatedAt: null, isDefault: false, rates: { eurRate: 5, eurRateUpdatedAt: null } };
    if (path === '/quoting/rules' && m === 'PUT') {
      const body = JSON.parse(String(init!.body));
      return { sections: { ...sections, ...body }, schemaVersion: 1, updatedAt: '2026-12-13T10:00:00Z', isDefault: false, rates: { eurRate: 5, eurRateUpdatedAt: null } };
    }
    if (path.startsWith('/quoting/catalog/recipes')) return { recipes: [], companyOverrides: [] };
    return {};
  };
}

describe('RulesSettings (OR-4 2c)', () => {
  it('TVA 19 → 21 %: trimite doar sectiunea „simple”, intreaga, cu fractia rotunjita; accesul si motorul se recitesc', async () => {
    const sections = newFirmSections();
    sections.simple = { ...sections.simple, vatRate: 0.19, defaultDiscount: null, labourRateValue: 120 };
    rulesHandler(sections);
    const { inv } = renderWith(<RulesSettings access={access()} canEdit />);
    const vat = await screen.findByTestId('rules-vat');
    expect(vat).toHaveValue('19');
    await userEvent.clear(vat);
    await userEvent.type(vat, '21');
    await userEvent.click(screen.getByTestId('rules-save'));
    await waitFor(() => expect(bodyOf('/quoting/rules', 'PUT')).toBeDefined());
    const body = bodyOf('/quoting/rules', 'PUT');
    expect(Object.keys(body)).toEqual(['simple']);
    expect(body.simple.vatRate).toBe(0.21);
    // restul sectiunii ramane (tariful, adaosurile, moneda)
    expect(body.simple.labourRateValue).toBe(120);
    expect(body.simple.markup).toEqual(sections.simple.markup);
    expect(body.simple.labourRateCurrency).toBe(sections.simple.labourRateCurrency);
    await screen.findByText(ro.Quoting.rulesPage.saved);
    expect(inv.mock.calls.some(([f]) => JSON.stringify(f?.queryKey) === JSON.stringify(['quoting', 'access']))).toBe(true);
    expect(inv.mock.calls.some(([f]) => JSON.stringify(f?.queryKey) === JSON.stringify(['quoting', 'engine']))).toBe(true);
  });

  it('zecimalele se afiseaza cu virgula in romana', async () => {
    const sections = newFirmSections();
    sections.simple = { ...sections.simple, markup: { base: 0, hardware: 0, labour: 0, ...sections.simple.markup, materials: 0.3442 } };
    rulesHandler(sections);
    renderWith(<RulesSettings access={access()} canEdit />);
    expect(await screen.findByTestId('rules-markup-materials')).toHaveValue('34,42');
    // adaosul „general” nu intra in pret (motorul v2): nu se arata
    expect(screen.queryByTestId('rules-markup-base')).toBeNull();
  });

  it('o valoare in afara limitelor nu intra in formular: salvarea ramane oprita', async () => {
    rulesHandler();
    renderWith(<RulesSettings access={access()} canEdit />);
    const vat = await screen.findByTestId('rules-vat');
    await userEvent.clear(vat);
    await userEvent.type(vat, '250');
    expect(vat).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByTestId('rules-save')).toBeDisabled();
  });

  it('un camp invalid pe fila ascunsa tine salvarea oprita (schimbarea filei nu-l uita)', async () => {
    rulesHandler();
    renderWith(<RulesSettings access={access()} canEdit />);
    const vat = await screen.findByTestId('rules-vat');
    await userEvent.clear(vat);
    await userEvent.type(vat, '250');
    await userEvent.click(screen.getByRole('tab', { name: ro.Quoting.rulesPage.tabs.advanced }));
    expect(screen.getByTestId('rules-save')).toBeDisabled();
    await userEvent.click(screen.getByRole('tab', { name: ro.Quoting.rulesPage.tabs.simple }));
    expect(screen.getByTestId('rules-vat')).toHaveValue('250');
  });

  it('manopera B si montajul implicit pe procent: se scriu in sectiunile lor, cu procentele ca fractii', async () => {
    rulesHandler();
    renderWith(<RulesSettings access={access()} canEdit />);
    await userEvent.selectOptions(await screen.findByTestId('rules-priced-by'), 'B');
    const glass = screen.getByTestId('rules-b-GLASS');
    await userEvent.clear(glass);
    await userEvent.type(glass, '12,5');
    await userEvent.selectOptions(screen.getByTestId('rules-install-method'), 'PERCENT');
    const pct = screen.getByTestId('rules-install-value');
    await userEvent.clear(pct);
    await userEvent.type(pct, '8');
    await userEvent.click(screen.getByTestId('rules-save'));
    await waitFor(() => expect(bodyOf('/quoting/rules', 'PUT')).toBeDefined());
    const body = bodyOf('/quoting/rules', 'PUT');
    expect(Object.keys(body).sort()).toEqual(['installationTransport', 'labour']);
    expect(body.labour.labourPricedBy).toBe('B');
    expect(body.labour.labourB.percent.GLASS).toBe(0.125);
    expect(body.labour.labourB.percent.CARCASS_PAL).toBe(newFirmSections().labour.labourB!.percent.CARCASS_PAL);
    expect(body.labour.opMinutes).toEqual(newFirmSections().labour.opMinutes);
    expect(body.installationTransport.install).toEqual({ method: 'PERCENT', percent: 0.08 });
  });

  it('discountul implicit: 10 % se salveaza ca procent; 0 inseamna fara', async () => {
    rulesHandler();
    renderWith(<RulesSettings access={access()} canEdit />);
    const d = await screen.findByTestId('rules-discount');
    await userEvent.clear(d);
    await userEvent.type(d, '10');
    await userEvent.click(screen.getByTestId('rules-save'));
    await waitFor(() => expect(bodyOf('/quoting/rules', 'PUT')?.simple.defaultDiscount).toEqual({ tip: 'procent', value: 10 }));
  });

  it('documentul (fila „Avansat”): prefixul, valabilitatea goala = null, avansul ca fractie', async () => {
    const sections = newFirmSections();
    sections.document = { ...sections.document, validityDays: 30 };
    rulesHandler(sections);
    renderWith(<RulesSettings access={access()} canEdit />);
    await userEvent.click(await screen.findByRole('tab', { name: ro.Quoting.rulesPage.tabs.advanced }));
    const prefix = await screen.findByTestId('rules-prefix');
    await userEvent.clear(prefix);
    await userEvent.type(prefix, 'CZ-');
    await userEvent.clear(screen.getByTestId('rules-validity'));
    await userEvent.type(screen.getByTestId('rules-advance'), '40');
    await userEvent.click(screen.getByTestId('rules-save'));
    await waitFor(() => expect(bodyOf('/quoting/rules', 'PUT')).toBeDefined());
    expect(bodyOf('/quoting/rules', 'PUT').document).toMatchObject({ numberPrefix: 'CZ-', validityDays: null, advancePercent: 0.4 });
  });

  it('fara QUOTING_CATALOG_MANAGE sau in doar citire: campurile sunt oprite si nu exista bara de salvare', async () => {
    rulesHandler();
    renderWith(<RulesSettings access={access({ manageCatalog: false })} canEdit={false} />);
    expect(await screen.findByTestId('rules-vat')).toBeDisabled();
    expect(screen.queryByTestId('rules-savebar')).toBeNull();
  });

  // Productie (docs/23): fila regulilor de gaurire; sectiunea ei tine doar ce difera de implicit
  const productionTab = () => screen.getByRole('tab', { name: ro.Quoting.rulesPage.tabs.production });
  const production = ro.Quoting.rulesPage.production;

  it('Productie: la deschidere nu e nimic de salvat; o cota schimbata trimite doar sectiunea „production”, doar cu cheia ei', async () => {
    rulesHandler();
    renderWith(<RulesSettings access={access()} canEdit />);
    await screen.findByTestId('rules-vat');
    await userEvent.click(productionTab());
    expect(screen.getByTestId('production-rules')).toBeVisible();
    expect(screen.getByTestId('rules-save')).toBeDisabled();
    const front = screen.getByTestId('rule-joinery.frontMm');
    await userEvent.clear(front);
    await userEvent.type(front, '40');
    // scrisa la loc, nu mai e nimic de trimis
    await userEvent.click(screen.getByTestId('rule-reset-joinery.frontMm'));
    expect(screen.getByTestId('rules-save')).toBeDisabled();
    await userEvent.clear(front);
    await userEvent.type(front, '40');
    await userEvent.click(screen.getByTestId('rules-save'));
    await waitFor(() => expect(bodyOf('/quoting/rules', 'PUT')).toEqual({ production: { joinery: { frontMm: 40 } } }));
    await screen.findByText(ro.Quoting.rulesPage.saved);
    expect(screen.getByTestId('rules-save')).toBeDisabled();
    expect(screen.getByTestId('rule-joinery.frontMm')).toHaveValue('40');
    // imediat dupa salvare, implicitul e din nou o schimbare fata de ce e pe server
    await userEvent.click(screen.getByTestId('rule-reset-joinery.frontMm'));
    await userEvent.click(screen.getByTestId('rules-save'));
    await waitFor(() => expect(bodyOf('/quoting/rules', 'PUT')).toEqual({ production: {} }));
  }, 20_000);

  it('Productie: valoarea salvata intoarsa la implicit trimite sectiunea goala; „Renunta” o aduce inapoi pe cea salvata', async () => {
    const sections = newFirmSections();
    sections.production = { joinery: { frontMm: 40 } };
    rulesHandler(sections);
    renderWith(<RulesSettings access={access()} canEdit />);
    await screen.findByTestId('rules-vat');
    await userEvent.click(productionTab());
    expect(screen.getByTestId('rule-joinery.frontMm')).toHaveValue('40');
    await userEvent.click(screen.getByTestId('rule-reset-joinery.frontMm'));
    await userEvent.click(screen.getByTestId('rules-discard'));
    expect(screen.getByTestId('rule-joinery.frontMm')).toHaveValue('40');
    expect(screen.getByTestId('rules-save')).toBeDisabled();
    await userEvent.click(screen.getByTestId('rule-reset-joinery.frontMm'));
    await userEvent.click(screen.getByTestId('rules-save'));
    await waitFor(() => expect(bodyOf('/quoting/rules', 'PUT')).toEqual({ production: {} }));
  }, 20_000);

  it('Productie: o cota in afara limitelor opreste salvarea si o spune pe nume, si de pe alta fila', async () => {
    rulesHandler();
    renderWith(<RulesSettings access={access()} canEdit />);
    await screen.findByTestId('rules-vat');
    await userEvent.click(productionTab());
    const cam = screen.getByTestId('rule-joinery.camDistanceMm');
    await userEvent.clear(cam);
    await userEvent.type(cam, '340');
    expect(screen.getByTestId('rules-save')).toBeDisabled();
    await userEvent.click(screen.getByRole('tab', { name: ro.Quoting.rulesPage.tabs.simple }));
    expect(screen.getByTestId('rules-save')).toBeDisabled();
    expect(screen.getByTestId('rules-invalid')).toHaveTextContent(production.fix.replace('{fields}', production.fields.joinery.camDistanceMm.label));
  }, 20_000);

  it('Productie: „ca in oferta” spune imbinarea aleasa in „Avansat”, inca nesalvata', async () => {
    const sections = newFirmSections();
    sections.advanced = { ...sections.advanced, joinery: 'confirmat' };
    rulesHandler(sections);
    renderWith(<RulesSettings access={access()} canEdit />);
    await screen.findByTestId('rules-vat');
    const card = () => screen.getByTestId('production-preset-AS_QUOTED').closest('label')!;
    expect(card()).toHaveTextContent(production.quoteJoinery.confirmat);
    await userEvent.selectOptions(screen.getByLabelText(ro.Quoting.rulesPage.f.adv.joinery), 'demontabil');
    expect(card()).toHaveTextContent(production.quoteJoinery.demontabil);
  }, 20_000);

  it('Productie: doar citire — valorile se vad, nimic nu se schimba', async () => {
    const sections = newFirmSections();
    sections.production = { handles: { holes: 'BAR', spacingMm: 160 } };
    rulesHandler(sections);
    renderWith(<RulesSettings access={access({ manageCatalog: false })} canEdit={false} />);
    await screen.findByTestId('rules-vat');
    await userEvent.click(productionTab());
    expect(screen.getByTestId('rule-handles.spacingMm')).toBeDisabled();
    expect(screen.getByTestId('rule-handles.spacingMm')).toHaveValue('160');
    expect(screen.getByTestId('production-preset-CONFIRMAT')).toBeDisabled();
    expect(screen.queryByTestId('production-reset-all')).toBeNull();
    expect(screen.queryByTestId('rules-savebar')).toBeNull();
  });

  it('angajatul fara costuri (D-OR-26 oprita): nicio cerere de reguli, doar nota', async () => {
    rulesHandler();
    renderWith(<RulesSettings access={access({ viewCosts: false, manageCatalog: false })} canEdit={false} />);
    expect(await screen.findByTestId('rules-no-costs')).toBeInTheDocument();
    expect(calls.some((c) => c.path === '/quoting/rules')).toBe(false);
  });

  it('comutatorul D-OR-26 sta pe pagina regulilor (EN)', async () => {
    rulesHandler();
    renderWith(<RulesSettings access={access()} canEdit />, en, 'en');
    expect(await screen.findByText(en.Company.quotingCostsLabel)).toBeInTheDocument();
  });
});

/* ------------------------------ catalogul ------------------------------ */
const item = (o: Partial<CatalogOverviewItem> & { rowId: string }): CatalogOverviewItem =>
  ({
    id: `S:${o.rowId}`,
    source: 'SUPPLIER',
    group: 'HARDWARE',
    roleCode: 'HINGE',
    name: `Articol ${o.rowId}`,
    nameEn: null,
    supplierName: 'Furnizor de probă',
    supplierCode: o.rowId.toUpperCase(),
    unit: 'PIECE',
    thicknessMm: null,
    colorHex: null,
    gloss: null,
    grain: null,
    priceStatus: 'CONFIRMED',
    stale: false,
    active: true,
    priceDate: '2026-12-01T00:00:00Z',
    ...o,
  }) as CatalogOverviewItem;

function overview(viewCosts: boolean): CatalogOverviewDto {
  const priced = (i: CatalogOverviewItem) => (viewCosts ? i : { ...i, price: undefined, currency: undefined, listPrice: undefined, ownPrice: undefined });
  return {
    viewCosts,
    stalePriceDays: 90,
    items: [
      priced(item({ rowId: 'h1', price: 12, currency: 'RON', listPrice: 10, listCurrency: 'RON', ownPrice: 12, ownCurrency: 'RON' })),
      priced(item({ rowId: 'h2', stale: true, priceStatus: 'ESTIMATED', price: 9, currency: 'RON', listPrice: 9, listCurrency: 'RON', ownPrice: null, ownCurrency: null, priceDate: '2026-01-01T00:00:00Z' })),
      priced(item({ rowId: 'k1', source: 'COMPANY', id: 'C:k1', roleCode: 'HINGE_OWN', price: 15, currency: 'RON' })),
      priced(item({ rowId: 'x1', group: 'SHEET', roleCode: 'CARCASS_SHEET', name: 'Placă de probă', active: false })),
    ],
    roles: [{ code: 'HINGE', group: 'HARDWARE', nameRo: 'Balama', nameEn: 'Hinge', unit: 'PIECE', own: false }],
    roleDefaults: [{ roleCode: 'HINGE', supplierItemId: 'h1', companyItemId: null }],
  };
}

function catalogHandler(viewCosts = true, extra?: (path: string, init?: RequestInit) => unknown) {
  handler = (path, init) => {
    const e = extra?.(path, init);
    if (e !== undefined) return e;
    if (path === '/quoting/catalog/overview') return overview(viewCosts);
    if (path.startsWith('/quoting/catalog/supplier')) return { items: [], total: 0, page: 1, pageSize: 25 };
    return { id: 'x' };
  };
}

describe('CatalogSettings (OR-4 2c)', () => {
  it('cine vede costurile: pretul de lista si pretul firmei; pretul nou al unui articol comun merge ca pretul firmei', async () => {
    catalogHandler();
    renderWith(<CatalogSettings access={access()} canEdit />);
    const row = await screen.findByTestId('catalog-item-h2');
    expect(within(row).getByTestId('catalog-stale-h2')).toBeInTheDocument();
    expect(screen.getByTestId('catalog-stale-alert')).toBeInTheDocument();
    const own = within(row).getByTestId('catalog-own-price-h2');
    await userEvent.type(own, '11,5');
    await userEvent.click(within(row).getByTestId('catalog-own-price-h2-save'));
    await waitFor(() => expect(bodyOf('/quoting/catalog/selections/h2', 'PUT')).toEqual({ priceOverride: 11.5, currencyOverride: 'RON' }));
  });

  it('articolul propriu: pretul se scrie pe articol; confirmarea unui pret vechi trimite confirmPrice', async () => {
    catalogHandler();
    renderWith(<CatalogSettings access={access()} canEdit />);
    const own = await screen.findByTestId('catalog-own-price-k1');
    await userEvent.clear(own);
    await userEvent.type(own, '16');
    await userEvent.click(screen.getByTestId('catalog-own-price-k1-save'));
    await waitFor(() => expect(bodyOf('/quoting/catalog/items/k1', 'PATCH')).toEqual({ listPrice: 16, currency: 'RON' }));
    await userEvent.click(screen.getByTestId('catalog-confirm-h2'));
    await waitFor(() => expect(bodyOf('/quoting/catalog/selections/h2', 'PUT')).toEqual({ confirmPrice: true }));
  });

  it('angajatul fara costuri: nicio coloana de pret, nimic de schimbat, fara catalogul comun si fara fisiere', async () => {
    catalogHandler(false);
    renderWith(<CatalogSettings access={access({ viewCosts: false, manageCatalog: false })} canEdit={false} />);
    await screen.findByTestId('catalog-items');
    expect(screen.getByTestId('catalog-no-costs')).toBeInTheDocument();
    expect(screen.queryByTestId('catalog-own-price-h1')).toBeNull();
    expect(screen.queryByText(ro.Quoting.catalogPage.items.listPrice)).toBeNull();
    expect(screen.queryByRole('tab', { name: ro.Quoting.catalogPage.tabs.search })).toBeNull();
    expect(screen.queryByRole('tab', { name: ro.Quoting.catalogPage.tabs.transfer })).toBeNull();
    for (const s of screen.getAllByRole('switch')) expect(s).toBeDisabled();
  });

  it('rolurile: doar articolele folosite din grupa rolului; „Automat” sterge implicitul', async () => {
    catalogHandler();
    renderWith(<CatalogSettings access={access()} canEdit />);
    await userEvent.click(await screen.findByRole('tab', { name: ro.Quoting.catalogPage.tabs.roles }));
    const sel = await screen.findByTestId('role-select-HINGE');
    expect(sel).toHaveValue('h1');
    const values = within(sel).getAllByRole('option').map((o) => (o as HTMLOptionElement).value);
    expect(values).toEqual(['', 'h1', 'h2', 'k1']);
    await userEvent.selectOptions(sel, '');
    await waitFor(() => expect(calls.some((c) => c.path === '/quoting/catalog/role-defaults/HINGE' && c.init?.method === 'DELETE')).toBe(true));
    await userEvent.selectOptions(sel, 'k1');
    await waitFor(() => expect(bodyOf('/quoting/catalog/role-defaults/HINGE', 'PUT')).toEqual({ companyItemId: 'k1' }));
  });

  it('roleCandidates: articolele oprite si cele din alta grupa nu se ofera', () => {
    const items = overview(true).items;
    expect(roleCandidates({ code: 'HINGE', group: 'HARDWARE' }, items).map((i) => i.rowId)).toEqual(['h1', 'h2', 'k1']);
    expect(roleCandidates({ code: 'CARCASS_SHEET', group: 'SHEET' }, items)).toEqual([]);
  });

  it('importul: previzualizarea arata diferentele; „Aplica” trimite lotul; un lot invechit cere fisierul din nou', async () => {
    let applyStale = false;
    catalogHandler(true, (path, init) => {
      if (path === '/quoting/catalog/imports' && init?.method === 'POST')
        return {
          id: 'b1',
          status: 'PREVIEW',
          summary: { rows: 2, create: 0, update: 1, unchanged: 1, error: 0, priceChanges: 1 },
          diff: [
            { rowNo: 2, action: 'UPDATE', target: 'SELECTION', key: { supplierName: 'Furnizor de probă', supplierCode: 'H2' }, changes: ['price'], before: { price: 10.8, currency: 'RON' }, after: { nameRo: 'Articol h2', listPrice: 11.88, currency: 'RON' }, errors: [] },
            { rowNo: 3, action: 'UNCHANGED', target: 'SELECTION', key: { supplierName: 'Furnizor de probă', supplierCode: 'H1' }, changes: [], before: { price: 12, currency: 'RON' }, after: { nameRo: 'Articol h1', listPrice: 12, currency: 'RON' }, errors: [] },
          ],
        };
      if (path === '/quoting/catalog/imports/b1/apply') return applyStale ? new ApiError('CATALOG_IMPORT_STALE' as never, 409, 'stale') : { id: 'b1', status: 'APPLIED', count: 1 };
      return undefined;
    });
    renderWith(<CatalogSettings access={access()} canEdit />);
    await userEvent.click(await screen.findByRole('tab', { name: ro.Quoting.catalogPage.tabs.transfer }));
    const csv = 'supplierName;supplierCode;nameRo;nameEn;roleCode;group;unit;listPrice;currency;sourceUrl;priceCheckedAt;isActive\nFurnizor de probă;H2;Articol h2;;HINGE;HARDWARE;PIECE;10;RON;;;true\n';
    const file = new File([csv], 'preturi.csv', { type: 'text/csv' });
    fireEvent.change(screen.getByTestId('catalog-import-file'), { target: { files: [file] } });
    const preview = await screen.findByTestId('catalog-import-preview');
    expect(bodyOf('/quoting/catalog/imports', 'POST')).toEqual({ csv, fileName: 'preturi.csv' });
    // implicit doar randurile cu schimbari
    expect(within(screen.getByTestId('catalog-import-diff')).getAllByRole('row')).toHaveLength(2);
    expect(within(preview).getByText(ro.Quoting.catalogPage.transfer.change.price)).toBeInTheDocument();
    // preturile cu virgula zecimala in romana
    expect(within(preview).getByText('10,80 RON')).toBeInTheDocument();
    expect(within(preview).getByText('11,88 RON')).toBeInTheDocument();
    await userEvent.click(screen.getByTestId('catalog-import-apply'));
    await screen.findByTestId('catalog-transfer-message');
    expect(calls.some((c) => c.path === '/quoting/catalog/imports/b1/apply')).toBe(true);
    expect(screen.queryByTestId('catalog-import-preview')).toBeNull();

    applyStale = true;
    fireEvent.change(screen.getByTestId('catalog-import-file'), { target: { files: [file] } });
    await screen.findByTestId('catalog-import-preview');
    await userEvent.click(screen.getByTestId('catalog-import-apply'));
    expect(await screen.findByText(ro.Quoting.catalogPage.transfer.stale)).toBeInTheDocument();
  });

  it('un fisier .csv cu BOM se trimite fara BOM; un .xlsx stricat da mesajul lui', async () => {
    const csv = await importFileToCsv(new File(['\uFEFFa;b\n1;2\n'], 'x.csv'));
    expect(csv.startsWith('a;b')).toBe(true);
    await expect(importFileToCsv(new File(['nu e zip'], 'x.xlsx'))).rejects.toMatchObject({ reason: 'NOT_XLSX' });
  });
});

/* ------------------------------ sabloanele ------------------------------ */
const tpl = {
  id: 't1',
  name: 'Bucătărie de probă',
  roomType: 'bucatarie',
  roomOptions: { cornisa: true, cornisaMembri: ['a', 'zz'], inventat: 1 },
  cabinets: [
    { id: 'a', tip: 'buc_baza', latime: 600, inaltime: 720, adancime: 560, cantitate: 1, materialCorp: 'm1', pret: 999 },
    { id: 'b', tip: 'tip_inexistent', latime: 400 },
  ],
  createdAt: '2026-12-01T00:00:00Z',
};

describe('TemplatesSettings (OR-4 2c)', () => {
  it('inputFrom curata ca la aplicare: fara materiale si campuri straine, tipul necunoscut devine personalizat, listele taiate', () => {
    const input = inputFrom(editingFrom(tpl as never));
    expect(input.cabinets).toHaveLength(2);
    expect(input.cabinets[0]).not.toHaveProperty('materialCorp');
    expect(input.cabinets[0]).not.toHaveProperty('pret');
    expect(input.cabinets[0]).not.toHaveProperty('cameraId');
    expect(input.cabinets[0]!.id).toBe('a');
    expect(input.cabinets[1]!.tip).toBe('custom');
    expect(input.roomOptions).toEqual({ cornisa: true, cornisaMembri: ['a'] });
  });

  it('editarea: cotele schimbate si un corp scos se trimit prin PATCH, curatate', async () => {
    handler = (path) => (path === '/quoting/templates' ? [tpl] : { id: 't1' });
    renderWith(<TemplatesSettings access={access()} canEdit />);
    await userEvent.click(await screen.findByTestId('template-edit-t1'));
    const editor = screen.getByTestId('template-editor');
    const width = within(editor).getByLabelText(`${ro.Quoting.templatesPage.width} 1`);
    await userEvent.clear(width);
    await userEvent.type(width, '800');
    await userEvent.click(within(editor).getByLabelText(ro.Quoting.templatesPage.removeCabinet.replace('{n}', '2')));
    await userEvent.click(screen.getByTestId('template-save'));
    await waitFor(() => expect(bodyOf('/quoting/templates/t1', 'PATCH')).toBeDefined());
    const body = bodyOf('/quoting/templates/t1', 'PATCH');
    expect(body.cabinets).toHaveLength(1);
    expect(body.cabinets[0]).toMatchObject({ id: 'a', tip: 'buc_baza', latime: 800 });
    expect(body.roomOptions).toEqual({ cornisa: true, cornisaMembri: ['a'] });
  });

  it('un sablon nou: cere nume si macar un corp; seria de latimi adauga corpurile', async () => {
    handler = (path) => (path === '/quoting/templates' ? [] : { id: 'n1' });
    renderWith(<TemplatesSettings access={access()} canEdit />);
    await userEvent.click(await screen.findByTestId('template-new'));
    await userEvent.click(screen.getByTestId('template-save'));
    expect(screen.getByTestId('template-error')).toHaveTextContent(ro.Quoting.templatesPage.nameRequired);
    await userEvent.type(screen.getByTestId('template-name'), 'Hol mic');
    await userEvent.selectOptions(screen.getByTestId('template-room-type'), 'hol');
    await userEvent.type(screen.getByTestId('template-series'), '600 800');
    await userEvent.click(screen.getByTestId('template-add'));
    expect(screen.getAllByTestId('template-cabinet-row')).toHaveLength(2);
    await userEvent.click(screen.getByTestId('template-save'));
    await waitFor(() => expect(bodyOf('/quoting/templates', 'POST')).toBeDefined());
    const body = bodyOf('/quoting/templates', 'POST');
    expect(body).toMatchObject({ name: 'Hol mic', roomType: 'hol' });
    expect(body.cabinets.map((c: { latime: number }) => c.latime)).toEqual([600, 800]);
  });

  it('o cota invalida opreste salvarea (nu pleaca in tacere ultima valoare buna)', async () => {
    handler = (path) => (path === '/quoting/templates' ? [tpl] : { id: 't1' });
    renderWith(<TemplatesSettings access={access()} canEdit />);
    await userEvent.click(await screen.findByTestId('template-edit-t1'));
    const editor = screen.getByTestId('template-editor');
    const width = within(editor).getByLabelText(`${ro.Quoting.templatesPage.width} 1`);
    await userEvent.clear(width);
    await userEvent.type(width, '80x');
    await userEvent.click(screen.getByTestId('template-save'));
    expect(screen.getByTestId('template-error')).toHaveTextContent(ro.Quoting.templatesPage.invalidDims);
    expect(bodyOf('/quoting/templates/t1', 'PATCH')).toBeUndefined();
    await userEvent.clear(width);
    await userEvent.type(width, '800');
    await userEvent.click(screen.getByTestId('template-save'));
    await waitFor(() => expect(bodyOf('/quoting/templates/t1', 'PATCH')).toBeDefined());
    expect(bodyOf('/quoting/templates/t1', 'PATCH').cabinets[0].latime).toBe(800);
  });

  it('blatul pe placa intreaga are trei stari: dupa regula (lipsa), da, nu', async () => {
    const cuNu = { ...tpl, roomOptions: { ...(tpl.roomOptions as object), blatPlacaIntreaga: false } };
    handler = (path) => (path === '/quoting/templates' ? [cuNu] : { id: 't1' });
    renderWith(<TemplatesSettings access={access()} canEdit />);
    await userEvent.click(await screen.findByTestId('template-edit-t1'));
    const sel = screen.getByTestId('template-opt-blatPlacaIntreaga') as HTMLSelectElement;
    expect(sel.value).toBe('no');
    await userEvent.selectOptions(sel, 'rule');
    await userEvent.click(screen.getByTestId('template-save'));
    await waitFor(() => expect(bodyOf('/quoting/templates/t1', 'PATCH')).toBeDefined());
    expect(bodyOf('/quoting/templates/t1', 'PATCH').roomOptions).not.toHaveProperty('blatPlacaIntreaga');
  });

  it('stergerea cere confirmare si arhiveaza; fara drept de editare: niciun buton', async () => {
    handler = (path) => (path === '/quoting/templates' ? [tpl] : { ok: true });
    renderWith(<TemplatesSettings access={access()} canEdit />);
    await userEvent.click(await screen.findByTestId('template-delete-t1'));
    await userEvent.click(await screen.findByTestId('template-delete-confirm'));
    await waitFor(() => expect(calls.some((c) => c.path === '/quoting/templates/t1/archive' && c.init?.method === 'POST')).toBe(true));
  });

  it('doar citire: lista se vede, fara creare, editare sau stergere', async () => {
    handler = (path) => (path === '/quoting/templates' ? [tpl] : {});
    renderWith(<TemplatesSettings access={access({ manageCatalog: false })} canEdit={false} />);
    expect(await screen.findByTestId('template-card-t1')).toBeInTheDocument();
    expect(screen.queryByTestId('template-new')).toBeNull();
    expect(screen.queryByTestId('template-edit-t1')).toBeNull();
    expect(screen.queryByTestId('template-delete-t1')).toBeNull();
  });
});
