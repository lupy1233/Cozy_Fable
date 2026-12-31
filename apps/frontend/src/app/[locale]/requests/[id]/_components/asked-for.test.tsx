import { fireEvent, render, screen, within } from '@testing-library/react';
import { defaultPieceConfig, getFlow, type RequestRoomDto, type RoomType } from '@marketplace/shared';
import { createTranslator, NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import { getIllustration } from '@/components/configurator/illustrations';
import { flowStepsById } from '@/components/configurator/summary-rows';
import ro from '@/messages/ro.json';
import { AskedFor } from './asked-for';
import { ASKED_STEPS, askedTiles, MAX_TILES, PHONE_TILES } from './asked-tiles';

vi.mock('@/components/configurator/piece3d/dynamic', () => ({ PieceViewer3dDialog: () => null }));

// „Ce ai cerut”: pozele pe care clientul a apasat in formular, apoi (la cerere) fisa intreaga a camerei.

const kitchen: RequestRoomDto = {
  id: 'k1',
  roomType: 'KITCHEN',
  lengthM: 5.2,
  widthM: 0.6,
  heightM: 2.6,
  items: [],
  flowVersion: getFlow('KITCHEN').version,
  needsDesignHelp: false,
  answers: {
    layout: 'L_SHAPE',
    hasIsland: true,
    wallCabinets: 'WALL_CABINETS',
    frontMaterialBase: 'MDF_VOPSIT',
    countertop: 'QUARTZ',
    appliances: ['OVEN', 'HOB', 'HOOD', 'DISHWASHER', 'FRIDGE', 'MICROWAVE'],
  },
};
const room = (over: Partial<RequestRoomDto>): RequestRoomDto => ({ ...kitchen, ...over });
const t = createTranslator({ locale: 'ro', messages: ro, namespace: 'Configurator' }) as unknown as Parameters<typeof askedTiles>[1];
const names = (r: RequestRoomDto) => askedTiles(r, t).map((x) => x.value);

function show(rooms: RequestRoomDto[], shownRoomId?: string) {
  return render(
    <NextIntlClientProvider locale="ro" messages={ro}>
      <AskedFor rooms={rooms} attachments={[]} shownRoomId={shownRoomId} />
    </NextIntlClientProvider>,
  );
}

describe('askedTiles', () => {
  it('forma mobilei, materialul, apoi restul; cel mult zece', () => {
    const tiles = askedTiles(kitchen, t);
    expect(tiles).toHaveLength(MAX_TILES);
    expect(tiles.slice(0, 3).map((x) => x.key)).toEqual(['layout:L_SHAPE', 'frontMaterialBase:MDF_VOPSIT', 'hasIsland']);
    expect(new Set(tiles.map((x) => x.key)).size).toBe(tiles.length);
  });

  it('fiecare intrebare din lista e in formularul de azi si are poze: una redenumita acolo ar disparea de aici fara veste', () => {
    const pictured = (Object.keys(ASKED_STEPS) as RoomType[]).flatMap((type) => {
      const steps = flowStepsById(type, getFlow(type).version);
      return ASKED_STEPS[type]!.map((id) => {
        const step = steps.get(id);
        const values = step?.type === 'boolean' ? ['YES'] : step && 'options' in step ? step.options.map((o) => o.value) : [];
        return [type, id, values.some((v) => getIllustration(type, id, v))];
      });
    });
    expect(pictured.length).toBeGreaterThan(25);
    expect(pictured.filter(([, , has]) => !has)).toEqual([]);
  });

  it('„hotărăște firma”, „fără” si „nu” nu sunt poze', () => {
    const r = room({ answers: { layout: 'STRAIGHT', hasIsland: false, wallCabinets: 'NO_WALL_CABINETS', frontMaterialBase: 'FIRM_DECIDES', countertop: 'FIRM_DECIDES', appliances: [] } });
    expect(askedTiles(r, t).map((x) => x.key)).toEqual(['layout:STRAIGHT']);
  });

  it('un raspuns ramas de la o alegere schimbata nu mai apare', () => {
    const bedroom = room({ roomType: 'BEDROOM', flowVersion: getFlow('BEDROOM').version, answers: { piecesNeeded: ['BED_FRAME'], bedSize: 'Q_160', wardrobeDoorType: 'SLIDING' } });
    expect(askedTiles(bedroom, t).map((x) => x.key)).not.toContain('wardrobeDoorType:SLIDING');
  });

  it('fara raspunsuri, cu proiectare cu plata sau la o piesa 3D: nicio plansa', () => {
    expect(names(room({ answers: null }))).toEqual([]);
    expect(names(room({ needsDesignHelp: true }))).toEqual([]);
    expect(names(room({ roomType: 'PIECE_WARDROBE', answers: { config3d: defaultPieceConfig('WARDROBE') } as never }))).toEqual([]);
  });

  it('niciun text nu ramane o cheie sau o eticheta cu linie lunga', () => {
    for (const x of askedTiles(kitchen, t)) {
      expect(x.value).not.toMatch(/flow\.|—/);
      expect(x.about ?? '').not.toMatch(/flow\.|—/);
    }
  });
});

describe('AskedFor', () => {
  it('o camera: pozele cu numele lor, iar fisa se deschide la cerere si ancora ramane una singura', () => {
    const { container } = show([kitchen]);
    expect(screen.getByRole('heading', { level: 2, name: ro.Requests.asked.title })).toBeTruthy();
    const tiles = within(screen.getByRole('region', { name: 'Bucătărie' })).getAllByRole('listitem');
    expect(tiles).toHaveLength(MAX_TILES);
    // pe telefon doar primele sase
    expect(tiles.filter((li) => li.className.includes('max-sm:hidden'))).toHaveLength(MAX_TILES - PHONE_TILES);
    expect(container.querySelector('[data-room-spec-header]')).toBeNull();

    const more = screen.getByRole('button', { name: ro.Requests.asked.more });
    expect(more.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(more);
    expect(more.getAttribute('aria-expanded')).toBe('true');
    expect(container.querySelector('[data-room-spec-header]')).not.toBeNull();
    expect(container.querySelectorAll('#room-1')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: ro.Requests.asked.less }));
    expect(container.querySelector('[data-room-spec-header]')).toBeNull();
  });

  it('mai multe camere: legaturi catre fiecare, cu ancorele in ordinea cererii', () => {
    const { container } = show([kitchen, room({ id: 'l1', roomType: 'LIVING', answers: null }), room({ id: 'b1', roomType: 'BATHROOM', answers: null })]);
    const nav = within(screen.getByRole('navigation', { name: ro.Requests.sectionRooms }));
    expect(nav.getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(['#room-1', '#room-2', '#room-3']);
    for (const n of [1, 2, 3]) expect(container.querySelectorAll(`#room-${n}`)).toHaveLength(1);
  });

  it('o camera fara poze isi arata direct fisa', () => {
    const { container } = show([room({ answers: null })]);
    expect(container.querySelector('#room-1')).not.toBeNull();
    expect(screen.queryByRole('button', { name: ro.Requests.asked.more })).toBeNull();
  });

  it('nicio camera: nimic', () => {
    expect(show([]).container.textContent).toBe('');
  });
});
