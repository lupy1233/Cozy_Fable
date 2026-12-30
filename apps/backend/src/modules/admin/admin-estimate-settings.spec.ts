import { BadRequestException } from '@nestjs/common';
import { ESTIMATE_SIZING_SETTING_KEYS as K } from '@marketplace/shared';
import { AdminService } from './admin.service';

/* OR-8b (D-OR-20 / D-OR-21): comutatoarele si pragurile estimarii din Admin -> Setari.
   Estimarea porneste doar cu pragurile complete; cu ea pornita, pragurile nu se pot goli. */
const READY: Record<string, string> = {
  [K.source]: 'SCORE',
  [K.mediumMinHours]: '40',
  [K.largeMinHours]: '100',
  [K.slaDaysSmall]: '3',
  [K.slaDaysMedium]: '3',
  [K.slaDaysLarge]: '5',
};
const EMPTY: Record<string, string> = Object.fromEntries(Object.values(K).map((k) => [k, k === K.source ? 'SCORE' : '']));

function make(stored: Record<string, string>) {
  const prisma = {
    systemSetting: {
      findUnique: jest.fn().mockImplementation(({ where }) => Promise.resolve({ key: where.key, value: stored[where.key] ?? 'x' })),
      findMany: jest.fn().mockResolvedValue(Object.entries(stored).map(([key, value]) => ({ key, value }))),
      update: jest.fn().mockImplementation(({ where, data }) => Promise.resolve({ key: where.key, value: data.value })),
    },
  };
  const q = {} as never;
  const service = new AdminService(prisma as never, {} as never, {} as never, {} as never, q, q, q, q, q, q, q, q, q, q, q, q, q, q, q, q, q, q, q);
  return { service, prisma };
}

describe('AdminService.updateSetting — estimarea (OR-8b)', () => {
  it('comutatorul nu porneste fara praguri (toate goale)', async () => {
    const { service, prisma } = make(EMPTY);
    await expect(service.updateSetting(K.source, 'ESTIMATE', 'admin')).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.systemSetting.update).not.toHaveBeenCalled();
  });

  it('porneste cu pragurile complete; se opreste oricand', async () => {
    const { service } = make(READY);
    await expect(service.updateSetting(K.source, 'ESTIMATE', 'admin')).resolves.toEqual({ key: K.source, value: 'ESTIMATE' });
    const on = make({ ...READY, [K.source]: 'ESTIMATE' });
    await expect(on.service.updateSetting(K.source, 'SCORE', 'admin')).resolves.toEqual({ key: K.source, value: 'SCORE' });
  });

  it('cu estimarea pornita, un prag nu se poate goli si M nu poate trece peste L', async () => {
    const { service } = make({ ...READY, [K.source]: 'ESTIMATE' });
    await expect(service.updateSetting(K.slaDaysLarge, '', 'admin')).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.updateSetting(K.mediumMinHours, '150', 'admin')).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.updateSetting(K.mediumMinHours, '50', 'admin')).resolves.toMatchObject({ value: '50' });
  });

  it('cu estimarea oprita, pragurile se pot goli / scrie pe rand', async () => {
    const { service } = make(READY);
    await expect(service.updateSetting(K.largeMinHours, '', 'admin')).resolves.toMatchObject({ value: '' });
    await expect(service.updateSetting(K.mediumMinHours, '12.5', 'admin')).resolves.toMatchObject({ value: '12.5' });
  });

  it.each([
    [K.source, 'estimate'],
    [K.source, ''],
    [K.mediumMinHours, '-1'],
    [K.mediumMinHours, '0'],
    [K.mediumMinHours, '1,5'],
    [K.largeMinHours, '10001'],
    [K.slaDaysSmall, '0'],
    [K.slaDaysSmall, '31'],
    ['client_price_range_enabled', 'da'],
  ])('%s = %j → refuzat', async (key, value) => {
    const { service } = make(EMPTY);
    await expect(service.updateSetting(key, value, 'admin')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('intervalul clientului: doar true / false', async () => {
    const { service } = make({ client_price_range_enabled: 'false' });
    await expect(service.updateSetting('client_price_range_enabled', 'true', 'admin')).resolves.toMatchObject({ value: 'true' });
  });
});
