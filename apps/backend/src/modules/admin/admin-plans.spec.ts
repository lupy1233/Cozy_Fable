import 'reflect-metadata';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { PLAN_FEATURE_KEYS } from '@marketplace/shared';
import { AdminService } from './admin.service';
import { CreatePlanDto, UpdatePlanDto } from './dto/admin.dto';

// E-admin-platform-58 — planurile de abonament sunt date: creare (cod unic, pret >= 0, acces
// marketplace ales explicit), actualizare (pret 0 permis, nume, functii prin upsert).

// PL-1: cheile noi, inchise cand planul nu le are
const PL1_CLOSED = {
  AI_3D_CHAT: { enabled: false, limit: 0 },
  PORTFOLIO_INSPIRATION: { enabled: false, limit: null },
  BRANDED_REQUEST_FORM: { enabled: false, limit: null },
};

type PlanRow = {
  id: string;
  code: string;
  tier: string | null;
  nameRo: string | null;
  nameEn: string | null;
  priceRon: number;
  includedCredits: number;
  isActive: boolean;
  features: { planId: string; featureKey: string; enabled: boolean; limitValue: number | null }[];
};

function makeService(initial: PlanRow[] = []) {
  const plans = new Map(initial.map((p) => [p.id, { ...p, features: p.features.map((f) => ({ ...f })) }]));
  let seq = 0;
  const tx = {
    subscriptionPlan: {
      create: jest.fn(async ({ data }: { data: Omit<PlanRow, 'id' | 'tier' | 'features'> }) => {
        if ([...plans.values()].some((p) => p.code === data.code)) {
          throw new Prisma.PrismaClientKnownRequestError('Unique constraint failed on the fields: (`code`)', {
            code: 'P2002',
            clientVersion: 'test',
            meta: { target: ['code'] },
          });
        }
        const row: PlanRow = { id: `plan-${++seq}`, tier: null, features: [], ...data };
        plans.set(row.id, row);
        return row;
      }),
      update: jest.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const row = plans.get(where.id)!;
        for (const [k, v] of Object.entries(data)) if (v !== undefined) (row as Record<string, unknown>)[k] = v;
        return row;
      }),
      findUniqueOrThrow: jest.fn(async ({ where }: { where: { id: string } }) => plans.get(where.id)),
    },
    subscriptionPlanFeature: {
      createMany: jest.fn(async ({ data }: { data: { planId: string; featureKey: string; enabled: boolean }[] }) => {
        for (const f of data) plans.get(f.planId)!.features.push({ limitValue: null, ...f });
        return { count: data.length };
      }),
      upsert: jest.fn(
        async ({ where, update, create }: { where: { planId_featureKey: { planId: string; featureKey: string } }; update: Record<string, unknown>; create: PlanRow['features'][number] }) => {
          const { planId, featureKey } = where.planId_featureKey;
          const row = plans.get(planId)!;
          const existing = row.features.find((f) => f.featureKey === featureKey);
          if (existing) Object.assign(existing, update);
          else row.features.push({ ...create });
          return existing ?? create;
        },
      ),
    },
  };
  const prisma = {
    $transaction: jest.fn(async (fn: (t: typeof tx) => unknown) => fn(tx)),
    subscriptionPlan: {
      findUnique: jest.fn(async ({ where }: { where: { id: string } }) => plans.get(where.id) ?? null),
      findMany: jest.fn(async () => [...plans.values()]),
    },
  };
  const queue = {} as never;
  const service = new AdminService(
    prisma as never,
    {} as never,
    {} as never,
    {} as never,
    queue, queue, queue, queue, queue, queue, queue, queue, queue, queue, queue, queue, queue, queue, queue, queue, queue, queue, queue,
  );
  return { service, prisma, tx, plans };
}

const GOLD: PlanRow = {
  id: 'plan-gold',
  code: 'GOLD',
  tier: 'GOLD',
  nameRo: null,
  nameEn: null,
  priceRon: 399,
  includedCredits: 50,
  isActive: true,
  features: [{ planId: 'plan-gold', featureKey: 'MARKETPLACE_ACCESS', enabled: true, limitValue: null }],
};

