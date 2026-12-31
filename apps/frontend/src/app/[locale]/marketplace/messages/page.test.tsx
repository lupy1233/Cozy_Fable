import { fireEvent, render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { useState, type ReactNode } from 'react';
import { CONTACT_MASK_TOKEN, type ChatThreadDto } from '@marketplace/shared';
import { describe, expect, it, vi } from 'vitest';
import ro from '../../../../messages/ro.json';
import CompanyMessagesPage from './page';

// Lista conversatiilor firmei; conversatia deschisa are testele ei (chat-panel).
const state = vi.hoisted(() => ({ threads: [] as unknown[], team: undefined as unknown }));
vi.mock('@/lib/require-auth', () => ({ useRequireAuth: () => ({ status: 'ok', me: { data: { role: 'COMPANY_USER' } } }), RoleOnlyScreen: () => null }));
vi.mock('@/hooks/use-chat', () => ({
  useThreads: () => ({ data: state.threads, isPending: false, isError: false }),
  useTeamThread: () => ({ data: state.team, isError: false }),
}));
vi.mock('@/hooks/use-marketplace', () => ({ useMyClaims: () => ({ data: [] }) }));
vi.mock('@/hooks/use-socket', () => ({ useRealtimeSync: () => {} }));
vi.mock('@/lib/relative-time', () => ({ useRelativeTime: () => () => 'acum' }));
vi.mock('../../_components/chat-panel', () => ({
  ChatPanel: ({ initialText = '', onTextChange }: { initialText?: string; onTextChange?: (text: string) => void }) => {
    const [text, setText] = useState(initialText);
    return <input aria-label="mesaj" value={text} onChange={(e) => { setText(e.target.value); onTextChange?.(e.target.value); }} />;
  },
}));
vi.mock('@/i18n/routing', () => ({
  Link: ({ children, href }: { children: ReactNode; href: string }) => <a href={href}>{children}</a>,
  usePathname: () => '/marketplace/messages',
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
}));

const thread = (id: string, body: string | null) =>
  ({ id, claimSlotId: `s-${id}`, requestId: `r-${id}`, requestTitle: `Cererea ${id}`, companyName: 'Firma A', readOnly: false, unreadCount: 0, claimStatus: 'ACTIVE', createdAt: '2026-12-27T10:00:00.000Z', lastMessage: { body, senderRole: 'CLIENT', createdAt: '2026-12-28T10:00:00.000Z' } }) as unknown as ChatThreadDto;

describe('mesajele firmei: randul conversatiei', () => {
  it('contactele ascunse din ultimul mesaj se citesc ca eticheta; doar fisier = textul lui', () => {
    state.threads = [thread('1', `Sunați-mă la ${CONTACT_MASK_TOKEN}`), thread('2', null)];
    const { container } = render(<NextIntlClientProvider locale="ro" messages={ro} timeZone="Europe/Bucharest"><CompanyMessagesPage /></NextIntlClientProvider>);
    expect(container).not.toHaveTextContent(CONTACT_MASK_TOKEN);
    const rows = within(screen.getByRole('region', { name: ro.Messages.listLabel })).getAllByRole('button');
    expect(rows[0]).toHaveTextContent(`${ro.Messages.fromClient}: Sunați-mă la ${ro.ContactMask.hidden}`);
    expect(rows[1]).toHaveTextContent(`${ro.Messages.fromClient}: ${ro.Messages.attachmentOnly}`);
  });

  it('mesajul inceput ramane la conversatia lui', () => {
    state.threads = [thread('1', 'Bună'), thread('2', 'Salut')];
    render(<NextIntlClientProvider locale="ro" messages={ro} timeZone="Europe/Bucharest"><CompanyMessagesPage /></NextIntlClientProvider>);
    const row = (n: number) => within(screen.getByRole('region', { name: ro.Messages.listLabel })).getAllByRole('button')[n];
    const field = () => screen.getByRole<HTMLInputElement>('textbox', { name: 'mesaj' });
    fireEvent.click(row(0));
    fireEvent.change(field(), { target: { value: 'Putem veni joi' } });
    fireEvent.click(row(1));
    expect(field().value).toBe('');
    fireEvent.click(row(0));
    expect(field().value).toBe('Putem veni joi');
  });
});

describe('mesajele firmei: conversatia deschisa', () => {
  const show = () => render(<NextIntlClientProvider locale="ro" messages={ro} timeZone="Europe/Bucharest"><CompanyMessagesPage /></NextIntlClientProvider>);

  it('numele ei, citit de cititorul de ecran, nu spune semnul unui contact ascuns', () => {
    state.threads = [{ ...thread('1', 'Bună'), requestTitle: `Bucătărie, ${CONTACT_MASK_TOKEN}` }];
    const { container } = show();
    fireEvent.click(within(screen.getByRole('region', { name: ro.Messages.listLabel })).getAllByRole('button')[0]);
    expect(screen.getByRole('region', { name: ro.Messages.threadLabel.replace('{title}', 'Bucătărie, …') })).toBeInTheDocument();
    expect(container.innerHTML).not.toContain(CONTACT_MASK_TOKEN);
  });

  it('mesajul inceput catre colegi ramane cand firma se uita la clienti si se intoarce', () => {
    state.threads = [thread('1', 'Bună')];
    state.team = { id: 'echipa' };
    show();
    const tab = (name: string) => fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${name}`) }));
    const field = () => screen.getByRole<HTMLInputElement>('textbox', { name: 'mesaj' });
    tab(ro.Messages.tabTeam);
    fireEvent.change(field(), { target: { value: 'Cine merge joi?' } });
    tab(ro.Messages.tabClients);
    expect(screen.queryByRole('textbox', { name: 'mesaj' })).toBeNull();
    tab(ro.Messages.tabTeam);
    expect(field().value).toBe('Cine merge joi?');
    state.team = undefined;
  });
});
