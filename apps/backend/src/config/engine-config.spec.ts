import { DEFAULT_ENGINE_COMPANY_MAX, DEFAULT_ENGINE_MAX_HEAP_MB, DEFAULT_ENGINE_QUEUE_MAX, DEFAULT_ENGINE_TIMEOUT_MS, defaultEngineWorkers, engineConfigSchema, enginePoolOptions } from './engine-config';

/* PR-1 — setarile piscinei de calcul: valori implicite sigure, linia goala = implicit, valorile in afara limitelor refuzate */
describe('configuratia piscinei de calcul (QUOTING_ENGINE_*)', () => {
  it('nesetat sau gol → valorile implicite', () => {
    const blank = { QUOTING_ENGINE_WORKERS: '', QUOTING_ENGINE_TIMEOUT_MS: ' ', QUOTING_ENGINE_QUEUE_MAX: undefined };
    for (const raw of [{}, blank]) {
      expect(enginePoolOptions(engineConfigSchema.parse(raw))).toEqual({
        workers: defaultEngineWorkers(),
        timeoutMs: DEFAULT_ENGINE_TIMEOUT_MS,
        queueMax: DEFAULT_ENGINE_QUEUE_MAX,
        perKeyMax: DEFAULT_ENGINE_COMPANY_MAX,
        maxHeapMb: DEFAULT_ENGINE_MAX_HEAP_MB,
      });
    }
  });

  it('implicit, un birou de 8 membri care calculeaza deodata incape, si inca o firma la fel de ocupata', () => {
    const o = enginePoolOptions(engineConfigSchema.parse({}));
    expect(o.perKeyMax).toBeGreaterThanOrEqual(8);
    expect(o.queueMax + 1).toBeGreaterThanOrEqual(2 * o.perKeyMax);
  });

  it('1–2 workeri implicit: unul ramane serverului', () => {
    expect([1, 2, 3, 6, 32].map((n) => defaultEngineWorkers(n))).toEqual([1, 1, 2, 2, 2]);
  });

  it('valorile din .env (text) se citesc; cele in afara limitelor opresc pornirea', () => {
    expect(engineConfigSchema.parse({ QUOTING_ENGINE_WORKERS: '1', QUOTING_ENGINE_TIMEOUT_MS: '15000', QUOTING_ENGINE_QUEUE_MAX: '0' })).toMatchObject({
      QUOTING_ENGINE_WORKERS: 1, QUOTING_ENGINE_TIMEOUT_MS: 15_000, QUOTING_ENGINE_QUEUE_MAX: 0,
    });
    for (const bad of [{ QUOTING_ENGINE_WORKERS: '0' }, { QUOTING_ENGINE_WORKERS: '9' }, { QUOTING_ENGINE_TIMEOUT_MS: '500' }, { QUOTING_ENGINE_QUEUE_MAX: 'multe' }, { QUOTING_ENGINE_MAX_HEAP_MB: '64' }]) {
      expect(engineConfigSchema.safeParse(bad).success).toBe(false);
    }
  });
});
