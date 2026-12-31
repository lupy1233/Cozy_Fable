import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { hydrateRoot, type Root } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ro from '../messages/ro.json';
import type { SessionRole } from '@/lib/session-hint';
import { SessionHintProvider } from '@/lib/session-hint-context';
import { AUTH_QUERY_KEY } from '@/lib/session-lost';
import { useSessionRole } from './use-auth';

// Antetul clientului se incarca la cerere, deci se hidrateaza dupa restul paginii, cand /auth/me poate fi deja raspuns.
// Prima randare din browser trebuie sa fie cea a serverului (care stie doar indiciul de rol).
const user = { id: 'c1', role: 'CLIENT', name: 'Ana', email: 'client@example.test' };
vi.mock('@/lib/api', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api')>('@/lib/api');
  return { ...actual, api: () => new Promise(() => {}) };
});

const seen: string[] = [];
function Who() {
  const { role, user: me, pending } = useSessionRole();
  const text = `${role ?? 'vizitator'} ${me?.name ?? 'necunoscut'} ${pending ? 'in asteptare' : 'stiut'}`;
  seen.push(text);
  return me ? <strong>{text}</strong> : <span>{text}</span>;
}
const page = (qc: QueryClient, hint: SessionRole | null) => (
  <QueryClientProvider client={qc}>
    <NextIntlClientProvider locale="ro" messages={ro}>
      <SessionHintProvider initialRole={hint}>
        <Who />
      </SessionHintProvider>
    </NextIntlClientProvider>
  </QueryClientProvider>
);

let root: Root | undefined;
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  seen.length = 0;
});

// `known`: ce a raspuns deja /auth/me cand incepe hidratarea
async function hydrate(hint: SessionRole | null, known?: typeof user) {
  const box = document.createElement('div');
  box.innerHTML = renderToString(page(new QueryClient(), hint));
  const html = box.innerHTML;
  const qc = new QueryClient();
  if (known) qc.setQueryData(AUTH_QUERY_KEY, known);
  const problems = vi.fn();
  seen.length = 0;
  await act(async () => {
    root = hydrateRoot(box, page(qc, hint), { onRecoverableError: problems });
  });
  return { box, html, problems };
}

describe('useSessionRole la hidratare', () => {
  it('cu utilizatorul deja stiut: intai ce a trimis serverul, apoi numele, fara nepotrivire', async () => {
    const { box, html, problems } = await hydrate('CLIENT', user);
    expect(html).toContain('CLIENT necunoscut in asteptare');
    expect(seen[0]).toBe('CLIENT necunoscut in asteptare');
    expect(box.querySelector('strong')).toHaveTextContent('CLIENT Ana stiut');
    expect(problems).not.toHaveBeenCalled();
  });

  it('fara raspuns inca: ramane indiciul de pe server', async () => {
    const { box, problems } = await hydrate('COMPANY_USER');
    expect(box).toHaveTextContent('COMPANY_USER necunoscut in asteptare');
    expect(problems).not.toHaveBeenCalled();
  });
});
