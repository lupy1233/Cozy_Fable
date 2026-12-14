import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { ERROR_CODES } from '@marketplace/shared';
import { testDatabaseUrl } from '../../test/db-guard';
import { cleanupMoney, createTestPrisma, makeClient, makeFirm, makePublishedRequest, sweepLateNotifications, type MoneyCleanup } from '../../test/money-fixtures';
import { createMoneyServices, errorCode, errorStatus, ownerCtx } from '../../test/money-services';
import { PLAN_GRID, seedPlanGrid, type PlanGridEntry } from '../billing/plan-grid';
import { SubscriptionsService } from '../billing/subscriptions.service';
import { EntitlementsService } from '../entitlements/entitlements.service';
import { MarketplaceBudgetEstimator } from '../marketplace/marketplace-budget-estimate';
import { MarketplaceService } from '../marketplace/marketplace.service';
import { ConfiguratorService } from '../requests/configurator.service';
import { RequestsService } from '../requests/requests.service';
import { SizingService } from '../sizing/sizing.service';
import { recomputeRequestStatusAfterClaimChange } from '../claims/claims.helpers';
import { BrandedFormsService } from './branded-forms.service';

// PL-3 (D-OR-36) pe PostgreSQL real: formularul de cerere cu brandul firmei.
//  - slug-ul: rezervat, folosit de alta firma, format (si in DB); linkul vechi nu mai merge dupa schimbare;
//  - pagina publica: acelasi raspuns pentru necunoscut / oprit / fara plan / firma suspendata;
//  - proprietarul editeaza doar dupa pornirea de catre admin;
//  - ciorna se leaga de firma doar prin slug-ul unui formular disponibil;
//  - cererea directa: alta firma nu o vede si nu o poate prelua (404, ca o cerere inexistenta); firma tinta o vede
//    imediat, si in afara razei, si o preia fara credite;
//  - „Trimite in marketplace”: doar fara preluare; apoi e o cerere obisnuita (cu credite);
//  - stergerea firmei nu se impiedica de cererile directe.
jest.setTimeout(120_000);

// doua orase departate: firma tinta e in afara razei cererii
const NEAR = { lat: 44.4268, lng: 26.1025 };
const FAR = { lat: 46.7712, lng: 23.6236 };
const COST = 3;

