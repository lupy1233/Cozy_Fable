import type { ClaimClientHiddenReason, ClaimContactRevealPolicy, ClaimContextVisibility } from '@marketplace/shared';
import type { ClaimSlotStatus, CompanyMemberRole, RequestStatus } from '@prisma/client';
import {
  OCCUPYING_CLAIM_STATUSES,
  OPEN_CLAIM_STATUSES,
  REQUEST_SETTLED_STATUSES,
  SETTING_CLAIM_CONTACT_REVEAL_POLICY,
  SETTING_COMPLETED_CLAIM_CONTACT_RETENTION_DAYS,
  VOLUNTARY_WITHDRAWAL_GRACE_MS,
} from '../claims/claims.constants';
import { SETTING_DEFAULTS } from '../../common/settings/setting-defaults';

const DAY_MS = 86_400_000;

// PL-2 (D-OR-34): finalul gratiei de retragere gratuita = 30 min de la preluare, oprit mai
// devreme de "Vezi datele acum" (client_data_revealed_at). SINGURA formula a gratiei:
// retragerea, previzualizarea ei, fisa de lucru si toate rutele firmei o folosesc.
export function freeWithdrawalGraceEndsAt(slot: { createdAt: Date; clientDataRevealedAt: Date | null }): number {
  const wallClock = slot.createdAt.getTime() + VOLUNTARY_WITHDRAWAL_GRACE_MS;
  const revealed = slot.clientDataRevealedAt?.getTime();
  return revealed !== undefined && revealed < wallClock ? revealed : wallClock;
}

export function isWithinFreeWithdrawalGrace(
  slot: { createdAt: Date; clientDataRevealedAt: Date | null },
  now: number,
): boolean {
  if (slot.clientDataRevealedAt) return false;
  return now < freeWithdrawalGraceEndsAt(slot);
}

export interface ClientDataGraceInput {
  revealPolicy: ClaimContactRevealPolicy;
  slotStatus: ClaimSlotStatus;
  requestStatus: RequestStatus;
  slotCreatedAt: Date;
  clientDataRevealedAt: Date | null;
  now: number;
}

// PL-2 (D-OR-34): datele clientului sunt ascunse firmei cat timp firma poate renunta gratuit:
// politica AFTER_GRACE, preluare deschisa pe o cerere nedecontata (o oferta acceptata inchide
// renuntarea → datele apar), in cele 30 de minute si fara "Vezi datele acum".
export function isClientDataHiddenInGrace(i: ClientDataGraceInput): boolean {
  if (i.revealPolicy !== 'AFTER_GRACE') return false;
  if (!OPEN_CLAIM_STATUSES.includes(i.slotStatus)) return false;
  if (REQUEST_SETTLED_STATUSES.includes(i.requestStatus)) return false;
  return isWithinFreeWithdrawalGrace({ createdAt: i.slotCreatedAt, clientDataRevealedAt: i.clientDataRevealedAt }, i.now);
}

// PL-2: verificarea pentru liste si conversatii (citeste politica o data). Slotul are nevoie doar de
// statusuri, ora preluarii si "Vezi datele acum".
export interface ClientDataGraceSlot {
  status: ClaimSlotStatus;
  createdAt: Date;
  clientDataRevealedAt: Date | null;
  request: { status: RequestStatus };
}
export async function clientDataHiddenChecker(
  settings: ContactAccessSettingsReader,
  now: number = Date.now(),
): Promise<(slot: ClientDataGraceSlot) => boolean> {
  const [revealPolicy] = await readClaimContactAccessSettings(settings);
  return (slot) =>
    // docs/03 4.2: preluarea inchisa e doar rezumat, si in API
    !OCCUPYING_CLAIM_STATUSES.includes(slot.status) ||
    isClientDataHiddenInGrace({
      revealPolicy,
      slotStatus: slot.status,
      requestStatus: slot.request.status,
      slotCreatedAt: slot.createdAt,
      clientDataRevealedAt: slot.clientDataRevealedAt,
      now,
    });
}

interface ContactAccessSettingsReader {
  getString(key: string, fallback: string): Promise<string>;
  getInt(key: string, fallback: number): Promise<number>;
}

