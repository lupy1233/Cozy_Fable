import { fireEvent, render, screen, within } from '@testing-library/react';
import { defaultPieceConfig, defaultStudioHouse, normalizePieceConfig, type RequestStudioSceneDto, type StudioScene } from '@marketplace/shared';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import { clientRoomFacts } from '@/components/quoting3d/client-room-facts';
import en from '../../messages/en.json';
import ro from '../../messages/ro.json';
import RoomViewer3dDialog from './room-viewer';

// Camera clientului in cifre: marimea, golurile si distantele pieselor, corecte si citibile si fara WebGL (jsdom nu are).
vi.mock('@/components/configurator/piece3d/dynamic', () => ({ PieceViewer3dDialog: ({ piece }: { piece: string }) => <div data-testid="piece-viewer">{piece}</div> }));

const cfg = (kind: 'WARDROBE' | 'WALL_CABINET', over: object) => normalizePieceConfig(kind, { ...defaultPieceConfig(kind), ...over });
const pieces = {
  d: { id: 'd', name: 'Dulap', kind: 'WARDROBE' as const, config: cfg('WARDROBE', { widthM: 2, heightM: 2.4, depthM: 0.6 }), updatedAt: 1 },
  s: { id: 's', name: 'Raft [contact ascuns]', kind: 'WALL_CABINET' as const, config: cfg('WALL_CABINET', { widthM: 1.2, heightM: 0.6, depthM: 0.35, mountingHeightM: 1.4 }), updatedAt: 1 },
};
const scene: StudioScene = {
  id: 'x', name: 'Dormitor', room: { widthM: 4.2, depthM: 3.6, wallHeightM: 2.6, wallColor: 'VAR', floorColor: 'STEJAR' },
  placements: [{ id: 'p1', pieceId: 'd', x: -1.1, z: -1.5, rotation: 0 }, { id: 'p2', pieceId: 's', x: 1.925, z: 0.2, rotation: 270 }],
  openings: [{ id: 'g', wall: 'E', kind: 'WINDOW', offset: 0.4 }, { id: 'u', wall: 'S', kind: 'DOOR', offset: 1.2 }],
};
const dto = (s: StudioScene, id = 'a'): RequestStudioSceneDto => ({ id, name: s.name, data: { scene: s, pieces: Object.fromEntries(s.placements.map((p) => [p.pieceId, pieces[p.pieceId as 'd']])), requestEntryIdKind: 'PERSISTED' } }) as never;
const show = (scenes: RequestStudioSceneDto[], locale: 'ro' | 'en' = 'ro') => render(
  <NextIntlClientProvider locale={locale} messages={locale === 'ro' ? ro : en} timeZone="Europe/Bucharest"><RoomViewer3dDialog scenes={scenes} onClose={() => undefined} /></NextIntlClientProvider>,
);

