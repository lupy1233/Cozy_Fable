import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ClientFulfillmentDto, ExecutionStage, QuoteVersionDto, RequestStatus, RoomType } from '@marketplace/shared';
import { describe, expect, it } from 'vitest';
import ro from '../../../messages/ro.json';
import { OrderTrack, stagePicture } from './order-track';

// Drumul comenzii: ce s-a bifat, ce urmeaza, cand ajunge. Poza din cap urmeaza aceleasi etape.

const ALL: ExecutionStage[] = ['MEASUREMENTS', 'CONTRACT', 'PRODUCTION', 'INSTALLATION'];
const stages = (...done: ExecutionStage[]) =>
  ALL.map((stage) => ({ stage, done: done.includes(stage), completedAt: done.includes(stage) ? '2026-11-12T10:00:00Z' : null, completedByName: null }));

function show(done: ExecutionStage[], { status = 'IN_EXECUTION', rooms = ['KITCHEN'], version, over }: { status?: RequestStatus; rooms?: RoomType[]; version?: Partial<QuoteVersionDto>; over?: Partial<ClientFulfillmentDto> } = {}) {
  const order = { acceptedAt: '2026-11-10T10:00:00Z', deliveredAt: null, stages: stages(...done), ...over } as unknown as ClientFulfillmentDto;
  return render(
    <NextIntlClientProvider locale="ro" messages={ro} timeZone="Europe/Bucharest">
      <OrderTrack order={order} status={status} version={version as QuoteVersionDto} roomTypes={rooms} />
    </NextIntlClientProvider>,
  );
}
const steps = () => screen.getAllByRole('listitem').map((li) => li.textContent);

describe('stagePicture', () => {
  it('bucataria trece prin toate starile; dupa montaj ramane camera gata', () => {
    expect([[], ['MEASUREMENTS'], ['MEASUREMENTS', 'CONTRACT'], ['PRODUCTION'], ALL].map((d) => stagePicture(['KITCHEN'], stages(...(d as ExecutionStage[]))))).toEqual([
      'kitchen-sketch', 'kitchen-sketch', 'kitchen-mix', 'kitchen-exploded', null,
    ]);
  });
  it('celelalte camere: corpul desfacut in placi, doar dupa contract', () => {
    expect(stagePicture(['LIVING'], stages())).toBeNull();
    expect(stagePicture(['LIVING'], stages('CONTRACT'))).toBe('cabinet-exploded');
  });
});

describe('OrderTrack', () => {
  it('de la oferta aleasa pana la livrare, cu data din oferta', () => {
    show(['MEASUREMENTS'], { version: { deliveryDate: '2027-01-15' } });
    expect(steps()).toEqual([
      'Oferta aleasă10 noiembrie 2026',
      'MăsurătoriBifată pe 12 noiembrie 2026',
      'ContractÎncă nebifată',
      'ProducțieÎncă nebifată',
      'MontajÎncă nebifată',
      'Livrare15 ianuarie 2027, data din ofertă',
    ]);
    expect(screen.getAllByRole('listitem').findIndex((li) => li.getAttribute('aria-current') === 'step')).toBe(2);
  });

  it('livrata: etapele nebifate nu mai spun nimic, urmeaza confirmarea clientului', () => {
    show(['PRODUCTION'], { status: 'DELIVERED_BY_COMPANY', over: { deliveredAt: '2026-12-01T10:00:00Z' } });
    expect(steps()).toEqual(['Oferta aleasă10 noiembrie 2026', 'ProducțieBifată pe 12 noiembrie 2026', 'LivratăMarcată pe 1 decembrie 2026']);
    expect(screen.getByRole('heading', { name: 'Etapele comenzii' })).toBeInTheDocument();
  });

  it('capatul drumului e camera gata, dar numai cat poza de sus arata altceva', () => {
    const { container, unmount } = show(['CONTRACT']);
    expect(container.querySelector('picture, img')).not.toBeNull();
    unmount();
    expect(show(ALL).container.querySelector('picture, img')).toBeNull();
  });

  it('fara etape trimise de server: nimic', () => {
    expect(show([], { over: { stages: [] } }).container).toBeEmptyDOMElement();
  });
});
