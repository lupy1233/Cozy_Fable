import { fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import ro from '../../messages/ro.json';
import { StudioFirstCard } from './studio-first-card';

const s = ro.Studio;
function open(props: Partial<Parameters<typeof StudioFirstCard>[0]> = {}) {
  const on = { onEmpty: vi.fn(), onDrafts: vi.fn(), onTour: vi.fn(), onClose: vi.fn() };
  render(<NextIntlClientProvider locale="ro" messages={ro}><StudioFirstCard sample signedIn={false} {...on} {...props} /></NextIntlClientProvider>);
  return on;
}
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

describe('cartonasul primei vizite', () => {
  it('nu e o fereastra peste pagina si se inchide din X', () => {
    const { onClose } = open();
    expect(screen.queryByRole('dialog')).toBeNull();
    press(s.tutorial.skipAll);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('vizitatorul poate porni de la zero sau poate cere turul', () => {
    const { onEmpty, onTour } = open();
    press(s.first.empty);
    press(s.first.tour);
    expect(onEmpty).toHaveBeenCalledOnce();
    expect(onTour).toHaveBeenCalledOnce();
    expect(screen.queryByRole('button', { name: s.myDrafts })).toBeNull();
  });

  it('cine are cont ajunge de aici la desenele lui salvate', () => {
    const { onDrafts } = open({ signedIn: true });
    press(s.myDrafts);
    expect(onDrafts).toHaveBeenCalledOnce();
  });

  it('peste un desen al omului nu ofera golirea', () => {
    open({ sample: false });
    expect(screen.queryByRole('button', { name: s.first.empty })).toBeNull();
  });
});