describe('camera clientului in cifre', () => {
  it('golurile se masoara de la coltul din stanga, privind peretele din camera; piesele, pana la fiecare perete', () => {
    const f = clientRoomFacts(scene, pieces);
    expect(f.areaM2).toBe(15.12);
    // fereastra de pe dreapta: privita din camera, stanga ei e spre fundul camerei; usa din fata: stanga ei e spre dreapta planului
    expect(f.walls).toEqual([
      { wall: 'E', openings: [{ id: 'g', kind: 'WINDOW', widthCm: 120, heightCm: 130, sillCm: 90, leftCm: 160, rightCm: 80 }] },
      { wall: 'S', openings: [{ id: 'u', kind: 'DOOR', widthCm: 90, heightCm: 205, sillCm: 0, leftCm: 45, rightCm: 285 }] },
    ]);
    expect(f.pieces.map((p) => [p.nr, p.widthCm, p.heightCm, p.depthCm, p.mountedCm, p.gaps])).toEqual([
      [1, 200, 240, 60, 0, { N: 0, E: 220, S: 300, W: 0 }],
      // rotita cu 270: adancimea e pe latimea camerei
      [2, 120, 60, 35, 140, { N: 140, E: 0, S: 100, W: 385 }],
    ]);
  });

  it('se citesc in dialog in romana (virgula zecimala) si in engleza', () => {
    const { unmount } = show([dto(scene)]);
    const facts = within(screen.getByTestId('room-viewer-facts'));
    expect(facts.getByText('4,20 × 3,60 m, pereți de 2,60 m')).toBeInTheDocument();
    expect(facts.getByText('15,12 m² de podea')).toBeInTheDocument();
    expect(facts.getByText('Peretele din dreapta')).toBeInTheDocument();
    expect(facts.getByText('la 160 cm din stânga, 80 cm din dreapta')).toBeInTheDocument();
    expect(facts.getByTestId('room-viewer-piece-2')).toHaveTextContent('120 × 60 × 35 cm, montat la 140 cm de podea');
    expect(facts.getByTestId('room-viewer-piece-1')).toHaveTextContent('Până la pereți: spate 0, dreapta 220, față 300, stânga 0 cm');
    unmount();
    show([dto(scene)], 'en');
    expect(screen.getByText('4.20 × 3.60 m, walls 2.60 m high')).toBeInTheDocument();
    expect(screen.getByTestId('room-viewer-piece-1')).toHaveTextContent('To the walls: back 0, right 220, front 300, left 0 cm');
  });

  it('piesa se alege din lista (distantele din imagine) si i se deschide configuratia; alta camera → alte cifre', () => {
    const empty: StudioScene = { ...scene, id: 'y', name: 'Hol', room: { ...scene.room, widthM: 3 }, openings: [], placements: [scene.placements[0]] };
    show([dto(scene), dto(empty, 'b')]);
    const first = screen.getByTestId('room-viewer-piece-1');
    fireEvent.click(first);
    expect(first).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(first);
    expect(first).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(screen.getByRole('button', { name: 'Vezi configurația piesei 2' }));
    expect(screen.getByTestId('piece-viewer')).toHaveTextContent('WALL_CABINET');
    fireEvent.click(screen.getByRole('button', { name: 'Hol' }));
    expect(screen.getByText('3,00 × 3,60 m, pereți de 2,60 m')).toBeInTheDocument();
    expect(screen.getByText(ro.Scene3d.clientRoom.noOpenings)).toBeInTheDocument();
    expect(screen.queryByTestId('room-viewer-piece-2')).toBeNull();
  });

  it('imaginea are nume pentru cititorul de ecran', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({} as never);
    show([dto(scene)]);
    expect(screen.getByRole('img', { name: 'Dormitor în 3D, 2 piese. Numele și dimensiunile sunt scrise lângă imagine.' })).toBeInTheDocument();
  });

  it('un browser doar cu WebGL vechi: mesajul si camera in cifre, nu o imagine goala', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(((kind: string) => (kind === 'webgl' ? {} : null)) as never);
    show([dto(scene)]);
    expect(screen.getByText(ro.Studio.roomViewer.webglMissing)).toBeInTheDocument();
    expect(screen.queryByTestId('room-viewer-corner')).toBeNull();
    expect(screen.getByTestId('room-viewer-facts')).toBeInTheDocument();
  });

  it('fara 3D, cererea cu casa intreaga arata tot camera in cifre, nu un dialog gol', () => {
    const one = dto(scene);
    show([{ ...one, data: { ...one.data, house: defaultStudioHouse([scene]) } } as never]);
    expect(screen.getByText(ro.Studio.roomViewer.webglMissing)).toBeInTheDocument();
    expect(screen.getByTestId('room-viewer-facts')).toHaveTextContent('4,20 × 3,60 m');
    expect(screen.queryByRole('button', { name: ro.Studio.house['3d'] })).toBeNull();
  });

  it('o camera salvata gresit nu le ascunde pe celelalte: fereastra spune ca lipseste una', () => {
    const good = dto(scene), bad = { ...dto(scene, 'b'), data: { scene: { id: 'b' }, pieces: {} } } as never;
    const { unmount } = show([bad, good]);
    expect(screen.getByTestId('room-viewer-unreadable')).toHaveTextContent('O cameră nu s-a putut citi, deci lipsește de aici. Datele ei sunt păstrate.');
    expect(screen.getByText('4,20 × 3,60 m, pereți de 2,60 m')).toBeInTheDocument();
    unmount();
    const { unmount: close } = show([good]);
    expect(screen.queryByTestId('room-viewer-unreadable')).toBeNull();
    close();
    show([bad]);
    expect(screen.getByText(ro.Configurator.config3d.furniture.invalidSavedConfig)).toBeInTheDocument();
  });
});
