import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import type { DraftCabinet } from '@/lib/quoting/workspace-model';
import ro from '../../../../messages/ro.json';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { PanelImportBlock, RowImportMarks, UndoImportNotice, changedCabinetIds } from './import-marks';

vi.mock('@/components/ui/toaster', () => ({ toast: { error: vi.fn(), success: vi.fn(), message: vi.fn() } }));

// OR-5a — semnele corpurilor venite din cerere in spatiul de lucru (date inventate)
const LOT = '00000000-0000-4000-8000-0000000000b1';
const cab = (sursa?: Record<string, unknown>) => ({ id: 'c1', tip: 'dor_dulap', latime: 2400, inaltime: 2300, adancime: 600, ...(sursa ? { sursa } : {}) }) as unknown as DraftCabinet;
const wrap = (ui: React.ReactNode) =>
  render(
    <NextIntlClientProvider locale="ro" messages={ro} timeZone="Europe/Bucharest">
      {ui}
    </NextIntlClientProvider>,
  );
const t = ro.Quoting.import;

describe('semnele importului (OR-5a)', () => {
  it('randul: nimic pe corpurile firmei; „De verificat (2)” / „Alege” / „Din cerere” / „S-a schimbat în cerere”', () => {
    const { rerender } = wrap(<RowImportMarks cabinet={cab()} changed={false} />);
    expect(screen.queryByTestId('row-import-flags')).toBeNull();
    const again = (c: DraftCabinet, changed = false) =>
      rerender(
        <NextIntlClientProvider locale="ro" messages={ro} timeZone="Europe/Bucharest">
          <RowImportMarks cabinet={c} changed={changed} />
        </NextIntlClientProvider>,
      );
    again(cab({ cheie: 'room:a', lot: LOT, parte: 'main', semne: ['decor', 'plinth'] }));
    expect(screen.getByTestId('row-import-flags').textContent).toBe(`${t.check} (2)`);
    again(cab({ cheie: 'room:a', lot: LOT, parte: 'main', semne: ['product'] }));
    expect(screen.getByTestId('row-import-flags').textContent).toBe(`${t.choose} (1)`);
    again(cab({ cheie: 'room:a', lot: LOT, parte: 'main' }));
    expect(screen.getByTestId('row-import-source').textContent).toBe(t.workspace.fromRequest);
    again(cab({ cheie: 'room:a', lot: LOT, parte: 'main', semne: ['decor'] }), true);
    expect(screen.getByTestId('row-import-changed').textContent).toBe(t.workspace.changed);
  });

  it('„Am verificat” scoate semnele si pastreaza restul sursei; in doar citire butonul lipseste', async () => {
    const onPatch = vi.fn();
    const source = { cheie: 'room:a', lot: LOT, parte: 'main', semne: ['decor'], pozitie: { perete: 'A', ordine: 1 } };
    const { unmount } = wrap(<PanelImportBlock cabinet={cab(source)} changed={false} readOnly={false} onPatch={onPatch} />);
    expect(screen.getByText(t.flagHints.decor)).toBeInTheDocument();
    await userEvent.click(screen.getByTestId('panel-import-reviewed'));
    expect(onPatch).toHaveBeenCalledWith({ sursa: { cheie: 'room:a', lot: LOT, parte: 'main', pozitie: { perete: 'A', ordine: 1 } } });
    unmount();
    wrap(<PanelImportBlock cabinet={cab(source)} changed={false} readOnly onPatch={onPatch} />);
    expect(screen.queryByTestId('panel-import-reviewed')).toBeNull();
  });

  it('OR-5: corpul propus de AI — „Propunerea AI” pe rand; observatia si „AI nu e sigur” raman in panou si dupa „Am verificat”', () => {
    const { unmount } = wrap(<RowImportMarks cabinet={cab({ cheie: 'ai:0a1b2c3d4e5f:0-0-0', lot: LOT, parte: '0-0-0' })} changed={false} />);
    expect(screen.getByTestId('row-import-source').textContent).toBe(t.workspace.fromAi);
    unmount();
    wrap(<PanelImportBlock cabinet={cab({ cheie: 'ai:0a1b2c3d4e5f:0-0-0', lot: LOT, parte: '0-0-0', nota: 'Sertarele par push-to-open.', incredere: 'mica' })} changed={false} readOnly={false} onPatch={vi.fn()} />);
    expect(screen.getByTestId('panel-import').textContent).toContain(t.workspace.fromAi);
    expect(screen.getByTestId('panel-import-ai-note').textContent).toBe(`${t.workspace.aiUnsure} Sertarele par push-to-open.`);
  });

  it('corpurile schimbate in cerere vin din starea surselor (doar CHANGED)', () => {
    expect(
      changedCabinetIds({
        claimSlotId: 's',
        batches: [],
        sources: [
          { key: 'room:a', status: 'CHANGED', batchId: LOT, cabinetIds: ['c1', 'c2'] },
          { key: 'room:b', status: 'ADDED', batchId: LOT, cabinetIds: ['c3'] },
        ],
      }),
    ).toEqual(new Set(['c1', 'c2']));
  });
});

describe('anuntul de anulare (revizia OR-5)', () => {
  const SOURCES = { claimSlotId: null, items: [], batches: [{ batchId: LOT, cabinets: 3 }] } as never;
  const mountNotice = (aiBatches?: Set<string>) =>
    render(
      <QueryClientProvider client={new QueryClient()}>
        <NextIntlClientProvider locale="ro" messages={ro} timeZone="Europe/Bucharest">
          <UndoImportNotice projectId="p1" sources={SOURCES} unsaved={false} readOnly={false} onUndone={async () => true} aiBatches={aiBatches} />
        </NextIntlClientProvider>
      </QueryClientProvider>,
    );
  it('lotul unei citiri AI: „Propunerea AI”, nu „Din cerere”', () => {
    mountNotice(new Set([LOT]));
    expect(screen.getByTestId('undo-import-notice')).toHaveTextContent(`${t.workspace.fromAi}: 3`);
    expect(screen.getByTestId('undo-import')).toHaveAttribute('title', t.workspace.undoBatchHintAi);
  });
  it('lotul din cerere: „Din cerere”', () => {
    mountNotice();
    expect(screen.getByTestId('undo-import-notice')).toHaveTextContent(`${t.workspace.fromRequest}: 3`);
  });
});
