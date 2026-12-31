import { sampleKitchenL } from '@marketplace/pricing';
import { QUOTING_DRAFT_MAX_BYTES } from '@marketplace/shared';
import { QuotingProjectsService } from './quoting-projects.service';

/* Marimea ciornei trimise de un membru se verifica inaintea oricarui pas. O ciorna cu 1.500 de niveluri incape in limita de octeti si trece
   de schema (un camp necunoscut se pastreaza), dar nu mai poate fi copiata pentru calcul: salvata, proiectul nu ar mai avea niciodata pret */
describe('ciorna prea mare sau cu prea multe niveluri', () => {
  const written = jest.fn();
  const price = jest.fn();
  const row = { id: 'p', companyId: 'f', draft: sampleKitchenL(), draftRevision: 3, recipeSet: 'v2' };
  const prisma = { quotingProject: { findFirst: async () => row, updateMany: written }, $transaction: written };
  const projects = new QuotingProjectsService(prisma as never, { resolve: async () => ({}) } as never, { price } as never);
  const nested = (levels: number) => JSON.parse('{"a":'.repeat(levels) + '1' + '}'.repeat(levels)) as unknown;
  const kitchen = sampleKitchenL();
  const withField = (value: unknown) => ({ ...kitchen, corpuri: [{ ...kitchen.corpuri[0], ceva: value }] });
  const refused = { response: { code: 'VALIDATION_ERROR', message: 'Draft exceeds the size limit' }, status: 400 };

  for (const memberRole of ['OWNER', 'EMPLOYEE_MANAGED'] as const) {
    it(`${memberRole}: refuzata la creare, salvare, calcul si estimare; nimic scris, nimic calculat`, async () => {
      const ctx = { companyId: 'f', memberRole, status: 'APPROVED' } as never;
      for (const draft of [withField(nested(101)), withField(nested(1_500)), withField(nested(2_000)), withField(nested(50_000)), withField('x'.repeat(QUOTING_DRAFT_MAX_BYTES))]) {
        await expect(projects.create(ctx, 'u', { title: 'Proba', draft })).rejects.toMatchObject(refused);
        await expect(projects.update(ctx, 'p', '3', { draft })).rejects.toMatchObject(refused);
        await expect(projects.calculate(ctx, 'p', { draft })).rejects.toMatchObject(refused);
        await expect(projects.estimate(ctx, 'p', { draft })).rejects.toMatchObject(refused);
      }
      expect([written.mock.calls.length, price.mock.calls.length]).toEqual([0, 0]);
    });
  }

  it('ciornele obisnuite trec neatinse, si cu un camp al nostru mai adanc decat au azi datele', () => {
    expect(projects.validateDraft(kitchen)).toMatchObject({ corpuri: kitchen.corpuri.map(({ id, tip }) => ({ id, tip })) });
    expect(projects.validateDraft(withField(nested(90))).corpuri[0]).toMatchObject({ ceva: nested(90) });
  });
});

/* Lista versiunilor se cere la fiecare deschidere a Productiei, a documentelor si a trimiterii: baza da doar coloanele pe care le arata lista */
describe('lista versiunilor', () => {
  const frozen = { mult: 'x'.repeat(1_000) };
  const versions = [2, 1].map((versionNo) => ({
    id: `v${versionNo}`, projectId: 'p', versionNo, data: frozen, priceSnapshot: frozen, result: frozen, engineVersion: '2.9.0',
    costTotal: '612.30', productsTotal: '900.00', netTotal: '950.55', vatTotal: '199.62', finalTotal: '1150.17',
    currency: 'RON', eurRonRate: '5.0912', eurRonRateDate: versionNo === 2 ? new Date('2026-12-30T00:00:00Z') : null, labourModePriced: 'A', createdByUserId: 'u', createdAt: new Date('2026-12-31T08:00:00Z'),
  }));
  // ca baza de date: intoarce doar coloanele cerute
  const findMany = jest.fn(async ({ select }: { select: Record<string, boolean> }) => versions.map((v) => Object.fromEntries(Object.entries(v).filter(([k]) => select[k]))));
  const projects = new QuotingProjectsService({ quotingProject: { findFirst: async () => ({ id: 'p' }) }, quotingProjectVersion: { findMany } } as never, {} as never, {} as never);
  const list = (memberRole: string) => projects.listVersions({ companyId: 'f', memberRole, status: 'APPROVED' } as never, 'p');
  const shown = (versionNo: number, eurRonRateDate: string | null, cost: object, mode: object) => ({
    id: `v${versionNo}`, projectId: 'p', versionNo, engineVersion: '2.9.0', currency: 'RON', eurRonRate: 5.0912, eurRonRateDate, createdByUserId: 'u', createdAt: '2026-12-31T08:00:00.000Z',
    totals: { products: 900, net: 950.55, vat: 199.62, final: 1150.17, ...cost }, ...mode,
  });

  it('nu cere ciorna, preturile si rezultatul inghetate', async () => {
    await list('OWNER');
    const asked = findMany.mock.calls[0][0].select;
    expect(Object.keys(asked).filter((k) => ['data', 'priceSnapshot', 'result'].includes(k))).toEqual([]);
  });

  it('raspunsul e complet, cu costul doar pentru cine il vede', async () => {
    expect(await list('OWNER')).toStrictEqual([shown(2, '2026-12-30', { cost: 612.3 }, { labourModePriced: 'A' }), shown(1, null, { cost: 612.3 }, { labourModePriced: 'A' })]);
    expect(await list('EMPLOYEE_MANAGED')).toStrictEqual([shown(2, '2026-12-30', {}, {}), shown(1, null, {}, {})]);
  });
});
