import { fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { ENGINE_VERSION, sampleKitchenL } from '@marketplace/pricing';
import type { QuotingDraft } from '@marketplace/shared';
import { describe, expect, it, vi } from 'vitest';
import ro from '@/messages/ro.json';
import baseCatalog from '../../../../../../../packages/pricing/test/fixtures/catalog.snapshot.json';
import { pricingFromTotals, priceDraftLocal, type LocalEngine } from '@/lib/quoting/price-local';
import { Scene3dButton } from './scene3d-button';

// OR-7a: butonul 3D din spatiul de lucru construieste scena doar la deschidere, din ultimul calcul afisat
const seen = vi.hoisted(() => ({ props: [] as { mode: string; view: { rooms: { panels: unknown[] }[] } | null }[] }));
vi.mock('@/components/quoting3d', () => ({
  Scene3dDialog: (p: { mode: string; view: { rooms: { panels: unknown[] }[] } | null; onClose: () => void }) => {
    seen.props.push(p);
    return <div data-testid="scene3d-mock"><button type="button" onClick={p.onClose}>x</button></div>;
  },
}));

const eng: LocalEngine = { catalog: baseCatalog as never, resolved: undefined, warnings: [], today: '2026-07-22', engineVersion: ENGINE_VERSION };
const draft = sampleKitchenL() as unknown as QuotingDraft;
const cabinets = pricingFromTotals(priceDraftLocal(draft, eng), 'local', ENGINE_VERSION, 'k').cabinets;

const wrap = (ui: React.ReactNode) => render(<NextIntlClientProvider locale="ro" messages={ro}>{ui}</NextIntlClientProvider>);

describe('Scene3dButton', () => {
  it('fara calcul: dezactivat', () => {
    wrap(<Scene3dButton title="Proiect" draft={draft} cabinets={undefined} catalog={[]} />);
    expect(screen.getByTestId('scene3d-open')).toBeDisabled();
  });

  it('deschide fereastra firmei cu scena bucatariei (o camera, piesele corpurilor)', () => {
    seen.props.length = 0;
    wrap(<Scene3dButton title="Proiect" draft={draft} cabinets={cabinets} catalog={[]} />);
    expect(seen.props).toHaveLength(0);
    fireEvent.click(screen.getByTestId('scene3d-open'));
    const last = seen.props.at(-1)!;
    expect(last.mode).toBe('firm');
    expect(last.view?.rooms).toHaveLength(1);
    expect(last.view?.rooms[0].panels.length).toBeGreaterThan(50);
    fireEvent.click(screen.getByRole('button', { name: 'x' }));
    expect(screen.queryByTestId('scene3d-mock')).toBeNull();
  });
});
