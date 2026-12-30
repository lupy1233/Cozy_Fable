import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { QuotingOnboardingStatusDto } from '@marketplace/shared';
import { newFirmSections } from '@marketplace/pricing';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api';
import type { QuotingAccessDto } from '@/lib/quoting/types';
import en from '../../../../messages/en.json';
import ro from '../../../../messages/ro.json';
import { firstOpenStep, OnboardingWizard, parseNumber, stepDone } from './onboarding';
import { QuotingNav } from './settings-shell';

// OR-4 2d — asistentul de pornire (docs/20 OR-4, livrabilul 6): pasii dedusi din stare, valorile propuse, „Sari peste”,
// sectiunile de reguli trimise intregi, bucataria exemplu (proiect nou + ?example=bucatarie), cine il vede.

const calls: { path: string; init?: RequestInit }[] = [];
let handler: (path: string, init?: RequestInit) => unknown;
vi.mock('@/lib/api', async (orig) => {
  const real = await orig<typeof import('@/lib/api')>();
  return {
    ...real,
    api: vi.fn(async (path: string, init?: RequestInit) => {
      calls.push({ path, init });
      const r = handler(path, init);
      if (r instanceof Error) throw r;
      return r;
    }),
  };
});
const push = vi.fn();
vi.mock('@/i18n/routing', () => ({
  Link: ({ children, href, ...rest }: { children: ReactNode; href: string }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
  useRouter: () => ({ push }),
}));

const access = (o: { mode?: 'FULL' | 'READ_ONLY'; manageCatalog?: boolean } = {}) =>
  ({ mode: o.mode ?? 'FULL', permissions: { viewCosts: true, manageCatalog: o.manageCatalog ?? true }, catalogStamp: 's1' }) as unknown as QuotingAccessDto;

const fresh = (o: Partial<QuotingOnboardingStatusDto> = {}): QuotingOnboardingStatusDto => ({
  company: { name: 'Firma de probă' },
  proposedHeader: { address: 'Str. Exemplu 1, Oraș', email: 'firma@example.test' },
  headerSaved: false,
  logo: { status: 'NONE', url: null },
  catalog: { commonAvailable: 46, selected: 0, ownItems: 0, roleDefaults: 0 },
  rulesSaved: false,
  markupsSet: false,
  labourRateSet: false,
  projects: 0,
  latestProject: null,
  ...o,
});

function renderWith(node: ReactNode, messages = ro, locale = 'ro') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale={locale} messages={messages} timeZone="Europe/Bucharest">
        {node}
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  return qc;
}
const bodyOf = (path: string, method: string) => {
  const c = [...calls].reverse().find((x) => x.path === path && (x.init?.method ?? 'GET') === method);
  return c?.init?.body ? JSON.parse(String(c.init.body)) : undefined;
};

let status: QuotingOnboardingStatusDto;
let sections: ReturnType<typeof newFirmSections>;
beforeEach(() => {
  calls.length = 0;
  push.mockReset();
  window.history.replaceState(null, '', '/ro/quoting/onboarding');
  status = fresh();
  sections = newFirmSections();
  handler = (path, init) => {
    const m = init?.method ?? 'GET';
    if (path === '/quoting/onboarding') return status;
    if (path === '/quoting/rules' && m === 'GET') return { sections, isDefault: true };
    if (path === '/quoting/rules' && m === 'PUT') return { sections: { ...sections, ...JSON.parse(String(init!.body)) }, isDefault: false };
    if (path === '/quoting/onboarding/common-catalog') return { selected: 46, roleDefaults: 9, commonAvailable: 46 };
    if (path === '/quoting/projects' && m === 'POST') return { id: 'p-new', title: 'Bucătărie exemplu' };
    return {};
  };
});

