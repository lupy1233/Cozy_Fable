import {
  ForbiddenException,
  HttpException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import {
  ERROR_CODES,
  can,
  type AssignClaimInput,
  type ClaimSlotDto,
  type CreateClaimInput,
} from '@marketplace/shared';
import { Prisma, type ClaimSlot, type ProjectSize, type RequestStatus } from '@prisma/client';
import type { Queue } from 'bullmq';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { runTx } from '../../infra/prisma/tx';
import { lockIdempotentOperation, saveIdempotentResult } from '../../common/idempotency/idempotent-operation';
import { OutboxService } from '../outbox/outbox.service';
import { SettingsService } from '../../common/settings/settings.service';
import { maskFreeText } from '../../common/privacy/contact-masking';
import { clientDataHiddenChecker } from '../quotes/claim-context-access';
import { SETTING_DEFAULTS } from '../../common/settings/setting-defaults';
import { snapToPrivacyGrid } from '../../common/privacy/location-privacy';
import { BusinessCalendarService } from '../../infra/calendar/business-calendar.service';
import { QUEUE_CLAIM_ASSIGN, QUEUE_SLA_BREACH } from '../../infra/queues/queues.module';
import type { CompanyContext } from '../../common/company-context/company-context';
import { CreditsService } from '../billing/credits.service';
import {
  ASSIGN_DEADLINE_MS,
  ASSIGN_WARNING_JOB,
  OCCUPYING_CLAIM_STATUSES,
  SETTING_CLAIMS_OPEN_AFTER_FIRST_OFFER,
  SLA_DAYS,
  SLA_GRACE_WARNING_JOB,
  SLA_WARNING_JOB,
  claimableStatuses,
} from './claims.constants';
import {
  assignWarningJobOptions,
  haversineKm,
  recomputeRequestStatusAfterClaimChange,
  slaBreachJobOptions,
  slaGraceWarningJobOptions,
  slaWarningJobOptions,
} from './claims.helpers';
import type { ClaimAssignJob } from './claim-assign.processor';
import type { SlaBreachJob } from './sla-breach.processor';

interface LockedRequest {
  id: string;
  status: RequestStatus;
  deleted_at: Date | null;
  published_at: Date | null;
  lat: number | null;
  lng: number | null;
  project_size: ProjectSize | null;
  project_score: number | null;
  credit_cost: number | null;
  // OR-8b (D-OR-20): zilele inghetate la publicare cand marimea vine din estimare; null = SLA_DAYS[marime], ca azi
  sla_working_days: number | null;
  // PL-3 (D-OR-36): cererea din formularul cu brandul unei firme — o preia doar ea, fara credite
  direct_company_id: string | null;
}


@Injectable()
export class ClaimsService {
  private readonly logger = new Logger(ClaimsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly credits: CreditsService,
    private readonly settings: SettingsService,
    private readonly outbox: OutboxService,
    private readonly calendar: BusinessCalendarService,
    @InjectQueue(QUEUE_CLAIM_ASSIGN) private readonly assignQueue: Queue<ClaimAssignJob>,
    @InjectQueue(QUEUE_SLA_BREACH) private readonly slaQueue: Queue<SlaBreachJob>,
  ) {}

  // Programeaza (sau reprogrameaza) verificarea de ratare SLA la deadline + grace (12h).
  // jobId include deadline-ul ca timestamp → reprogramarea (clarificare) adauga un job nou,
  // iar cel vechi se auto-ignora in procesor (verifica deadline-ul curent al slotului).
  // E-admin-platform-44: + avertizarea sla.expiring_soon (jobId cu termenul → un warning per termen).
  // E-company-13: + reminderul de la inceputul gratiei (warn-sla-grace, tot per termen).
  async scheduleSlaBreach(claimSlotId: string, slaDeadlineAt: Date): Promise<void> {
    await this.slaQueue.add('breach', { claimSlotId }, slaBreachJobOptions(claimSlotId, slaDeadlineAt))
      .catch(() => this.logger.warn(`SLA schedule deferred to reconciliation for ${claimSlotId}`));
    await this.slaQueue
      .add(
        SLA_WARNING_JOB,
        { claimSlotId, slaDeadlineAt: slaDeadlineAt.toISOString() },
        slaWarningJobOptions(claimSlotId, slaDeadlineAt),
      )
      .catch(() => this.logger.warn(`SLA warning schedule deferred to reconciliation for ${claimSlotId}`));
    // E-company-13 — al doilea reminder la inceputul gratiei (la termen)
    await this.slaQueue
      .add(
        SLA_GRACE_WARNING_JOB,
        { claimSlotId, slaDeadlineAt: slaDeadlineAt.toISOString() },
        slaGraceWarningJobOptions(claimSlotId, slaDeadlineAt),
      )
      .catch(() => this.logger.warn(`SLA grace warning schedule deferred to reconciliation for ${claimSlotId}`));
  }

  // Claim tranzactional (invarianta 3.1): Serializable + SELECT FOR UPDATE pe requests.
  async create(
    ctx: CompanyContext,
    actingUserId: string,
    dto: CreateClaimInput,
  ): Promise<ClaimSlotDto> {
    if (!can(ctx.memberRole, 'CLAIMS_CREATE')) {
      // a7: cod propriu — FORBIDDEN generic ajungea la om ca mesaj despre atribuire
      throw new ForbiddenException({
        code: ERROR_CODES.CLAIM_ROLE_NOT_ALLOWED,
        message: 'Managed employees cannot claim',
      });
    }
    // a5 (PO 2026-11-13): fara CLAIMS_ASSIGN (angajatul cu acces complet) preluarea e mereu
    // pentru tine — lipsa responsabilului = tu; alt coleg = interzis. Proprietarul/managerul
    // pot alege un coleg sau "Atribui mai tarziu" (fara assignToUserId).
    const selfOnly = !can(ctx.memberRole, 'CLAIMS_ASSIGN');
    if (selfOnly && dto.assignToUserId && dto.assignToUserId !== actingUserId) {
      throw new ForbiddenException({
        code: ERROR_CODES.FORBIDDEN,
        message: 'Only owner or manager can assign a claim to someone else',
      });
    }
    const [maxClaims, openAfterFirstOffer] = await Promise.all([
      this.settings.getInt('max_claims_per_request', SETTING_DEFAULTS.max_claims_per_request),
      this.settings.getBool(
        SETTING_CLAIMS_OPEN_AFTER_FIRST_OFFER,
        SETTING_DEFAULTS.claims_open_after_first_offer,
      ),
    ]);
    // E-admin-platform-10: 3.1 literal (flag oprit) sau + OFFERS_RECEIVED/NEGOTIATION (varianta A)
    const claimable = claimableStatuses(openAfterFirstOffer);
    const assignToUserId = selfOnly ? actingUserId : dto.assignToUserId ?? null;

    if (assignToUserId) {
      const member = await this.prisma.companyMember.findUnique({
        where: { userId: assignToUserId },
      });
      if (!member || member.companyId !== ctx.companyId) {
        throw new NotFoundException({
          code: ERROR_CODES.NOT_FOUND,
          message: 'Assignee is not a member of your company',
        });
      }
    }

    let createdId: string;
    let chatThreadId: string;
    // gating-ul planului (4.10) — setat de SubscriptionActiveGuard; lipsa = fara intarziere
    const gatingMinutes = ctx.gatingDelayMinutes ?? 0;
    try {
      // runTx profil claim (3.1: Serializable 10 s) reincearca la serialization failure: doua
      // claim-uri simultane pe aceeasi cerere — al doilea reia si vede starea reala (sloturi pline etc.), nu 500.
      const res = await runTx(this.prisma, 'claim', async (tx) => {
        await lockIdempotentOperation(tx);
        // 1. Lock pe request
        // NB: coloana reala e size_score (map Prisma) → aliasata la project_score.
        // id e TEXT (String @id), nu uuid → fara cast ::uuid (altfel text = uuid fail).
        const locked = await tx.$queryRaw<LockedRequest[]>`
          SELECT id, status, deleted_at, published_at, lat, lng, project_size,
                 size_score AS project_score, credit_cost, sla_working_days, direct_company_id
          FROM requests WHERE id = ${dto.requestId} FOR UPDATE`;
        const req = locked[0];
        // PL-3: cererea directa a altei firme nu exista pentru cine o cauta (acelasi 404 ca in marketplace)
        const directCompanyId = req?.direct_company_id ?? null;
        if (!req || (directCompanyId !== null && directCompanyId !== ctx.companyId)) {
          throw new NotFoundException({ code: ERROR_CODES.NOT_FOUND, message: 'Request not found' });
        }
        const isDirect = directCompanyId === ctx.companyId;
        // 2. Status claimabil + cerere nestearsa (soft delete 3.12 / 4.15)
        if (req.deleted_at !== null || !claimable.includes(req.status)) {
          throw new HttpException(
            { code: ERROR_CODES.CLAIM_NOT_ALLOWED, message: 'Request is not claimable' },
            409,
          );
        }
        if (
          req.project_size === null ||
          req.project_score === null ||
          req.credit_cost === null ||
          req.lat === null ||
          req.lng === null ||
          req.published_at === null
        ) {
          throw new HttpException(
            { code: ERROR_CODES.CLAIM_NOT_ALLOWED, message: 'Request is not fully published' },
            409,
          );
        }
        // 2b. Gating per plan (4.10): published_at + delay(plan) <= now, altfel GATING_NOT_OPEN.
        // PL-3: cererea directa e a firmei din clipa publicarii (fara intarzierea planului)
        if (!isDirect && req.published_at.getTime() + gatingMinutes * 60_000 > Date.now()) {
          throw new ForbiddenException({
            code: ERROR_CODES.GATING_NOT_OPEN,
            message: 'Request not yet visible for your subscription plan',
          });
        }
        // 3. Sloturi ocupate < max
        const occupied = await tx.claimSlot.count({
          where: { requestId: req.id, status: { in: OCCUPYING_CLAIM_STATUSES } },
        });
        if (occupied >= maxClaims) {
          throw new HttpException(
            { code: ERROR_CODES.CLAIM_SLOTS_FULL, message: 'No claim slots left' },
            409,
          );
        }
        // 4a. Firma neexclusa (4.11)
        const excluded = await tx.requestCompanyExclusion.findUnique({
          where: { requestId_companyId: { requestId: req.id, companyId: ctx.companyId } },
        });
        if (excluded) {
          throw new ForbiddenException({
            code: ERROR_CODES.COMPANY_EXCLUDED_FROM_REQUEST,
            message: 'Company excluded from this request',
          });
        }
        // 4b. Firma nu a dat deja claim ocupant
        const own = await tx.claimSlot.findFirst({
          where: {
            requestId: req.id,
            companyId: ctx.companyId,
            status: { in: OCCUPYING_CLAIM_STATUSES },
          },
        });
        if (own) {
          throw new HttpException(
            { code: ERROR_CODES.CLAIM_ALREADY_EXISTS, message: 'Company already claimed' },
            409,
          );
        }
        // 4c. Arie de acoperire (4.8) — cel putin o locatie cu Haversine <= coverage_radius_km,
        //     masurat din punctul cererii aproximat pe grila (E-client-9, oglinda marketplace)
        //     PL-3: cererea directa vine din formularul firmei, oriunde ar fi clientul
        if (!isDirect) await this.assertCoverage(tx, ctx.companyId, req.lat, req.lng);
        // 4d. Regula 1-claim-activ-fara-oferta / cap manager (4.9)
        await this.assertAssignmentRules(tx, ctx, actingUserId, assignToUserId);

        // 5. Creeaza slot + chat + rezerva credite + update status
        // SLA materializat la claim (4.11): zile lucratoare per marime (3/3/5).
        // OR-8b: zilele inghetate pe cerere (estimarea) bat tabelul de azi
        const slaDeadlineAt = this.calendar.addWorkingDays(
          new Date(),
          req.sla_working_days ?? SLA_DAYS[req.project_size],
        );
        const claimCost = isDirect ? 0 : req.credit_cost;
        const slot = await tx.claimSlot.create({
          data: {
            requestId: req.id,
            companyId: ctx.companyId,
            claimedByUserId: actingUserId,
            assignedToUserId: assignToUserId,
            status: 'ACTIVE',
            projectSizeSnapshot: req.project_size,
            projectScoreSnapshot: req.project_score,
            // PL-3 (D-OR-36): cererea directa nu costa credite (fara rezervare; decontarea nu are ce misca)
            claimCostCreditsSnapshot: claimCost,
            slaDeadlineAt,
            assignDeadlineAt: assignToUserId
              ? null
              : new Date(Date.now() + ASSIGN_DEADLINE_MS),
          },
        });
        const thread = await tx.chatThread.create({ data: { claimSlotId: slot.id } });
        if (claimCost > 0) {
          await this.credits.reserve(
            ctx.companyId,
            claimCost,
            'CLAIM_RESERVE',
            slot.id,
            tx,
          );
        }
        await recomputeRequestStatusAfterClaimChange(tx, req.id, undefined, maxClaims);
        const display = await tx.request.findUnique({ where: { id: req.id }, select: { clientUserId: true } });
        const members = await tx.companyMember.findMany({ where: { companyId: ctx.companyId }, select: { userId: true } });
        const targets = members.map((member) => member.userId);
        if (display?.clientUserId) targets.push(display.clientUserId);
        await this.outbox.record(tx, `claim.created:${slot.id}`, 'claim.created', {
          claimSlotId: slot.id, requestId: req.id, companyId: ctx.companyId, clientUserId: display?.clientUserId ?? null,
          // g1 (etapa 9): cine preia nu primeste clopotel pentru propria preluare (withoutActor)
          actorUserId: actingUserId,
        }, targets);
        await this.outbox.record(tx, `claim.created:${slot.id}:status`, 'request.status_changed', { requestId: req.id }, []);

        await saveIdempotentResult(tx, this.toDto(slot, thread.id));

        return { slot, threadId: thread.id };
      });
      createdId = res.slot.id;
      chatThreadId = res.threadId;

      // 6. Job auto-cancel la +1h daca neatribuit (4.9)
      if (!assignToUserId) {
        await this.assignQueue.add(
          'assign-deadline',
          { claimSlotId: createdId },
          { delay: ASSIGN_DEADLINE_MS, jobId: `claim-assign-${createdId}`, removeOnComplete: true },
        ).catch(() => this.logger.warn(`assignment schedule deferred to reconciliation for ${createdId}`));
        // E-admin-platform-44 — warning la +30 min (4.9 / D2)
        if (res.slot.assignDeadlineAt) {
          await this.assignQueue
            .add(ASSIGN_WARNING_JOB, { claimSlotId: createdId }, assignWarningJobOptions(createdId, res.slot.assignDeadlineAt))
            .catch(() => this.logger.warn(`assign warning schedule deferred to reconciliation for ${createdId}`));
        }
      }
      // 6b. Job verificare ratare SLA la deadline + grace (4.11)
      if (res.slot.slaDeadlineAt) {
        await this.scheduleSlaBreach(createdId, res.slot.slaDeadlineAt);
      }

      return this.toDto(res.slot, chatThreadId);
    } catch (e) {
      throw this.mapUniqueViolation(e, actingUserId, assignToUserId);
    }
  }

  // Reatribuire claim existent (manager/owner) catre alt membru.
  async assign(
    ctx: CompanyContext,
    claimSlotId: string,
    dto: AssignClaimInput,
  ): Promise<ClaimSlotDto> {
    if (!can(ctx.memberRole, 'CLAIMS_ASSIGN')) {
      throw new ForbiddenException({
        code: ERROR_CODES.FORBIDDEN,
        message: 'Only owner or manager can assign',
      });
    }
    const member = await this.prisma.companyMember.findUnique({
      where: { userId: dto.assignToUserId },
    });
    if (!member || member.companyId !== ctx.companyId) {
      throw new NotFoundException({
        code: ERROR_CODES.NOT_FOUND,
        message: 'Assignee is not a member of your company',
      });
    }
    try {
      const updated = await runTx(this.prisma, 'write', async (tx) => {
        const slot = await tx.claimSlot.findUnique({ where: { id: claimSlotId } });
        if (!slot || slot.companyId !== ctx.companyId) {
          throw new NotFoundException({ code: ERROR_CODES.NOT_FOUND, message: 'Claim not found' });
        }
        if (slot.status !== 'ACTIVE') {
          throw new HttpException(
            { code: ERROR_CODES.CLAIM_NOT_ALLOWED, message: 'Claim is not active' },
            409,
          );
        }
        // 1-claim-activ pe noul assignee
        const busy = await tx.claimSlot.findFirst({
          where: {
            assignedToUserId: dto.assignToUserId,
            status: 'ACTIVE',
            quoteId: null,
            id: { not: claimSlotId },
          },
        });
        if (busy) {
          throw new HttpException(
            {
              code: ERROR_CODES.ASSIGNED_USER_HAS_ACTIVE_CLAIM,
              message: 'Assignee already has an active claim without offer',
            },
            409,
          );
        }
        return tx.claimSlot.update({
          where: { id: claimSlotId },
          data: { assignedToUserId: dto.assignToUserId, assignDeadlineAt: null },
        });
      });
      const thread = await this.prisma.chatThread.findUnique({
        where: { claimSlotId: updated.id },
      });
      return this.toDto(updated, thread?.id ?? '');
    } catch (e) {
      throw this.mapUniqueViolation(e, undefined, dto.assignToUserId);
    }
  }

  async listMine(companyId: string): Promise<ClaimSlotDto[]> {
    const slots = await this.prisma.claimSlot.findMany({
      where: { companyId },
      include: {
        chatThread: true,
        request: { select: { title: true, status: true } },
        claimedBy: { select: { name: true } },
        assignedTo: { select: { name: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
    // PL-2 (D-OR-34): titlul (text scris de client) mascat cat timp datele clientului sunt ascunse
    const hiddenInGrace = await clientDataHiddenChecker(this.settings);
    return slots.map((s) => ({
      ...this.toDto(s, s.chatThread?.id ?? ''),
      requestTitle: s.request ? (hiddenInGrace(s) ? maskFreeText(s.request.title) : s.request.title) : null,
      claimedByName: s.claimedBy?.name ?? null,
      assignedToName: s.assignedTo?.name ?? null,
    }));
  }

  // --- helpers ---

  private async assertCoverage(
    tx: Prisma.TransactionClient,
    companyId: string,
    lat: number,
    lng: number,
  ): Promise<void> {
    const locations = await tx.companyLocation.findMany({ where: { companyId } });
    // E-client-9: acelasi punct aproximat (grila ~2 km) ca SQL-ul din marketplace — altfel
    // firma ar vedea cereri pe care claim-ul le refuza (sau invers).
    const p = snapToPrivacyGrid(lat, lng);
    const covered = locations.some((l) => haversineKm(p.lat, p.lng, l.lat, l.lng) <= l.coverageRadiusKm);
    if (!covered) {
      throw new ForbiddenException({
        code: ERROR_CODES.OUT_OF_COVERAGE_AREA,
        message: 'Request is outside your coverage area',
      });
    }
  }

  private async assertAssignmentRules(
    tx: Prisma.TransactionClient,
    ctx: CompanyContext,
    actingUserId: string,
    assignToUserId: string | null,
  ): Promise<void> {
    if (assignToUserId) {
      const busy = await tx.claimSlot.findFirst({
        where: { assignedToUserId: assignToUserId, status: 'ACTIVE', quoteId: null },
      });
      if (busy) {
        const code =
          assignToUserId === actingUserId
            ? ERROR_CODES.ACTIVE_CLAIM_WITHOUT_OFFER_EXISTS
            : ERROR_CODES.ASSIGNED_USER_HAS_ACTIVE_CLAIM;
        throw new HttpException({ code, message: 'Assignee already has an active claim' }, 409);
      }
      return;
    }
    // Claim neatribuit: cap manager (4.9). count(unassigned active by actor)+1 <= workers liberi.
    const members = await tx.companyMember.findMany({ where: { companyId: ctx.companyId } });
    const busyAssignees = await tx.claimSlot.findMany({
      where: {
        companyId: ctx.companyId,
        status: 'ACTIVE',
        quoteId: null,
        assignedToUserId: { not: null },
      },
      select: { assignedToUserId: true },
    });
    const busySet = new Set(busyAssignees.map((b) => b.assignedToUserId));
    const workersFree = members.filter((m) => !busySet.has(m.userId)).length;
    const unassignedByActor = await tx.claimSlot.count({
      where: {
        claimedByUserId: actingUserId,
        status: 'ACTIVE',
        assignedToUserId: null,
      },
    });
    if (unassignedByActor + 1 > workersFree) {
      throw new HttpException(
        {
          code: ERROR_CODES.MANAGER_UNASSIGNED_CAP_REACHED,
          message: 'Too many unassigned claims for available workers',
        },
        409,
      );
    }
  }

  // Backstop pentru index-urile partiale unice (race conditions sub Serializable).
  private mapUniqueViolation(
    e: unknown,
    actingUserId?: string,
    assignToUserId?: string | null,
  ): unknown {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
      const target = String((e.meta as { target?: string })?.target ?? '');
      if (target.includes('one_active_unoffered_per_assignee')) {
        const code =
          assignToUserId && assignToUserId === actingUserId
            ? ERROR_CODES.ACTIVE_CLAIM_WITHOUT_OFFER_EXISTS
            : ERROR_CODES.ASSIGNED_USER_HAS_ACTIVE_CLAIM;
        return new HttpException({ code, message: 'Assignee already has an active claim' }, 409);
      }
      if (target.includes('one_active_per_company_per_request')) {
        return new HttpException(
          { code: ERROR_CODES.CLAIM_ALREADY_EXISTS, message: 'Company already claimed' },
          409,
        );
      }
    }
    return e;
  }

  private toDto(slot: ClaimSlot, chatThreadId: string): ClaimSlotDto {
    return {
      id: slot.id,
      requestId: slot.requestId,
      companyId: slot.companyId,
      claimedByUserId: slot.claimedByUserId,
      assignedToUserId: slot.assignedToUserId,
      status: slot.status,
      projectSizeSnapshot: slot.projectSizeSnapshot,
      projectScoreSnapshot: slot.projectScoreSnapshot,
      claimCostCreditsSnapshot: slot.claimCostCreditsSnapshot,
      chatThreadId,
      slaDeadlineAt: slot.slaDeadlineAt?.toISOString() ?? null,
      slaPaused: slot.slaPausedAt !== null,
      createdAt: slot.createdAt.toISOString(),
    };
  }
}
