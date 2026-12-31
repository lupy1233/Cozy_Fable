import {
  clientDataHiddenChecker,
  freeWithdrawalGraceEndsAt,
  isClientDataHiddenInGrace,
  isWithinFreeWithdrawalGrace,
  resolveClaimContextAccess,
  type ClaimContextAccessInput,
  type ClientDataGraceInput,
} from './claim-context-access';

// E-company-3: matricea completa a accesului pe fisa de lucru (docs/03 4.2).
const MIN = 60 * 1000;
const DAY = 24 * 60 * MIN;
const NOW = new Date('2026-09-30T12:00:00.000Z').getTime();

function input(over: Partial<ClaimContextAccessInput> = {}): ClaimContextAccessInput {
  return {
    slotStatus: 'OFFER_SENT',
    requestDeletedAt: null,
    slotCreatedAt: new Date(NOW - 2 * DAY),
    slotUpdatedAt: new Date(NOW - DAY),
    clientDataRevealedAt: null,
    requestStatus: 'OFFERS_RECEIVED',
    requestDeliveredAt: null,
    claimedByUserId: 'u-claimer',
    assignedToUserId: null,
    memberRole: 'OWNER',
    actingUserId: 'u-owner',
    revealPolicy: 'ON_CLAIM',
    retentionDays: 0,
    now: NOW,
    ...over,
  };
}

describe('resolveClaimContextAccess (E-company-3)', () => {
  it('cerere stearsa → TOMBSTONE / REQUEST_DELETED (inaintea oricarei alte reguli)', () => {
    expect(resolveClaimContextAccess(input({ requestDeletedAt: new Date(NOW - DAY), slotStatus: 'WITHDRAWN' }))).toEqual({
      visibility: 'TOMBSTONE',
      clientVisible: false,
      clientHiddenReason: 'REQUEST_DELETED',
      clientVisibleFrom: null,
    });
  });

  it.each([
    'WITHDRAWN',
    'WITHDRAWN_VOLUNTARY',
    'SLA_EXPIRED',
    'CANCELLED_REQUEST_ACCEPTED',
    'CANCELLED_UNASSIGNED',
    'CANCELLED_PROJECT',
    'CANCELLED_OFFER_EXPIRED',
  ] as const)('slot %s → REDACTED / NOT_OCCUPYING', (slotStatus) => {
    const a = resolveClaimContextAccess(input({ slotStatus }));
    expect(a.visibility).toBe('REDACTED');
    expect(a.clientVisible).toBe(false);
    expect(a.clientHiddenReason).toBe('NOT_OCCUPYING');
  });

  it.each(['ACTIVE', 'OFFER_SENT', 'COMPLETED'] as const)('slot ocupant %s, OWNER → FULL, contacte vizibile', (slotStatus) => {
    expect(resolveClaimContextAccess(input({ slotStatus }))).toEqual({
      visibility: 'FULL',
      clientVisible: true,
      clientHiddenReason: null,
      clientVisibleFrom: null,
    });
  });

  describe('EMPLOYEE_MANAGED', () => {
    const managed = { memberRole: 'EMPLOYEE_MANAGED' as const, actingUserId: 'u-managed' };
    it('pe preluarea unui coleg → FULL, fara contacte (NOT_ASSIGNED_TO_YOU)', () => {
      const a = resolveClaimContextAccess(input(managed));
      expect(a).toEqual({ visibility: 'FULL', clientVisible: false, clientHiddenReason: 'NOT_ASSIGNED_TO_YOU', clientVisibleFrom: null });
    });
    it('atribuit pe slot → contacte vizibile', () => {
      expect(resolveClaimContextAccess(input({ ...managed, assignedToUserId: 'u-managed' })).clientVisible).toBe(true);
    });
    it('claimer pe slot → contacte vizibile', () => {
      expect(resolveClaimContextAccess(input({ ...managed, claimedByUserId: 'u-managed' })).clientVisible).toBe(true);
    });
  });

  it('EMPLOYEE_TRUSTED pe preluarea unui coleg → contacte vizibile', () => {
    const a = resolveClaimContextAccess(input({ memberRole: 'EMPLOYEE_TRUSTED', actingUserId: 'u-trusted' }));
    expect(a.clientVisible).toBe(true);
  });

  describe('AFTER_GRACE', () => {
    it('la +10 min de la claim → REVEAL_PENDING cu visibleFrom = claim + 30 min', () => {
      const created = new Date(NOW - 10 * MIN);
      const a = resolveClaimContextAccess(input({ revealPolicy: 'AFTER_GRACE', slotCreatedAt: created, slotStatus: 'ACTIVE' }));
      expect(a.visibility).toBe('FULL');
      expect(a.clientVisible).toBe(false);
      expect(a.clientHiddenReason).toBe('REVEAL_PENDING');
      expect(a.clientVisibleFrom?.getTime()).toBe(created.getTime() + 30 * MIN);
    });
    it('la +31 min → contacte vizibile', () => {
      const a = resolveClaimContextAccess(
        input({ revealPolicy: 'AFTER_GRACE', slotCreatedAt: new Date(NOW - 31 * MIN), slotStatus: 'ACTIVE' }),
      );
      expect(a.clientVisible).toBe(true);
      expect(a.clientHiddenReason).toBeNull();
    });
    it('ON_CLAIM la +1 min → vizibile imediat (W1)', () => {
      expect(resolveClaimContextAccess(input({ slotCreatedAt: new Date(NOW - MIN) })).clientVisible).toBe(true);
    });
    // PL-2 (D-OR-34)
    it('"Vezi datele acum" in gratie → contacte vizibile imediat', () => {
      const a = resolveClaimContextAccess(
        input({ revealPolicy: 'AFTER_GRACE', slotCreatedAt: new Date(NOW - 10 * MIN), slotStatus: 'ACTIVE', clientDataRevealedAt: new Date(NOW - MIN) }),
      );
      expect(a.clientVisible).toBe(true);
      expect(a.clientHiddenReason).toBeNull();
    });
    it('oferta acceptata in primele 30 min (cerere decontata) → contacte vizibile', () => {
      const a = resolveClaimContextAccess(
        input({ revealPolicy: 'AFTER_GRACE', slotCreatedAt: new Date(NOW - 10 * MIN), slotStatus: 'OFFER_SENT', requestStatus: 'ACCEPTED' }),
      );
      expect(a.clientVisible).toBe(true);
    });
  });
});

