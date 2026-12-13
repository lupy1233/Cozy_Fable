import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { QuotingDraft } from '@marketplace/shared';
import { MAX_DRAFT_CABINETS, MAX_DRAFT_ROOMS } from '@/lib/quoting/series-templates';
import type { QuotingTemplateDto } from '@/lib/quoting/types';
import { newCabinet } from '@/lib/quoting/workspace-model';
import ro from '../../../../messages/ro.json';
import { SeriesInput, TemplatesMenu } from './quick-add';

// OR-4 etapa 2a — seria de latimi si meniul sabloanelor (adaugarea rapida din aplicatia veche)
const templatesState = vi.hoisted(() => ({ value: { data: [] as unknown[], isPending: false, isError: false, error: null as unknown }, enabled: [] as boolean[] }));
const createMutate = vi.hoisted(() => vi.fn());
vi.mock('@/hooks/use-quoting-settings', () => ({ useCreateTemplate: () => ({ mutate: createMutate, isPending: false }) }));
vi.mock('@/hooks/use-quoting', async (orig) => ({
  ...(await orig<typeof import('@/hooks/use-quoting')>()),
  useQuotingTemplates: (enabled: boolean) => {
    templatesState.enabled.push(enabled);
    return templatesState.value;
  },
}));

const wrap = ({ children }: { children: ReactNode }) => (
  <NextIntlClientProvider locale="ro" messages={ro} timeZone="Europe/Bucharest">
    {children}
  </NextIntlClientProvider>
);
const empty: QuotingDraft = { camere: [], corpuri: [], extra: [], ajustari: {} };
const nearlyFull = (left: number) => ({ ...empty, corpuri: Array.from({ length: MAX_DRAFT_CABINETS - left }, (_, i) => newCabinet('buc_baza', `k${i}`)) }) as QuotingDraft;

beforeEach(() => {
  templatesState.value = { data: [], isPending: false, isError: false, error: null };
  templatesState.enabled.length = 0;
});

describe('SeriesInput', () => {
  it('„600 600 800” + Enter → trei latimi, campul se goleste; anuntul pentru cititorul de ecran', async () => {
    const onAdd = vi.fn();
    render(<SeriesInput draft={empty} disabled={false} onAdd={onAdd} />, { wrapper: wrap });
    const input = screen.getByTestId('series-input') as HTMLInputElement;
    await userEvent.type(input, '600 600 800{Enter}');
    expect(onAdd).toHaveBeenCalledWith([600, 600, 800]);
    expect(input.value).toBe('');
    expect(screen.getByRole('status').textContent).toBe('Am adăugat 3 corpuri');
  });

  it('o eroare: nimic nu se adauga, motivul pe cod, in limba paginii; Esc goleste campul si erorile', async () => {
    const onAdd = vi.fn();
    render(<SeriesInput draft={empty} disabled={false} onAdd={onAdd} />, { wrapper: wrap });
    const input = screen.getByTestId('series-input') as HTMLInputElement;
    await userEvent.type(input, '600 abc 50{Enter}');
    expect(onAdd).not.toHaveBeenCalled();
    const errors = screen.getByTestId('series-errors');
    expect(errors.textContent).toContain('„abc” nu e o lățime');
    expect(errors.textContent).toContain('Lățimea 50 mm e în afara intervalului 100–3000 mm.');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    const outer = vi.fn();
    document.addEventListener('keydown', outer);
    fireEvent.keyDown(input, { key: 'Escape' });
    document.removeEventListener('keydown', outer);
    expect(input.value).toBe('');
    expect(screen.queryByTestId('series-errors')).toBeNull();
    // Esc folosit de camp nu ajunge la scurtatura globala
    expect(outer).not.toHaveBeenCalled();
  });

  it('proiectul aproape plin: spune cate mai incap, nu adauga', async () => {
    const onAdd = vi.fn();
    render(<SeriesInput draft={nearlyFull(2)} disabled={false} onAdd={onAdd} />, { wrapper: wrap });
    await userEvent.type(screen.getByTestId('series-input'), '3x600{Enter}');
    expect(onAdd).not.toHaveBeenCalled();
    expect(screen.getByTestId('series-errors').textContent).toBe('În proiect mai încap doar 2 corpuri (cel mult 1000).');
  });

  it('runda 2 2a: tipului îi trebuie o cameră nouă, iar proiectul are toate cele 50: nu adaugă, spune de ce', async () => {
    const rooms = { ...empty, camere: Array.from({ length: MAX_DRAFT_ROOMS }, (_, i) => ({ id: `r${i}`, tip: 'dormitor' })) } as QuotingDraft;
    const onAdd = vi.fn();
    const { unmount } = render(<SeriesInput draft={rooms} tip="buc_baza" disabled={false} onAdd={onAdd} />, { wrapper: wrap });
    await userEvent.type(screen.getByTestId('series-input'), '600 600{Enter}');
    expect(onAdd).not.toHaveBeenCalled();
    expect(screen.getByTestId('series-errors').textContent).toBe('Proiectul are deja 50 de camere, cât se poate salva.');
    unmount();
    // corpurile de dormitor au camera lor: intra
    render(<SeriesInput draft={rooms} tip="dor_dulap" disabled={false} onAdd={onAdd} />, { wrapper: wrap });
    await userEvent.type(screen.getByTestId('series-input'), '600 600{Enter}');
    expect(onAdd).toHaveBeenCalledWith([600, 600]);
  });

  it('doar citire: campul e oprit', () => {
    render(<SeriesInput draft={empty} disabled onAdd={vi.fn()} />, { wrapper: wrap });
    expect((screen.getByTestId('series-input') as HTMLInputElement).disabled).toBe(true);
  });
});

