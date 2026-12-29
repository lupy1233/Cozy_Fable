import { render, screen, within } from '@testing-library/react';
import type { ClientFulfillmentDto } from '@marketplace/shared';
import { NextIntlClientProvider } from 'next-intl';
import type { ComponentProps } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ro from '@/messages/ro.json';
import { OrderSummary } from './order-summary';

const order = {
  requestId: 'req-1',
  acceptedAt: '2026-12-08T08:00:00Z',
  deliveredAt: null,
  completedAt: null,
  autoCompleteAt: null,
  company: { name: 'Firma de probă' },
  contact: { name: 'Persoana de probă', email: 'contact@example.test', phone: '+40 700 000 001' },
  stages: [
    { stage: 'MEASUREMENTS', done: true, completedAt: '2026-12-11T08:00:00Z' },
    { stage: 'CONTRACT', done: true, completedAt: '2026-12-13T08:00:00Z' },
    { stage: 'PRODUCTION', done: false, completedAt: null },
    { stage: 'INSTALLATION', done: false, completedAt: null },
  ],
} as unknown as ClientFulfillmentDto;

function show(props: Partial<ComponentProps<typeof OrderSummary>> = {}) {
  return render(
    <NextIntlClientProvider locale="ro" messages={ro} timeZone="Europe/Bucharest">
      <OrderSummary order={order} {...props} />
    </NextIntlClientProvider>,
  );
}
const steps = () => within(screen.getByRole('list')).getAllByRole('listitem').map((li) => li.textContent ?? '');

beforeEach(() => vi.useFakeTimers({ now: new Date('2026-12-28T10:00:00Z'), toFake: ['Date'] }));
afterEach(() => vi.useRealTimers());

describe('OrderSummary', () => {
  it('etapele bifate au data, celelalte spun ca nu sunt bifate; livrarea din oferta e capatul drumului', () => {
    show({ deliveryDate: '2027-01-15' });
    const list = steps();
    expect(list).toHaveLength(5);
    expect(list[0]).toContain('11 decembrie');
    expect(list[2]).toContain(ro.Fulfillment.clientProject.stageNotDone);
    expect(list[4]).toContain(ro.Fulfillment.clientSummary.deliveryByOffer);
    expect(list[4]).toContain('15 ianuarie 2027');
  });

  it('data din oferta trecuta: o spune, nu o arata ca pe o promisiune', () => {
    show({ deliveryDate: '2026-12-20', overdue: true });
    expect(steps()[4]).toContain('20 decembrie, a trecut');
  });

  it('mobila livrata: ziua livrarii, nu cea din oferta', () => {
    show({ order: { ...order, deliveredAt: '2026-12-25T08:00:00Z' } as ClientFulfillmentDto, deliveryDate: '2027-01-15' });
    expect(steps()[4]).toContain(ro.Fulfillment.clientSummary.delivered);
    expect(steps()[4]).toContain('25 decembrie');
    expect(steps()[4]).not.toContain('ianuarie');
  });

  it('omul din firma: telefonul si e-mailul se ating, cu numarul scris', () => {
    show();
    expect(screen.getByRole('link', { name: /\+40 700 000 001/ }).getAttribute('href')).toBe('tel:+40700000001');
    expect(screen.getByRole('link', { name: /contact@example\.test/ }).getAttribute('href')).toBe('mailto:contact@example.test');
  });

  it('fara contact ramane firma; fara firma si etape (comanda anulata) nu se arata nimic', () => {
    const v = show({ order: { ...order, contact: null } as unknown as ClientFulfillmentDto });
    expect(screen.getByText('Firma de probă')).toBeTruthy();
    expect(screen.queryAllByRole('link')).toHaveLength(0);
    v.unmount();
    expect(show({ order: { ...order, company: null, contact: null, stages: [] } as unknown as ClientFulfillmentDto }).container.textContent).toBe('');
  });

  it('cat firma nu are etape, blocul ei poarta numele sectiunii', () => {
    show({ order: { ...order, stages: [] } as unknown as ClientFulfillmentDto });
    expect(screen.getByRole('region', { name: ro.Fulfillment.clientProject.contactTitle })).toBeTruthy();
    expect(screen.queryByRole('list')).toBeNull();
  });

  it('comanda finalizata, fara contact: cine a facut mobila, nu „cu cine vorbești”', () => {
    show({ order: { ...order, contact: null, completedAt: '2026-12-26T08:00:00Z' } as unknown as ClientFulfillmentDto });
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe(ro.Fulfillment.clientSummary.stagesDone);
    expect(screen.getByRole('heading', { level: 3 }).textContent).toBe(ro.Fulfillment.clientSummary.madeBy);
  });

  it('comanda finalizata: pana cand se poate raporta o problema', () => {
    const { container } = show({ warranty: { open: true, endsAt: '2027-03-01T08:00:00Z', months: 6 } as never });
    expect(container.textContent).toContain('1 martie 2027');
  });
});
