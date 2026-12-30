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
