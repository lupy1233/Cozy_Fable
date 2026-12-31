import { render, screen } from '@testing-library/react';
import { defaultPieceConfig, type Piece3dKind, type PieceConfig3d } from '@marketplace/shared';
import { NextIntlClientProvider } from 'next-intl';
import { expect, it, vi } from 'vitest';
import en from '@/messages/en.json';
import ro from '@/messages/ro.json';
import PieceViewer3dDialog from './piece-viewer';

vi.mock('./editor-stage', () => ({ hasWebGl: () => true }));
vi.mock('./piece-canvas', () => ({ PieceCanvas: () => <div data-testid="canvas" /> }));

const show = (kind: Piece3dKind, change: (config: PieceConfig3d) => PieceConfig3d = (c) => c, locale: 'ro' | 'en' = 'ro') =>
  render(
    <NextIntlClientProvider locale={locale} messages={{ ro, en }[locale]} timeZone="Europe/Bucharest">
      <PieceViewer3dDialog piece={kind} config={change(defaultPieceConfig(kind))} onClose={() => {}} />
    </NextIntlClientProvider>,
  );
const T = ro.Configurator.config3d.viewer, BED = ro.Configurator.config3d.furniture.viewerHint;
const shelvesOnly = (c: PieceConfig3d): PieceConfig3d => ({ ...c, columns: c.columns.map((col) => ({ ...col, zones: col.zones.map((z) => ({ ...z, type: 'OPEN' as const, fill: 'SHELVES' as const, count: 1 })) })) });

/* ce promite fereastra e ce se poate face: masuri la apasare doar unde sunt compartimente, usi si sertare doar unde sunt */
it.each([
  ['WARDROBE', T.readOnly, T.hint],
  ['TABLE', T.readOnlyPlain, T.hintPlain],
  ['SOFA', T.readOnlyPlain, T.hintPlain],
  ['BATHROOM_VANITY', T.readOnly, T.hintPlain],
] as [Piece3dKind, string, string][])('%s: randul de sub titlu si indicatia', (kind, line, hint) => {
  show(kind);
  expect(screen.getByText(line)).toBeInTheDocument();
  expect(screen.getByText(hint)).toBeInTheDocument();
});

it('dulapul numai cu polite nu promite usi, dar compartimentele lui isi arata masurile', () => {
  show('WARDROBE', (c) => ({ ...shelvesOnly(c), doorMode: undefined }) as PieceConfig3d);
  expect(screen.getByText(T.readOnlyPlain)).toBeInTheDocument();
  expect(screen.getByText(T.hint)).toBeInTheDocument();
});

it('patul spune ce inseamna masura lui, iar textele exista si in engleza', () => {
  show('BED').unmount();
  show('BED');
  expect(screen.getByText(BED)).toBeInTheDocument();
  show('TABLE', undefined, 'en');
  expect(screen.getByText(en.Configurator.config3d.viewer.hintPlain)).toBeInTheDocument();
});
