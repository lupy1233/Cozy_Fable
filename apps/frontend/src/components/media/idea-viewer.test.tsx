import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { useState, type ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import ro from '../../messages/ro.json';
import { IdeaViewer, ViewerTag } from './idea-viewer';

const PHOTOS = [
  { id: 'a', title: 'Bucătărie cu insulă', imageUrl: 'https://poze.test/a.jpg', firm: 'Firma A' },
  { id: 'b', title: 'Dressing din stejar', imageUrl: 'https://poze.test/b.jpg', firm: 'Firma B' },
  { id: 'c', title: 'Perete TV', imageUrl: null, firm: 'Firma C' },
];
const T = ro.Inspiration;

function Example({ start = 0, onNavigate, onTag, partial, actions = <input aria-label="Notiță" /> }: { start?: number; onNavigate?: (i: number) => void; onTag?: () => void; partial?: boolean; actions?: ReactNode }) {
  const [index, setIndex] = useState<number | null>(null);
  return (
    <NextIntlClientProvider locale="ro" messages={ro} timeZone="Europe/Bucharest">
      <button type="button" onClick={() => setIndex(start)}>
        Deschide
      </button>
      {index !== null && (
        <IdeaViewer
          photos={PHOTOS}
          index={index}
          onNavigate={(i) => {
            onNavigate?.(i);
            setIndex(i);
          }}
          onClose={() => setIndex(null)}
          partial={partial}
          byline={(p) => `de ${p.firm}`}
          facts={() => <ViewerTag onClick={onTag}>Lemn natur</ViewerTag>}
          actions={() => actions}
        />
      )}
    </NextIntlClientProvider>
  );
}
const open = async (props: Parameters<typeof Example>[0] = {}) => {
  render(<Example {...props} />);
  await userEvent.click(screen.getByRole('button', { name: 'Deschide' }));
};
const stage = () => document.querySelector('[data-viewer-stage]') as HTMLElement;
const swipe = (fromX: number, toX: number, toY = 100) => {
  const at = (clientX: number, clientY: number) => ({ touches: [{ clientX, clientY }], changedTouches: [{ clientX, clientY }] });
  fireEvent.touchStart(stage(), at(fromX, 100));
  fireEvent.touchMove(stage(), at(toX, toY));
  fireEvent.touchEnd(stage(), { ...at(toX, toY), touches: [] });
};

describe('IdeaViewer', () => {
  it('fereastra poarta numele pozei si spune a cata e', async () => {
    await open({ start: 1 });
    expect(screen.getByRole('dialog', { name: 'Dressing din stejar' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Dressing din stejar' })).toHaveAttribute('src', 'https://poze.test/b.jpg');
    expect(screen.getByText('2 din 3')).toBeInTheDocument();
    expect(screen.getByText('de Firma B')).toBeInTheDocument();
  });

  it('butoanele trec la vecini, iar la capete nu fac nimic', async () => {
    const onNavigate = vi.fn();
    await open({ onNavigate });
    const prev = screen.getByRole('button', { name: T.prevPin });
    expect(prev).toHaveAttribute('aria-disabled', 'true');
    await userEvent.click(prev);
    expect(onNavigate).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: T.nextPin }));
    await userEvent.click(screen.getByRole('button', { name: T.nextPin }));
    expect(onNavigate.mock.calls).toEqual([[1], [2]]);
    expect(screen.getByRole('button', { name: T.nextPin })).toHaveAttribute('aria-disabled', 'true');
  });

  it('sagetile tastaturii merg, dar nu cat scrii intr-un camp', async () => {
    const onNavigate = vi.fn();
    await open({ onNavigate });
    await userEvent.keyboard('{ArrowRight}');
    expect(onNavigate).toHaveBeenLastCalledWith(1);
    onNavigate.mockClear();
    await userEvent.type(screen.getByRole('textbox', { name: 'Notiță' }), 'ab{ArrowLeft}{ArrowRight}');
    expect(onNavigate).not.toHaveBeenCalled();
  });

  it('glisarea trece la poza vecina doar dincolo de prag si doar pe orizontala', async () => {
    const onNavigate = vi.fn();
    await open({ onNavigate });
    swipe(300, 270);
    swipe(300, 290, 300);
    expect(onNavigate).not.toHaveBeenCalled();
    swipe(100, 300); // prima poza nu are ce arata la stanga
    expect(onNavigate).not.toHaveBeenCalled();
    swipe(300, 100);
    expect(onNavigate).toHaveBeenLastCalledWith(1);
    swipe(100, 300);
    expect(onNavigate).toHaveBeenLastCalledWith(0);
  });

  it('o poza care lipseste sau nu se incarca lasa un mesaj, nu o iconita rupta', async () => {
    await open({ start: 2 });
    expect(screen.getByRole('img', { name: `Perete TV. ${T.imageUnavailable}` })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: T.prevPin }));
    fireEvent.error(screen.getByRole('img', { name: 'Dressing din stejar' }));
    expect(screen.getByRole('img', { name: `Dressing din stejar. ${T.imageUnavailable}` })).toBeInTheDocument();
  });

  it('focusul ramane in fereastra, iar Escape il intoarce pe butonul care a deschis-o', async () => {
    await open();
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveFocus();
    for (let i = 0; i < 8; i++) {
      await userEvent.tab();
      expect(dialog.contains(document.activeElement)).toBe(true);
    }
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    await vi.waitFor(() => expect(screen.getByRole('button', { name: 'Deschide' })).toHaveFocus());
  });

  // lista de colectii se desface chiar in fereastra (save-button.tsx, look="main")
  function Unfolding() {
    const [open, setOpen] = useState(false);
    return (
      <>
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
          Colecții
        </button>
        {open && <input aria-label="Colecție nouă" />}
      </>
    );
  }

  it('Escape inchide intai lista desfasurata in fereastra si da focusul inapoi butonului ei', async () => {
    await open({ actions: <Unfolding /> });
    const list = screen.getByRole('button', { name: 'Colecții' });
    await userEvent.click(list);
    await userEvent.type(screen.getByRole('textbox', { name: 'Colecție nouă' }), 'Hol{Escape}');
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(list).toHaveFocus();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('cat mai sunt pagini neaduse nu spune „1 din 3”: ar numara doar ce s-a incarcat', async () => {
    await open({ partial: true });
    expect(screen.queryByText(/1 din 3/)).toBeNull();
    expect(screen.getByRole('button', { name: T.nextPin })).toBeInTheDocument();
  });

  it('dupa ce textul s-a derulat, sagetile nu mai raman sub butonul de inchidere (telefon)', async () => {
    await open();
    const page = document.querySelector('[data-viewer-scroll]') as HTMLElement;
    fireEvent.scroll(page, { target: { scrollTop: 120 } });
    expect(screen.getByRole('button', { name: T.nextPin })).toHaveClass('max-lg:invisible');
    fireEvent.scroll(page, { target: { scrollTop: 0 } });
    expect(screen.getByRole('button', { name: T.nextPin })).not.toHaveClass('max-lg:invisible');
  });

  it('o eticheta e buton doar cand filtreaza', async () => {
    const onTag = vi.fn();
    await open({ onTag });
    await userEvent.click(screen.getByRole('button', { name: 'Lemn natur' }));
    expect(onTag).toHaveBeenCalledOnce();
  });
});
