import { ServiceUnavailableException } from '@nestjs/common';
import { ESTIMATE_SIZING_SETTING_KEYS as K, type EstimateVolumeDto } from '@marketplace/shared';
import { EstimateSizingService, PUBLISH_ESTIMATE_TIMEOUT_MS, PUBLISH_POOL_KEY, publicationRooms } from './estimate-sizing.service';

/* OR-8b (D-OR-20 + raspunsul PO din 2026-12-14): comutatorul din Admin. Oprit = exact scorul de azi, fara piscina; pornit =
   marimea / zilele din ore, creditele din valoare (1 credit = credit_value_ron lei), cu scorul ca rezerva (totul sau nimic). */
const SCORE = { score: 22, size: 'MEDIUM' as const, creditCost: 18 };
const READY: Record<string, string> = {
  [K.source]: 'ESTIMATE',
  [K.mediumMinHours]: '40',
  [K.largeMinHours]: '100',
  [K.slaDaysSmall]: '3',
  [K.slaDaysMedium]: '4',
  [K.slaDaysLarge]: '6',
  credit_value_ron: '1000',
  claim_cost_min: '1',
  claim_cost_max: '0',
};
const volume = (hours: number | null, status: EstimateVolumeDto['status'] = 'OK'): EstimateVolumeDto => ({
  mappingVersion: 'x', requestVersion: null, status, cabinets: 10, linearM: { lower: 3, upper: 3, tall: 0 }, fronts: 12, referenceHours: hours, rooms: [], flags: [],
});

function make(settings: Record<string, string>, compute: jest.Mock, value: jest.Mock = jest.fn().mockResolvedValue(29_500)) {
  const prisma = { systemSetting: { findMany: jest.fn().mockResolvedValue(Object.entries(settings).map(([key, v]) => ({ key, value: v }))) } };
  const estimates = { computeVolume: compute };
  const values = { valueForCredits: value };
  return new EstimateSizingService(prisma as never, estimates as never, values as never);
}
const rooms = publicationRooms([{ roomType: 'KITCHEN', answers: { layout: 'STRAIGHT' }, flowVersion: 5 }]);
const FROM_SCORE = { projectSize: 'MEDIUM', creditCost: 18, sizingSource: 'SCORE', slaWorkingDays: null };

describe('EstimateSizingService.forPublication', () => {
  it('comutatorul oprit (implicit): scorul de azi, piscina neatinsa', async () => {
    const compute = jest.fn();
    const value = jest.fn();
    for (const s of [{}, { ...READY, [K.source]: 'SCORE' }]) {
      await expect(make(s, compute, value).forPublication(rooms, SCORE)).resolves.toEqual(FROM_SCORE);
    }
    expect(compute).not.toHaveBeenCalled();
    expect(value).not.toHaveBeenCalled();
  });

  it('pornit: marimea si zilele din ore, creditele din valoare; ambele prin piscina, cu cheia platformei', async () => {
    const compute = jest.fn().mockResolvedValue({ volume: volume(120), hours: 120 });
    const value = jest.fn().mockResolvedValue(29_500);
    await expect(make(READY, compute, value).forPublication(rooms, SCORE)).resolves.toEqual({ projectSize: 'LARGE', creditCost: 30, sizingSource: 'ESTIMATE', slaWorkingDays: 6 });
    // acelasi timp si in piscina: lucrarile ramase dupa publicare sunt scoase / oprite, nu tin locurile cheii
    expect(compute).toHaveBeenCalledWith(rooms, null, PUBLISH_POOL_KEY, 'publicare', { timeoutMs: PUBLISH_ESTIMATE_TIMEOUT_MS });
    expect(value).toHaveBeenCalledWith(rooms, PUBLISH_POOL_KEY, { timeoutMs: PUBLISH_ESTIMATE_TIMEOUT_MS });
  });

  it('decuplate: acelasi volum cu material mai scump → aceeasi marime / zile, mai multe credite', async () => {
    const compute = jest.fn().mockResolvedValue({ volume: volume(60), hours: 60 });
    const cheap = await make(READY, compute, jest.fn().mockResolvedValue(12_000)).forPublication(rooms, SCORE);
    const dear = await make(READY, compute, jest.fn().mockResolvedValue(35_000)).forPublication(rooms, SCORE);
    expect(cheap).toEqual({ projectSize: 'MEDIUM', creditCost: 12, sizingSource: 'ESTIMATE', slaWorkingDays: 4 });
    expect(dear).toEqual({ projectSize: 'MEDIUM', creditCost: 35, sizingSource: 'ESTIMATE', slaWorkingDays: 4 });
  });

  it('valoarea foloseste valoarea unui credit din Admin (credit_value_ron)', async () => {
    const compute = jest.fn().mockResolvedValue({ volume: volume(60), hours: 60 });
    await expect(make({ ...READY, credit_value_ron: '500' }, compute, jest.fn().mockResolvedValue(10_000)).forPublication(rooms, SCORE)).resolves.toMatchObject({ creditCost: 20 });
  });

  it.each([
    ['volum PARTIAL', () => Promise.resolve({ volume: volume(50, 'PARTIAL'), hours: 50 }), () => Promise.resolve(20_000)],
    ['fara ore (motorul a respins)', () => Promise.resolve({ volume: volume(null), hours: null }), () => Promise.resolve(20_000)],
    ['fara valoare (catalogul comun fara preturi)', () => Promise.resolve({ volume: volume(50), hours: 50 }), () => Promise.resolve(null)],
    ['piscina ocupata la volum', () => Promise.reject(new ServiceUnavailableException()), () => Promise.resolve(20_000)],
    ['piscina ocupata la valoare', () => Promise.resolve({ volume: volume(50), hours: 50 }), () => Promise.reject(new ServiceUnavailableException())],
    ['eroare de program', () => Promise.reject(new Error('boom')), () => Promise.resolve(20_000)],
  ])('pornit, %s → scorul de azi intreg (publicarea nu pica)', async (_n, impl, valueImpl) => {
    const compute = jest.fn().mockImplementation(impl);
    await expect(make(READY, compute, jest.fn().mockImplementation(valueImpl)).forPublication(rooms, SCORE)).resolves.toEqual(FROM_SCORE);
  });

  it('pornit dar pragurile incomplete (setare stricata direct in baza) → scorul, fara piscina', async () => {
    const compute = jest.fn();
    await expect(make({ ...READY, [K.largeMinHours]: '' }, compute).forPublication(rooms, SCORE)).resolves.toMatchObject({ sizingSource: 'SCORE' });
    expect(compute).not.toHaveBeenCalled();
  });

  it('calculul care depaseste timpul publicarii → scorul', async () => {
    jest.useFakeTimers();
    try {
      const compute = jest.fn().mockReturnValue(new Promise(() => undefined));
      const p = make(READY, compute).forPublication(rooms, SCORE);
      await jest.advanceTimersByTimeAsync(PUBLISH_ESTIMATE_TIMEOUT_MS + 1);
      await expect(p).resolves.toMatchObject({ sizingSource: 'SCORE', creditCost: 18 });
    } finally {
      jest.useRealTimers();
    }
  });

  it('creditele din valoare respecta plafonul din Admin', async () => {
    const compute = jest.fn().mockResolvedValue({ volume: volume(400), hours: 400 });
    await expect(make({ ...READY, claim_cost_max: '25' }, compute, jest.fn().mockResolvedValue(90_000)).forPublication(rooms, SCORE)).resolves.toMatchObject({ creditCost: 25, sizingSource: 'ESTIMATE' });
  });
});
