import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { defaultPieceConfig, type StudioPiece, type StudioScene } from '@marketplace/shared';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import en from '../../messages/en.json';
import ro from '../../messages/ro.json';
import type { RoomCheck } from './room-checks';
import { behindWall, StudioChecksPanel } from './studio-checks';

const piece = (id: string, name: string): StudioPiece => ({ id, name, kind: 'DRESSER', config: defaultPieceConfig('DRESSER'), updatedAt: 1 });
const pieces = { a: piece('a', 'Comoda mare'), b: piece('b', 'Dulapul') };
const scene: StudioScene = {
  id: 's', name: 'Dormitor', openings: [],
  room: { widthM: 4, depthM: 3, wallHeightM: 2.6, wallColor: 'VAR', floorColor: 'STEJAR' },
  placements: [{ id: 'p1', pieceId: 'a', x: 0, z: 0, rotation: 0 }, { id: 'p2', pieceId: 'b', x: 1, z: 0, rotation: 0 }],
};
const at = { x: 0, y: 0, z: 0 };
const all: RoomCheck[] = [
  { id: '1', kind: 'DOOR_BLOCKED', placementId: 'p1', at },
  { id: '2', kind: 'WINDOW_COVERED', placementId: 'p1', at },
  { id: '3', kind: 'OUTLET_COVERED', placementId: 'p1', at },
  { id: '4', kind: 'LEAF_BLOCKED', placementId: 'p2', otherId: 'p1', at },
  { id: '5', kind: 'LEAF_BLOCKED', placementId: 'p2', at },
  { id: '6', kind: 'DRAWER_BLOCKED', placementId: 'p2', otherId: 'p1', at },
  { id: '7', kind: 'DRAWER_BLOCKED', placementId: 'p2', at },
  { id: '8', kind: 'NARROW_PASSAGE', cm: 45, at },
  { id: '9', kind: 'UNREACHABLE', placementId: 'p2', at },
  { id: '10', kind: 'UNREACHABLE', at },
];

function show(checks: RoomCheck[], messages: typeof ro | typeof en = ro, locale = 'ro') {
  const onSelect = vi.fn(), onClose = vi.fn(), onError = vi.fn();
  render(
    <NextIntlClientProvider locale={locale} messages={messages} onError={onError}>
      <StudioChecksPanel checks={checks} scene={scene} pieces={pieces} onSelect={onSelect} onClose={onClose} />
    </NextIntlClientProvider>,
  );
  return { onSelect, onClose, onError };
}

describe('semnele din camera, cu peretii intregi', () => {
  const inside = { x: 1, y: 0.5, z: 0 };
  it('un semn din spatele unui perete se ascunde; de sus sau din camera se vede', () => {
    expect(behindWall({ x: 0, y: 1.5, z: 6 }, inside, scene.room)).toBe(true);
    expect(behindWall({ x: 7, y: 1.5, z: 0.5 }, inside, scene.room)).toBe(true);
    // camera de filmat e mult deasupra peretelui: raza trece peste el
    expect(behindWall({ x: 0, y: 9, z: 4 }, inside, scene.room)).toBe(false);
    expect(behindWall({ x: -1.5, y: 1.6, z: 1 }, inside, scene.room)).toBe(false);
    // privita pe diagonala, raza ocoleste peretele din fata si trece prin cel din dreapta
    expect(behindWall({ x: 9, y: 1.4, z: 2 }, { x: 1.9, y: 0.5, z: 1.2 }, scene.room)).toBe(true);
  });
});

describe('lista verificarilor', () => {
  it.each([['ro', ro], ['en', en]] as const)('fiecare observatie are text complet (%s)', (locale, messages) => {
    const { onError } = show(all, messages, locale);
    const rows = screen.getAllByRole('listitem').map((li) => li.textContent);
    expect(rows).toHaveLength(all.length);
    expect(new Set(rows).size).toBe(all.length);
    expect(rows[3]).toContain('Dulapul');
    expect(rows[3]).toContain('Comoda mare');
    expect(rows[4]).not.toContain('Comoda mare');
    expect(rows[7]).toContain('45 cm');
    expect(onError).not.toHaveBeenCalled();
  });

  it('randul unei piese o alege; trecerea ingusta nu e buton', async () => {
    const { onSelect, onClose } = show(all);
    await userEvent.click(screen.getByRole('button', { name: /Dulapul.*o ușă se lovește de perete/ }));
    expect(onSelect).toHaveBeenCalledWith('p2');
    expect(screen.queryByRole('button', { name: /45 cm/ })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: ro.Studio.close }));
    expect(onClose).toHaveBeenCalled();
  });

  it('fara observatii spune ca totul e in regula', () => {
    show([]);
    expect(screen.getByText(ro.Studio.checks.none)).toBeInTheDocument();
  });
});
