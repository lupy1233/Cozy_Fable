import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdminAiPackage } from '@/hooks/use-admin';
import { ApiError } from '@/lib/api';
import ro from '../../../../../messages/ro.json';
import AdminSettingsPage from '../page';

// D-OR-41: pachetele de mesaje AI din Setari, pe pagina intreaga; doar raspunsurile serverului sunt inventate.
vi.mock('@/i18n/routing', () => ({ Link: () => null }));
const api = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api', async (orig) => ({ ...(await orig<typeof import('@/lib/api')>()), api }));

const t = ro.Admin.settings;
const EDIT = t.aiPacks.edit;
const { scrollIntoView } = Element.prototype; // jsdom nu il are
let packs: AdminAiPackage[];
let settings: { key: string; value: string }[];
let refuse: ApiError | null;
let aiConfigured: boolean | undefined;

const pack = (messages: number, priceRon: number, isActive: boolean): AdminAiPackage => ({ id: `p${messages}`, messages, priceRon, isActive });
const writes = () => api.mock.calls.filter(([, init]) => init?.method).map(([path, init]) => [init.method, path, JSON.parse(init.body)]);

async function open(hash = '#subscriptions') {
  window.location.hash = hash;
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <NextIntlClientProvider locale="ro" messages={ro} timeZone="Europe/Bucharest">
        <AdminSettingsPage />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  await waitFor(() => expect(document.querySelectorAll('#aiPackages tbody tr')).toHaveLength(packs.length));
}
const block = () => within(document.getElementById('aiPackages') as HTMLElement);
const rows = () => [...document.querySelectorAll('#aiPackages tbody tr')].map((tr) => [...tr.querySelectorAll('td')].map((td) => td.textContent));
const edit = () => {
  fireEvent.click(block().getByRole('button', { name: EDIT }));
  return within(screen.getByRole('dialog', { name: t.sections.aiPackages.title }));
};
// grupul unui pachet din fereastra
const group = (dialog: ReturnType<typeof within>, name: string) => within(dialog.getByRole('group', { name }));
const type = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } });

describe('Setari → pachetele de mesaje AI', () => {
  beforeEach(() => {
    window.scrollTo = () => undefined;
    packs = [pack(50, 100, false), pack(150, 250, true), pack(400, 500, true)];
    settings = [{ key: 'ai_sketch_read_messages', value: '3' }];
    refuse = null;
    aiConfigured = true;
    api.mockReset();
    api.mockImplementation(async (path: string, init?: { method: string; body: string }) => {
      if (init) {
        if (refuse) throw refuse;
        const [, id] = /^\/admin\/ai-message-packages\/(.+)$/.exec(path) ?? [];
        packs = packs.map((p) => (p.id === id ? { ...p, ...JSON.parse(init.body) } : p));
        return packs.find((p) => p.id === id) ?? {};
      }
      if (path === '/admin/ai-message-packages') return packs;
      if (path === '/admin/settings') return settings;
      return path === '/admin/billing/readiness' ? { ready: true, problems: [], aiConfigured } : [];
    });
  });

  afterEach(() => {
    Element.prototype.scrollIntoView = scrollIntoView;
  });

  it('arata marimea, pretul, pretul pe mesaj si starea fiecarui pachet, apoi cat ia o citire', async () => {
    await open();
    expect(rows()).toEqual([
      ['50 de mesaje', '100 lei', '2,00 lei', 'Oprit'],
      ['150 de mesaje', '250 lei', '1,67 lei', 'În vânzare'],
      ['400 de mesaje', '500 lei', '1,25 lei', 'În vânzare'],
    ]);
    expect(block().getByText('Citirea unei schițe și propunerea din cerere iau câte 3 mesaje. Un mesaj în chatul 3D ia mereu 1.')).toBeInTheDocument();
    expect(block().queryByText(t.aiPacks.allOff)).toBeNull();
  });

  it('cu toate pachetele oprite spune ca firmele nu vad nimic', async () => {
    packs = packs.map((p) => ({ ...p, isActive: false }));
    await open();
    expect(block().getByText(t.aiPacks.allOff)).toBeInTheDocument();
  });

  it('sub campul citirii scrie ca schimbarea se aplica si mesajelor deja cumparate', async () => {
    Element.prototype.scrollIntoView = () => undefined;
    await open('#s-ai_sketch_read_messages');
    const dialog = within(await screen.findByRole('dialog'));
    expect(dialog.getByText(/O schimbare se aplică și mesajelor pe care firmele le au deja\.$/)).toBeInTheDocument();
  });

  it.each([[false, 1], [true, 0], [undefined, 0]])('AI-ul platformei (pornit = %s): spune ca firmele nu pot cumpara doar cand e sigur oprit', async (on, times) => {
    aiConfigured = on;
    await open();
    await waitFor(() => expect(block().queryAllByText(t.aiPacks.aiOff)).toHaveLength(times));
  });

  it('trei schimbari la un singur pachet se numara trei si dupa salvare', async () => {
    await open();
    const pack50 = group(edit(), 'Pachet de 50 de mesaje AI');
    type(pack50.getByLabelText(t.aiPacks.messages), '60');
    type(pack50.getByLabelText(t.fields.packagePrice), '110');
    fireEvent.click(pack50.getByRole('checkbox', { name: t.packs.active }));
    fireEvent.click(screen.getByRole('button', { name: t.apply }));
    fireEvent.click(screen.getByRole('button', { name: t.saveChanges }));
    fireEvent.click(screen.getByRole('button', { name: 'Salvează 3 modificări' }));
    expect(await screen.findByRole('dialog', { name: t.resultOkTitle })).toHaveTextContent('3 modificări au fost salvate.');
    expect(writes()).toEqual([['PATCH', '/admin/ai-message-packages/p50', { messages: 60, priceRon: 110, isActive: true }]]);
  });

  it('cu modificari nesalvate, o legatura spre alta pagina intreaba intai; „Raman aici” le pastreaza', async () => {
    await open();
    const followed = vi.fn((e: Event) => e.preventDefault());
    const away = document.body.appendChild(Object.assign(document.createElement('a'), { href: '/ro/admin/payments' }));
    away.addEventListener('click', followed);
    const dialog = edit();
    type(group(dialog, 'Pachet de 150 de mesaje AI').getByLabelText(t.fields.packagePrice), '240');
    fireEvent.click(dialog.getByRole('button', { name: t.apply }));
    fireEvent.click(away);
    const ask = () => within(screen.getByRole('dialog', { name: t.leave.title }));
    expect(ask().getByText('O modificare nu e salvată. Dacă pleci acum, se pierde.')).toBeInTheDocument();
    fireEvent.click(ask().getByRole('button', { name: t.leave.stay }));
    expect(followed).not.toHaveBeenCalled();
    expect(rows()[1][1]).toBe('240 leiAnterior 250 lei');
    fireEvent.click(away);
    fireEvent.click(ask().getByRole('button', { name: t.leave.confirm }));
    expect(followed).toHaveBeenCalledTimes(1);
    away.remove();
  });

  it('pretul si punerea in vanzare trec prin fereastra, bara de jos si confirmare; pe server pleaca doar ce s-a schimbat', async () => {
    await open();
    const dialog = edit();
    type(group(dialog, 'Pachet de 150 de mesaje AI').getByLabelText(t.fields.packagePrice), '240');
    expect(group(dialog, 'Pachet de 150 de mesaje AI').getByRole('checkbox', { name: t.packs.active })).toHaveAccessibleDescription('1,60 lei pe mesaj');
    fireEvent.click(group(dialog, 'Pachet de 50 de mesaje AI').getByRole('checkbox', { name: t.packs.active }));
    fireEvent.click(dialog.getByRole('button', { name: t.apply }));
    expect(writes()).toEqual([]);
    // cardul arata valorile noi, cu cele salvate dedesubt
    expect(rows()[0][3]).toBe('În vânzareAnterior Oprit');
    expect(rows()[1][1]).toBe('240 leiAnterior 250 lei');

    fireEvent.click(screen.getByRole('button', { name: t.saveChanges }));
    const review = within(screen.getByRole('dialog', { name: t.confirmTitle }));
    expect(review.getByText('Pachet de 50 de mesaje AI · Stare').closest('.adm-pair')).toHaveTextContent(/Oprit →\s*devine În vânzare$/);
    expect(review.getByText('Pachet de 150 de mesaje AI · Preț fără TVA').closest('.adm-pair')).toHaveTextContent(/250 lei →\s*devine 240 lei$/);
    fireEvent.click(review.getByRole('button', { name: 'Salvează 2 modificări' }));
    await screen.findByRole('dialog', { name: t.resultOkTitle });
    expect(writes()).toEqual([
      ['PATCH', '/admin/ai-message-packages/p50', { isActive: true }],
      ['PATCH', '/admin/ai-message-packages/p150', { priceRon: 240 }],
    ]);
    expect(rows()[1][1]).toBe('240 lei');
    expect(screen.queryByRole('button', { name: t.saveChanges })).toBeNull();
  });

  it('legatura din cautare deschide fereastra la setarea citirii; limitele ei si un numar gresit opresc aplicarea', async () => {
    const shown: Element[] = [];
    Element.prototype.scrollIntoView = function reveal() {
      shown.push(this);
    };
    await open('#s-ai_sketch_read_messages');
    const dialog = within(await screen.findByRole('dialog', { name: t.sections.aiPackages.title }));
    const apply = dialog.getByRole('button', { name: t.apply });
    const read = await dialog.findByLabelText(t.items.ai_sketch_read_messages.label);
    expect(shown.some((el) => el.contains(read))).toBe(true);
    type(read, '51');
    expect(dialog.getByText('Valoarea trebuie să fie între 1 și 50.')).toBeInTheDocument();
    expect(apply).toBeDisabled();
    type(read, '5');
    expect(apply).toBeEnabled();
    const size = group(dialog, 'Pachet de 400 de mesaje AI').getByLabelText(t.aiPacks.messages);
    type(size, '1,5');
    expect(dialog.getByText(t.problems.integer)).toBeInTheDocument();
    expect(apply).toBeDisabled();
  });

  it('un pachet mare mai scump pe mesaj da o avertizare, dar se poate salva', async () => {
    await open();
    expect(block().queryByRole('status')).toBeNull();
    const dialog = edit();
    type(group(dialog, 'Pachet de 400 de mesaje AI').getByLabelText(t.fields.packagePrice), '800');
    const warning = 'Pachetul de 400 de mesaje AI costă 2,00 lei pe mesaj, mai mult decât cel de 150, unde un mesaj costă 1,67 lei.';
    expect(dialog.getByRole('status')).toHaveTextContent(warning);
    expect(dialog.getByRole('button', { name: t.apply })).toBeEnabled();
    fireEvent.click(dialog.getByRole('button', { name: t.apply }));
    expect(block().getByRole('status')).toHaveTextContent(warning);
    expect(screen.getByRole('button', { name: t.saveChanges })).toBeEnabled();
  });

  it('doua pachete la fel de mari, cu preturi diferite: cel scump primeste avertizarea', async () => {
    packs = [pack(50, 100, true), pack(150, 250, true)];
    await open();
    type(group(edit(), 'Pachet de 50 de mesaje AI').getByLabelText(t.aiPacks.messages), '150');
    expect(screen.getByRole('status')).toHaveTextContent('Pachetul de 150 de mesaje AI costă 1,67 lei pe mesaj, mai mult decât cel de 150, unde un mesaj costă 0,67 lei.');
  });

  it('pachetul oprit nu se compara cu cele in vanzare; cat timp toate sunt oprite se compara toate', async () => {
    // cel de 50 ar fi mai ieftin pe mesaj, dar firma nu il vede
    packs = [pack(50, 10, false), pack(150, 250, true), pack(400, 500, true)];
    await open();
    expect(block().queryByRole('status')).toBeNull();
    const dialog = edit();
    for (const name of ['Pachet de 150 de mesaje AI', 'Pachet de 400 de mesaje AI']) fireEvent.click(group(dialog, name).getByRole('checkbox'));
    expect(within(dialog.getByRole('status')).getAllByText(/^Pachetul de \d+ de mesaje AI costă/)).toHaveLength(2);
  });

  it('un refuz al serverului ramane la vedere, langa pachete', async () => {
    refuse = new ApiError('NOT_FOUND', 404, 'gone');
    await open();
    const dialog = edit();
    type(group(dialog, 'Pachet de 150 de mesaje AI').getByLabelText(t.aiPacks.messages), '160');
    fireEvent.click(dialog.getByRole('button', { name: t.apply }));
    fireEvent.click(screen.getByRole('button', { name: t.saveChanges }));
    fireEvent.click(screen.getByRole('button', { name: 'Salvează 1 modificare' }));
    await screen.findByRole('dialog', { name: t.resultPartialTitle });
    fireEvent.click(screen.getAllByRole('button', { name: t.close }).slice(-1)[0]);
    expect(block().getByRole('alert')).toHaveTextContent(t.errors.NOT_FOUND);
    expect(rows()[1][0]).toBe('160 de mesajeAnterior 150 de mesaje');
  });
});
