import { fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { defaultPieceConfig, type AttachmentDto, type RequestRoomDto } from '@marketplace/shared';
import ro from '../../../messages/ro.json';

vi.mock('@/components/media/renders.generated', () => ({
  RENDERS: { 'room-kitchen': { width: 1200, height: 800, hash: 'aaaa1111', widths: [480, 1200], tone: '#c8b59a' } },
}));

const { RequestCover } = await import('./request-cover');
const { ownPicture } = await import('./request-own-picture');

const show = (node: ReactNode) =>
  render(
    <NextIntlClientProvider locale="ro" messages={ro}>
      {node}
    </NextIntlClientProvider>,
  );
const example = ro.Requests.cover.example;
const mine = ro.Requests.cover.own;
const modelAlt = ro.Configurator.config3d.snapshotAlt;

const file = (id: string, downloadUrl: string | null = `https://fisiere.test/${id}.png`) =>
  ({ id, filename: `${id}.png`, mimeType: 'image/png', sizeBytes: 10, status: 'CLEAN', downloadUrl, createdAt: '2026-12-01T10:00:00Z' }) as unknown as AttachmentDto;
const room = (over: Partial<RequestRoomDto>): RequestRoomDto => ({
  id: 'r1',
  roomType: 'PIECE_WARDROBE',
  lengthM: 1,
  widthM: 0.6,
  heightM: 2.2,
  items: [],
  answers: { config3d: defaultPieceConfig('WARDROBE'), snapshot3d: ['snap'] },
  flowVersion: 4,
  needsDesignHelp: false,
  ...over,
});

describe('RequestCover', () => {
  it('poza noastra e numita „Imagine de exemplu” pe poza mare, nu pe cardurile din lista', () => {
    const { rerender } = show(<RequestCover roomTypes={['KITCHEN']} size="hero" />);
    expect(screen.getByText(example)).toBeInTheDocument();
    const again = (node: ReactNode) =>
      rerender(
        <NextIntlClientProvider locale="ro" messages={ro}>
          {node}
        </NextIntlClientProvider>,
      );
    again(<RequestCover roomTypes={['KITCHEN']} size="card" />);
    expect(screen.queryByText(example)).toBeNull();
    again(<RequestCover roomTypes={['KITCHEN']} size="hero" chip={false} />);
    expect(screen.queryByText(example)).toBeNull();
    again(<RequestCover roomTypes={['KITCHEN']} size="card" chip />);
    expect(screen.getByText(example)).toBeInTheDocument();
  });

  it('modelul clientului castiga, are text alternativ si eticheta lui', () => {
    show(<RequestCover roomTypes={['PIECE_WARDROBE']} own={{ url: 'https://fisiere.test/snap.png', roomType: 'PIECE_WARDROBE', roomId: 'r1' }} size="hero" />);
    expect(screen.getByRole('img', { name: modelAlt })).toHaveAttribute('src', 'https://fisiere.test/snap.png');
    expect(screen.getByText(mine)).toBeInTheDocument();
    expect(screen.queryByText(example)).toBeNull();
  });

  it('modelul nu se incarca: apare camera, iar eticheta nu mai spune ca e al lui', () => {
    show(<RequestCover roomTypes={['PIECE_WARDROBE']} own={{ url: 'https://fisiere.test/snap.png', roomType: 'PIECE_WARDROBE', roomId: 'r1' }} size="hero" />);
    fireEvent.error(screen.getByRole('img', { name: modelAlt }));
    expect(screen.queryByText(mine)).toBeNull();
    expect(screen.getByText(example)).toBeInTheDocument();
    expect(screen.queryByRole('img', { name: modelAlt })).toBeNull();
  });

  it('ramane facuta doar din <span>: se poate pune intr-un buton', () => {
    const { container } = show(<RequestCover roomTypes={['KITCHEN', 'BEDROOM']} size="hero" />);
    expect(container.querySelector('div, p, section')).toBeNull();
  });
});

describe('ownPicture', () => {
  it('modelul 3D al piesei cerute', () => {
    expect(ownPicture({ rooms: [room({})], attachments: [file('snap')] })).toEqual({
      url: 'https://fisiere.test/snap.png',
      roomType: 'PIECE_WARDROBE',
      roomId: 'r1',
    });
  });

  it('prima piesa care chiar are poza', () => {
    const own = ownPicture({
      rooms: [room({ id: 'r1', answers: { config3d: defaultPieceConfig('WARDROBE') } }), room({ id: 'r2', answers: { config3d: defaultPieceConfig('WARDROBE'), snapshot3d: ['b'] } })],
      attachments: [file('b')],
    });
    expect(own?.roomId).toBe('r2');
  });

  it('nimic: cererea are si o camera, fisierul nu mai are adresa, camera cere ajutor la proiectare', () => {
    const attachments = [file('snap')];
    expect(ownPicture({ rooms: [room({}), room({ id: 'k', roomType: 'KITCHEN', answers: null })], attachments })).toBeNull();
    expect(ownPicture({ rooms: [room({})], attachments: [file('snap', null)] })).toBeNull();
    expect(ownPicture({ rooms: [room({ needsDesignHelp: true })], attachments })).toBeNull();
    expect(ownPicture({ rooms: [], attachments: [] })).toBeNull();
  });
});
