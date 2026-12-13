import { ForbiddenException, HttpException, Injectable, NotFoundException } from '@nestjs/common';
import { ERROR_CODES, type ClaimRevealClientDataResultDto } from '@marketplace/shared';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { runTx } from '../../infra/prisma/tx';
import { SettingsService } from '../../common/settings/settings.service';
import type { CompanyContext } from '../../common/company-context/company-context';
import { isWithinFreeWithdrawalGrace, readClaimContactAccessSettings } from '../quotes/claim-context-access';
import { OPEN_CLAIM_STATUSES, REQUEST_SETTLED_STATUSES } from './claims.constants';

type NotAvailableReason = 'POLICY_ON_CLAIM' | 'CLAIM_NOT_OPEN' | 'WITHDRAWAL_PENDING';

// PL-2 (D-OR-34): "Vezi datele acum". Firma vede datele clientului inainte de finalul gratiei
// si pierde retragerea gratuita (retragerea ulterioara = consum + penalizare). Ruleaza sub
// acelasi lacat ca retragerea (SELECT … FROM requests FOR UPDATE) → cursa "vezi acum" /
// "renunt" nu poate da ambele (rambursare + date vazute). Raspunsul nu contine date ale
// clientului; auditul (CLAIM_CLIENT_DATA_REVEALED) il scrie interceptorul, cu membrul si ora.
@Injectable()
export class ClientDataRevealService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
  ) {}

  // Cine poate renunta la gratie: conducerea firmei sau membrul care a preluat / caruia i s-a
  // atribuit preluarea (aceiasi ca la retragere; EMPLOYEE_MANAGED neatribuit nu).
  static mayReveal(
    ctx: Pick<CompanyContext, 'memberRole'>,
    actingUserId: string,
    slot: { claimedByUserId: string; assignedToUserId: string | null },
  ): boolean {
    if (ctx.memberRole === 'OWNER' || ctx.memberRole === 'MANAGER') return true;
    return slot.claimedByUserId === actingUserId || slot.assignedToUserId === actingUserId;
  }

  async reveal(ctx: CompanyContext, actingUserId: string, claimSlotId: string): Promise<ClaimRevealClientDataResultDto> {
    const pre = await this.prisma.claimSlot.findUnique({
      where: { id: claimSlotId },
      select: { companyId: true, requestId: true },
    });
    if (!pre || pre.companyId !== ctx.companyId) {
      throw new NotFoundException({ code: ERROR_CODES.NOT_FOUND, message: 'Claim not found' });
    }
    const [policy] = await readClaimContactAccessSettings(this.settings);
    return runTx(this.prisma, 'claim', async (tx) => {
      await tx.$queryRaw`SELECT id FROM requests WHERE id = ${pre.requestId} FOR UPDATE`;
      const slot = await tx.claimSlot.findUnique({
        where: { id: claimSlotId },
        select: {
          id: true,
          status: true,
          createdAt: true,
          claimedByUserId: true,
          assignedToUserId: true,
          clientDataRevealedAt: true,
          request: { select: { status: true, deletedAt: true } },
          quotes: { where: { status: 'ACCEPTED' }, select: { id: true } },
        },
      });
      if (!slot) throw new NotFoundException({ code: ERROR_CODES.NOT_FOUND, message: 'Claim not found' });
      // rolul inaintea starii (ca la retragere: angajatul nu afla starea cererii)
      if (!ClientDataRevealService.mayReveal(ctx, actingUserId, slot)) {
        throw new ForbiddenException({ code: ERROR_CODES.FORBIDDEN, message: 'Only the owner, a manager or the claim holder can do this' });
      }
      if (policy !== 'AFTER_GRACE') throw ClientDataRevealService.notAvailable('POLICY_ON_CLAIM');
      if (slot.clientDataRevealedAt) {
        return { claimSlotId, revealedAt: slot.clientDataRevealedAt.toISOString(), changed: false };
      }
      if (
        !OPEN_CLAIM_STATUSES.includes(slot.status) ||
        slot.request.deletedAt !== null ||
        REQUEST_SETTLED_STATUSES.includes(slot.request.status) ||
        slot.quotes.length > 0
      ) {
        throw ClientDataRevealService.notAvailable('CLAIM_NOT_OPEN');
      }
      const pending = await tx.claimWithdrawal.findFirst({
        where: { claimSlotId, status: 'PENDING_ADMIN_REVIEW' },
        select: { id: true },
      });
      if (pending) throw ClientDataRevealService.notAvailable('WITHDRAWAL_PENDING');
      // "acum" luat sub lacat: gratia trecuta → datele se vad deja, nimic de pierdut
      const now = new Date();
      if (!isWithinFreeWithdrawalGrace({ createdAt: slot.createdAt, clientDataRevealedAt: null }, now.getTime())) {
        return { claimSlotId, revealedAt: null, changed: false };
      }
      const updated = await tx.claimSlot.updateMany({
        where: { id: claimSlotId, clientDataRevealedAt: null },
        data: { clientDataRevealedAt: now, clientDataRevealedByUserId: actingUserId },
      });
      return { claimSlotId, revealedAt: now.toISOString(), changed: updated.count === 1 };
    });
  }

  private static notAvailable(reason: NotAvailableReason): HttpException {
    return new HttpException(
      {
        code: ERROR_CODES.CLIENT_DATA_REVEAL_NOT_AVAILABLE,
        message: 'Client data reveal is not available for this claim',
        details: { reason },
      },
      409,
    );
  }
}
