import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ro from '../../messages/ro.json';
import { sampleRoom } from './sample-room';
import { ArOnPhone, ArPiece, ArRoom } from './studio-ar';

const seen = vi.hoisted(() => ({ whats: [] as unknown[], supported: false, me: undefined as undefined | { id: string } }));
vi.mock('@/components/production3d/ar-button', () => ({
  ArButton: ({ what, render: draw }: { what: { only?: string }; render: (button: object, text: { label: string; hint: string }) => React.ReactNode }) => {
    seen.whats.push(what);
    return draw({ 'data-testid': 'ar-open' }, { label: what.only ? 'Vezi piesa în camera ta' : 'Vezi în camera ta', hint: 'Mărime reală, culori orientative' });
  },
}));
vi.mock('@/lib/ar/support', () => ({ useArSupport: () => seen.supported }));
vi.mock('@/hooks/use-auth', () => ({ useMe: () => ({ data: seen.me }) }));
vi.mock('@/i18n/routing', () => ({ Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));

const s = ro.Studio, room = sampleRoom('Living', (kind) => kind), scene = room.scenes[0];
const inPage = (ui: React.ReactElement) => render(<NextIntlClientProvider locale="ro" messages={ro}>{ui}</NextIntlClientProvider>);

beforeEach(() => { seen.whats = []; seen.supported = false; seen.me = undefined; });

describe('„Vezi in camera ta” pe telefon', () => {
  it('butonul camerei primeste chiar obiectele din magazin, nu copii: altfel fisierul s-ar face la fiecare desenare', () => {
    inPage(<ArRoom scene={scene} pieces={room.pieces} />);
    const what = seen.whats[0] as { studio: { placements: unknown; pieces: unknown }; only?: string };
    expect(what.studio.placements).toBe(scene.placements);
    expect(what.studio.pieces).toBe(room.pieces);
    expect(what.only).toBeUndefined();
    // randul mic se citeste, nu e intr-un titlu ascuns
    expect(screen.getByText('Mărime reală, culori orientative')).toBeTruthy();
  });

  it('poarta semnul dupa care cartonasul primei vizite se scurteaza pe un telefon scund', () => {
    inPage(<ArRoom scene={scene} pieces={room.pieces} />);
    expect(document.querySelector('[data-ar-room]')).toBe(screen.getByTestId('ar-open'));
  });

  it('butonul piesei cere doar piesa aleasa', () => {
    inPage(<ArPiece scene={scene} pieces={room.pieces} placementId="loc-canapea" />);
    expect(seen.whats[0]).toMatchObject({ only: 'loc-canapea' });
    expect(screen.getByRole('button', { name: /Vezi piesa în camera ta/ })).toBeTruthy();
  });
});

describe('„Vezi in camera ta” pe calculator', () => {
  const open = () => fireEvent.click(screen.getByRole('button', { name: s.ar.open }));

  it('vizitatorului ii spune cinstit ca desenul sta doar aici, apoi drumul prin cont', async () => {
    inPage(<ArOnPhone onDrafts={vi.fn()} />);
    open();
    await waitFor(() => screen.getByRole('dialog'));
    expect(screen.getByText(s.ar.local)).toBeTruthy();
    expect(screen.getAllByRole('listitem').map((li) => li.textContent?.replace(/^\d/, ''))).toEqual([s.ar.account, s.ar.phone, s.ar.look]);
    expect(screen.getByRole('link', { name: s.goToLogin }).getAttribute('href')).toBe('/login?redirect=/studio');
  });

  it('cine e in cont ajunge direct la ciornele lui', async () => {
    seen.me = { id: 'u1' };
    const onDrafts = vi.fn();
    inPage(<ArOnPhone onDrafts={onDrafts} />);
    open();
    await waitFor(() => screen.getByRole('dialog'));
    expect(screen.queryByText(s.ar.local)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: s.ar.drafts }));
    expect(onDrafts).toHaveBeenCalledOnce();
  });

  it('unde merge chiar aici (iPad), explicatia lipseste: acolo e butonul adevarat', () => {
    seen.supported = true;
    inPage(<ArOnPhone onDrafts={vi.fn()} />);
    expect(screen.queryByRole('button')).toBeNull();
  });
});