// PL-2 (D-OR-34): regula unica a gratiei (retragere gratuita = date ascunse)
describe('gratia de retragere gratuita si datele clientului (PL-2)', () => {
  const slot = (createdMinAgo: number, revealedMinAgo: number | null = null) => ({
    createdAt: new Date(NOW - createdMinAgo * MIN),
    clientDataRevealedAt: revealedMinAgo === null ? null : new Date(NOW - revealedMinAgo * MIN),
  });
  const g = (over: Partial<ClientDataGraceInput> = {}): ClientDataGraceInput => ({
    revealPolicy: 'AFTER_GRACE',
    slotStatus: 'ACTIVE',
    requestStatus: 'CLAIMED_PARTIAL',
    slotCreatedAt: new Date(NOW - 10 * MIN),
    clientDataRevealedAt: null,
    now: NOW,
    ...over,
  });

  it('finalul gratiei = preluare + 30 min; "Vezi datele acum" il aduce mai devreme', () => {
    expect(freeWithdrawalGraceEndsAt(slot(10))).toBe(NOW + 20 * MIN);
    expect(freeWithdrawalGraceEndsAt(slot(10, 4))).toBe(NOW - 4 * MIN);
  });

  it('retragerea gratuita: in 30 min da, dupa "Vezi datele acum" nu, dupa 30 min nu', () => {
    expect(isWithinFreeWithdrawalGrace(slot(10), NOW)).toBe(true);
    expect(isWithinFreeWithdrawalGrace(slot(10, 4), NOW)).toBe(false);
    expect(isWithinFreeWithdrawalGrace(slot(30), NOW)).toBe(false);
    expect(isWithinFreeWithdrawalGrace(slot(29), NOW)).toBe(true);
  });

  it('date ascunse doar cu AFTER_GRACE, preluare deschisa, cerere nedecontata, in gratie, fara "vezi acum"', () => {
    expect(isClientDataHiddenInGrace(g())).toBe(true);
    expect(isClientDataHiddenInGrace(g({ revealPolicy: 'ON_CLAIM' }))).toBe(false);
    expect(isClientDataHiddenInGrace(g({ slotStatus: 'OFFER_SENT' }))).toBe(true);
    expect(isClientDataHiddenInGrace(g({ slotStatus: 'WITHDRAWN_VOLUNTARY' }))).toBe(false);
    expect(isClientDataHiddenInGrace(g({ slotStatus: 'COMPLETED' }))).toBe(false);
    expect(isClientDataHiddenInGrace(g({ requestStatus: 'ACCEPTED' }))).toBe(false);
    expect(isClientDataHiddenInGrace(g({ clientDataRevealedAt: new Date(NOW - MIN) }))).toBe(false);
    expect(isClientDataHiddenInGrace(g({ slotCreatedAt: new Date(NOW - 30 * MIN) }))).toBe(false);
  });

  // docs/03 4.2: lista, conversatia si PDF-ul firmei — o preluare inchisa ramane ascunsa si dupa cele 30 de minute
  it.each(['AFTER_GRACE', 'ON_CLAIM'])('clientDataHiddenChecker, %s: inchisa = ascuns, cu loc la cerere = vizibil', async (policy) => {
    const hidden = await clientDataHiddenChecker({ getString: async () => policy, getInt: async () => 0 }, NOW);
    const at = (status: ClientDataGraceInput['slotStatus']) => hidden({ ...slot(60), status, request: { status: 'CLAIMED_PARTIAL' } });
    for (const s of ['WITHDRAWN_VOLUNTARY', 'WITHDRAWN', 'OFFER_DECLINED', 'SLA_EXPIRED', 'CANCELLED_REQUEST_ACCEPTED'] as const)
      expect([s, at(s)]).toEqual([s, true]);
    for (const s of ['ACTIVE', 'OFFER_SENT', 'COMPLETED'] as const) expect([s, at(s)]).toEqual([s, false]);
  });

  describe('prag dupa livrare (retentionDays)', () => {
    const completed = {
      slotStatus: 'COMPLETED' as const,
      retentionDays: 30,
      requestDeliveredAt: new Date(NOW - 40 * DAY),
    };
    it('livrat acum 40 zile, prag 30: TRUSTED ascuns (RETENTION_EXPIRED)', () => {
      const a = resolveClaimContextAccess(input({ ...completed, memberRole: 'EMPLOYEE_TRUSTED', actingUserId: 'u-claimer' }));
      expect(a.clientVisible).toBe(false);
      expect(a.clientHiddenReason).toBe('RETENTION_EXPIRED');
    });
    it('MANAGER si OWNER raman cu acces', () => {
      expect(resolveClaimContextAccess(input({ ...completed, memberRole: 'MANAGER' })).clientVisible).toBe(true);
      expect(resolveClaimContextAccess(input({ ...completed, memberRole: 'OWNER' })).clientVisible).toBe(true);
    });
    it('livrat acum 10 zile → TRUSTED inca vede', () => {
      const a = resolveClaimContextAccess(
        input({ ...completed, requestDeliveredAt: new Date(NOW - 10 * DAY), memberRole: 'EMPLOYEE_TRUSTED' }),
      );
      expect(a.clientVisible).toBe(true);
    });
    it('fara delivered_at → ancora = updated_at al slotului', () => {
      const a = resolveClaimContextAccess(
        input({ ...completed, requestDeliveredAt: null, slotUpdatedAt: new Date(NOW - 31 * DAY), memberRole: 'EMPLOYEE_TRUSTED' }),
      );
      expect(a.clientHiddenReason).toBe('RETENTION_EXPIRED');
    });
    it('prag 0 → niciodata ascuns', () => {
      const a = resolveClaimContextAccess(
        input({ ...completed, retentionDays: 0, requestDeliveredAt: new Date(NOW - 3000 * DAY), memberRole: 'EMPLOYEE_TRUSTED' }),
      );
      expect(a.clientVisible).toBe(true);
    });
    it('pragul nu se aplica pe sloturi care nu sunt COMPLETED', () => {
      const a = resolveClaimContextAccess(
        input({ ...completed, slotStatus: 'OFFER_SENT', memberRole: 'EMPLOYEE_TRUSTED' }),
      );
      expect(a.clientVisible).toBe(true);
    });
  });
});
