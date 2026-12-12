import type { SettingsService } from '../../common/settings/settings.service';
import type { PrismaService } from '../../infra/prisma/prisma.service';
import type { SubscriptionsService } from '../billing/subscriptions.service';
import type { OutboxService } from '../outbox/outbox.service';
import { CompaniesService } from './companies.service';

// OR-4 2b (D-OR-26): doar proprietarul si managerul schimba setarea „angajatii obisnuiti vad costurile”.
function setup(role: string) {
  const prisma = {
    companyMember: { findUnique: jest.fn().mockResolvedValue({ companyId: 'c1', role }) },
    company: { update: jest.fn().mockResolvedValue({}) },
  };
  const service = new CompaniesService(
    prisma as unknown as PrismaService,
    {} as unknown as SubscriptionsService,
    {} as unknown as OutboxService,
    {} as unknown as SettingsService,
  );
  jest.spyOn(service, 'getMyCompany').mockResolvedValue({ id: 'c1' } as never);
  return { service, prisma };
}

describe('CompaniesService.updateQuotingSettings (D-OR-26)', () => {
  it.each(['OWNER', 'MANAGER'])('%s → scrie setarea pe firma lui', async (role) => {
    const { service, prisma } = setup(role);
    await service.updateQuotingSettings('u1', { managedSeeCosts: false });
    expect(prisma.company.update).toHaveBeenCalledWith({ where: { id: 'c1' }, data: { quotingManagedSeeCosts: false } });
  });

  it.each(['EMPLOYEE_TRUSTED', 'EMPLOYEE_MANAGED'])('%s → 403, nimic scris', async (role) => {
    const { service, prisma } = setup(role);
    await expect(service.updateQuotingSettings('u1', { managedSeeCosts: true })).rejects.toMatchObject({ status: 403 });
    expect(prisma.company.update).not.toHaveBeenCalled();
  });
});
