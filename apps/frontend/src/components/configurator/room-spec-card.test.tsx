import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { defaultPieceConfig, type AttachmentDto, type RequestRoomDto } from '@marketplace/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DIMENSION_UNIT_STORAGE_KEY } from '@/lib/dimension-unit';
import ro from '@/messages/ro.json';
import { RoomSpecCard } from './room-spec-card';

vi.mock('./piece3d/dynamic', () => ({ PieceViewer3dDialog: () => null }));

function show(room: Partial<RequestRoomDto>, audience?: 'company' | 'client') {
  const full: RequestRoomDto = { id: 'r1', roomType: 'BEDROOM', lengthM: 3, widthM: 0.6, heightM: 2.6, items: [], answers: {}, flowVersion: 2, needsDesignHelp: false, ...room };
  return render(<NextIntlClientProvider locale="ro" messages={ro}><RoomSpecCard room={full} index={1} audience={audience} /></NextIntlClientProvider>);
}

describe('RoomSpecCard dimensions', () => {
  it('shows "Dimensiuni nespecificate" instead of a zero-length footprint', () => {
    const { container } = show({ lengthM: 0 });
    expect(screen.getByText('Dimensiuni nespecificate')).toBeVisible();
    expect(container.textContent).not.toContain('0 ×');
  });

  // d1: antetul nu mai prezinta numere calculate drept "L × l × H" al camerei
  it('shows the furniture linear meters, not a made-up L × W × H footprint', () => {
    const { container } = show({ lengthM: 5.6 });
    const header = container.querySelector('[data-room-spec-header]');
    expect(header?.textContent).toBe('Mobilier: ~5,6 m liniari');
    expect(container.textContent).not.toContain('× 0.6');
    expect(container.textContent).not.toMatch(/\d\s*×\s*\d/);
  });

  it('adds the ceiling height only when the client gave it', () => {
    const { container } = show({ lengthM: 2.4, answers: { piecesNeeded: ['WARDROBE'], dimensions: { wardrobeWidth: 2.4, ceilingHeight: 2.65 } } });
    // c4: firma vede dimensiunile in cm; metrii liniari raman in m (D2)
    expect(container.querySelector('[data-room-spec-header]')?.textContent).toBe('Mobilier: ~2,4 m liniari · Tavan: 265 cm');
    const noCeiling = show({ lengthM: 2.4, heightM: 2.6, answers: { piecesNeeded: ['WARDROBE'] } });
    expect(noCeiling.container.querySelector('[data-room-spec-header]')?.textContent).toBe('Mobilier: ~2,4 m liniari');
  });

  // m4: formularul manual de dinainte de configurator — dimensiunile sunt ale clientului
  it('a legacy room (no questionnaire answers) keeps the client-written L × W × H', () => {
    const { container } = show({ answers: null, flowVersion: null, lengthM: 4.5, widthM: 3.2, heightM: 2.6 });
    expect(container.querySelector('[data-room-spec-header]')?.textContent).toBe('450 × 320 × 260 cm');
    expect(container.textContent).not.toContain('m liniari');
    const unknown = show({ answers: null, flowVersion: null, lengthM: 4.5, widthM: 0, heightM: 2.6 });
    expect(unknown.container.querySelector('[data-room-spec-header]')?.textContent).toBe('Dimensiuni nespecificate');
  });

  it('a piece has no room header (its size is already in its own details)', () => {
    const { container } = show({ roomType: 'PIECE_BENCH', lengthM: 1.2, widthM: 0.4, heightM: 0.45, flowVersion: 2 });
    expect(container.querySelector('[data-room-spec-header]')).toBeNull();
  });
});

// c4 (PO c4-1): firma vede mereu centimetri; clientul, unitatea aleasa in formular
describe('RoomSpecCard units', () => {
  const answers = { piecesNeeded: ['WARDROBE'], dimensions: { wardrobeWidth: 2.455, ceilingHeight: 2.65 } };
  afterEach(() => localStorage.clear());

  it('the company always sees centimetres, whatever this browser remembers', () => {
    localStorage.setItem(DIMENSION_UNIT_STORAGE_KEY, 'm');
    const { container } = show({ lengthM: 2.4, answers });
    expect(container.textContent).toContain('245,5 cm');
    expect(container.textContent).toContain('Tavan: 265 cm');
    expect(container.textContent).not.toContain('2,455');
  });

  it('the client sees the unit chosen in the form (m)', () => {
    localStorage.setItem(DIMENSION_UNIT_STORAGE_KEY, 'm');
    const { container } = show({ lengthM: 2.4, answers }, 'client');
    expect(container.textContent).toContain('2,455 m');
    expect(container.textContent).toContain('Tavan: 2,65 m');
  });

  it('the client sees centimetres when nothing is remembered (other device, old request)', () => {
    const { container } = show({ lengthM: 2.4, answers }, 'client');
    expect(container.textContent).toContain('245,5 cm');
  });

  it('a legacy room on the client page follows the client unit too', () => {
    localStorage.setItem(DIMENSION_UNIT_STORAGE_KEY, 'm');
    const { container } = show({ answers: null, flowVersion: null, lengthM: 4.5, widthM: 3.2, heightM: 2.6 }, 'client');
    expect(container.querySelector('[data-room-spec-header]')?.textContent).toBe('4,5 × 3,2 × 2,6 m');
  });
});

