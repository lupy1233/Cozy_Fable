import { AdminService } from './admin.service';

// 2026-12-10 (docs/07 D-E15-2): tabloul de bord numara toate cozile care asteapta adminul —
// retrageri de decis, cazuri de proiect deschise, joburi esuate — pe langa cele existente.
describe('AdminService.getKpi — cozile de lucru', () => {
  const makeService = (failedCount: () => Promise<number>) => {
    const count = (n: number) => ({ count: jest.fn().mockResolvedValue(n) });
    const prisma = {
      company: { groupBy: jest.fn().mockResolvedValue([{ status: 'PENDING_VERIFICATION', _count: { _all: 2 } }]) },
      request: { groupBy: jest.fn().mockResolvedValue([]) },
      claimSlot: count(4),
      reviewDispute: count(1),
      mockBillingOrder: {
        count: jest.fn().mockResolvedValue(6),
        aggregate: jest.fn().mockResolvedValue({ _sum: { totalRon: 1500 } }),
      },
      subscription: { count: jest.fn().mockResolvedValue(3), groupBy: jest.fn().mockResolvedValue([]) },
      companyCreditWallet: { aggregate: jest.fn().mockResolvedValue({ _sum: { balance: 100, reserved: 10 } }) },
      auditLog: count(42),
      subscriptionPlan: { findMany: jest.fn().mockResolvedValue([]) },
      claimWithdrawal: count(7),
      requestProjectCase: count(5),
    };
    const queue = { getFailedCount: jest.fn(failedCount) } as never;
    const service = new AdminService(
      prisma as never,
      {} as never,
      {} as never,
      {} as never,
      queue, queue, queue, queue, queue, queue, queue, queue, queue, queue, queue, queue, queue, queue, queue, queue, queue, queue, queue,
    );
    return { service, prisma };
  };

  it('numara retragerile in asteptare, cazurile deschise si joburile esuate din toate cozile', async () => {
    const { service, prisma } = makeService(() => Promise.resolve(1));
    const kpi = await service.getKpi();
    expect(kpi.pendingWithdrawals).toBe(7);
    expect(kpi.openProjectCases).toBe(5);
    // 19 cozi, cate un job esuat in fiecare
    expect(kpi.failedJobs).toBe(19);
    expect(prisma.claimWithdrawal.count).toHaveBeenCalledWith({ where: { status: 'PENDING_ADMIN_REVIEW' } });
    expect(prisma.requestProjectCase.count).toHaveBeenCalledWith({ where: { status: 'OPEN' } });
    // cifrele existente raman
    expect(kpi.companiesByStatus).toEqual({ PENDING_VERIFICATION: 2 });
    expect(kpi.openDisputes).toBe(1);
    expect(kpi.pendingPayments).toBe(6);
  });

  it('Redis indisponibil → failedJobs e null, restul tabloului ramane', async () => {
    const { service } = makeService(() => Promise.reject(new Error('redis down')));
    const kpi = await service.getKpi();
    expect(kpi.failedJobs).toBeNull();
    expect(kpi.pendingWithdrawals).toBe(7);
    expect(kpi.openProjectCases).toBe(5);
  });
});
