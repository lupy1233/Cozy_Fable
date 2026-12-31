import { ChatService } from './chat.service';

/* eslint-disable @typescript-eslint/no-explicit-any */

// docs/03 4.2: numele clientului si contactele scrise de el in conversatie le vede doar firma cu un loc la cerere.
// Conversatia unei preluari inchise ramane de citit, dar fara ele. Date inventate.
const CLIENT = 'u-client';
const OWNER = 'u-owner';
const NAME = 'Client de proba CHATNUME';
const PHONE = '0722 111 222';
const TITLE_PHONE = '0733 444 555';

function setup(over: { status?: string; requestStatus?: string; minutesAgo?: number; readOnly?: boolean; deletedAt?: Date } = {}, policy = 'AFTER_GRACE') {
  const createdAt = new Date(Date.now() - (over.minutesAgo ?? 60) * 60_000);
  const slot = {
    id: 's1',
    companyId: 'c1',
    requestId: 'r1',
    status: over.status ?? 'ACTIVE',
    createdAt,
    clientDataRevealedAt: null,
    company: { name: 'Firma de proba' },
    request: { title: `Dulap, sunati la ${TITLE_PHONE}`, status: over.requestStatus ?? 'CLAIMED_PARTIAL', clientUserId: CLIENT, deletedAt: over.deletedAt ?? null },
  };
  const fromClient = { id: 'm1', chatThreadId: 't1', senderUserId: CLIENT, body: `Numarul meu e ${PHONE}`, systemKind: null, systemPayload: null, createdAt };
  const thread = { id: 't1', threadType: 'CLAIM', claimSlotId: 's1', readOnly: over.readOnly ?? true, negotiationEndedByCompany: false, createdAt, claimSlot: slot, company: null, messages: [fromClient] };
  const prisma: any = {
    chatThread: { findUnique: async () => thread, findMany: async () => [thread] },
    message: { findMany: async () => [fromClient] },
    user: { findMany: async () => [{ id: CLIENT, name: NAME }] },
    $queryRaw: async () => [],
    $transaction: jest.fn(async () => { throw new Error('mesaj scris'); }),
  };
  const uploads: any = { listForEntity: jest.fn(async () => []) };
  const crypto: any = { decrypt: (s: string | null) => s };
  const settings: any = { getString: async () => policy, getInt: async (_k: string, fallback: number) => fallback };
  return { chat: new ChatService(prisma, uploads, {} as any, crypto, settings), uploads, prisma };
}

const seen = (payload: unknown) => [NAME, PHONE, TITLE_PHONE].filter((s) => JSON.stringify(payload).includes(s));

describe('ChatService: ce vede firma din datele clientului', () => {
  describe.each(['AFTER_GRACE', 'ON_CLAIM'])('politica %s', (policy) => {
    it.each(['WITHDRAWN_VOLUNTARY', 'WITHDRAWN', 'SLA_EXPIRED', 'OFFER_DECLINED', 'CANCELLED_REQUEST_ACCEPTED'])(
      'preluare inchisa (%s): mesajele raman, fara nume si fara contacte',
      async (status) => {
        // si in primele 30 de minute, si mult dupa ele
        for (const minutesAgo of [10, 60]) {
          const { chat, uploads } = setup({ status, minutesAgo }, policy);
          const messages = await chat.listMessages('t1', OWNER, 'COMPANY', 'c1');
          expect(messages).toHaveLength(1);
          expect(messages[0].senderName).toBe('Client');
          expect(messages[0].body).toContain('Numarul meu e');
          expect(seen(messages)).toEqual([]);
          expect(uploads.listForEntity).toHaveBeenCalledWith('MESSAGE', 'm1', undefined, { neutralNames: true });
          const threads = await chat.listThreadsForCompany('c1', OWNER);
          expect(threads).toHaveLength(1);
          expect(seen(threads)).toEqual([]);
        }
      },
    );

    it.each([
      ['ACTIVE', 'CLAIMED_PARTIAL'],
      ['OFFER_SENT', 'ACCEPTED'],
      ['COMPLETED', 'COMPLETED'],
    ])('firma care lucreaza la cerere le vede mai departe (%s, cerere %s)', async (status, requestStatus) => {
      const { chat } = setup({ status, requestStatus }, policy);
      expect(seen(await chat.listMessages('t1', OWNER, 'COMPANY', 'c1'))).toEqual([NAME, PHONE]);
      expect(seen(await chat.listThreadsForCompany('c1', OWNER))).toEqual([PHONE, TITLE_PHONE]);
    });
  });

  it('in primele 30 de minute de la preluare: ascunse doar cu AFTER_GRACE', async () => {
    const early = setup({ minutesAgo: 10 });
    expect(seen(await early.chat.listMessages('t1', OWNER, 'COMPANY', 'c1'))).toEqual([]);
    const onClaim = setup({ minutesAgo: 10 }, 'ON_CLAIM');
    expect(seen(await onClaim.chat.listMessages('t1', OWNER, 'COMPANY', 'c1'))).toEqual([NAME, PHONE]);
  });

  it('clientul isi vede mesajele intregi si dupa ce firma a renuntat', async () => {
    const { chat } = setup({ status: 'WITHDRAWN_VOLUNTARY' });
    expect(seen(await chat.listMessages('t1', CLIENT, 'CLIENT'))).toEqual([NAME, PHONE]);
    expect(seen(await chat.listThreadsForClient(CLIENT))).toEqual([PHONE, TITLE_PHONE]);
  });
});

// docs/03 4.2: preluarile inchise de ceas (termen depasit, neatribuire) nu schimba `read_only` in baza; regula se aplica la citire
describe('ChatService: cand se mai poate scrie', () => {
  const sides = [['CLIENT', CLIENT, undefined], ['COMPANY', OWNER, 'c1']] as const;
  const lists = async (chat: ChatService) => [...(await chat.listThreadsForClient(CLIENT)), ...(await chat.listThreadsForCompany('c1', OWNER))].map((x) => x.readOnly);

  it.each(['SLA_EXPIRED', 'CANCELLED_UNASSIGNED', 'WITHDRAWN', 'OFFER_DECLINED'])('preluarea inchisa (%s): nici clientul, nici firma', async (status) => {
    const { chat, prisma } = setup({ status, readOnly: false });
    for (const [role, user, company] of sides) {
      await expect(chat.sendMessage('t1', user, role, { body: 'Strada Exemplu 12' }, company)).rejects.toMatchObject({ status: 409, response: { code: 'THREAD_READ_ONLY' } });
      await expect(chat.presignAttachment('t1', user, role, {} as any, company)).rejects.toMatchObject({ status: 409 });
    }
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(await lists(chat)).toEqual([true, true]);
  });

  it('cererea stearsa de client: la fel', async () => {
    const { chat } = setup({ readOnly: false, deletedAt: new Date() });
    await expect(chat.sendMessage('t1', OWNER, 'COMPANY', { body: 'Buna ziua' }, 'c1')).rejects.toMatchObject({ status: 409 });
    expect(await lists(chat)).toEqual([true, true]);
  });

  it.each(['ACTIVE', 'OFFER_SENT', 'COMPLETED'])('cat firma lucreaza la cerere (%s): amandoi', async (status) => {
    const { chat, prisma } = setup({ status, readOnly: false });
    prisma.companyMember = { findMany: async () => [] };
    for (const [role, user, company] of sides) await expect(chat.sendMessage('t1', user, role, { body: 'Buna ziua' }, company)).rejects.toThrow('mesaj scris');
    expect(await lists(chat)).toEqual([false, false]);
  });
});