describe('pasii asistentului (OR-4 2d)', () => {
  it('un pas e gata dupa date; primul pas neterminat e cel deschis', () => {
    const s = fresh();
    expect(firstOpenStep(s)).toBe(0);
    expect(stepDone('company', fresh({ logo: { status: 'SAFE', url: 'u' } }))).toBe(true);
    expect(stepDone('company', fresh({ logo: { status: 'PENDING', url: null } }))).toBe(false);
    const done = fresh({ headerSaved: true, catalog: { commonAvailable: 46, selected: 46, ownItems: 0, roleDefaults: 9 } });
    expect(firstOpenStep(done)).toBe(2);
    expect(firstOpenStep(fresh({ headerSaved: true, catalog: { commonAvailable: 0, selected: 0, ownItems: 3, roleDefaults: 0 }, markupsSet: true, labourRateSet: true, projects: 2 }))).toBe(4);
  });

  it('numerele scrise de om: virgula sau punct; textul si negativele nu trec', () => {
    expect(parseNumber('30')).toBe(30);
    expect(parseNumber(' 30,5 ')).toBe(30.5);
    expect(parseNumber('2.75')).toBe(2.75);
    expect(parseNumber('')).toBeNull();
    expect(parseNumber('-3')).toBeNull();
    expect(parseNumber('3a')).toBeNull();
  });
});

