import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { useState, type ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import ro from '@/messages/ro.json';
import { ConfirmDialog } from './dialog';

vi.mock('@/i18n/routing', () => ({ Link: ({ children, href }: { children: ReactNode; href: string }) => <a href={href}>{children}</a> }));

function Page({ onConfirm, removeOpener = false }: { onConfirm: () => void; removeOpener?: boolean }) {
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState(false);
  return (
    <main id="main" tabIndex={-1}>
      {!(done && removeOpener) && (
        <button type="button" onClick={() => setOpen(true)}>
          deschide
        </button>
      )}
      <ConfirmDialog
        open={open}
        onClose={() => setOpen(false)}
        title="Titlu"
        confirmLabel="Da"
        onConfirm={() => {
          onConfirm();
          setDone(true);
          setOpen(false);
        }}
      />
    </main>
  );
}

const show = (props: Parameters<typeof Page>[0]) =>
  render(
    <NextIntlClientProvider locale="ro" messages={ro} timeZone="Europe/Bucharest">
      <Page {...props} />
    </NextIntlClientProvider>,
  );
const openIt = () => {
  const opener = screen.getByRole('button', { name: 'deschide' });
  opener.focus();
  fireEvent.click(opener);
  return opener;
};

describe('ConfirmDialog', () => {
  it('Escape inchide fara confirmare si intoarce focusul la butonul care a deschis', async () => {
    const onConfirm = vi.fn();
    show({ onConfirm });
    const opener = openIt();
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toContainElement(document.activeElement as HTMLElement);
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await waitFor(() => expect(opener).toHaveFocus());
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('cand butonul a disparut dupa actiune, focusul ajunge pe continutul paginii', async () => {
    const onConfirm = vi.fn();
    show({ onConfirm, removeOpener: true });
    openIt();
    fireEvent.click(await screen.findByRole('button', { name: 'Da' }));
    await waitFor(() => expect(screen.getByRole('main')).toHaveFocus());
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });
});