const createInput = {
  code: 'TEST_FREE',
  nameRo: ' Test gratuit ',
  priceRon: 0,
  includedCredits: 0,
  features: { MARKETPLACE_ACCESS: { enabled: false } },
};

describe('AdminService — planuri (E-admin-platform-58)', () => {
  it('creeaza un plan de 0 lei → isFree, tier null, functia MARKETPLACE_ACCESS scrisa explicit', async () => {
    const { service, tx } = makeService([GOLD]);
    const plan = await service.createPlan(createInput);
    expect(plan).toEqual({
      id: 'plan-1',
      code: 'TEST_FREE',
      tier: 'TEST_FREE',
      nameRo: 'Test gratuit',
      nameEn: null,
      priceRon: 0,
      includedCredits: 0,
      isActive: true,
      isFree: true,
      features: { MARKETPLACE_ACCESS: { enabled: false, limit: null }, QUOTING_TOOL: { enabled: false, limit: null }, AI_SKETCH_READS: { enabled: false, limit: 0 }, ...PL1_CLOSED },
    });
    expect(tx.subscriptionPlan.create.mock.calls[0][0].data).not.toHaveProperty('tier');
    expect(tx.subscriptionPlanFeature.createMany).toHaveBeenCalledWith({
      data: [{ planId: 'plan-1', featureKey: 'MARKETPLACE_ACCESS', enabled: false }],
    });
  });

  it('cod duplicat → 409 PLAN_CODE_TAKEN', async () => {
    const { service } = makeService([GOLD]);
    const err = await service.createPlan({ ...createInput, code: 'GOLD' }).catch((e) => e);
    expect(err).toBeInstanceOf(ConflictException);
    expect(err.getResponse()).toMatchObject({ code: 'PLAN_CODE_TAKEN' });
  });

  it('actualizare cu pret 0 → acceptata, planul devine gratuit', async () => {
    const { service } = makeService([GOLD]);
    const plan = await service.updatePlan('plan-gold', { priceRon: 0 });
    expect(plan).toMatchObject({ code: 'GOLD', priceRon: 0, isFree: true });
  });

  it('functiile se actualizeaza prin upsert (existent → update; lipsa → create)', async () => {
    const { service, tx } = makeService([GOLD, { ...GOLD, id: 'plan-bare', code: 'BARE', tier: null, features: [] }]);
    const off = await service.updatePlan('plan-gold', { features: { MARKETPLACE_ACCESS: { enabled: false } } });
    expect(off.features.MARKETPLACE_ACCESS).toEqual({ enabled: false, limit: null });
    expect(tx.subscriptionPlanFeature.upsert).toHaveBeenLastCalledWith({
      where: { planId_featureKey: { planId: 'plan-gold', featureKey: 'MARKETPLACE_ACCESS' } },
      update: { enabled: false },
      create: { planId: 'plan-gold', featureKey: 'MARKETPLACE_ACCESS', enabled: false, limitValue: null },
    });
    const on = await service.updatePlan('plan-bare', { features: { MARKETPLACE_ACCESS: { enabled: true, limit: 5 } } });
    expect(on.features.MARKETPLACE_ACCESS).toEqual({ enabled: true, limit: 5 });
  });

  it('nume: null/gol → sters; fara features → nicio scriere de functii', async () => {
    const { service, tx } = makeService([{ ...GOLD, nameRo: 'Aur' }]);
    const plan = await service.updatePlan('plan-gold', { nameRo: null, nameEn: '  Gold  ' });
    expect(plan).toMatchObject({ nameRo: null, nameEn: 'Gold' });
    expect(tx.subscriptionPlanFeature.upsert).not.toHaveBeenCalled();
  });

  // OR-3: cheile noi intra oprite; cheia contorizata cere limita (limit_value obligatoriu)
  it('AI_SKETCH_READS fara limita → 400; cu limita → scrisa; QUOTING_TOOL se scrie ca orice cheie', async () => {
    const { service, tx } = makeService([GOLD]);
    await expect(service.updatePlan('plan-gold', { features: { AI_SKETCH_READS: { enabled: true } } } as never)).rejects.toBeInstanceOf(BadRequestException);
    const on = await service.updatePlan('plan-gold', { features: { AI_SKETCH_READS: { enabled: true, limit: 2 }, QUOTING_TOOL: { enabled: true } } });
    expect(on.features.AI_SKETCH_READS).toEqual({ enabled: true, limit: 2 });
    expect(on.features.QUOTING_TOOL).toEqual({ enabled: true, limit: null });
    expect(tx.subscriptionPlanFeature.upsert).toHaveBeenCalledWith(expect.objectContaining({
      create: { planId: 'plan-gold', featureKey: 'AI_SKETCH_READS', enabled: true, limitValue: 2 },
    }));
  });

  it('plan inexistent → 404', async () => {
    const { service } = makeService([]);
    await expect(service.updatePlan('nope', { priceRon: 1 })).rejects.toBeInstanceOf(NotFoundException);
  });

  it('getPlans intoarce codul, isFree si functiile rezolvate', async () => {
    const { service } = makeService([GOLD]);
    await expect(service.getPlans()).resolves.toEqual([
      expect.objectContaining({ code: 'GOLD', tier: 'GOLD', isFree: false, features: { MARKETPLACE_ACCESS: { enabled: true, limit: null }, QUOTING_TOOL: { enabled: false, limit: null }, AI_SKETCH_READS: { enabled: false, limit: 0 }, ...PL1_CLOSED } }),
    ]);
  });
});

