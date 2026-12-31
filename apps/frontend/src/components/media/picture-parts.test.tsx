import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { CtaBand } from '../../app/[locale]/_components/cta-band';
import { PhotoCollage } from './photo-collage';
import { PictureCard } from './picture-card';
import { PictureHeader } from './picture-header';

vi.mock('@/i18n/routing', () => ({
  Link: ({ children, href, className }: { children: React.ReactNode; href: string; className?: string }) => (
    <a href={href} className={className}>
      {children}
    </a>
  ),
}));

const picture = <span data-testid="poza" />;

describe('PictureHeader', () => {
  it('titlul e h1-ul paginii, iar numele lui nu amesteca pastila si subtitlul', () => {
    render(<PictureHeader variant="over" picture={picture} title="Compară ofertele" pill="Ai 2 oferte" subtitle="București" back={{ href: '/requests', label: 'Cererile mele' }} />);
    expect(screen.getByRole('heading', { level: 1, name: 'Compară ofertele' })).toBeInTheDocument();
    // o singura legatura inapoi, desi pe telefon si pe ecran lat sta in alt loc
    expect(screen.getAllByRole('link', { name: 'Cererile mele' })).toHaveLength(1);
    expect(screen.getByRole('link', { name: 'Cererile mele' })).toHaveAttribute('href', '/requests');
  });

  it('cu titleAs="h2" devine o sectiune numita, ca pe acasa', () => {
    render(<PictureHeader variant="card" titleAs="h2" picture={picture} title="Baia ta e în producție" actions={<button type="button">Vezi stadiul</button>} />);
    const region = screen.getByRole('region', { name: 'Baia ta e în producție' });
    expect(within(region).getByRole('button', { name: 'Vezi stadiul' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 1 })).toBeNull();
  });
});

describe('PictureCard', () => {
  it('tot cardul e o legatura cu numele titlului, iar meniul si butonul raman separate', async () => {
    const onMenu = vi.fn();
    render(
      <PictureCard
        picture={picture}
        title="Bucătărie în L"
        href="/requests/1"
        line="București"
        menu={
          <button type="button" onClick={onMenu}>
            Mai multe
          </button>
        }
      />,
    );
    const card = screen.getByRole('article', { name: 'Bucătărie în L' });
    expect(within(card).getAllByRole('link')).toHaveLength(1);
    expect(within(card).getByRole('link', { name: 'Bucătărie în L' })).toHaveAttribute('href', '/requests/1');
    await userEvent.click(within(card).getByRole('button', { name: 'Mai multe' }));
    expect(onMenu).toHaveBeenCalledOnce();
  });

  it('cu onOpen titlul e buton, iar fara tinta e doar text', async () => {
    const onOpen = vi.fn();
    const { rerender } = render(<PictureCard picture={picture} title="Perete TV" onOpen={onOpen} />);
    await userEvent.click(screen.getByRole('button', { name: 'Perete TV' }));
    expect(onOpen).toHaveBeenCalledOnce();
    rerender(<PictureCard picture={picture} title="Perete TV" />);
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByRole('heading', { level: 3, name: 'Perete TV' })).toBeInTheDocument();
  });
});

describe('PhotoCollage', () => {
  const photos = ['a', 'b', 'c', 'd'].map((n) => ({ url: `https://poze.test/${n}.jpg`, title: `Lucrarea ${n}` }));
  const shown = () => screen.queryAllByRole('img').map((i) => i.getAttribute('alt'));

  it('arata cel mult trei poze, fara locuri goale', () => {
    const { container, rerender } = render(<PhotoCollage photos={photos} />);
    expect(shown()).toEqual(['Lucrarea a', 'Lucrarea b', 'Lucrarea c']);
    rerender(<PhotoCollage photos={[{ url: null, title: 'x' }, photos[1]]} />);
    expect(shown()).toEqual(['Lucrarea b']);
    expect(container.querySelector('[data-collage]')).toHaveAttribute('data-collage', '1');
  });

  it('o poza care nu se incarca iese, iar urmatoarea ii ia locul', () => {
    render(<PhotoCollage photos={photos} />);
    fireEvent.error(screen.getByRole('img', { name: 'Lucrarea a' }));
    expect(shown()).toEqual(['Lucrarea b', 'Lucrarea c', 'Lucrarea d']);
  });

  it('o semnatura noua pentru aceeasi poza nu o descarca din nou, iar una care nu s-a incarcat mai incearca', () => {
    const at = (n: number) => [
      { url: `https://poze.test/a.jpg?s=${n}`, title: 'Unu' },
      { url: `https://poze.test/b.jpg?s=${n}`, title: 'Doi' },
    ];
    const { rerender } = render(<PhotoCollage photos={at(1)} />);
    const first = screen.getByRole('img', { name: 'Unu' });
    fireEvent.load(first);
    fireEvent.error(screen.getByRole('img', { name: 'Doi' }));
    expect(screen.queryByRole('img', { name: 'Doi' })).toBeNull();

    rerender(<PhotoCollage photos={at(2)} />);
    expect(screen.getByRole('img', { name: 'Unu' })).toBe(first);
    expect(first).toHaveAttribute('src', 'https://poze.test/a.jpg?s=1');
    expect(screen.getByRole('img', { name: 'Doi' })).toHaveAttribute('src', 'https://poze.test/b.jpg?s=2');
  });

  it('fara nicio poza buna nu arata nimic sau arata ce i se da', () => {
    const { container, rerender } = render(<PhotoCollage photos={[]} />);
    expect(container).toBeEmptyDOMElement();
    rerender(<PhotoCollage photos={[{ url: null, title: 'x' }]} fallback={<span>F</span>} />);
    expect(container).toHaveTextContent('F');
  });
});

describe('CtaBand', () => {
  it('are un titlu si un singur indemn, cu sau fara poza', () => {
    const { rerender } = render(<CtaBand title="Ai o cameră de mobilat?" body="Descrie-o." href="/requests/new" label="Începe o cerere" />);
    expect(screen.getByRole('heading', { level: 2, name: 'Ai o cameră de mobilat?' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Începe o cerere' })).toHaveAttribute('href', '/requests/new');
    rerender(<CtaBand title="Ai o cameră de mobilat?" href="/requests/new" label="Începe o cerere" picture={picture} />);
    expect(screen.getAllByRole('link')).toHaveLength(1);
  });
});
