import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { describe, expect, it } from 'vitest';
import ro from '../../messages/ro.json';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from './dialog';

// Fereastra deschisa din cod (fara DialogTrigger): dupa inchidere focusul se intoarce la butonul care a deschis-o.
function Page({ moves = false }: { moves?: boolean }) {
  const [open, setOpen] = useState(false);
  const status = useRef<HTMLParagraphElement>(null);
  return (
    <NextIntlClientProvider locale="ro" messages={ro}>
      <button type="button" onClick={() => setOpen(true)}>
        Deschide
      </button>
      <p ref={status} tabIndex={-1}>
        Trimisă
      </p>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogTitle>Sigur?</DialogTitle>
          <DialogDescription>O singură dată.</DialogDescription>
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              if (moves) requestAnimationFrame(() => status.current?.focus());
            }}
          >
            Da
          </button>
        </DialogContent>
      </Dialog>
    </NextIntlClientProvider>
  );
}
const open = () => {
  const button = screen.getByRole('button', { name: 'Deschide' });
  button.focus();
  fireEvent.click(button);
  return button;
};

describe('Dialog', () => {
  it('inchisa cu Escape: focusul se intoarce la butonul care a deschis-o', async () => {
    render(<Page />);
    const button = open();
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(button).toHaveFocus());
  });

  it('daca pagina a mutat focusul dupa inchidere, ramane unde l-a pus', async () => {
    render(<Page moves />);
    open();
    fireEvent.click(screen.getByRole('button', { name: 'Da' }));
    await waitFor(() => expect(screen.getByText('Trimisă')).toHaveFocus());
    await new Promise((done) => setTimeout(done, 60));
    expect(screen.getByText('Trimisă')).toHaveFocus();
  });
});

// Pagina muta focusul in acelasi pas in care inchide fereastra (nu cu un cadru mai tarziu, ca in cazul de sus)
function Sends() {
  const [open, setOpen] = useState(false);
  const [sent, setSent] = useState(false);
  const line = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (sent) line.current?.focus();
  }, [sent]);
  return (
    <NextIntlClientProvider locale="ro" messages={ro}>
      <main>
        <button type="button" onClick={() => setOpen(true)}>
          Deschide
        </button>
        {sent && (
          <p ref={line} tabIndex={-1}>
            Trimisă
          </p>
        )}
      </main>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogTitle>Sigur?</DialogTitle>
          <DialogDescription>O singură dată.</DialogDescription>
          <button type="button" onClick={() => { setOpen(false); setSent(true); }}>
            Da
          </button>
        </DialogContent>
      </Dialog>
    </NextIntlClientProvider>
  );
}
// Butonul care a deschis fereastra dispare odata cu ce s-a sters
function Deletes() {
  const [open, setOpen] = useState(false);
  const [there, setThere] = useState(true);
  return (
    <NextIntlClientProvider locale="ro" messages={ro}>
      <main>
        {there && (
          <button type="button" onClick={() => setOpen(true)}>
            Deschide
          </button>
        )}
        <a href="#rest">restul paginii</a>
      </main>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogTitle>Ștergi camera?</DialogTitle>
          <DialogDescription>Nu se poate reface.</DialogDescription>
          <button type="button" onClick={() => { setOpen(false); setThere(false); }}>
            Da
          </button>
        </DialogContent>
      </Dialog>
    </NextIntlClientProvider>
  );
}
const settled = () => new Promise((done) => setTimeout(done, 60));

describe('Dialog: focusul nu ramane pe nimic', () => {
  it('pagina il muta in acelasi pas: ramane unde l-a pus', async () => {
    render(<Sends />);
    open();
    fireEvent.click(screen.getByRole('button', { name: 'Da' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await settled();
    expect(screen.getByText('Trimisă')).toHaveFocus();
  });

  it('butonul care a deschis-o a disparut: tastatura continua de la continutul paginii, care nu ramane un loc de oprire', async () => {
    render(<Deletes />);
    open();
    fireEvent.click(screen.getByRole('button', { name: 'Da' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await settled();
    const main = screen.getByRole('main');
    expect(main).toHaveFocus();
    screen.getByRole('link', { name: 'restul paginii' }).focus();
    expect(main).not.toHaveAttribute('tabindex');
  });
});