// b10: pilulele folosesc eticheta scurta de rezumat, nu intrebarea intreaga
describe('RoomSpecCard short labels', () => {
  it('shows "Formă" instead of "Ce formă are bucătăria?"', () => {
    const { container } = show({ roomType: 'KITCHEN', flowVersion: 4, lengthM: 3, answers: { layout: 'STRAIGHT', hasIsland: false } });
    expect(container.textContent).toContain(ro.Configurator.flows.KITCHEN.layout.summaryLabel);
    expect(container.textContent).not.toContain(ro.Configurator.flows.KITCHEN.layout.title);
  });
});

// d4: imaginea 3D a piesei apare o singura data, in cardul piesei
describe('RoomSpecCard 3D image', () => {
  const snap = { id: 'snap-1', fileName: 'piesa.png', mimeType: 'image/png', sizeBytes: 10, scanStatus: 'CLEAN', downloadUrl: 'https://files.test/snap-1.png' } as unknown as AttachmentDto;
  it('shows the 3D image of a configured piece', () => {
    const { container } = render(
      <NextIntlClientProvider locale="ro" messages={ro}>
        <RoomSpecCard
          room={{ id: 'r1', roomType: 'PIECE_WARDROBE', lengthM: 1, widthM: 0.6, heightM: 2.2, items: [], flowVersion: 4, needsDesignHelp: false, answers: { config3d: defaultPieceConfig('WARDROBE'), snapshot3d: ['snap-1'] } }}
          index={1}
          attachments={[snap]}
        />
      </NextIntlClientProvider>,
    );
    expect(container.querySelector('img[src="https://files.test/snap-1.png"]')).not.toBeNull();
  });
});

