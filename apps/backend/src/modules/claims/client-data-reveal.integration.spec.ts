import type { CreateQuoteInput } from '@marketplace/shared';
import { testDatabaseUrl } from '../../test/db-guard';
import {
  assertLedgerBalanced,
  cleanupMoney,
  createTestPrisma,
  makeClient,
  makeFirm,
  makePublishedRequest,
  settlementsOf,
  sweepLateNotifications,
  type MoneyCleanup,
  type TestFirm,
} from '../../test/money-fixtures';
import { createMoneyServices, errorCode, errorStatus, ownerCtx } from '../../test/money-services';
import type { MessageCryptoService } from '../chat/message-crypto.service';
import { ChatService } from '../chat/chat.service';
import { CompaniesService } from '../companies/companies.service';
import { ClarificationsService } from './clarifications.service';
import { ClientDataRevealService } from './client-data-reveal.service';

// PL-2 (D-OR-34) pe PostgreSQL real (TEST_DATABASE_URL local, garda db-guard):
//  1. in gratie, nicio ruta a firmei nu intoarce datele de contact ale clientului (valori-santinela),
//     cu control pozitiv dupa "Vezi datele acum" si dupa gratie (altfel testul n-ar dovedi nimic);
//  2. "Vezi datele acum" inchide retragerea gratuita;
//  3. cursa "vezi acum" / "renunt": niciodata rambursare + date vazute.
// Date inventate: example.test, "Client de proba".

const COST = 2;
const LAT = 44.4268;
const LNG = 26.1025;
const ITERATIONS = 6;
const MIN = 60_000;

// valorile-santinela (fiecare trebuie sa lipseasca in gratie si sa apara dupa)
const S = {
  clientName: 'Client de proba PL2SENTNUME',
  email: 'pl2-sentinel-mail@example.test',
  phone: '0722 111 222',
  address: 'Strada PL2SENTSTRADA 7',
  addressDetails: 'Bloc PL2SENTBLOC ap 77',
  titlePhone: '0733 444 555',
  descEmail: 'pl2-sentinel-desc@example.test',
  chatPhone: '0744 666 777',
  clarEmail: 'pl2-sentinel-clar@example.test',
  changePhone: '0755 888 999',
  consultEmail: 'pl2-sentinel-consult@example.test',
} as const;
const ALL = Object.values(S);

const url = testDatabaseUrl();

function wire(dbUrl: string) {
  const t = createTestPrisma(dbUrl);
  const m = createMoneyServices(t.prisma);
  const crypto = { encrypt: (s: string | null) => s, decrypt: (s: string | null) => s } as unknown as MessageCryptoService;
  const chat = new ChatService(t.prisma, m.uploads, m.outbox, crypto, m.settings);
  const clarifications = new ClarificationsService(t.prisma, m.calendar, m.eventBus, m.claims, m.outbox, m.settings);
  const companies = new CompaniesService(t.prisma, {} as never, m.outbox, m.settings);
  const reveal = new ClientDataRevealService(t.prisma, m.settings);
  return { prisma: t.prisma, setLatency: t.setLatency, ...m, chat, clarifications, companies, reveal };
}

const found = (payload: unknown): string[] => {
  const json = JSON.stringify(payload);
  return ALL.filter((s) => json.includes(s));
};

