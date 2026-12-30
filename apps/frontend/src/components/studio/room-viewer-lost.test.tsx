import { act, fireEvent, render, screen } from '@testing-library/react';
import { defaultPieceConfig, defaultStudioHouse, type RequestStudioSceneDto, type StudioScene } from '@marketplace/shared';
import { NextIntlClientProvider } from 'next-intl';
import { Children, isValidElement, useState, type ReactElement, type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ro from '../../messages/ro.json';

// placa video: ce afla fereastra cand browserul o ia sau o da inapoi, cate vederi s-au pornit si daca mai porneste una
const card = vi.hoisted(() => ({ says: (_alive: boolean): void => undefined, starts: 0, works: true }));
vi.mock('@/components/production3d/context-watch', () => ({ ContextWatch: () => null }));
vi.mock('@/components/production3d/webgl', async (real) => ({ ...(await real<object>()), probeWebGl: () => card.works }));
vi.mock('@/components/configurator/piece3d/dynamic', () => ({ PieceViewer3dDialog: () => null }));
vi.mock('./house-canvas', () => ({ default: () => <div data-testid="house" /> }));
vi.mock('@react-three/drei', async (real) => ({ ...(await real<object>()), Html: ({ children }: { children: ReactNode }) => <>{children}</> }));
vi.mock('@react-three/fiber', async (real) => {
  const { ContextWatch } = await import('@/components/production3d/context-watch'), { Html } = await import('@react-three/drei');
  return {
    ...(await real<object>()),
    // doar numerele de peste imagine se deseneaza (restul e three.js, fara DOM); paznicul placii video isi lasa functia aici
    Canvas: function Canvas({ children }: { children: ReactNode }) {
      useState(() => { card.starts += 1; });
      const all = Children.toArray(children).filter(isValidElement), watch = all.find((c) => c.type === ContextWatch) as ReactElement<{ onContext: (alive: boolean) => void }> | undefined;
      card.says = watch?.props.onContext ?? (() => undefined);
      return <div data-testid="canvas">{all.filter((c) => c.type === Html)}</div>;
    },
  };
});

import RoomViewer3dDialog from './room-viewer';

const scene: StudioScene = {
  id: 'x', name: 'Dormitor', room: { widthM: 4.2, depthM: 3.6, wallHeightM: 2.6, wallColor: 'VAR', floorColor: 'STEJAR' },
  placements: [{ id: 'p1', pieceId: 'd', x: -1.1, z: -1.5, rotation: 0 }], openings: [],
};
const dto = { id: 'a', name: scene.name, data: { scene, pieces: { d: { id: 'd', name: 'Dulap', kind: 'WARDROBE', config: defaultPieceConfig('WARDROBE'), updatedAt: 1 } }, requestEntryIdKind: 'PERSISTED' } } as never as RequestStudioSceneDto;
const show = (shown: RequestStudioSceneDto = dto) => render(<NextIntlClientProvider locale="ro" messages={ro} timeZone="Europe/Bucharest"><RoomViewer3dDialog scenes={[shown]} onClose={() => undefined} /></NextIntlClientProvider>);

describe('camera clientului — browserul ia placa video', () => {
  beforeEach(() => { card.starts = 0; card.works = true; });

  it('fereastra o spune, numerele nu raman peste mesaj, iar poza nu se mai poate salva; cand placa revine, camera se face din nou', () => {
    show();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByTestId('canvas')).toHaveTextContent('1');
    expect(screen.getByTestId('room-viewer-save')).toBeEnabled();
    act(() => card.says(false));
    expect(screen.getByRole('alert')).toHaveTextContent(ro.Scene3d.lost);
    expect(screen.getByTestId('canvas')).toBeEmptyDOMElement();
    expect(screen.getByTestId('room-viewer-save')).toBeDisabled();
    // ce sta intr-o imagine cu nume nu ajunge la cititorul de ecran: mesajul si butonul ei da
    expect(screen.queryByRole('img', { name: /Dormitor în 3D/ })).toBeNull();
    act(() => card.says(true));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(card.starts).toBe(2);
    expect(screen.getByTestId('canvas')).toHaveTextContent('1');
  });

  it('casa si camera au fiecare scena ei: la trecerea dintre ele browserul e intrebat din nou, iar mesajul nu ramane peste o camera vie', async () => {
    show({ ...dto, data: { ...dto.data, house: defaultStudioHouse([scene]) } } as never);
    const house = screen.getByRole('button', { name: ro.Studio.house['3d'] });
    expect(await screen.findByTestId('house')).toBeInTheDocument();
    // dupa mai multe caderi browserul refuza o vreme orice vedere noua: camera ar fi o fereastra goala
    card.works = false;
    fireEvent.click(house);
    expect(screen.getByRole('alert')).toHaveTextContent(ro.Scene3d.lost);
    expect(screen.getByTestId('room-viewer-save')).toBeDisabled();
    fireEvent.click(house);
    card.works = true;
    fireEvent.click(house);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByTestId('canvas')).toHaveTextContent('1');
  });

  it('butonul o porneste din nou; daca browserul inca refuza, o spune si butonul ramane', () => {
    show();
    act(() => card.says(false));
    card.works = false;
    fireEvent.click(screen.getByRole('button', { name: ro.Scene3d.retry }));
    expect(screen.getByRole('alert')).toHaveTextContent(ro.Scene3d.lostStill);
    expect(card.starts).toBe(1);
    card.works = true;
    fireEvent.click(screen.getByRole('button', { name: ro.Scene3d.retry }));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(card.starts).toBe(2);
  });
});