// d2 (PO d2-1) + val 2: insigna "Dimensiuni orientative" doar la firma; mostra culorii in pilule
describe('RoomSpecCard 3D defaults', () => {
  const card = (config: ReturnType<typeof defaultPieceConfig>, audience?: 'company' | 'client') =>
    render(
      <NextIntlClientProvider locale="ro" messages={ro}>
        <RoomSpecCard
          room={{ id: 'r1', roomType: 'PIECE_WARDROBE', lengthM: 1, widthM: 0.6, heightM: 2.2, items: [], flowVersion: 4, needsDesignHelp: false, answers: { config3d: config } }}
          index={1}
          audience={audience}
        />
      </NextIntlClientProvider>,
    );

  it('marks the untouched starting dimensions for the company', () => {
    const { container } = card(defaultPieceConfig('WARDROBE'));
    expect(container.querySelector('[data-config3d-dims-orientative]')?.textContent).toBe(ro.Configurator.config3d.dimsOrientative);
  });

  it('no badge once the client changed a dimension, and never on the client page', () => {
    const changed = { ...defaultPieceConfig('WARDROBE') };
    changed.widthM = changed.widthM + 0.1;
    expect(card(changed).container.querySelector('[data-config3d-dims-orientative]')).toBeNull();
    expect(card(defaultPieceConfig('WARDROBE'), 'client').container.querySelector('[data-config3d-dims-orientative]')).toBeNull();
  });

  it('shows the colour swatch next to the finish chip', () => {
    const { container } = card(defaultPieceConfig('WARDROBE'));
    expect(container.querySelector('[data-swatch]')).not.toBeNull();
    expect(container.textContent).not.toMatch(/#[0-9a-f]{6}/i);
  });
});

// b8 (PO g0-8): firma vede clar la ce camera i se cere ajutor
describe('RoomSpecCard design help', () => {
  const items = [{ id: 'i1', name: 'Dulap', material: 'PAL' as const, systems: [], description: null, quantity: 1 }];

  it('shows the design-help sign instead of the answers for a flagged room', () => {
    const { container } = show({ needsDesignHelp: true, items });
    expect(screen.getByText(ro.Configurator.roomSpec.designHelpCompany)).toBeVisible();
    expect(container.querySelector('[data-room-design-help]')).not.toBeNull();
    expect(screen.queryByText('Dulap')).not.toBeInTheDocument();
    // d1: semnul spune ca detaliile se stabilesc cu firma, o singura data
    expect(screen.getAllByText(ro.Configurator.roomSpec.designHelpDetails)).toHaveLength(1);
    expect(container.querySelector('[data-room-spec-header]')?.textContent).toBe('Dimensiuni nespecificate');
  });

  it('speaks to the client on the client page', () => {
    show({ needsDesignHelp: true }, 'client');
    expect(screen.getByText(ro.Configurator.roomSpec.designHelpClient)).toBeVisible();
  });

  it('shows no sign for a regular room', () => {
    const { container } = show({ items });
    expect(container.querySelector('[data-room-design-help]')).toBeNull();
    expect(screen.getByText('Dulap')).toBeVisible();
  });
});

// d3 (PO d3-2): lungimea aproximativa data cu "Am deja un proiect"
describe('RoomSpecCard approximate length', () => {
  it('shows "Lungime aproximativă: 6 m" when the client gave it', () => {
    const { container } = show({ roomType: 'KITCHEN', lengthM: 0, approxLengthM: 6 });
    expect(container.querySelector('[data-room-approx-length]')?.textContent).toBe('Lungime aproximativă: 6 m');
    const decimal = show({ roomType: 'KITCHEN', lengthM: 0, approxLengthM: 6.5 });
    expect(decimal.container.querySelector('[data-room-approx-length]')?.textContent).toBe('Lungime aproximativă: 6,5 m');
  });

  it('shows nothing without the field', () => {
    const { container } = show({ roomType: 'KITCHEN', lengthM: 0, approxLengthM: null });
    expect(container.querySelector('[data-room-approx-length]')).toBeNull();
  });
});

// pagina cererii (2026-12-28): fisa sta sub plansa cu poze a camerei, care tine ancora si modelul 3D
describe('RoomSpecCard on the client request page', () => {
  const answers = { piecesNeeded: ['WARDROBE'], wardrobeDoorType: 'SLIDING' };
  const card = (props: Partial<React.ComponentProps<typeof RoomSpecCard>>, over: Partial<RequestRoomDto> = {}) => {
    const room: RequestRoomDto = { id: 'r1', roomType: 'BEDROOM', lengthM: 3, widthM: 0.6, heightM: 2.6, items: [], answers, flowVersion: 4, needsDesignHelp: false, ...over };
    return render(<NextIntlClientProvider locale="ro" messages={ro}><RoomSpecCard room={room} index={1} {...props} /></NextIntlClientProvider>);
  };

  it('the client reads questions and answers as a list, without the room number; the company keeps the chips', () => {
    const client = card({ audience: 'client' });
    expect(client.container.querySelectorAll('dl > div').length).toBeGreaterThan(0);
    expect(client.container.querySelector('h3')?.textContent).toBe('Dormitor');
    client.unmount();
    const company = card({});
    expect(company.container.querySelector('dl')).toBeNull();
    expect(company.container.querySelector('h3')?.textContent).toBe('01Dormitor');
  });

  // paginile clientului: fara masina de scris, fara majuscule, fara siruri cu puncte
  it('the client reads materials and sizes with normal letters, one size next to its name', () => {
    const items = [{ id: 'i1', name: 'Dulap', quantity: 1, material: 'MDF_VOPSIT', systems: ['PUSH'], description: null, dimensions: null }] as unknown as RequestRoomDto['items'];
    const sized = { ...answers, dimensions: { wardrobeWidth: 2.4, ceilingHeight: 2.65 } };
    const client = card({ audience: 'client' }, { items, answers: sized });
    expect(client.container.querySelector('.font-mono, .uppercase')).toBeNull();
    expect(client.container.textContent).not.toContain('·');
    const width = [...client.container.querySelectorAll('dl > div')].find((d) => d.querySelector('dt')?.textContent === ro.Configurator.flows.BEDROOM.dimensions.slots.wardrobeWidth);
    expect(width?.querySelector('dd')?.textContent).toBe('240 cm');
    client.unmount();
    const company = card({}, { items, answers: sized });
    expect(company.container.textContent).toContain(`${ro.Configurator.flows.BEDROOM.dimensions.slots.wardrobeWidth}: 240 cm`);
    expect(company.container.querySelector('dl')).toBeNull();
  });

  it('both read the same answers, none of them cut', () => {
    const texts = (c: HTMLElement) => c.textContent?.replace(/^01/, '') ?? '';
    const client = card({ audience: 'client' });
    const clientText = texts(client.container);
    client.unmount();
    const company = card({});
    expect(texts(company.container)).toBe(clientText);
    expect(company.container.querySelector('.truncate')).toBeNull();
  });

  it('anchor={false} leaves #room-N to the block around it', () => {
    expect(card({ audience: 'client', anchor: false }).container.querySelector('#room-1')).toBeNull();
    expect(card({ audience: 'client' }).container.querySelector('#room-1')).not.toBeNull();
  });

  it('hideSnapshot: the 3D picture already shown large on the page is not repeated', () => {
    const piece: Partial<RequestRoomDto> = { roomType: 'PIECE_WARDROBE', answers: { config3d: defaultPieceConfig('WARDROBE'), snapshot3d: ['snap'] } as never };
    const attachments = [{ id: 'snap', filename: 'a.png', mimeType: 'image/png', sizeBytes: 1, status: 'SAFE', downloadUrl: 'https://files.test/a.png', createdAt: '2026-12-01T08:00:00Z' }] as unknown as AttachmentDto[];
    const shown = card({ audience: 'client', attachments }, piece);
    expect(shown.container.querySelector('img')).not.toBeNull();
    shown.unmount();
    expect(card({ audience: 'client', attachments, hideSnapshot: true }, piece).container.querySelector('img')).toBeNull();
  });
});