describe('CreatePlanDto / UpdatePlanDto (E-admin-platform-58)', () => {
  const errorsOf = async (cls: new () => object, body: object) =>
    (await validate(plainToInstance(cls, body), { whitelist: true, forbidNonWhitelisted: true })).map((e) => e.property);

  it('body valid → fara erori', async () => {
    await expect(errorsOf(CreatePlanDto, createInput)).resolves.toEqual([]);
  });

  it.each(['gold', 'G', '1ABC', 'A-B', 'A'.repeat(33)])('cod invalid %p → 400 (code)', async (code) => {
    await expect(errorsOf(CreatePlanDto, { ...createInput, code })).resolves.toContain('code');
  });

  it('features lipsa sau fara MARKETPLACE_ACCESS → 400 (alegere explicita)', async () => {
    const { features: _f, ...noFeatures } = createInput;
    await expect(errorsOf(CreatePlanDto, noFeatures)).resolves.toContain('features');
    await expect(errorsOf(CreatePlanDto, { ...createInput, features: {} })).resolves.toContain('features');
  });

  it('pret negativ → 400; pret 0 pe update → ok', async () => {
    await expect(errorsOf(CreatePlanDto, { ...createInput, priceRon: -1 })).resolves.toContain('priceRon');
    await expect(errorsOf(UpdatePlanDto, { priceRon: 0 })).resolves.toEqual([]);
    await expect(errorsOf(UpdatePlanDto, { priceRon: -1 })).resolves.toContain('priceRon');
  });

  it('valori peste INT4 (limit / credite) → 400, nu 500 din Postgres', async () => {
    await expect(errorsOf(UpdatePlanDto, { features: { MARKETPLACE_ACCESS: { enabled: true, limit: 2_147_483_648 } } })).resolves.toContain('features');
    await expect(errorsOf(UpdatePlanDto, { features: { MARKETPLACE_ACCESS: { enabled: true, limit: 5 } } })).resolves.toEqual([]);
    await expect(errorsOf(UpdatePlanDto, { includedCredits: 2_147_483_648 })).resolves.toEqual(['includedCredits']);
  });

  // D-E15-4: intarzierea pe plan nu mai exista — campul vechi e refuzat, nu ignorat in tacere
  it('marketplaceGatingDelayMin trimis → 400 (camp necunoscut)', async () => {
    await expect(errorsOf(CreatePlanDto, { ...createInput, marketplaceGatingDelayMin: 0 })).resolves.toEqual(['marketplaceGatingDelayMin']);
    await expect(errorsOf(UpdatePlanDto, { marketplaceGatingDelayMin: 30 })).resolves.toEqual(['marketplaceGatingDelayMin']);
  });

  it('OR-3: AI_SKETCH_READS cere limit intreg >= 0 (si la creare, si la update)', async () => {
    await expect(errorsOf(UpdatePlanDto, { features: { AI_SKETCH_READS: { enabled: true } } })).resolves.toContain('features');
    await expect(errorsOf(UpdatePlanDto, { features: { AI_SKETCH_READS: { enabled: true, limit: -1 } } })).resolves.toContain('features');
    await expect(errorsOf(UpdatePlanDto, { features: { AI_SKETCH_READS: { enabled: false, limit: 0 }, QUOTING_TOOL: { enabled: false } } })).resolves.toEqual([]);
    await expect(errorsOf(CreatePlanDto, { ...createInput, features: { ...createInput.features, AI_SKETCH_READS: { enabled: true } } })).resolves.toContain('features');
  });

  it('codul nu se poate schimba prin update (forbidNonWhitelisted)', async () => {
    await expect(errorsOf(UpdatePlanDto, { code: 'OTHER' })).resolves.toContain('code');
  });
});

