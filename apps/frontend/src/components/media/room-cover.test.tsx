import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ROOM_TYPES } from '@marketplace/shared';

// doar bucataria (finala) si dressingul au imagine redata: restul trebuie sa cada pe pozele din formular
vi.mock('./renders.generated', () => ({
  RENDERS: {
    'kitchen-finished': { width: 2400, height: 1600, hash: 'aaaa1111', widths: [480, 1200], tone: '#c8b59a' },
    'room-dressing': { width: 2400, height: 1600, hash: 'bbbb2222', widths: [480, 1200], tone: '#c8b59a' },
  },
}));

const { coverRooms, PictureChip, RoomCover, roomRender, roomSource } = await import('./room-cover');

const pictures = (root: ParentNode) => [...root.querySelectorAll('img')].map((i) => decodeURIComponent(i.getAttribute('src') ?? ''));

describe('coverRooms', () => {
  it('pune in fata camera care spune cel mai mult, fara dubluri', () => {
    expect(coverRooms(['PIECE_SOFA', 'BEDROOM', 'BEDROOM', 'KITCHEN'])).toEqual(['KITCHEN', 'BEDROOM', 'PIECE_SOFA']);
  });

  it('sare peste un tip necunoscut venit de la server', () => {
    expect(coverRooms(['GARAGE' as never, 'OFFICE'])).toEqual(['OFFICE']);
  });
});

describe('RoomCover', () => {
  it('arata imaginea redata, decorativa', () => {
    const { container } = render(<RoomCover roomTypes={['KITCHEN']} size="card" />);
    expect(pictures(container)[0]).toContain('/renders/kitchen-finished.aaaa1111');
    expect(container.querySelector('img')).toHaveAttribute('alt', '');
  });

  it('cade pe poza din formular cand camera nu are inca imagine redata', () => {
    const { container } = render(<RoomCover roomTypes={['LIVING']} size="card" />);
    expect(container.querySelector('[data-cover-source="form"]')).not.toBeNull();
    expect(pictures(container)[0]).toContain('/illustrations/');
  });

  it('are o poza pentru fiecare tip de camera si piesa', () => {
    for (const type of ROOM_TYPES) {
      const { container, unmount } = render(<RoomCover roomTypes={[type]} size="card" />);
      expect(container.querySelector('img, svg, [style*="background-image"]'), type).not.toBeNull();
      unmount();
    }
  });

  it('poza clientului castiga; daca nu se incarca, ramane camera', () => {
    const { container } = render(<RoomCover roomTypes={['KITCHEN']} size="card" photoUrl="https://poze.test/a.jpg" alt="Bucătăria mea" />);
    const photo = screen.getByRole('img', { name: 'Bucătăria mea' });
    expect(photo).toHaveAttribute('src', 'https://poze.test/a.jpg');
    expect(container.querySelectorAll('img')).toHaveLength(1);
    fireEvent.error(photo);
    expect(pictures(container)[0]).toContain('/renders/kitchen-finished');
    expect(screen.queryByRole('img', { name: 'Bucătăria mea' })).toBeNull();
  });

  it('mai multe camere: una mare si restul mici; peste patru, un „+n”', () => {
    const { container, rerender } = render(<RoomCover roomTypes={['BEDROOM', 'KITCHEN', 'DRESSING']} size="card" />);
    expect(pictures(container)[0]).toContain('kitchen-finished');
    const others = () => container.querySelector('[data-cover-others]');
    expect(others()?.children).toHaveLength(2);
    expect(others()).toHaveAttribute('aria-hidden');

    rerender(<RoomCover roomTypes={['KITCHEN', 'DRESSING', 'LIVING', 'BEDROOM']} size="card" />);
    expect(others()?.children).toHaveLength(3);
    expect(others()).not.toHaveTextContent('+');

    rerender(<RoomCover roomTypes={['KITCHEN', 'DRESSING', 'LIVING', 'BEDROOM', 'OFFICE', 'BATHROOM']} size="card" />);
    expect(others()?.children).toHaveLength(3);
    expect(others()).toHaveTextContent('+3');
  });

  it('poza unei anumite camere: celelalte raman in colt, fara ea', () => {
    const { container } = render(
      <RoomCover roomTypes={['KITCHEN', 'PIECE_BOOKCASE']} size="card" photoUrl="https://poze.test/3d.png" photoFit="contain" photoRoom="PIECE_BOOKCASE" alt="Biblioteca ta în 3D" />,
    );
    expect(screen.getByRole('img', { name: 'Biblioteca ta în 3D' })).toBeInTheDocument();
    const others = container.querySelector('[data-cover-others]')!;
    expect(others.children).toHaveLength(1);
    expect(pictures(others)[0]).toContain('kitchen-finished');
  });

  it('„altă piesă” arata o piesa de mobila, nu tablita cu creion din formular', () => {
    const { container } = render(<RoomCover roomTypes={['PIECES']} size="card" />);
    expect(container.querySelector('[data-cover-source="form"]')).toBeInTheDocument();
    expect(container.querySelector('svg')).toBeNull();
    expect(container.innerHTML).not.toContain('altul');
  });

  it('se poate pune intr-un buton: nu contine elemente de bloc', () => {
    const { container } = render(
      <RoomCover roomTypes={['KITCHEN', 'DRESSING', 'LIVING', 'BEDROOM', 'OFFICE', 'PIECE_SOFA']} size="hero">
        <PictureChip>Imagine de exemplu</PictureChip>
      </RoomCover>,
    );
    expect(container.querySelector('div, p, section')).toBeNull();
    expect(container).toHaveTextContent('Imagine de exemplu');
  });

  it('miniatura arata o singura camera, fara eticheta', () => {
    const { container } = render(
      <RoomCover roomTypes={['KITCHEN', 'DRESSING']} size="thumb">
        <PictureChip>Imagine de exemplu</PictureChip>
      </RoomCover>,
    );
    expect(container.querySelector('[data-cover-others]')).toBeNull();
    expect(container).not.toHaveTextContent('Imagine de exemplu');
  });

  it('fara nicio camera tot arata ceva (cerere stearsa sau raspuns incomplet)', () => {
    const { container } = render(<RoomCover roomTypes={[]} size="card" />);
    expect(container.querySelector('[data-cover-source="form"]')).not.toBeNull();
  });

  it('un grup de placi foloseste o singura sursa', () => {
    expect(roomRender('KITCHEN')).toBe('kitchen-finished');
    expect(roomRender('LIVING')).toBeNull();
    expect(roomSource(['KITCHEN', 'DRESSING'])).toBe('auto');
    expect(roomSource(['KITCHEN', 'LIVING'])).toBe('form');
    const { container } = render(<RoomCover roomTypes={['KITCHEN']} size="card" source="form" />);
    expect(pictures(container)[0]).toContain('/illustrations/');
  });
});
