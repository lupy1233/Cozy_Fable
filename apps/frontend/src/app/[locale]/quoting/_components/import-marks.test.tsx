import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import type { DraftCabinet } from '@/lib/quoting/workspace-model';
import ro from '../../../../messages/ro.json';
import { PanelImportBlock, RowImportMarks, changedCabinetIds } from './import-marks';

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
