import type { CompanyContext } from '../../common/company-context/company-context';
import { BillingController } from './billing.controller';

// D-OR-41: cine a folosit mesajele AI se vede doar la proprietar si manageri; angajatul primeste istoricul fara nume.
describe('BillingController — istoricul mesajelor AI', () => {
  it.each([
    ['OWNER', true],
    ['MANAGER', true],
    ['EMPLOYEE', false],
  ] as const)('%s: cu numele colegilor = %s, doar pentru firma lui', async (memberRole, withNames) => {
    const page = { items: [], nextCursor: null };
    const history = jest.fn().mockResolvedValue(page);
    const args = [{}, {}, {}, {}, { history }] as unknown as ConstructorParameters<typeof BillingController>;
    const ctx = { companyId: 'c1', memberRole } as unknown as CompanyContext;
    await expect(new BillingController(...args).aiMessagesHistory(ctx, 'dupa', '5')).resolves.toBe(page);
    expect(history.mock.calls).toEqual([['c1', { cursor: 'dupa', limit: '5', withNames }]]);
  });
});
