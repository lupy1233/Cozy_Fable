import { render } from '@testing-library/react';
import { initialPieceConfig } from '@marketplace/shared';
import { NextIntlClientProvider } from 'next-intl';
import { Children, isValidElement, type ReactNode } from 'react';
import { expect, it, vi } from 'vitest';
import ro from '@/messages/ro.json';

/* poza piesei care pleaca in cerere: se face doar cat browserul tine placa video, altfel un cadru gol ar lua locul pozei bune */
const card = vi.hoisted(() => ({ lost: false, drawn: 0 }));
vi.mock('@react-three/drei', () => ({ OrbitControls: () => null }));
vi.mock('@react-three/fiber', () => ({
  useFrame: () => undefined,
  useThree: (pick: (s: object) => unknown) => pick({
    scene: { traverse: () => undefined }, camera: {},
    gl: {
      getContext: () => ({ isContextLost: () => card.lost }), getPixelRatio: () => 3, getSize: () => ({ width: 800, height: 600 }), setPixelRatio: () => undefined,
      render: () => { card.drawn += 1; }, domElement: { toDataURL: () => 'data:image/png;base64,AAAA' },
    },
  }),
  Canvas: ({ children }: { children: ReactNode }) => <>{Children.toArray(children).filter((c) => isValidElement(c) && typeof c.type === 'function' && c.type.name === 'SnapshotBridge')}</>,
}));

import { PieceCanvas, type SnapshotFn } from './piece-canvas';

it('fara placa video nu iese nicio poza; cu ea, cadrul se deseneaza si se da', () => {
  let shoot: SnapshotFn = () => { throw new Error('neprimita'); };
  render(
    <NextIntlClientProvider locale="ro" messages={ro}>
      <PieceCanvas kind="WARDROBE" config={initialPieceConfig('WARDROBE')} onSnapshotReady={(fn) => { shoot = fn; }} />
    </NextIntlClientProvider>,
  );
  expect(shoot()).toBe('data:image/png;base64,AAAA');
  expect(card.drawn).toBe(1);
  card.lost = true;
  expect(shoot()).toBeNull();
  expect(card.drawn).toBe(1);
});