(url ? describe : describe.skip)('PL-2: datele clientului in gratie, pe PostgreSQL (D-OR-34)', () => {
  jest.setTimeout(300_000);
  const w = url ? wire(url) : (undefined as unknown as ReturnType<typeof wire>);
  const ids: MoneyCleanup = { requestIds: [], companyIds: [], userIds: [] };
  const allUserIds: string[] = [];

  async function setPolicy(value: 'ON_CLAIM' | 'AFTER_GRACE' | null) {
    if (value === null) await w.prisma.systemSetting.deleteMany({ where: { key: 'claim_contact_reveal_policy' } });
    else
      await w.prisma.systemSetting.upsert({
        where: { key: 'claim_contact_reveal_policy' },
        update: { value },
        create: { key: 'claim_contact_reveal_policy', value },
      });
  }

  async function cleanup() {
    w.setLatency(0);
    await cleanupMoney(w.prisma, ids);
    ids.requestIds = [];
    ids.companyIds = [];
    allUserIds.push(...ids.userIds);
    ids.userIds = [];
  }
  // fara rand in system_settings → implicitul din cod (AFTER_GRACE dupa PL-2)
  beforeEach(() => setPolicy(null));
  afterEach(cleanup);
  afterAll(async () => {
    await setPolicy(null);
    await sweepLateNotifications(w.prisma, allUserIds);
    await w.prisma.$disconnect();
  });

  async function firm(label: string): Promise<TestFirm> {
    const f = await makeFirm(w.prisma, w.credits, { label, lat: LAT, lng: LNG, grant: 20 });
    ids.companyIds.push(f.companyId);
    ids.userIds.push(f.ownerId);
    return f;
  }

  async function clientWithRequest(): Promise<{ clientId: string; requestId: string }> {
    const clientId = await makeClient(w.prisma);
    ids.userIds.push(clientId);
    const requestId = await makePublishedRequest(w.prisma, clientId, { cost: COST, lat: LAT, lng: LNG });
    ids.requestIds.push(requestId);
    await w.prisma.user.update({ where: { id: clientId }, data: { name: S.clientName } });
    await w.prisma.request.update({
      where: { id: requestId },
      data: {
        title: `Dulap, sunati la ${S.titlePhone}`,
        description: `Detalii pe mail: ${S.descEmail}`,
        addressText: S.address,
        addressDetails: S.addressDetails,
        contactPreferences: { create: [{ channel: 'EMAIL', value: S.email }, { channel: 'PHONE', value: S.phone }] },
      },
    });
    return { clientId, requestId };
  }

  const claim = (f: TestFirm, requestId: string) => w.claims.create(ownerCtx(f.companyId), f.ownerId, { requestId });
  const withdrawVoluntary = (f: TestFirm, slotId: string, expectedOutcome?: 'REFUND' | 'CONSUME_AND_PENALTY') =>
    w.withdrawals.request(ownerCtx(f.companyId), f.ownerId, slotId, {
      reasonType: 'VOLUNTARY_NO_REASON',
      ...(expectedOutcome ? { expectedOutcome } : {}),
    });

  // toate rutele firmei care ating cererea / clientul (vezi client-data-routes.spec.ts)
  async function firmView(f: TestFirm, slotId: string) {
    const ctx = ownerCtx(f.companyId);
    const claimContext = await w.quotes.getClaimContext(ctx, f.ownerId, slotId);
    const threadId = claimContext.threadId as string;
    return {
      claimContext,
      quotes: await w.quotes.listQuotesForCompany(ctx),
      quote: claimContext.quote ? await w.quotes.getQuoteForCompany(ctx, claimContext.quote.id) : null,
      claims: await w.claims.listMine(f.companyId),
      clarifications: await w.clarifications.listForClaim(ctx, slotId),
      threads: await w.chat.listThreadsForCompany(f.companyId, f.ownerId),
      messages: await w.chat.listMessages(threadId, f.ownerId, 'COMPANY', f.companyId),
      dashboard: await w.companies.dashboardStats(f.ownerId),
      preview: await w.withdrawals.preview(ctx, f.ownerId, slotId),
    };
  }

  // cererea cu toate textele clientului: mesaj, raspuns la clarificare, cerere de modificare,
  // raspuns la invitatia de consultatie
  async function fullScenario() {
    const f = await firm('PL2');
    const { clientId, requestId } = await clientWithRequest();
    const slot = await claim(f, requestId);
    const ctx = ownerCtx(f.companyId);
    const thread = await w.prisma.chatThread.findFirstOrThrow({ where: { claimSlotId: slot.id } });
    await w.chat.sendMessage(thread.id, clientId, 'CLIENT', { body: `Numarul meu e ${S.chatPhone}` });
    const clar = await w.clarifications.request(ctx, f.ownerId, slot.id, { questionText: 'Ce inaltime are tavanul?' });
    await w.clarifications.answer(clientId, clar.id, { answerText: `2,6 m; detalii la ${S.clarEmail}` });
    const quote = await w.quotes.createQuote(ctx, f.ownerId, {
      claimSlotId: slot.id,
      price: 1000,
      description: 'Oferta de proba PL-2',
    } as CreateQuoteInput);
    await w.quotes.requestChange(clientId, { quoteVersionId: quote.versions[0].id, requestedText: `Sunati-ma la ${S.changePhone}` });
    await w.prisma.physicalConsultationInvite.create({
      data: {
        quoteId: quote.id,
        companyId: f.companyId,
        locationAddress: 'Showroom de proba',
        proposedDatetime: new Date(Date.now() + 2 * 86_400_000),
        status: 'DECLINED',
        clientResponseText: `Nu pot, scrieti-mi la ${S.consultEmail}`,
        respondedAt: new Date(),
        expiresAt: new Date(Date.now() + 3 * 86_400_000),
      },
    });
    return { f, clientId, requestId, slotId: slot.id };
  }

  it('in gratie (implicit AFTER_GRACE) nicio santinela nu pleaca spre firma; dupa "Vezi datele acum" apar', async () => {
    const { f, slotId } = await fullScenario();

    const hidden = await firmView(f, slotId);
    for (const [route, payload] of Object.entries(hidden)) expect([route, found(payload)]).toEqual([route, []]);
    expect(hidden.claimContext.client).toBeNull();
    expect(hidden.claimContext.clientHiddenReason).toBe('REVEAL_PENDING');
    expect(hidden.claimContext.clientDataReveal).toEqual({ canRevealNow: true, revealedAt: null });
    expect(hidden.preview.withinGrace).toBe(true);
    // clientul apare neutru in conversatie
    expect(hidden.messages.find((m) => !m.isMine && m.systemKind === null)?.senderName).toBe('Client');

    const res = await w.reveal.reveal(ownerCtx(f.companyId), f.ownerId, slotId);
    expect(res.changed).toBe(true);
    expect(JSON.stringify(res)).not.toContain('PL2SENT');
    const row = await w.prisma.claimSlot.findUniqueOrThrow({ where: { id: slotId } });
    expect(row.clientDataRevealedByUserId).toBe(f.ownerId);
    expect(row.clientDataRevealedAt?.toISOString()).toBe(res.revealedAt);

    // control pozitiv: aceleasi rute intorc acum datele clientului
    const shown = await firmView(f, slotId);
    expect(found(shown.claimContext)).toEqual(
      expect.arrayContaining([S.clientName, S.email, S.phone, S.address, S.addressDetails, S.titlePhone, S.descEmail]),
    );
    expect(found(shown.messages)).toEqual(expect.arrayContaining([S.chatPhone]));
    expect(found(shown.clarifications)).toEqual([S.clarEmail]);
    expect(found(shown.claims)).toEqual([S.titlePhone]);
    expect(found(shown.threads)).toEqual(expect.arrayContaining([S.titlePhone]));
    expect(found(shown.dashboard)).toEqual([]); // fara actiuni (preluarea e atribuita proprietarului)
    expect(shown.claimContext.clientDataReveal).toEqual({ canRevealNow: false, revealedAt: res.revealedAt });
    expect(shown.preview.withinGrace).toBe(false);
    expect(shown.preview.reasons.find((r) => r.reasonType === 'VOLUNTARY_NO_REASON')?.outcome).toBe('CONSUME_AND_PENALTY');

    // al doilea apel: fara schimbare
    expect((await w.reveal.reveal(ownerCtx(f.companyId), f.ownerId, slotId)).changed).toBe(false);
  });

  it('dupa gratie datele apar singure, fara actiune', async () => {
    const f = await firm('PL2-late');
    const { requestId } = await clientWithRequest();
    const slot = await claim(f, requestId);
    expect(found(await w.quotes.getClaimContext(ownerCtx(f.companyId), f.ownerId, slot.id))).toEqual([]);
    await w.prisma.claimSlot.update({ where: { id: slot.id }, data: { createdAt: new Date(Date.now() - 31 * MIN) } });
    const ctx = await w.quotes.getClaimContext(ownerCtx(f.companyId), f.ownerId, slot.id);
    expect(found(ctx)).toEqual(expect.arrayContaining([S.clientName, S.email, S.phone, S.address]));
    expect(ctx.clientDataReveal?.canRevealNow).toBe(false);
    // dupa gratie "vezi acum" nu mai are ce schimba
    expect(await w.reveal.reveal(ownerCtx(f.companyId), f.ownerId, slot.id)).toMatchObject({ changed: false, revealedAt: null });
  });

  it('clientul primeste persoana de contact a firmei exact din momentul in care firma vede datele lui', async () => {
    const f = await firm('PL2-contact');
    const { clientId, requestId } = await clientWithRequest();
    const slot = await claim(f, requestId);
    const before = await w.requests.getVisibilityForClient(clientId, requestId);
    expect(before.contactHolders[0].companyContact).toBeNull();
    await w.reveal.reveal(ownerCtx(f.companyId), f.ownerId, slot.id);
    const after = await w.requests.getVisibilityForClient(clientId, requestId);
    const owner = await w.prisma.user.findUniqueOrThrow({ where: { id: f.ownerId } });
    expect(after.contactHolders[0].companyContact).toMatchObject({ name: owner.name, email: owner.email });
    expect(after.contactHolders[0].contactsVisibleFrom).toBeNull();
  });

  it('"Vezi datele acum" inchide retragerea gratuita: REFUND confirmat → 409, fara efecte; apoi consum + penalizare', async () => {
    const f = await firm('PL2-close');
    const { requestId } = await clientWithRequest();
    const slot = await claim(f, requestId);
    await w.reveal.reveal(ownerCtx(f.companyId), f.ownerId, slot.id);
    const e = await withdrawVoluntary(f, slot.id, 'REFUND').catch((x: unknown) => x);
    expect(errorStatus(e)).toBe(409);
    expect(errorCode(e)).toBe('WITHDRAWAL_OUTCOME_CHANGED');
    expect(await settlementsOf(w.prisma, slot.id)).toEqual([]);
    await withdrawVoluntary(f, slot.id, 'CONSUME_AND_PENALTY');
    expect(await settlementsOf(w.prisma, slot.id)).toEqual(['CONSUME']);
    await assertLedgerBalanced(w.prisma, f.companyId);
  });

  // docs/03 4.2: preluarea inchisa e doar rezumat, si in API
  it('dupa retragerea gratuita nicio santinela nu pleaca spre firma, iar conversatia ramane de citit', async () => {
    const { f, slotId } = await fullScenario();
    await withdrawVoluntary(f, slotId, 'REFUND');
    const ctx = ownerCtx(f.companyId);
    const thread = await w.prisma.chatThread.findFirstOrThrow({ where: { claimSlotId: slotId } });
    const messages = await w.chat.listMessages(thread.id, f.ownerId, 'COMPANY', f.companyId);
    expect(messages.length).toBeGreaterThan(0);
    const after = {
      messages,
      threads: await w.chat.listThreadsForCompany(f.companyId, f.ownerId),
      claims: await w.claims.listMine(f.companyId),
      clarifications: await w.clarifications.listForClaim(ctx, slotId),
      claimContext: await w.quotes.getClaimContext(ctx, f.ownerId, slotId),
      quotes: await w.quotes.listQuotesForCompany(ctx),
      dashboard: await w.companies.dashboardStats(f.ownerId),
    };
    for (const [route, payload] of Object.entries(after)) expect([route, found(payload)]).toEqual([route, []]);
  });

  it('ON_CLAIM: datele se vad imediat, "Vezi datele acum" raspunde 409 si retragerea ramane gratuita', async () => {
    await setPolicy('ON_CLAIM');
    const f = await firm('PL2-onclaim');
    const { requestId } = await clientWithRequest();
    const slot = await claim(f, requestId);
    const ctx = await w.quotes.getClaimContext(ownerCtx(f.companyId), f.ownerId, slot.id);
    expect(found(ctx)).toEqual(expect.arrayContaining([S.clientName, S.phone]));
    expect(ctx.clientDataReveal?.canRevealNow).toBe(false);
    const e = await w.reveal.reveal(ownerCtx(f.companyId), f.ownerId, slot.id).catch((x: unknown) => x);
    expect([errorStatus(e), errorCode(e)]).toEqual([409, 'CLIENT_DATA_REVEAL_NOT_AVAILABLE']);
    await withdrawVoluntary(f, slot.id, 'REFUND');
    expect(await settlementsOf(w.prisma, slot.id)).toEqual(['REFUND']);
  });

  // revizia PL-2: cu o retragere la admin butonul nu apare, iar POST-ul da 409 WITHDRAWAL_PENDING
  it('retragere in asteptarea adminului: fara buton, 409 WITHDRAWAL_PENDING, datele raman ascunse', async () => {
    const f = await firm('PL2-pending');
    const { requestId } = await clientWithRequest();
    const slot = await claim(f, requestId);
    await w.prisma.claimWithdrawal.create({
      data: { claimSlotId: slot.id, requestedByUserId: f.ownerId, reasonType: 'CUSTOM', status: 'PENDING_ADMIN_REVIEW', customReason: 'Motiv de proba' },
    });
    const ctx = await w.quotes.getClaimContext(ownerCtx(f.companyId), f.ownerId, slot.id);
    expect(ctx.clientHiddenReason).toBe('REVEAL_PENDING');
    expect(ctx.clientDataReveal?.canRevealNow).toBe(false);
    expect(found(ctx)).toEqual([]);
    const e = await w.reveal.reveal(ownerCtx(f.companyId), f.ownerId, slot.id).catch((x: unknown) => x);
    expect([errorStatus(e), errorCode(e)]).toEqual([409, 'CLIENT_DATA_REVEAL_NOT_AVAILABLE']);
    expect((await w.prisma.claimSlot.findUniqueOrThrow({ where: { id: slot.id } })).clientDataRevealedAt).toBeNull();
  });

  it('angajatul gestionat neatribuit nu poate alege "Vezi datele acum"', async () => {
    const f = await firm('PL2-managed');
    const { requestId } = await clientWithRequest();
    const slot = await claim(f, requestId);
    const other = await makeClient(w.prisma);
    ids.userIds.push(other);
    const e = await w.reveal
      .reveal({ ...ownerCtx(f.companyId), memberRole: 'EMPLOYEE_MANAGED' }, other, slot.id)
      .catch((x: unknown) => x);
    expect(errorStatus(e)).toBe(403);
    expect((await w.prisma.claimSlot.findUniqueOrThrow({ where: { id: slot.id } })).clientDataRevealedAt).toBeNull();
  });

  it('cursa "vezi acum" / "renunt" in acelasi timp: niciodata rambursare + date vazute', async () => {
    let refunds = 0;
    let reveals = 0;
    for (let i = 0; i < ITERATIONS; i++) {
      const f = await firm(`PL2-race-${i}`);
      const { requestId } = await clientWithRequest();
      const slot = await claim(f, requestId);
      // jumatate din iteratii confirma REFUND (dialogul), jumatate fara rezultat asteptat (client vechi)
      const expected = i % 2 === 0 ? ('REFUND' as const) : undefined;

      w.setLatency(20);
      const [revealed, withdrawn] = await Promise.allSettled([
        w.reveal.reveal(ownerCtx(f.companyId), f.ownerId, slot.id),
        withdrawVoluntary(f, slot.id, expected),
      ]);
      w.setLatency(0);

      const row = await w.prisma.claimSlot.findUniqueOrThrow({ where: { id: slot.id } });
      const settled = await settlementsOf(w.prisma, slot.id);
      const revealedOk = revealed.status === 'fulfilled' && revealed.value.changed;
      if (revealedOk) reveals++;
      if (settled.includes('REFUND')) refunds++;
      // invarianta: rambursarea si "datele vazute" nu coexista
      expect([i, settled.includes('REFUND') && row.clientDataRevealedAt !== null]).toEqual([i, false]);
      expect([i, settled.includes('REFUND') && revealedOk]).toEqual([i, false]);
      if (withdrawn.status === 'rejected') {
        expect(errorStatus(withdrawn.reason)).toBe(409);
        expect(['WITHDRAWAL_OUTCOME_CHANGED', 'CLAIM_NOT_WITHDRAWABLE', 'CONCURRENT_MODIFICATION']).toContain(
          errorCode(withdrawn.reason),
        );
        expect(settled).toEqual([]);
      } else {
        // retragerea a trecut: rambursare (inaintea "vezi acum") sau consum (dupa, fara rezultat confirmat)
        expect(settled.length).toBe(1);
        if (settled[0] === 'CONSUME') expect(expected).toBeUndefined();
      }
      if (revealed.status === 'rejected') {
        expect([409]).toContain(errorStatus(revealed.reason));
        expect(['CLIENT_DATA_REVEAL_NOT_AVAILABLE', 'CONCURRENT_MODIFICATION']).toContain(errorCode(revealed.reason));
      }
      await assertLedgerBalanced(w.prisma, f.companyId);
      await cleanup();
    }
    // jurnal pentru raport (ambele ordini apar de regula)
    // eslint-disable-next-line no-console
    console.log(`PL-2 cursa: ${ITERATIONS} iteratii, ${refunds} rambursari, ${reveals} "vezi acum"`);
  });
});