describe('TemplatesMenu', () => {
  const tpl = (id: string, cabinets: unknown[], name = 'Bucătărie mică'): QuotingTemplateDto => ({ id, name, roomType: 'bucatarie', roomOptions: {}, cabinets, createdAt: 'x' });

  it('se incarca doar la deschidere; un sablon se adauga cu un clic, meniul se inchide', async () => {
    const t1 = tpl('t1', [{ id: 'a', tip: 'buc_baza' }, { id: 'b', tip: 'buc_suspendat' }]);
    templatesState.value = { data: [t1], isPending: false, isError: false, error: null };
    const onApply = vi.fn();
    render(<TemplatesMenu draft={empty} disabled={false} onApply={onApply} />, { wrapper: wrap });
    expect(templatesState.enabled.every((e) => e === false)).toBe(true);
    await userEvent.click(screen.getByTestId('templates-open'));
    expect(templatesState.enabled.at(-1)).toBe(true);
    const row = screen.getByTestId('template-row');
    expect(row.textContent).toContain('Bucătărie mică');
    expect(row.textContent).toContain('2 corpuri');
    await userEvent.click(screen.getByRole('button', { name: 'Adaugă șablonul Bucătărie mică ca o cameră nouă' }));
    expect(onApply).toHaveBeenCalledWith(t1);
    expect(screen.queryByTestId('templates-menu')).toBeNull();
  });

  it('un sablon care nu incape e oprit, cu motivul; fara sabloane, mesajul gol; doar citire: butonul oprit', async () => {
    templatesState.value = { data: [tpl('t1', [{}, {}, {}])], isPending: false, isError: false, error: null };
    const { unmount } = render(<TemplatesMenu draft={nearlyFull(2)} disabled={false} onApply={vi.fn()} />, { wrapper: wrap });
    await userEvent.click(screen.getByTestId('templates-open'));
    expect((screen.getByTestId('template-apply') as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByTestId('template-row').textContent).toContain('mai încap doar 2 corpuri');
    unmount();
    templatesState.value = { data: [], isPending: false, isError: false, error: null };
    const second = render(<TemplatesMenu draft={empty} disabled={false} onApply={vi.fn()} />, { wrapper: wrap });
    await userEvent.click(screen.getByTestId('templates-open'));
    expect(screen.getByTestId('templates-empty').textContent).toBe('Firma nu are încă șabloane de cameră.');
    second.unmount();
    render(<TemplatesMenu draft={empty} disabled onApply={vi.fn()} />, { wrapper: wrap });
    expect((screen.getByTestId('templates-open') as HTMLButtonElement).disabled).toBe(true);
  });

  it('runda 1 2a: optiunile camerei sablonului (cornisa, banda LED) se vad pe rand, inainte de adaugare; fara optiuni, nimic', async () => {
    const cu = { ...tpl('t1', [{ id: 'a', tip: 'buc_suspendat' }]), roomOptions: { cornisa: true, bandouLed: true, blatPlacaIntreaga: false, cornisaMembri: ['a'] } };
    const fara = { ...tpl('t2', [{ id: 'b', tip: 'buc_baza' }], 'Simplu') };
    templatesState.value = { data: [cu, fara], isPending: false, isError: false, error: null };
    render(<TemplatesMenu draft={empty} disabled={false} onApply={vi.fn()} />, { wrapper: wrap });
    await userEvent.click(screen.getByTestId('templates-open'));
    const opts = screen.getAllByTestId('template-room-options');
    expect(opts).toHaveLength(1);
    expect(opts[0].textContent).toBe(' · cu cornișă, bandou LED');
  });
});

// OR-4 2c — „Salveaza camera ca sablon”: doar cu permisiunea, corpurile camerei curatate, fara materialele proiectului
describe('TemplatesMenu — salvarea camerei ca sablon', () => {
  const withRoom = (): QuotingDraft => {
    const a = { ...newCabinet('buc_baza', 'a1'), cameraId: 'r1', materialCorp: 'mat-1' };
    const b = { ...newCabinet('buc_sertare', 'b1'), cameraId: 'r2' };
    return { ...empty, camere: [{ id: 'r1', tip: 'bucatarie', nume: 'Bucătăria mare', optiuni: { cornisa: true, cornisaMembri: ['a1', 'x'] } }, { id: 'r2', tip: 'hol' }, { id: 'r3', tip: 'baie' }], corpuri: [a, b] } as QuotingDraft;
  };

  it('fara permisiune: nu apare', async () => {
    render(<TemplatesMenu draft={withRoom()} disabled={false} onApply={vi.fn()} />, { wrapper: wrap });
    await userEvent.click(screen.getByTestId('templates-open'));
    expect(screen.queryByTestId('template-save-room')).toBeNull();
  });

  it('cu permisiune: doar camerele cu corpuri; trimite sablonul curatat cu numele scris', async () => {
    createMutate.mockReset();
    render(<TemplatesMenu draft={withRoom()} disabled={false} onApply={vi.fn()} canSave />, { wrapper: wrap });
    await userEvent.click(screen.getByTestId('templates-open'));
    const select = screen.getByTestId('template-save-room-select') as HTMLSelectElement;
    expect(Array.from(select.options).map((o) => o.value)).toEqual(['r1', 'r2']);
    await userEvent.type(screen.getByTestId('template-save-name'), 'Bucătărie standard');
    await userEvent.click(screen.getByTestId('template-save-room-go'));
    expect(createMutate).toHaveBeenCalledTimes(1);
    const input = createMutate.mock.calls[0][0];
    expect(input).toMatchObject({ name: 'Bucătărie standard', roomType: 'bucatarie', roomOptions: { cornisa: true, cornisaMembri: ['a1'] } });
    expect(input.cabinets).toHaveLength(1);
    expect(input.cabinets[0]).toMatchObject({ id: 'a1', tip: 'buc_baza' });
    expect(input.cabinets[0]).not.toHaveProperty('materialCorp');
    expect(input.cabinets[0]).not.toHaveProperty('cameraId');
  });
});