const url = testDatabaseUrl();
(url ? describe : describe.skip)('PL-3 — formularul cu brandul firmei', () => {
  // describe.skip ruleaza totusi corpul: fara baza nu se construieste clientul (altfel CI-ul fara baza pica)
  const prisma = url ? createTestPrisma(url).prisma : (undefined as never);
  const money = createMoneyServices(prisma);
  const entitlements = new EntitlementsService(prisma);
  const storage = { getPresignedDownloadUrl: async (key: string) => `https://storage.example.test/${key}`, deleteObject: async () => undefined };
  const forms = new BrandedFormsService(prisma, storage as never, {} as never, entitlements);
  const subscriptions = new SubscriptionsService(prisma, {} as never, {} as never);
  const marketplace = new MarketplaceService(prisma, money.settings, money.uploads, money.calendar, new MarketplaceBudgetEstimator(new ConfiguratorService(), new SizingService(prisma)));
  const requests = new RequestsService(
    prisma, {} as never, {} as never, {} as never, money.uploads, {} as never, money.calendar, money.outbox, money.settlement,
    money.queue as never, money.settings, undefined, undefined, undefined, forms,
  );

  const tag = randomUUID().slice(0, 6).toLowerCase();
  const grid: PlanGridEntry[] = PLAN_GRID.map((p) => ({ ...p, code: `PL3F_${tag}_${p.code}` as PlanGridEntry['code'] }));
  const planIds: Record<string, string> = {};
  const ids: MoneyCleanup = { requestIds: [], companyIds: [], userIds: [] };

  async function firm(label: string, plan: 'SILVER' | 'PLATINUM', at = NEAR) {
    const f = await makeFirm(prisma, money.credits, { label: `${label}-${tag}`, lat: at.lat, lng: at.lng, radiusKm: 30 });
    ids.companyIds.push(f.companyId);
    ids.userIds.push(f.ownerId);
    await prisma.$transaction((tx) => subscriptions.grantOrExtend(f.companyId, planIds[plan], 30, tx));
    return f;
  }
  const slugOf = (s: string) => `${s}-${tag}`;
  const balance = async (companyId: string) => (await prisma.companyCreditWallet.findUniqueOrThrow({ where: { companyId } })).balance;
  async function draft(): Promise<{ id: string; token: string }> {
    const token = randomBytes(32).toString('hex');
    const r = await prisma.request.create({
      data: { status: 'DRAFT', draftTokenHash: createHash('sha256').update(token).digest('hex'), includesPaidDesign: false, hasOwnProject: false },
    });
    ids.requestIds.push(r.id);
    return { id: r.id, token };
  }
  async function directRequest(companyId: string) {
    const clientId = await makeClient(prisma);
    ids.userIds.push(clientId);
    const requestId = await makePublishedRequest(prisma, clientId, { cost: COST, lat: NEAR.lat, lng: NEAR.lng, publishedMinutesAgo: 1 });
    ids.requestIds.push(requestId);
    await prisma.request.update({ where: { id: requestId }, data: { directCompanyId: companyId, brandedFormCompanyId: companyId } });
    return { requestId, clientId };
  }

  beforeAll(async () => {
    await seedPlanGrid(prisma, grid);
    for (const base of ['SILVER', 'PLATINUM'] as const) {
      planIds[base] = (await prisma.subscriptionPlan.findUniqueOrThrow({ where: { code: `PL3F_${tag}_${base}` } })).id;
    }
  });
  afterAll(async () => {
    await cleanupMoney(prisma, ids);
    await prisma.subscriptionPlan.deleteMany({ where: { id: { in: Object.values(planIds) } } });
    await sweepLateNotifications(prisma, ids.userIds);
    await prisma.$disconnect();
  });

  it('slug-ul: rezervat → 400, al altei firme → 409, format gresit refuzat si de DB', async () => {
    const a = await firm('a', 'PLATINUM');
    const b = await firm('b', 'PLATINUM');
    await expect(forms.upsertByAdmin(a.companyId, a.ownerId, { slug: 'cozyhome', enabled: true })).rejects.toMatchObject({
      response: { code: ERROR_CODES.BRANDED_FORM_SLUG_RESERVED },
    });
    await forms.upsertByAdmin(a.companyId, a.ownerId, { slug: slugOf('mobila-a'), enabled: true });
    await expect(forms.upsertByAdmin(b.companyId, b.ownerId, { slug: slugOf('mobila-a'), enabled: true })).rejects.toMatchObject({
      response: { code: ERROR_CODES.BRANDED_FORM_SLUG_TAKEN },
    });
    await expect(prisma.companyBrandedForm.create({ data: { companyId: b.companyId, slug: 'Cu Spatii' } })).rejects.toThrow();
    await expect(prisma.companyBrandedForm.create({ data: { companyId: b.companyId, slug: slugOf('ok'), primaryColor: 'red' } })).rejects.toThrow();
  });

  it('pagina publica: acelasi raspuns pentru necunoscut, oprit, fara plan si firma suspendata; linkul vechi moare', async () => {
    const a = await firm('pub', 'PLATINUM');
    const off = { available: false };
    expect(await forms.publicBySlug(slugOf('nimic'))).toEqual(off);

    await forms.upsertByAdmin(a.companyId, a.ownerId, {
      slug: slugOf('pub'), enabled: false, primaryColor: '#7a4b2a', titleRo: 'Mobilier la comandă', titleEn: 'Custom furniture', welcomeRo: null, welcomeEn: null,
    });
    expect(await forms.publicBySlug(slugOf('pub'))).toEqual(off);

    await forms.upsertByAdmin(a.companyId, a.ownerId, { slug: slugOf('pub'), enabled: true });
    expect(await forms.publicBySlug(slugOf('PUB'))).toMatchObject({
      available: true, slug: slugOf('pub'), companyName: `E14 pub-${tag}`, primaryColor: '#7a4b2a',
      title: { ro: 'Mobilier la comandă', en: 'Custom furniture' }, logoUrl: null,
    });

    await prisma.$transaction((tx) => subscriptions.grantOrExtend(a.companyId, planIds.SILVER, 30, tx));
    expect(await forms.publicBySlug(slugOf('pub'))).toEqual(off);
    expect(await forms.getForCompany(a.companyId)).toMatchObject({ enabled: true, planIncludesFeature: false, available: false });
    await prisma.$transaction((tx) => subscriptions.grantOrExtend(a.companyId, planIds.PLATINUM, 30, tx));
    expect(await forms.publicBySlug(slugOf('pub'))).toMatchObject({ available: true });

    await prisma.company.update({ where: { id: a.companyId }, data: { status: 'SUSPENDED' } });
    expect(await forms.publicBySlug(slugOf('pub'))).toEqual(off);
    await prisma.company.update({ where: { id: a.companyId }, data: { status: 'APPROVED' } });

    // adminul schimba slug-ul: linkul vechi nu mai merge
    await forms.upsertByAdmin(a.companyId, a.ownerId, { slug: slugOf('pub-nou'), enabled: true });
    expect(await forms.publicBySlug(slugOf('pub'))).toEqual(off);
    expect(await forms.publicBySlug(slugOf('pub-nou'))).toMatchObject({ available: true });
  });

  it('proprietarul editeaza doar dupa pornire; adminul si inainte', async () => {
    const a = await firm('own', 'PLATINUM');
    await expect(forms.updateByCompany(a.companyId, a.ownerId, { titleRo: 'Titlu' })).rejects.toMatchObject({
      response: { code: ERROR_CODES.BRANDED_FORM_UNAVAILABLE },
    });
    await forms.upsertByAdmin(a.companyId, a.ownerId, { slug: slugOf('own'), enabled: false, titleRo: 'Varianta adminului' });
    await expect(forms.updateByCompany(a.companyId, a.ownerId, { titleRo: 'Titlu' })).rejects.toMatchObject({ status: 409 });
    await forms.upsertByAdmin(a.companyId, a.ownerId, { slug: slugOf('own'), enabled: true });
    const updated = await forms.updateByCompany(a.companyId, a.ownerId, { titleRo: 'Titlul firmei', welcomeEn: null });
    expect([updated.titleRo, updated.welcomeEn, updated.available]).toEqual(['Titlul firmei', null, true]);
  });

  it('ciorna se leaga de firma doar prin slug-ul unui formular disponibil; se poate dezlega', async () => {
    const a = await firm('draft', 'PLATINUM');
    await forms.upsertByAdmin(a.companyId, a.ownerId, { slug: slugOf('draft'), enabled: true });
    const d = await draft();
    await expect(requests.attachBrandedForm(d.token, slugOf('altceva'), null)).rejects.toMatchObject({
      response: { code: ERROR_CODES.BRANDED_FORM_UNAVAILABLE },
    });
    const bound = await requests.attachBrandedForm(d.token, slugOf('draft'), null);
    expect(bound.directCompany).toEqual({ companyId: a.companyId, companyName: `E14 draft-${tag}`, slug: slugOf('draft') });
    const freed = await requests.detachBrandedForm(d.token, null);
    expect(freed.directCompany).toBeNull();
    expect(await prisma.request.findUniqueOrThrow({ where: { id: d.id }, select: { directCompanyId: true, brandedFormCompanyId: true } })).toEqual({
      directCompanyId: null, brandedFormCompanyId: null,
    });
  });

  it('cererea directa: alta firma nu o vede si nu o poate prelua; firma tinta o vede imediat, in afara razei, si o preia fara credite', async () => {
    const target = await firm('tinta', 'PLATINUM', FAR);
    const other = await firm('vecina', 'PLATINUM', NEAR);
    const { requestId } = await directRequest(target.companyId);

    // firma vecina (in raza, fara gating): nimic, nici macar 409 „nu mai e disponibila”
    expect((await marketplace.list(other.companyId, 0)).map((r) => r.id)).not.toContain(requestId);
    const hidden = await marketplace.detail(other.companyId, 0, requestId).catch((e: unknown) => e);
    expect([errorStatus(hidden), errorCode(hidden)]).toEqual([404, 'NOT_FOUND']);
    const stolen = await money.claims.create(ownerCtx(other.companyId), other.ownerId, { requestId }).catch((e: unknown) => e);
    expect([errorStatus(stolen), errorCode(stolen)]).toEqual([404, 'NOT_FOUND']);

    // firma tinta: vizibila si cu gating 30 min, desi e in alt oras; costul afisat 0
    const item = (await marketplace.list(target.companyId, 30)).find((r) => r.id === requestId);
    expect(item).toMatchObject({ direct: true, creditCost: 0 });
    const before = await balance(target.companyId);
    const slot = await money.claims.create(ownerCtx(target.companyId, 30), target.ownerId, { requestId });
    expect(await balance(target.companyId)).toBe(before);
    expect(await prisma.creditTransaction.count({ where: { claimSlotId: slot.id } })).toBe(0);
    expect((await prisma.claimSlot.findUniqueOrThrow({ where: { id: slot.id } })).claimCostCreditsSnapshot).toBe(0);
    // clientul: doar firma tinta vede proiectul (cardul „Cine vede cererea”)
    const clientId = (await prisma.request.findUniqueOrThrow({ where: { id: requestId } })).clientUserId as string;
    expect(await requests.getVisibilityForClient(clientId, requestId)).toMatchObject({
      projectVisibleInMarketplace: false, marketplaceClosedReason: null, directCompanyName: `E14 tinta-${tag}`,
    });
    // dupa preluare, cealalta firma tot nu afla nimic
    const still = await marketplace.detail(other.companyId, 0, requestId).catch((e: unknown) => e);
    expect(errorStatus(still)).toBe(404);
  });

  it('„Trimite in marketplace”: refuzat cat timp firma o are preluata; apoi cerere obisnuita, cu credite', async () => {
    const target = await firm('rel', 'PLATINUM', FAR);
    const other = await firm('rel-vecina', 'PLATINUM', NEAR);
    const { requestId, clientId } = await directRequest(target.companyId);
    const slot = await money.claims.create(ownerCtx(target.companyId), target.ownerId, { requestId });

    const busy = await requests.sendToMarketplaceForClient(clientId, requestId).catch((e: unknown) => e);
    expect([errorStatus(busy), errorCode(busy)]).toEqual([409, ERROR_CODES.REQUEST_DIRECT_RELEASE_NOT_ALLOWED]);

    // firma renunta (slotul iese din cele ocupante) → clientul o trimite in marketplace
    await prisma.$transaction(async (tx) => {
      await tx.claimSlot.update({ where: { id: slot.id }, data: { status: 'WITHDRAWN', withdrawnAt: new Date() } });
      await recomputeRequestStatusAfterClaimChange(tx, requestId);
    });
    const released = await requests.sendToMarketplaceForClient(clientId, requestId);
    expect([released.status, released.directCompany]).toEqual(['IN_MARKETPLACE', null]);
    expect(await prisma.request.findUniqueOrThrow({ where: { id: requestId }, select: { directCompanyId: true, brandedFormCompanyId: true } })).toEqual({
      directCompanyId: null, brandedFormCompanyId: target.companyId,
    });
    expect((await marketplace.list(other.companyId, 0)).find((r) => r.id === requestId)).toMatchObject({ direct: false, creditCost: COST });

    const again = await requests.sendToMarketplaceForClient(clientId, requestId).catch((e: unknown) => e);
    expect(errorCode(again)).toBe(ERROR_CODES.REQUEST_DIRECT_RELEASE_NOT_ALLOWED);
    // alt client nu o poate atinge
    const stranger = await requests.sendToMarketplaceForClient(target.ownerId, requestId).catch((e: unknown) => e);
    expect(errorStatus(stranger)).toBe(403);
  });

  it('stergerea firmei nu se impiedica de cererile ei directe', async () => {
    const f = await makeFirm(prisma, money.credits, { label: `del-${tag}`, lat: FAR.lat, lng: FAR.lng });
    ids.userIds.push(f.ownerId);
    const { requestId } = await directRequest(f.companyId);
    await prisma.company.delete({ where: { id: f.companyId } });
    expect(await prisma.request.findUniqueOrThrow({ where: { id: requestId }, select: { directCompanyId: true, brandedFormCompanyId: true } })).toEqual({
      directCompanyId: null, brandedFormCompanyId: null,
    });
  });
});
