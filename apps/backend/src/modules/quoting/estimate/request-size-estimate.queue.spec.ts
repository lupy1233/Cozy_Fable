import { BACKFILL_PER_READ, SIZE_ESTIMATE_JOB, enqueueMissingVolumes, enqueueSizeEstimate } from './request-size-estimate.queue';

/* OR-8b: volumul lipsa de pe piata (cereri publicate inainte de OR-8b, lucrari esuate) se pune in coada la citire. */
describe('enqueueMissingVolumes', () => {
  it('o lucrare pe cerere, cu jobId fix (nu se dubleaza cat timp asteapta / ruleaza)', async () => {
    const queue = { addBulk: jest.fn().mockResolvedValue([]) };
    await enqueueMissingVolumes(queue as never, ['r1', 'r2']);
    expect(queue.addBulk).toHaveBeenCalledWith([
      expect.objectContaining({ name: SIZE_ESTIMATE_JOB, data: { requestId: 'r1' }, opts: expect.objectContaining({ jobId: 'backfill-r1', attempts: 6 }) }),
      expect.objectContaining({ name: SIZE_ESTIMATE_JOB, data: { requestId: 'r2' }, opts: expect.objectContaining({ jobId: 'backfill-r2' }) }),
    ]);
  });

  it('o lucrare esuata se sterge (removeOnFail), ca o citire urmatoare sa o poata pune din nou', async () => {
    const queue = { addBulk: jest.fn().mockResolvedValue([]) };
    await enqueueMissingVolumes(queue as never, ['r1']);
    expect(queue.addBulk.mock.calls[0][0][0].opts.removeOnFail).toBe(true);
  });

  it(`cel mult ${BACKFILL_PER_READ} pe citire`, async () => {
    const queue = { addBulk: jest.fn().mockResolvedValue([]) };
    await enqueueMissingVolumes(queue as never, Array.from({ length: BACKFILL_PER_READ + 20 }, (_, i) => `r${i}`));
    expect(queue.addBulk.mock.calls[0][0]).toHaveLength(BACKFILL_PER_READ);
  });

  it('fara coada sau fara cereri: nimic; coada cazuta: nu arunca (piata raspunde oricum)', async () => {
    await expect(enqueueMissingVolumes(undefined, ['r1'])).resolves.toBeUndefined();
    const queue = { addBulk: jest.fn().mockRejectedValue(new Error('redis down')) };
    await expect(enqueueMissingVolumes(queue as never, ['r1'])).resolves.toBeUndefined();
    await enqueueMissingVolumes(queue as never, []);
    expect(queue.addBulk).toHaveBeenCalledTimes(1);
  });

  it('publicarea: o lucrare fara jobId fix (fiecare versiune isi are lucrarea ei)', async () => {
    const queue = { add: jest.fn().mockResolvedValue({}) };
    await enqueueSizeEstimate(queue as never, 'r1');
    expect(queue.add.mock.calls[0][2]).not.toHaveProperty('jobId');
  });
});