describe('asistentul in pagina', () => {
  it('firma noua: pasul 1 propune e-mailul si adresa din profil; salvarea trimite sectiunea document intreaga si trece la pasul 2', async () => {
    renderWith(<OnboardingWizard access={access()} canEdit />);
    const email = (await screen.findByTestId('onboarding-email')) as HTMLInputElement;
    expect(email.value).toBe('firma@example.test');
    expect((screen.getByTestId('onboarding-address') as HTMLInputElement).value).toBe('Str. Exemplu 1, Oraș');
    fireEvent.change(screen.getByTestId('onboarding-phone'), { target: { value: '0700 000 000' } });
    fireEvent.click(screen.getByTestId('onboarding-save'));
    await screen.findByTestId('onboarding-catalog');
    const body = bodyOf('/quoting/rules', 'PUT');
    expect(Object.keys(body)).toEqual(['document']);
    // celelalte chei ale sectiunii raman (sectiunea se inlocuieste intreaga pe server)
    expect(body.document).toEqual({ ...sections.document, header: { phone: '0700 000 000', email: 'firma@example.test', address: 'Str. Exemplu 1, Oraș', slogan: null } });
    expect(new URLSearchParams(window.location.search).get('step')).toBe('2');
  });

  it('salvarea spune versiunea din care a plecat; la un raspuns dat intre timp de un coleg textul scris ramane, iar a doua apasare trece', async () => {
    let updatedAt = '2026-12-30T08:00:00.000Z';
    const base = handler;
    handler = (path, init) => {
      if (path !== '/quoting/rules') return base(path, init);
      if ((init?.method ?? 'GET') === 'GET') return { sections, isDefault: false, updatedAt };
      const seen = (init!.headers as Record<string, string>)['If-Match'];
      return seen === updatedAt ? { sections, isDefault: false, updatedAt: '2026-12-30T08:05:00.000Z' } : new ApiError('CONCURRENT_MODIFICATION', 409, 'The rules changed since they were read');
    };
    renderWith(<OnboardingWizard access={access()} canEdit />);
    const phone = (await screen.findByTestId('onboarding-phone')) as HTMLInputElement;
    fireEvent.change(phone, { target: { value: '0700 000 000' } });
    updatedAt = '2026-12-30T08:01:00.000Z';
    fireEvent.click(screen.getByTestId('onboarding-save'));
    expect(await screen.findByText(ro.Quoting.rulesPage.meanwhile)).toBeInTheDocument();
    expect(phone.value).toBe('0700 000 000');
    fireEvent.click(screen.getByTestId('onboarding-save'));
    await screen.findByTestId('onboarding-catalog');
    const sent = calls.filter((c) => c.path === '/quoting/rules' && c.init?.method === 'PUT').map((c) => (c.init!.headers as Record<string, string>)['If-Match']);
    expect(sent).toEqual(['2026-12-30T08:00:00.000Z', '2026-12-30T08:01:00.000Z']);
  });

  it.each([
    [1, 'onboarding-phone', '0700 000 000', { document: { header: { phone: null, email: 'nou@example.test', address: 'Str. Colegului 2', slogan: null } } }, 'onboarding-address', 'Str. Colegului 2',
      (b: Record<string, never>) => (b.document as { header: object }).header, { phone: '0700 000 000', email: 'nou@example.test', address: 'Str. Colegului 2', slogan: null }],
    /* 21 e valoarea propusa: scrisa la fel, nu e un raspuns, deci ar castiga colegul */
    [3, 'onboarding-vat', '11', { simple: { markup: { base: 0, materials: 0.35, hardware: 0.25, labour: 0.4 }, vatRate: 0.19 } }, 'onboarding-materials', '35',
      (b: Record<string, never>) => { const { markup, vatRate } = b.simple as { markup: { materials: number }; vatRate: number }; return { materials: markup.materials, vatRate }; }, { materials: 0.35, vatRate: 0.11 }],
  ] as const)('pasul %i: ce a schimbat intre timp un coleg in alt camp apare aici si nu se pierde la a doua apasare', async (step, mine, text, colleague, theirs, shown, read, stored) => {
    let updatedAt = '2026-12-30T08:00:00.000Z', saved = sections as unknown as Record<string, unknown>;
    const base = handler;
    handler = (path, init) => {
      if (path !== '/quoting/rules') return base(path, init);
      if ((init?.method ?? 'GET') !== 'GET' && (init!.headers as Record<string, string>)['If-Match'] !== updatedAt) return new ApiError('CONCURRENT_MODIFICATION', 409, 'The rules changed since they were read');
      return { sections: saved, isDefault: false, updatedAt };
    };
    window.history.replaceState(null, '', `/ro/quoting/onboarding?step=${step}`);
    renderWith(<OnboardingWizard access={access()} canEdit />);
    await waitFor(() => expect(screen.getByTestId(mine)).toBeEnabled());
    fireEvent.change(screen.getByTestId(mine), { target: { value: text } });
    for (const [key, own] of Object.entries(colleague)) saved = { ...saved, [key]: { ...(saved[key] as object), ...own } };
    updatedAt = '2026-12-30T08:01:00.000Z';
    fireEvent.click(screen.getByTestId('onboarding-save'));
    expect(await screen.findByText(ro.Quoting.rulesPage.meanwhile)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId(theirs)).toHaveValue(shown));
    expect(screen.getByTestId(mine)).toHaveValue(text);
    fireEvent.click(screen.getByTestId('onboarding-save'));
    await waitFor(() => expect(calls.filter((c) => c.path === '/quoting/rules' && c.init?.method === 'PUT')).toHaveLength(2));
    expect(read(JSON.parse(String(calls.filter((c) => c.path === '/quoting/rules' && c.init?.method === 'PUT').at(-1)!.init!.body)))).toEqual(stored);
  });

  it('catalogul gol: „Sari peste” e acolo, „Continua” e oprit; catalogul comun dintr-un clic arata ce s-a bifat', async () => {
    window.history.replaceState(null, '', '/ro/quoting/onboarding?step=2');
    renderWith(<OnboardingWizard access={access()} canEdit />);
    await screen.findByTestId('onboarding-catalog');
    expect(screen.getByTestId('onboarding-next')).toBeDisabled();
    expect(screen.getByTestId('onboarding-skip')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: ro.QuotingOnboarding.catalog.importAction })).toHaveAttribute('href', '/quoting/catalog?tab=transfer');
    fireEvent.click(screen.getByTestId('onboarding-adopt'));
    expect(await screen.findByText('Gata: 46 de articole bifate și 9 articole implicite pe roluri.')).toBeInTheDocument();
    expect(calls.some((c) => c.path === '/quoting/onboarding/common-catalog' && c.init?.method === 'POST')).toBe(true);
  });

  it('catalogul comun gol: doar importul', async () => {
    status = fresh({ catalog: { commonAvailable: 0, selected: 0, ownItems: 0, roleDefaults: 0 } });
    window.history.replaceState(null, '', '/ro/quoting/onboarding?step=2');
    renderWith(<OnboardingWizard access={access()} canEdit />);
    expect(await screen.findByTestId('onboarding-common-empty')).toBeInTheDocument();
    expect(screen.queryByTestId('onboarding-adopt')).toBeNull();
  });

  it('procentele: valorile propuse (30 % si TVA 21 %), salvate ca fractii in sectiunea simple intreaga', async () => {
    window.history.replaceState(null, '', '/ro/quoting/onboarding?step=3');
    renderWith(<OnboardingWizard access={access()} canEdit />);
    await waitFor(() => expect((screen.getByTestId('onboarding-materials') as HTMLInputElement).value).toBe('30'));
    expect((screen.getByTestId('onboarding-vat') as HTMLInputElement).value).toBe('21');
    fireEvent.change(screen.getByTestId('onboarding-hardware'), { target: { value: '12,5' } });
    fireEvent.click(screen.getByTestId('onboarding-save'));
    await screen.findByTestId('onboarding-labour');
    const body = bodyOf('/quoting/rules', 'PUT');
    expect(Object.keys(body)).toEqual(['simple']);
    expect(body.simple).toEqual({ ...sections.simple, markup: { base: sections.simple.markup?.base ?? 0, materials: 0.3, hardware: 0.125, labour: 0.3 }, vatRate: 0.21 });
  });

  it('procentele deja puse de firma raman ale ei (nu se propun peste ele); un procent gresit opreste salvarea', async () => {
    status = fresh({ markupsSet: true });
    sections = { ...sections, simple: { ...sections.simple, markup: { base: 0, materials: 0.15, hardware: 0.05, labour: 0 }, vatRate: 0.19 } };
    window.history.replaceState(null, '', '/ro/quoting/onboarding?step=3');
    renderWith(<OnboardingWizard access={access()} canEdit />);
    await waitFor(() => expect((screen.getByTestId('onboarding-materials') as HTMLInputElement).value).toBe('15'));
    expect((screen.getByTestId('onboarding-labour') as HTMLInputElement).value).toBe('0');
    expect((screen.getByTestId('onboarding-vat') as HTMLInputElement).value).toBe('19');
    fireEvent.change(screen.getByTestId('onboarding-vat'), { target: { value: '120' } });
    expect(screen.getByTestId('onboarding-save')).toBeDisabled();
  });

  it('revizia 2d: dupa salvarea procentelor starea se reciteste, iar „Înapoi” arata procentele salvate, nu iar cele propuse', async () => {
    window.history.replaceState(null, '', '/ro/quoting/onboarding?step=3');
    renderWith(<OnboardingWizard access={access()} canEdit />);
    await waitFor(() => expect((screen.getByTestId('onboarding-materials') as HTMLInputElement).value).toBe('30'));
    fireEvent.change(screen.getByTestId('onboarding-materials'), { target: { value: '25' } });
    const reads = calls.filter((c) => c.path === '/quoting/onboarding').length;
    fireEvent.click(screen.getByTestId('onboarding-save'));
    await screen.findByTestId('onboarding-labour');
    await waitFor(() => expect(calls.filter((c) => c.path === '/quoting/onboarding').length).toBeGreaterThan(reads));
    fireEvent.click(screen.getByTestId('onboarding-back'));
    await waitFor(() => expect((screen.getByTestId('onboarding-materials') as HTMLInputElement).value).toBe('25'));
    expect(screen.queryByText(ro.QuotingOnboarding.proposed)).toBeNull();
  });

  it('revizia 2d: tariful salvat (si in euro) se arata la revenire, nu propunerea', async () => {
    sections = { ...sections, simple: { ...sections.simple, labourRateValue: 12, labourRateCurrency: 'EUR' } };
    window.history.replaceState(null, '', '/ro/quoting/onboarding?step=4');
    renderWith(<OnboardingWizard access={access()} canEdit />);
    await waitFor(() => expect((screen.getByTestId('onboarding-rate') as HTMLInputElement).value).toBe('12'));
    expect((screen.getByTestId('onboarding-currency') as HTMLSelectElement).value).toBe('EUR');
  });

  it('revizia 2d: un antet salvat cu e-mailul golit nu primeste iar e-mailul propus', async () => {
    sections = { ...sections, document: { ...sections.document, header: { phone: '0700 000 000', email: null, address: null, slogan: null } } } as typeof sections;
    renderWith(<OnboardingWizard access={access()} canEdit />);
    await waitFor(() => expect((screen.getByTestId('onboarding-phone') as HTMLInputElement).value).toBe('0700 000 000'));
    expect((screen.getByTestId('onboarding-email') as HTMLInputElement).value).toBe('');
    expect((screen.getByTestId('onboarding-address') as HTMLInputElement).value).toBe('');
  });

  it('manopera: tariful propus 50 lei / ora; „Sari peste” nu salveaza nimic', async () => {
    window.history.replaceState(null, '', '/ro/quoting/onboarding?step=4');
    renderWith(<OnboardingWizard access={access()} canEdit />);
    await waitFor(() => expect((screen.getByTestId('onboarding-rate') as HTMLInputElement).value).toBe('50'));
    fireEvent.click(screen.getByTestId('onboarding-skip'));
    await screen.findByTestId('onboarding-kitchen');
    expect(calls.some((c) => c.init?.method === 'PUT')).toBe(false);
  });

  it('bucataria exemplu: proiect nou si spatiul de lucru deschis cu ?example=bucatarie&m=', async () => {
    status = fresh({ catalog: { commonAvailable: 46, selected: 46, ownItems: 0, roleDefaults: 9 } });
    window.history.replaceState(null, '', '/ro/quoting/onboarding?step=5');
    renderWith(<OnboardingWizard access={access()} canEdit />);
    fireEvent.change(await screen.findByTestId('onboarding-metres'), { target: { value: '3,6' } });
    fireEvent.click(screen.getByTestId('onboarding-kitchen-create'));
    await waitFor(() => expect(push).toHaveBeenCalledWith('/quoting/p-new?example=bucatarie&m=3.6'));
    // cat se deschide spatiul de lucru, butonul ramane oprit (fara al doilea proiect)
    expect(screen.getByTestId('onboarding-kitchen-create')).toBeDisabled();
    expect(bodyOf('/quoting/projects', 'POST')).toEqual({ title: 'Bucătărie exemplu' });
    expect(screen.queryByTestId('onboarding-kitchen-no-catalog')).toBeNull();
  });

  it('bucataria cu catalogul gol: avertismentul; lungimea in afara limitelor opreste butonul', async () => {
    window.history.replaceState(null, '', '/ro/quoting/onboarding?step=5');
    renderWith(<OnboardingWizard access={access()} canEdit />);
    expect(await screen.findByTestId('onboarding-kitchen-no-catalog')).toBeInTheDocument();
    fireEvent.change(screen.getByTestId('onboarding-metres'), { target: { value: '0,2' } });
    expect(screen.getByTestId('onboarding-kitchen-create')).toBeDisabled();
  });

  it('ultimul pas trimite si la intrebarile despre felul de lucru; ceilalti pasi nu', async () => {
    window.history.replaceState(null, '', '/ro/quoting/onboarding?step=5');
    renderWith(<OnboardingWizard access={access()} canEdit />);
    expect(await screen.findByTestId('how-we-work-open')).toHaveAttribute('href', '/quoting/rules/how-we-work');
    expect(screen.getByRole('heading', { name: ro.Quoting.howWeWork.title })).toBeInTheDocument();
    cleanup();
    window.history.replaceState(null, '', '/ro/quoting/onboarding?step=4');
    renderWith(<OnboardingWizard access={access()} canEdit />);
    expect(await screen.findByTestId('onboarding-nav-labour')).toHaveAttribute('aria-current', 'step');
    expect(screen.queryByTestId('how-we-work-card')).toBeNull();
  });

  it('cine nu administreaza catalogul vede doar nota (si nu cere starea)', async () => {
    renderWith(<OnboardingWizard access={access({ manageCatalog: false })} canEdit={false} />);
    expect(screen.getByTestId('onboarding-not-manager')).toBeInTheDocument();
    expect(calls.some((c) => c.path === '/quoting/onboarding')).toBe(false);
  });

  it('in engleza: titlul pasului si butoanele', async () => {
    renderWith(<OnboardingWizard access={access()} canEdit />, en as never, 'en');
    expect(await screen.findByText('Step 1 of 5 · Company details and logo')).toBeInTheDocument();
    expect(screen.getByTestId('onboarding-skip')).toHaveTextContent('Skip');
  });

  it('legaturile Ofertare arata „Pornire” doar cand e cerut', () => {
    const { unmount } = render(
      <NextIntlClientProvider locale="ro" messages={ro} timeZone="Europe/Bucharest">
        <QuotingNav current="projects" />
      </NextIntlClientProvider>,
    );
    expect(screen.queryByRole('link', { name: 'Pornire' })).toBeNull();
    unmount();
    render(
      <NextIntlClientProvider locale="ro" messages={ro} timeZone="Europe/Bucharest">
        <QuotingNav current="onboarding" showOnboarding />
      </NextIntlClientProvider>,
    );
    expect(screen.getByRole('link', { name: 'Pornire' })).toHaveAttribute('href', '/quoting/onboarding');
    expect(screen.getByRole('link', { name: 'Pornire' })).toHaveAttribute('aria-current', 'page');
  });
});
