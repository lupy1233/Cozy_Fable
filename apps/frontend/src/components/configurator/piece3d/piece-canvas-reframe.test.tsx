import { Children, isValidElement, type ReactElement, type ReactNode } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { initialPieceConfig } from '@marketplace/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ro from '@/messages/ro.json';
import en from '@/messages/en.json';

// Etapa 9 (l1): butonul „Reincadreaza” al scenei 3D trimite o cheie noua camerei piesei.
const rig = vi.hoisted(() => ({ calls: [] as { reframeKey?: number; width: number }[] }));
// placa video: ce afla pagina cand browserul o ia sau o da inapoi, cate vederi s-au pornit si daca mai porneste una
const card = vi.hoisted(() => ({ says: (_alive: boolean): void => undefined, starts: 0, works: true }));
vi.mock('@/components/production3d/context-watch', () => ({ ContextWatch: () => null }));
vi.mock('@/components/production3d/webgl', async (real) => ({ ...(await real<object>()), probeWebGl: () => card.works }));

vi.mock('./stable-orbit-camera', () => {
  function PieceCameraRig(props: { reframeKey?: number; width: number }) {
    rig.calls.push(props);
    return null;
  }
  return { PieceCameraRig };
});
vi.mock('@react-three/drei', () => ({ OrbitControls: () => null }));
vi.mock('@react-three/fiber', async () => {
  const camera = await import('./stable-orbit-camera'), { useState } = await import('react');
  const { ContextWatch } = await import('@/components/production3d/context-watch');
  return {
    useThree: () => ({}),
    useFrame: () => undefined,
    // randam doar camera piesei (restul scenei e three.js, fara DOM); paznicul placii video isi lasa functia aici
    Canvas: function Canvas({ children }: { children: ReactNode }) {
      useState(() => { card.starts += 1; });
      const all = Children.toArray(children), watch = all.find((c) => isValidElement(c) && c.type === ContextWatch) as ReactElement<{ onContext: (alive: boolean) => void }> | undefined;
      card.says = watch?.props.onContext ?? (() => undefined);
      return <div data-testid="canvas">{all.filter((c) => isValidElement(c) && c.type === camera.PieceCameraRig)}</div>;
    },
  };
});

import { PieceCanvas } from './piece-canvas';

function renderCanvas(locale: 'ro' | 'en') {
  return render(
    <NextIntlClientProvider locale={locale} messages={locale === 'ro' ? ro : en}>
      <PieceCanvas kind="WARDROBE" config={initialPieceConfig('WARDROBE')} />
    </NextIntlClientProvider>,
  );
}

describe('PieceCanvas — Reincadreaza', () => {
  it('arata butonul (RO / EN) si la apasare cere o noua incadrare', () => {
    rig.calls.length = 0;
    renderCanvas('ro');
    const button = screen.getByRole('button', { name: ro.Configurator.config3d.reframeLabel });
    expect(button).toHaveTextContent('Reîncadrează');
    expect(rig.calls.at(-1)?.reframeKey).toBe(0);
    fireEvent.click(button);
    expect(rig.calls.at(-1)?.reframeKey).toBe(1);
    fireEvent.click(button);
    expect(rig.calls.at(-1)?.reframeKey).toBe(2);
  });

  it('eticheta in engleza', () => {
    renderCanvas('en');
    expect(screen.getByTestId('reframe-3d')).toHaveTextContent('Reframe');
  });
});

describe('PieceCanvas — browserul ia placa video', () => {
  beforeEach(() => { card.starts = 0; card.works = true; });

  it('piesa a disparut: pagina o spune; cand browserul o da inapoi, vederea se face din nou singura', () => {
    renderCanvas('ro');
    expect(screen.queryByRole('alert')).toBeNull();
    act(() => card.says(false));
    expect(screen.getByRole('alert')).toHaveTextContent(ro.Scene3d.lost);
    // cotele ramase ale piesei (eticheta cotei la care se lucreaza are z-[1]) nu se mai scriu peste mesaj
    expect(screen.getByRole('alert')).toHaveClass('z-[2]');
    act(() => card.says(true));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(card.starts).toBe(2);
  });

  it('butonul porneste vederea din nou; daca browserul inca refuza, o spune si butonul ramane', () => {
    renderCanvas('ro');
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
