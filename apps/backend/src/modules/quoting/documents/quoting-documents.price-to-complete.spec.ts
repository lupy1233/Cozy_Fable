// OR-P (D-OR-32): oferta pentru client (offer_pdf) e refuzata cand versiunea are produse cu „preț de completat”
// (409 QUOTING_PRICE_TO_COMPLETE, inainte de randare si de storage); documentele interne raman permise.
import { ConflictException } from '@nestjs/common';
import { ERROR_CODES } from '@marketplace/shared';
import { QuotingDocumentsService, priceToComplete } from './quoting-documents.service';

const ctx = { companyId: 'c1' } as never;
function harness(result: unknown) {
  const putObject = jest.fn();
  const prisma = {
    quotingProjectVersion: { findUnique: jest.fn(async () => ({ id: 'v1', versionNo: 1, result })) },
    quotingDocument: { findUnique: jest.fn(async () => null) },
    attachment: { count: jest.fn(async () => 0) },
  };
  const projects = { viewCosts: () => true, requireProject: jest.fn(async () => ({ id: 'p1', number: 'P-1' })) };
  const svc = new QuotingDocumentsService(prisma as never, { putObject } as never, projects as never, {} as never, {} as never, {} as never);
  return { svc, putObject };
}

describe('OR-P: pret de completat', () => {
  it('priceToComplete citeste lista motorului si ignora intrarile stricate', () => {
    expect(priceToComplete({ deCompletat: [{ corpId: 'p2', nume: 'Lavoar' }, null, 3] })).toEqual([{ corpId: 'p2', nume: 'Lavoar' }]);
    expect(priceToComplete({})).toEqual([]);
    expect(priceToComplete(null)).toEqual([]);
  });

  it('offer_pdf cu produse fara pret → 409 QUOTING_PRICE_TO_COMPLETE, fara nimic in storage', async () => {
    const h = harness({ deCompletat: [{ corpId: 'p2', nume: 'Lavoar' }] });
    const e = await h.svc.generate(ctx, 'u1', 'p1', 1, { kind: 'offer_pdf' }).then(() => null, (x: unknown) => x);
    expect(e).toBeInstanceOf(ConflictException);
    expect((e as ConflictException).getResponse()).toMatchObject({ code: ERROR_CODES.QUOTING_PRICE_TO_COMPLETE, details: { items: [{ corpId: 'p2', nume: 'Lavoar' }] } });
    expect(h.putObject).not.toHaveBeenCalled();
  });

  it('documentele interne nu sunt refuzate pentru pretul de completat', async () => {
    const h = harness({ deCompletat: [{ corpId: 'p2', nume: 'Lavoar' }] });
    const e = await h.svc.generate(ctx, 'u1', 'p1', 1, { kind: 'supplier_needs_csv' }).then(() => null, (x: unknown) => x);
    /* trece de refuz si cade mai tarziu (versiunea de test nu are date de construit) — nu cu QUOTING_PRICE_TO_COMPLETE */
    expect(JSON.stringify((e as { getResponse?: () => unknown })?.getResponse?.() ?? null)).not.toContain('QUOTING_PRICE_TO_COMPLETE');
  });
});