// PL-1 (D-OR-30): toate cheile registrului trec prin creare si modificare (o cheie noua uitata in DTO sau in serviciu
// pica aici, nu in productie cu 400 sau cu o cheie tacut ignorata).
describe('PL-1 — toate cheile registrului, din Admin', () => {
  const FULL = {
    MARKETPLACE_ACCESS: { enabled: true },
    QUOTING_TOOL: { enabled: true },
    AI_SKETCH_READS: { enabled: true, limit: 50 },
    AI_3D_CHAT: { enabled: true, limit: 150 },
    PORTFOLIO_INSPIRATION: { enabled: true },
    BRANDED_REQUEST_FORM: { enabled: true },
  };
  const errorsOf = async (cls: new () => object, body: object) =>
    (await validate(plainToInstance(cls, body), { whitelist: true, forbidNonWhitelisted: true })).map((e) => e.property);

  it('DTO-urile accepta fiecare cheie din PLAN_FEATURE_KEYS (creare si modificare)', async () => {
    expect(Object.keys(FULL).sort()).toEqual([...PLAN_FEATURE_KEYS].sort());
    await expect(errorsOf(CreatePlanDto, { ...createInput, features: FULL })).resolves.toEqual([]);
    await expect(errorsOf(UpdatePlanDto, { features: FULL })).resolves.toEqual([]);
  });

  it('AI_3D_CHAT e contorizata: fara limita sau cu limita negativa → 400', async () => {
    await expect(errorsOf(UpdatePlanDto, { features: { AI_3D_CHAT: { enabled: true } } })).resolves.toContain('features');
    await expect(errorsOf(CreatePlanDto, { ...createInput, features: { ...createInput.features, AI_3D_CHAT: { enabled: true, limit: -1 } } })).resolves.toContain('features');
    const { service } = makeService([GOLD]);
    await expect(service.updatePlan('plan-gold', { features: { AI_3D_CHAT: { enabled: true } } } as never)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('creare cu toate cheile → planul le are pe toate, cu limitele date', async () => {
    const { service } = makeService();
    const plan = await service.createPlan({ ...createInput, code: 'PLAT_TEST', features: FULL });
    expect(plan.features).toEqual({
      MARKETPLACE_ACCESS: { enabled: true, limit: null },
      QUOTING_TOOL: { enabled: true, limit: null },
      AI_SKETCH_READS: { enabled: true, limit: 50 },
      AI_3D_CHAT: { enabled: true, limit: 150 },
      PORTFOLIO_INSPIRATION: { enabled: true, limit: null },
      BRANDED_REQUEST_FORM: { enabled: true, limit: null },
    });
  });

  it('modificare: limita AI_3D_CHAT si avantajele Platinum se scriu prin upsert', async () => {
    const { service } = makeService([GOLD]);
    const on = await service.updatePlan('plan-gold', {
      features: { AI_3D_CHAT: { enabled: true, limit: 30 }, PORTFOLIO_INSPIRATION: { enabled: true }, BRANDED_REQUEST_FORM: { enabled: false } },
    });
    expect(on.features.AI_3D_CHAT).toEqual({ enabled: true, limit: 30 });
    expect(on.features.PORTFOLIO_INSPIRATION).toEqual({ enabled: true, limit: null });
    expect(on.features.BRANDED_REQUEST_FORM).toEqual({ enabled: false, limit: null });
    expect(on.features.AI_SKETCH_READS).toEqual({ enabled: false, limit: 0 });
  });
});
