import { fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ro from '../../../messages/ro.json';
import { ChatSheet, ChatSheetButton } from './chat-sheet';

const NAME = 'Conversația cu Firma A';
const setNarrow = (on: boolean) =>
  vi.mocked(window.matchMedia).mockImplementation((query: string) => ({
    matches: on && query === '(max-width: 1023.98px)',
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }));

function Page({ sheet, unread = 0 }: { sheet?: boolean; unread?: number }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <ChatSheetButton unread={unread} onClick={() => setOpen(true)} />
      <ChatSheet open={open} onClose={() => setOpen(false)} label={NAME} sheet={sheet}>
        <textarea aria-label="mesaj" />
        <button type="button">Trimite</button>
      </ChatSheet>
    </>
  );
}
const show = (ui: React.ReactNode) => render(<NextIntlClientProvider locale="ro" messages={ro}>{ui}</NextIntlClientProvider>);
/* jsdom nu masoara nimic: totul are o caseta, in afara de ce e ascuns */
const measure = () => vi.spyOn(HTMLElement.prototype, 'getClientRects').mockReturnValue([{}] as unknown as DOMRectList);

describe('ChatSheet', () => {
  afterEach(() => { setNarrow(false); vi.restoreAllMocks(); });

  it('pe telefon: inchisa e ascunsa; „Mesaje” o deschide ca fereastra cu nume, iar X si Escape o inchid', () => {
    setNarrow(true);
    show(<Page unread={2} />);
    const section = screen.getByLabelText(NAME);
    expect(section.className).toContain('max-lg:hidden');
    expect(screen.queryByRole('dialog')).toBeNull();
    const open = screen.getByRole('button', { name: /Mesaje/ });
    expect(open).toHaveTextContent('2 mesaje noi');
    fireEvent.click(open);
    const dialog = screen.getByRole('dialog', { name: NAME });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(document.body.style.overflow).toBe('hidden');
    fireEvent.click(screen.getByRole('button', { name: 'Închide' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.body.style.overflow).toBe('');
    fireEvent.click(open);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('mesajul inceput ramane scris dupa inchidere: conversatia e montata o singura data', () => {
    setNarrow(true);
    show(<Page />);
    const field = screen.getByLabelText('mesaj');
    fireEvent.click(screen.getByRole('button', { name: /Mesaje/ }));
    fireEvent.change(field, { target: { value: 'Se poate cu blat de stejar?' } });
    fireEvent.keyDown(document, { key: 'Escape' });
    fireEvent.click(screen.getByRole('button', { name: /Mesaje/ }));
    expect(screen.getAllByLabelText('mesaj')).toHaveLength(1);
    expect(screen.getByLabelText('mesaj')).toBe(field);
    expect(field).toHaveValue('Se poate cu blat de stejar?');
  });

  it('focusul intra in foaie, ramane in ea si se intoarce la buton', () => {
    setNarrow(true);
    measure();
    show(<Page />);
    const open = screen.getByRole('button', { name: /Mesaje/ });
    open.focus();
    fireEvent.click(open);
    // pe foaie, nu in camp: altfel tastatura telefonului ar acoperi mesajele
    expect(screen.getByRole('dialog')).toHaveFocus();
    const close = screen.getByRole('button', { name: 'Închide' }), send = screen.getByRole('button', { name: 'Trimite' });
    send.focus();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(close).toHaveFocus();
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(send).toHaveFocus();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(open).toHaveFocus();
  });

  it('pe calculator si fara `sheet` sta in pagina, fara fereastra', () => {
    const { unmount } = show(<Page />);
    fireEvent.click(screen.getByRole('button', { name: /Mesaje/ }));
    expect(screen.queryByRole('dialog')).toBeNull();
    unmount();
    setNarrow(true);
    show(<Page sheet={false} />);
    expect(screen.getByLabelText(NAME).className).not.toContain('hidden');
    fireEvent.click(screen.getByRole('button', { name: /Mesaje/ }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
