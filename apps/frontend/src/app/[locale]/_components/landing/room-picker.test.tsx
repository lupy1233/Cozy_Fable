import { act, createEvent, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../../../../messages/en.json';
import ro from '../../../../messages/ro.json';
import { useChosenRooms } from '@/stores/chosen-rooms';

const h = vi.hoisted(() => ({
  RENDERS: {} as Record<string, unknown>,
  role: null as string | null,
  push: vi.fn(),
  handOver: vi.fn(),
  prepare: vi.fn(),
}));
vi.mock('@/components/media/renders.generated', () => ({ RENDERS: h.RENDERS }));
vi.mock('@/hooks/use-auth', () => ({ useSessionRole: () => ({ role: h.role, isLoading: false }) }));
vi.mock('./room-handover', () => ({ handOverRooms: h.handOver, prepareHandOver: h.prepare }));
vi.mock('@/i18n/routing', () => ({
  useRouter: () => ({ push: h.push }),
  Link: ({ children, href, ...rest }: { children: ReactNode; href: string }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const { Link } = await import('@/i18n/routing');
const { RoomPicker } = await import('./room-picker');
const { RoomLinks } = await import('./room-links');
const { RoomBlock } = await import('./room-block');

const show = (node: ReactNode, locale: 'ro' | 'en' = 'ro') =>
  render(
    <NextIntlClientProvider locale={locale} messages={locale === 'ro' ? ro : en}>
      {node}
    </NextIntlClientProvider>,
  );
// casa in cadrul paginii, cu butonul din antet deasupra ei
const house = (locale: 'ro' | 'en' = 'ro') =>
  show(
    <RoomLinks>
      <Link href="/requests/new">Din antet</Link>
      <main>
        <RoomPicker />
      </main>
    </RoomLinks>,
    locale,
  );
const room = (name: string) => screen.getByRole('button', { name });
const cta = () => within(screen.getByRole('main')).getByRole('link');
// cuvintele scurte au dupa ele un spatiu care nu se rupe (glue.ts)
const note = () => cta().parentElement?.querySelector('p')?.textContent?.replace(/\u00a0/g, ' ');
const headerLink = () => screen.getByRole('link', { name: 'Din antet' });
const chosen = () => useChosenRooms.getState().rooms;
const settle = () => act(async () => undefined);
const ROOM_RENDERS = ['kitchen', 'living', 'bedroom', 'dressing', 'office', 'bathroom', 'hallway'].map((r) => `room-${r}`);
const publish = (...names: string[]) =>
  names.forEach((n) => (h.RENDERS[n] = { width: 1200, height: 800, hash: 'aaaa1111', widths: [480, 800], tone: '#c8b59a' }));

beforeEach(() => {
  for (const name of Object.keys(h.RENDERS)) delete h.RENDERS[name];
  useChosenRooms.setState({ rooms: [] });
  h.role = null;
  h.push.mockReset();
  h.prepare.mockReset().mockResolvedValue(false);
  h.handOver.mockReset().mockResolvedValue(true);
});

describe('alegerea camerelor', () => {
  it('sapte comutatoare cu numele scurt al camerei, in ordinea in care se vad in casa', () => {
    house();
    const group = screen.getByRole('group', { name: 'Alege camerele pe care vrei să le mobilezi' });
    const buttons = within(group).getAllByRole('button');
    expect(buttons.map((b) => b.textContent)).toEqual(['Dormitor', 'Dressing', 'Birou', 'Baie', 'Hol', 'Bucătărie', 'Living']);
    expect(buttons.every((b) => b.getAttribute('aria-pressed') === 'false')).toBe(true);
  });

  it('butonul spune ce urmeaza: nicio camera, una pe nume, mai multe cu numarul lor', async () => {
    house();
    expect(cta()).toHaveProperty('textContent', 'Cere oferte gratuit');
    fireEvent.click(room('Bucătărie'));
    expect(room('Bucătărie').getAttribute('aria-pressed')).toBe('true');
    expect(cta().textContent).toBe('Cere oferte pentru bucătărie');
    fireEvent.click(room('Baie'));
    expect(cta().textContent).toBe('Cere oferte pentru 2 camere');
    fireEvent.click(room('Bucătărie'));
    fireEvent.click(room('Baie'));
    expect(cta().textContent).toBe('Cere oferte gratuit');
    await settle();
    // memoria formularului si cererea inceputa se cauta de la prima camera, nu la incarcarea paginii
    expect(h.prepare).toHaveBeenCalledTimes(1);
  });

  it('randul de sub buton: estimarea, apoi unde ajung camerele alese', () => {
    house();
    expect(note()).toBe('În formular vezi și o estimare de preț.');
    fireEvent.click(room('Bucătărie'));
    expect(note()).toBe('O găsești deja adăugată în formular.');
    fireEvent.click(room('Hol'));
    expect(note()).toBe('Le găsești deja adăugate în formular.');
  });

  it('EN', () => {
    house('en');
    fireEvent.click(room('Kitchen'));
    expect(cta().textContent).toBe('Get offers for a kitchen');
    fireEvent.click(room('Office'));
    expect(cta().textContent).toBe('Get offers for 2 rooms');
  });

  it('camerele alese pleaca in formular inainte sa se deschida', async () => {
    const page = house();
    fireEvent.click(room('Bucătărie'));
    fireEvent.click(room('Baie'));
    fireEvent.click(cta());
    fireEvent.click(cta());
    await waitFor(() => expect(h.push).toHaveBeenCalledWith('/requests/new'));
    expect(h.handOver).toHaveBeenCalledTimes(1);
    expect(h.handOver).toHaveBeenCalledWith(['KITCHEN', 'BATHROOM']);
    // cat se deschide formularul, casa ramane aprinsa, iar o noua apasare nu le mai aduna o data
    expect(cta().textContent).toBe('Cere oferte pentru 2 camere');
    fireEvent.click(cta());
    expect(h.handOver).toHaveBeenCalledTimes(1);
    expect(h.push).toHaveBeenCalledTimes(2);
    page.unmount();
    expect(chosen()).toEqual([]);
  });

  it('butonul din antet duce aceleasi camere', async () => {
    house();
    fireEvent.click(room('Living'));
    fireEvent.click(headerLink());
    await waitFor(() => expect(h.push).toHaveBeenCalledWith('/requests/new'));
    expect(h.handOver).toHaveBeenCalledWith(['LIVING']);
  });

  it('daca predarea nu reuseste, formularul se deschide oricum, iar camerele raman alese', async () => {
    h.handOver.mockRejectedValue(new Error('fara retea'));
    const page = house();
    fireEvent.click(room('Living'));
    fireEvent.click(cta());
    await waitFor(() => expect(h.push).toHaveBeenCalledWith('/requests/new'));
    page.unmount();
    expect(chosen()).toEqual(['LIVING']);
  });

  it('fara camere alese si cu Ctrl ramane un link obisnuit', () => {
    house();
    expect(cta().getAttribute('href')).toBe('/requests/new');
    const plain = createEvent.click(cta());
    fireEvent(cta(), plain);
    expect(plain.defaultPrevented).toBe(false);
    fireEvent.click(room('Living'));
    const newTab = createEvent.click(cta(), { ctrlKey: true });
    fireEvent(cta(), newTab);
    expect(newTab.defaultPrevented).toBe(false);
    expect(h.handOver).not.toHaveBeenCalled();
  });

  it('firma conectata vede drumul spre contul ei, nu o cerere de oferte', () => {
    h.role = 'COMPANY_USER';
    house();
    fireEvent.click(room('Bucătărie'));
    expect(cta().textContent).toBe(ro.LandingV2.company.cta);
    expect(cta().getAttribute('href')).toBe('/dashboard');
    expect(screen.getByText(ro.LandingV2.company.note)).toBeTruthy();
    fireEvent.click(cta());
    fireEvent.click(headerLink());
    expect(h.handOver).not.toHaveBeenCalled();
  });
});

describe('exista deja o cerere inceputa', () => {
  beforeEach(() => {
    h.prepare.mockResolvedValue(true);
    h.handOver.mockResolvedValue(false);
  });

  it('butonul spune ca o continua, iar randul de sub el unde se adauga camera', async () => {
    house();
    fireEvent.click(room('Bucătărie'));
    expect(await screen.findByRole('link', { name: 'Continuă cererea începută' })).toBe(cta());
    expect(note()).toBe('Camera o adaugi la pasul Camere.');
    fireEvent.click(room('Baie'));
    expect(note()).toBe('Camerele le adaugi la pasul Camere.');
    // nicio camera aleasa: butonul e iar cel al paginii
    fireEvent.click(room('Bucătărie'));
    fireEvent.click(room('Baie'));
    expect(cta().textContent).toBe('Cere oferte gratuit');
  });

  it('camerele raman in memoria paginii, pentru „Începe o cerere nouă” din formular', async () => {
    const page = house();
    fireEvent.click(room('Bucătărie'));
    fireEvent.click(cta());
    await waitFor(() => expect(h.push).toHaveBeenCalledWith('/requests/new'));
    page.unmount();
    expect(chosen()).toEqual(['KITCHEN']);
  });
});

it('blocul casei: titlul, randul, casa, butonul, apoi camerele in cuvinte', () => {
  show(<RoomBlock />);
  const block = screen.getByRole('region', { name: 'Ce vrei să mobilezi?' });
  expect(block.id).toBe('camere');
  const words = [...block.querySelectorAll('h2, p, a')].map((e) => e.textContent?.replace(/\u00a0/g, ' '));
  expect(words).toEqual([
    'Ce vrei să mobilezi?',
    'Alegi una, mai multe sau o singură piesă.',
    'Cere oferte gratuit',
    'În formular vezi și o estimare de preț.',
    'Bucătării, dressinguri, dormitoare, livinguri, birouri, băi și holuri la comandă. Sau o singură piesă.',
  ]);
});

describe('imaginile camerelor', () => {
  const pictures = (c: HTMLElement) => [...c.querySelectorAll('[role="group"] picture img')].length;

  it('toate din motorul nostru sau toate din formular, niciodata amestecate', () => {
    publish(...ROOM_RENDERS.slice(0, 6));
    const some = house();
    expect(pictures(some.container)).toBe(0);
    some.unmount();
    publish(...ROOM_RENDERS);
    expect(pictures(house().container)).toBe(7);
  });

  it('sunt decorative: numele camerei e scris alaturi', () => {
    publish(...ROOM_RENDERS);
    house();
    expect(screen.queryAllByRole('img')).toEqual([]);
  });

  it('se incarca abia cand casa se apropie', () => {
    publish(...ROOM_RENDERS);
    const { container } = house();
    expect([...container.querySelectorAll('[role="group"] picture img')].map((i) => i.getAttribute('loading'))).toEqual(Array(7).fill('lazy'));
  });
});
