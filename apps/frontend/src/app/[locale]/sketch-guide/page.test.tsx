import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ro from '@/messages/ro.json';
import SketchGuidePage from './page';

const T = ro.SketchGuidePage;
const session = vi.hoisted(() => ({ role: null as string | null }));
vi.mock('@/hooks/use-auth', () => ({ useSessionRole: () => ({ role: session.role, user: null, pending: false }) }));
vi.mock('@/i18n/routing', () => ({
  Link: ({ children, href, ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));
vi.mock('../_components/public-shell', () => ({ PublicShell: ({ children }: { children: React.ReactNode }) => <main>{children}</main> }));

const show = () =>
  render(
    <NextIntlClientProvider locale="ro" messages={ro} timeZone="Europe/Bucharest">
      <SketchGuidePage />
    </NextIntlClientProvider>,
  );
const sheet = () => screen.getByRole('img', { name: T.sheetAlt });

beforeEach(() => {
  session.role = null;
});

describe('ghidul de schita', () => {
  it('patru pasi in ordine, fiecare cu titlul lui', () => {
    show();
    expect(screen.getAllByRole('heading', { level: 2 }).slice(0, 4).map((h) => h.textContent)).toEqual([
      T.steps.measure.title,
      T.steps.draw.title,
      T.steps.mark.title,
      T.steps.photo.title,
    ]);
  });

  it('fiecare pas are imaginea lui, in ordinea lucrului; textul spune tot, deci imaginile tac pentru cititorul de ecran', () => {
    const { container } = show();
    const pictures = [...container.querySelectorAll('ol img')];
    expect(pictures.map((img) => /guide-[a-z]+/.exec(img.getAttribute('src') ?? '')?.[0])).toEqual(['guide-measure', 'guide-plan', 'guide-marks', 'guide-photo']);
    expect(pictures.every((img) => img.getAttribute('alt') === '')).toBe(true);
  });

  it('desenul care se misca se poate opri; oprit, planul e intreg', async () => {
    show();
    expect(sheet().querySelector('[data-draw]')).not.toBeNull();
    await userEvent.click(screen.getByRole('button', { name: T.pause }));
    expect(sheet().querySelector('[data-draw], [data-fade]')).toBeNull();
    expect(within(sheet()).getByText('290')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: T.play }));
    expect(sheet().querySelector('[data-draw]')).not.toBeNull();
  });

  it('la capat, vizitatorul poate cere oferte; o firma nu primeste indemnul', () => {
    const { unmount } = show();
    expect(screen.getByRole('link', { name: ro.Nav.createRequest })).toHaveAttribute('href', '/requests/new');
    unmount();
    session.role = 'COMPANY_USER';
    show();
    expect(screen.queryByRole('link', { name: ro.Nav.createRequest })).toBeNull();
  });
});
