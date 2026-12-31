import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ArButtonProps } from '@/components/production3d/ar-button';
import type { RoomModel } from '@/components/production3d/room-boards';
import { fromOffer, settleRoom } from '@/components/production3d/room-offer';
import { sampleScene } from '@/components/production3d/sample-model';
import { lookOf } from '@/components/quoting3d/scene-canvas';
import OfferAr from './offer-ar';

/* Butonul de sub imaginea ofertei: ce mobila ajunge la telefon. Cum se deschide camera se verifica in ar-button.test.tsx */
const seen = vi.hoisted(() => ({ rooms: [] as unknown[] }));
vi.mock('@/components/production3d/ar-button', () => ({
  ArButton: ({ what, render: draw }: ArButtonProps) => {
    seen.rooms.push((what as { room: RoomModel }).room);
    return draw({ id: 'proba', type: 'button', onClick: () => {}, 'aria-busy': undefined, 'data-testid': 'ar-open', 'data-state': 'ready' }, { label: 'Vezi în camera ta', hint: 'Mărime reală' });
  },
}));
const { view } = sampleScene();

describe('„Vezi în camera ta” din oferta', () => {
  beforeEach(() => { seen.rooms = []; });
  afterEach(cleanup);

  it('mobila e a camerei alese, cu placile si culorile din 3D-ul ofertei', () => {
    expect(view.rooms.length).toBeGreaterThan(1);
    view.rooms.forEach((own, room) => {
      seen.rooms = [];
      render(<OfferAr view={view} room={room} />);
      expect(seen.rooms.at(-1)).toEqual(fromOffer(settleRoom(own, view.materials), view.materials, (m) => lookOf(m, false)));
      cleanup();
    });
  });
  it('acelasi obiect cat timp oferta e aceeasi: altfel fisierul ar porni de la capat la fiecare desenare a paginii', () => {
    const page = render(<OfferAr view={view} room={0} />), first = seen.rooms.at(-1);
    /* pagina se redeseneaza, iar vederea vine din nou, cu aceleasi camere */
    page.rerender(<OfferAr view={{ ...view }} room={0} />);
    expect(seen.rooms.length).toBeGreaterThan(1);
    expect(seen.rooms.at(-1)).toBe(first);
    page.rerender(<OfferAr view={view} room={1} />);
    expect(seen.rooms.at(-1)).not.toBe(first);
  });
  it('o camera care nu mai exista in oferta: niciun buton', () => {
    render(<OfferAr view={view} room={view.rooms.length} />);
    expect(screen.queryByTestId('ar-open')).toBeNull();
  });
});