// E-company-3: setarile de acces la contacte; o valoare necunoscuta = cea implicita (setting-defaults.ts), nu cea mai larga.
// E-client-9: partajata de fisa de lucru (quotes) si cardul "Cine vede cererea" (requests).
export async function readClaimContactAccessSettings(
  settings: ContactAccessSettingsReader,
): Promise<[ClaimContactRevealPolicy, number]> {
  const [policyRaw, retention] = await Promise.all([
    settings.getString(SETTING_CLAIM_CONTACT_REVEAL_POLICY, SETTING_DEFAULTS.claim_contact_reveal_policy),
    settings.getInt(SETTING_COMPLETED_CLAIM_CONTACT_RETENTION_DAYS, SETTING_DEFAULTS.completed_claim_contact_retention_days),
  ]);
  const known = (value: string): value is ClaimContactRevealPolicy => value === 'ON_CLAIM' || value === 'AFTER_GRACE';
  const policy: ClaimContactRevealPolicy = known(policyRaw) ? policyRaw : SETTING_DEFAULTS.claim_contact_reveal_policy;
  return [policy, retention >= 0 ? retention : SETTING_DEFAULTS.completed_claim_contact_retention_days];
}

export interface ClaimContextAccessInput {
  slotStatus: ClaimSlotStatus;
  requestDeletedAt: Date | null;
  slotCreatedAt: Date;
  slotUpdatedAt: Date;
  // PL-2: "Vezi datele acum" si statusul cererii (o cerere decontata nu mai ascunde nimic)
  clientDataRevealedAt: Date | null;
  requestStatus: RequestStatus;
  requestDeliveredAt: Date | null;
  claimedByUserId: string;
  assignedToUserId: string | null;
  memberRole: CompanyMemberRole;
  actingUserId: string;
  revealPolicy: ClaimContactRevealPolicy;
  retentionDays: number;
  now: number;
}

export interface ClaimContextAccess {
  visibility: ClaimContextVisibility;
  clientVisible: boolean;
  clientHiddenReason: ClaimClientHiddenReason | null;
  clientVisibleFrom: Date | null;
}

// E-company-3 (docs/03 4.2): cine vede ce pe fisa de lucru a unei preluari. Pura — ordinea
// verificarilor conteaza: cererea stearsa > slot neocupant > rol > prag dupa livrare > dezvaluire.
// Doar restrange citirea; nu muta credite si nu schimba W1/I18 cu setarile implicite.
export function resolveClaimContextAccess(i: ClaimContextAccessInput): ClaimContextAccess {
  if (i.requestDeletedAt) {
    return { visibility: 'TOMBSTONE', clientVisible: false, clientHiddenReason: 'REQUEST_DELETED', clientVisibleFrom: null };
  }
  if (!OCCUPYING_CLAIM_STATUSES.includes(i.slotStatus)) {
    return { visibility: 'REDACTED', clientVisible: false, clientHiddenReason: 'NOT_OCCUPYING', clientVisibleFrom: null };
  }
  const hidden = (reason: ClaimClientHiddenReason, from: Date | null = null): ClaimContextAccess => ({
    visibility: 'FULL',
    clientVisible: false,
    clientHiddenReason: reason,
    clientVisibleFrom: from,
  });
  // angajatul cu rol limitat lucreaza doar pe preluarile proprii (4.7 / D6)
  if (
    i.memberRole === 'EMPLOYEE_MANAGED' &&
    i.actingUserId !== i.claimedByUserId &&
    i.actingUserId !== i.assignedToUserId
  ) {
    return hidden('NOT_ASSIGNED_TO_YOU');
  }
  // prag dupa livrare (0 = oprit); conducerea firmei pastreaza accesul
  const leadership = i.memberRole === 'OWNER' || i.memberRole === 'MANAGER';
  if (i.slotStatus === 'COMPLETED' && i.retentionDays > 0 && !leadership) {
    const anchor = (i.requestDeliveredAt ?? i.slotUpdatedAt).getTime();
    if (anchor + i.retentionDays * DAY_MS <= i.now) return hidden('RETENTION_EXPIRED');
  }
  // AFTER_GRACE: contactele apar dupa gratia de retragere gratuita sau la "Vezi datele acum" (PL-2)
  if (
    isClientDataHiddenInGrace({
      revealPolicy: i.revealPolicy,
      slotStatus: i.slotStatus,
      requestStatus: i.requestStatus,
      slotCreatedAt: i.slotCreatedAt,
      clientDataRevealedAt: i.clientDataRevealedAt,
      now: i.now,
    })
  ) {
    return hidden('REVEAL_PENDING', new Date(freeWithdrawalGraceEndsAt({ createdAt: i.slotCreatedAt, clientDataRevealedAt: null })));
  }
  return { visibility: 'FULL', clientVisible: true, clientHiddenReason: null, clientVisibleFrom: null };
}
