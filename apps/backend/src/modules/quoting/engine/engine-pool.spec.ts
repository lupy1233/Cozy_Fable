import { readFileSync } from 'node:fs';
import { fork } from 'node:child_process';
import http from 'node:http';
import { join } from 'node:path';
import { PricingInputError, resolveCatalog, sampleKitchenL } from '@marketplace/pricing';
import { computeDraft, type DraftJob } from '@marketplace/pricing/dist/compute/draft-compute';
import { ERROR_CODES } from '@marketplace/shared';
import { BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import { EngineBusyError, EnginePool, EngineTimeoutError, type EnginePoolOptions } from './engine-pool';
import { engineHttpError } from './quoting-engine.service';

/* PR-1 (docs/20 §PR-1; docs/19 „Probleme cunoscute dupa OR-3” punctul 3) — piscina de calcul:
   - paritate: workerul da exact rezultatul calculului in proces, pe toate felurile de lucrari si pe calea de eroare;
   - un calcul greu nu mai tine pe loc bucla de evenimente (o cerere HTTP mica primeste raspuns cat ruleaza);
   - timp depasit → workerul oprit si repornit; coada plina / limita firmei / asteptare prea lunga → ocupat. */
jest.setTimeout(120_000);

const catalog = JSON.parse(readFileSync(join(__dirname, '../../../../../../packages/pricing/test/fixtures/catalog.snapshot.json'), 'utf8'));
const TODAY = '2026-07-22';
const TEST_WORKER = join(__dirname, '../../../test/fixtures/engine-test-worker.js');
const PINGER = join(__dirname, '../../../test/fixtures/http-pinger.js');
const base: EnginePoolOptions = { workers: 1, timeoutMs: 30_000, queueMax: 8, perKeyMax: 8, maxHeapMb: 256 };
const pools: EnginePool[] = [];
const pool = (o: Partial<EnginePoolOptions> = {}) => {
  const p = new EnginePool({ ...base, ...o });
  pools.push(p);
  return p;
};
afterAll(async () => {
  await Promise.all(pools.map((p) => p.close()));
});

const kitchen = () => ({ ...sampleKitchenL(), extra: [{ nume: 'Linie extra', cant: 2, pret: 123.45 }], ajustari: { discount: 5 } });
const eng = (recipes: unknown[] = []) => {
  const resolved = resolveCatalog(catalog, { recipeSet: 'v2' });
  return { catalog, resolved: { ...resolved, recipes: [...resolved.recipes, ...recipes] } as typeof resolved, warnings: ['Avertizare de catalog (test)'] };
};
/* un proiect greu valid (sub limita de piese): 150 de corpuri de baza, 100 de retete × 50 de linii (docs/19, runda 5) */
function heavyDraft() {
  const one = sampleKitchenL().corpuri.find((c) => c.tip === 'buc_baza')!;
  const corpuri = Array.from({ length: 150 }, (_, i) => ({ ...one, id: `H${i + 1}`, nume: `Corp ${i + 1}`, amplasare: undefined }));
  const camere = sampleKitchenL().camere;
  return { camere, corpuri, extra: [], ajustari: {} };
}
const heavyRecipes = Array.from({ length: 100 }, (_, i) => ({
  code: `T${i}.r`, appliesTo: 'X', recipeSet: 'v2',
  lines: Array.from({ length: 50 }, () => ({ componentRole: 'LED_DRIVER', qty: 1, driver: 'CABINET', missingPolicy: 'WARN_EXCLUDE' })),
}));

/* forma canonica, independenta de context: sub jest, un Date venit din worker nu e Date-ul sandbox-ului (toStrictEqual
   pica pe tip, nu pe valoare). Pastreaza ce JSON pierde: undefined, NaN / Infinity, -0, Date, ordinea cheilor. */
function canon(v: unknown): string {
  if (v === undefined) return 'u';
  if (typeof v === 'number') return Object.is(v, -0) ? 'n-0' : `n${String(v)}`;
  if (typeof v !== 'object' || v === null) return JSON.stringify(v);
  const tag = Object.prototype.toString.call(v);
  if (tag === '[object Date]') return `d${(v as Date).getTime()}`;
  if (Array.isArray(v)) return `[${v.map(canon).join(',')}]`;
  if (tag !== '[object Object]') return `?${tag}`;
  return `{${Object.keys(v).map((k) => `${JSON.stringify(k)}:${canon((v as Record<string, unknown>)[k])}`).join(',')}}`;
}

describe('paritate: piscina = calculul in proces', () => {
  // docs/23: fisele si etichetele vin din aceeasi lucrare (calculul productiei, apoi pagina HTML)
  const production = { draft: kitchen() as never, eng: eng() as never, today: TODAY, rules: { joinery: { frontMm: 45 } } };
  const info = { projectNumber: 'OF-2026-0007', versionNo: 1, day: TODAY, companyName: 'Firmă de probă', logoDataUri: null };
  const jobs: DraftJob[] = [
    { kind: 'price', draft: kitchen() as never, eng: eng() as never, today: TODAY },
    { kind: 'geometry', draft: kitchen() as never, eng: eng() as never, today: TODAY },
    { kind: 'cutList', draft: kitchen() as never, eng: eng() as never, today: TODAY },
    { kind: 'supplyNeeds', draft: kitchen() as never, eng: eng() as never, today: TODAY },
    { kind: 'legacyTotals', draft: { ...sampleKitchenL(), extra: [], ajustari: {} } as never, catalog, today: TODAY },
    { kind: 'production', ...production },
    { kind: 'productionDocument', document: 'sheets', ...production, info },
    { kind: 'productionDocument', document: 'labels', ...production, info },
  ];
  it.each(jobs.map((j) => ['document' in j ? `${j.kind} ${j.document}` : j.kind, j] as const))('%s: rezultat identic (forma si valorile)', async (_kind, job) => {
    const p = pool();
    const viaPool = await p.run(job);
    const local = computeDraft(job);
    expect(JSON.stringify(viaPool)).toBe(JSON.stringify(local));
    expect(canon(viaPool)).toBe(canon(local));
  });

  it('pretul tine avertizarile catalogului in fata si lista lor separata (ca priceDraft din backend inainte)', async () => {
    const out = (await pool().run({ kind: 'price', draft: kitchen() as never, eng: eng() as never, today: TODAY })) as { avertizari: string[]; avertizariCatalog: string[]; final: number };
    expect(out.avertizari[0]).toBe('Avertizare de catalog (test)');
    expect(out.avertizariCatalog).toEqual(['Avertizare de catalog (test)']);
    expect(out.final).toBeGreaterThan(0);
  });

  it('eroarea de intrare a motorului ajunge ca PricingInputError (acelasi cod si mesaj) → acelasi 400 ca inainte', async () => {
    const d = kitchen();
    const bad: DraftJob = { kind: 'price', draft: { ...d, camere: [...d.camere, d.camere[0]] } as never, eng: eng() as never, today: TODAY };
    let local: unknown;
    try {
      computeDraft(bad);
    } catch (e) {
      local = e;
    }
    expect(local).toBeInstanceOf(PricingInputError);
    const err = await pool().run(bad).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(PricingInputError);
    expect([(err as PricingInputError).code, (err as Error).message]).toEqual([(local as PricingInputError).code, (local as Error).message]);
    const http400 = engineHttpError(err) as BadRequestException;
    expect(http400).toBeInstanceOf(BadRequestException);
    expect(http400.getResponse()).toEqual({ code: ERROR_CODES.VALIDATION_ERROR, message: (local as Error).message, details: { pricing: 'DUPLICATE_ROOM_ID' } });
  });

  it('o eroare care nu e de intrare ramane o eroare (500), cu numele si mesajul ei', async () => {
    const err = await pool().run({ kind: 'nimic' } as never).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).toMatch(/unknown engine job/);
    expect(engineHttpError(err)).toBe(err);
  });
});

describe('un calcul greu nu mai blocheaza alte cereri', () => {
  it('in proces cererea mica asteapta tot calculul; prin piscina primeste raspuns imediat', async () => {
    const server = http.createServer((_q, r) => r.end('ok')).listen(0);
    await new Promise((r) => server.once('listening', r));
    const port = (server.address() as { port: number }).port;
    // clientul ruleaza in alt proces (un client in procesul testului s-ar opri odata cu el); intoarce cea mai lunga asteptare
    const probe = async (run: () => Promise<unknown>) => {
      const child = fork(PINGER, [String(port)]);
      await new Promise((r) => child.once('message', r));
      await new Promise((r) => setTimeout(r, 150));
      const t = performance.now();
      const value = await run();
      const ms = performance.now() - t;
      await new Promise((r) => setTimeout(r, 150));
      child.send('stop');
      const lat = (await new Promise((r) => child.once('message', r))) as number[];
      child.kill();
      return { ms, maxPing: Math.max(...lat), pings: lat.length, value };
    };
    const job: DraftJob = { kind: 'price', draft: heavyDraft() as never, eng: eng(heavyRecipes) as never, today: TODAY };
    try {
      const inline = await probe(async () => computeDraft(job));
      const p = pool();
      const pooled = await probe(() => p.run(job));
      // acelasi pret
      expect((pooled.value as { final: number }).final).toBe((inline.value as { final: number }).final);
      // proiectul e greu: calculul tine cel putin ~0,5 s
      expect(inline.ms).toBeGreaterThan(500);
      // in proces, o cerere a asteptat aproape tot calculul
      expect(inline.maxPing).toBeGreaterThan(inline.ms * 0.5);
      // prin piscina, nicio cerere n-a asteptat dupa calcul (prag larg: PC-ul de test are 6 fire)
      expect(pooled.maxPing).toBeLessThan(250);
      expect(pooled.maxPing).toBeLessThan(pooled.ms / 3);
      expect(pooled.pings).toBeGreaterThan(5);
    } finally {
      server.close();
    }
  });
});

describe('limitele piscinei', () => {
  it('timp depasit in lucru → calculul oprit (worker terminat), workerul repornit, urmatoarea lucrare reuseste', async () => {
    const p = pool({ workerPath: TEST_WORKER, timeoutMs: 400 });
    const first = (await p.run({ kind: 'echo', value: 1 } as never)) as { threadId: number };
    const t = Date.now();
    const err = await p.run({ kind: 'spin' } as never).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(EngineTimeoutError);
    expect((err as EngineTimeoutError).reason).toBe('TIME');
    expect(Date.now() - t).toBeLessThan(3_000);
    const next = (await p.run({ kind: 'echo', value: 2 } as never)) as { echo: number; threadId: number };
    expect(next.echo).toBe(2);
    expect(next.threadId).not.toBe(first.threadId);
    const http503 = engineHttpError(err) as ServiceUnavailableException;
    expect(http503.getStatus()).toBe(503);
    expect(http503.getResponse()).toMatchObject({ code: ERROR_CODES.QUOTING_ENGINE_TIMEOUT, details: { reason: 'TIME', limitMs: 400 } });
  });

  it('coada plina → ocupat imediat (QUEUE_FULL, 503 cu Retry-After); cele din coada se termina normal', async () => {
    const p = pool({ workerPath: TEST_WORKER, workers: 1, queueMax: 1 });
    const running = p.run({ kind: 'spin', ms: 300 } as never);
    const queued = p.run({ kind: 'echo', value: 'q' } as never);
    const t = Date.now();
    const err = await p.run({ kind: 'echo', value: 'x' } as never).catch((e: unknown) => e);
    expect(Date.now() - t).toBeLessThan(100);
    expect(err).toBeInstanceOf(EngineBusyError);
    expect((err as EngineBusyError).reason).toBe('QUEUE_FULL');
    expect((engineHttpError(err) as ServiceUnavailableException).getResponse()).toMatchObject({ code: ERROR_CODES.QUOTING_ENGINE_BUSY, details: { reason: 'QUEUE_FULL', retryAfterSec: 5 } });
    await expect(running).resolves.toBe('spun');
    await expect(queued).resolves.toMatchObject({ echo: 'q' });
  });

  it('limita pe firma: o firma nu tine toti workerii; alta firma trece', async () => {
    const p = pool({ workerPath: TEST_WORKER, workers: 2, perKeyMax: 1 });
    const a1 = p.run({ kind: 'spin', ms: 300 } as never, { key: 'firma-a' });
    const a2 = await p.run({ kind: 'echo', value: 'a2' } as never, { key: 'firma-a' }).catch((e: unknown) => e);
    expect(a2).toBeInstanceOf(EngineBusyError);
    expect((a2 as EngineBusyError).reason).toBe('KEY_LIMIT');
    await expect(p.run({ kind: 'echo', value: 'b' } as never, { key: 'firma-b' })).resolves.toMatchObject({ echo: 'b' });
    await a1;
    // dupa terminare, firma are din nou loc
    await expect(p.run({ kind: 'echo', value: 'a3' } as never, { key: 'firma-a' })).resolves.toMatchObject({ echo: 'a3' });
  });

  /* revizia PR-1: coada era FIFO — o firma cu multe calcule grele tinea pe loc o alta firma pana la WAITED_TOO_LONG */
  it('echitate: o firma cu multe lucrari in coada nu tine pe loc alta firma (porneste la primul worker eliberat)', async () => {
    const p = pool({ workerPath: TEST_WORKER, workers: 2, perKeyMax: 8 });
    const order: string[] = [];
    const mark = (name: string) => (v: unknown) => { order.push(name); return v; };
    const a = [0, 1, 2, 3, 4].map((i) => p.run({ kind: 'spin', ms: 150 } as never, { key: 'firma-a' }).then(mark(`a${i}`)));
    const b = p.run({ kind: 'echo', value: 'b' } as never, { key: 'firma-b' }).then(mark('b'));
    await Promise.all([...a, b]);
    // a0, a1 ruleaza; b trece inaintea lucrarilor a2..a4 care asteptau dinaintea ei
    expect(order.indexOf('b')).toBeLessThan(order.indexOf('a3'));
    expect(order.indexOf('b')).toBeLessThan(order.indexOf('a4'));
  });

  /* docs/23: calculele de productie sunt cele mai lungi; doua odata ar fi tinut pe loc preturile tuturor firmelor */
  it('calculele de productie lasa mereu un worker liber pentru preturi', async () => {
    const p = pool({ workerPath: TEST_WORKER, workers: 2, queueMax: 2 });
    const order: string[] = [];
    const mark = (name: string) => (v: unknown) => { order.push(name); return v; };
    const long = ['a', 'b', 'c'].map((k) => p.run({ kind: 'production', ms: 200 } as never, { key: `firma-${k}` }).then(mark(k)));
    expect(p.stats()).toMatchObject({ running: 1, queued: 2 });
    // randul e plin pentru inca o productie, nu si pentru un pret: workerul lui e liber
    await expect(p.run({ kind: 'production', ms: 1 } as never)).rejects.toMatchObject({ name: 'EngineBusyError', reason: 'QUEUE_FULL' });
    await p.run({ kind: 'echo', value: 1 } as never).then(mark('pret'));
    await Promise.all(long);
    expect(order).toEqual(['pret', 'a', 'b', 'c']);
    // cu un singur worker, productia ruleaza pe el
    await expect(pool({ workerPath: TEST_WORKER, workers: 1 }).run({ kind: 'production', ms: 1 } as never)).resolves.toBe('spun');
  });

  /* revizia din 25.12: cu un singur worker (serverul cu 2 procesoare), un pret astepta dupa toate productiile din coada */
  describe('preturile si productiile care asteapta', () => {
    const track = (p: EnginePool) => {
      const order: string[] = [];
      const run = (name: string, job: unknown, key?: string) => p.run(job as never, key ? { key } : {}).then(() => { order.push(name); });
      return { order, run };
    };
    // workerul pornit inainte: pornirea lui nu intra in timpii testului
    const warm = async (o: Partial<EnginePoolOptions>) => {
      const p = pool({ workerPath: TEST_WORKER, workers: 1, ...o });
      await Promise.all(Array.from({ length: o.workers ?? 1 }, () => p.run({ kind: 'spin', ms: 20 } as never)));
      return { p, ...track(p) };
    };

    it('un singur worker: pretul porneste inaintea productiilor din coada, oricat de vechi in rand', async () => {
      const { order, run } = await warm({});
      const long = ['a', 'b', 'c', 'd'].map((k) => run(k, { kind: 'production', ms: 150 }, `firma-${k}`));
      await Promise.all([...long, run('pret', { kind: 'echo' }, 'firma-e')]);
      expect(order).toEqual(['a', 'pret', 'b', 'c', 'd']);
    });

    it('coada plina de productii nu refuza un pret, nici pe al aceleiasi firme; productiile au limitele lor', async () => {
      const { p, order, run } = await warm({ workers: 2, queueMax: 2, perKeyMax: 2 });
      const long = [run('p1', { kind: 'production', ms: 400 }, 'a'), run('p2', { kind: 'production', ms: 1 }, 'a'), run('p3', { kind: 'production', ms: 1 }, 'b')];
      // celalalt worker e ocupat o clipa, iar in coada asteapta doua productii
      const busy = run('ocupat', { kind: 'spin', ms: 150 }, 'c');
      expect(p.stats()).toMatchObject({ running: 2, queued: 2 });
      await expect(p.run({ kind: 'production', ms: 1 } as never, { key: 'a' })).rejects.toMatchObject({ reason: 'KEY_LIMIT' });
      await expect(p.run({ kind: 'production', ms: 1 } as never, { key: 'c' })).rejects.toMatchObject({ reason: 'QUEUE_FULL' });
      const prices = [run('pret a', { kind: 'echo' }, 'a'), run('pret b', { kind: 'echo' }, 'b')];
      await expect(p.run({ kind: 'echo' } as never, { key: 'c' })).rejects.toMatchObject({ reason: 'QUEUE_FULL' });
      await Promise.all([...long, busy, ...prices]);
      // firma „a” are deja o lucrare in lucru, deci pretul firmei „b” trece primul
      expect(order).toEqual(['ocupat', 'pret b', 'pret a', 'p1', 'p2', 'p3']);
    });

    it('fara loc in coada, o productie tot porneste pe un worker liber', async () => {
      const { p } = await warm({ queueMax: 0 });
      await expect(p.run({ kind: 'production', ms: 1 } as never)).resolves.toBe('spun');
    });

    it('o productie care a asteptat o treime din timp trece in fata, dar un pret asteapta cel mult dupa una', async () => {
      const { order, run } = await warm({ timeoutMs: 6_000 });
      const first = run('lung', { kind: 'spin', ms: 2_300 });
      const rest = [run('p1', { kind: 'production', ms: 30 }), run('p2', { kind: 'production', ms: 30 }), run('pret', { kind: 'echo' }), run('pret 2', { kind: 'echo' })];
      await Promise.all([first, ...rest]);
      expect(order).toEqual(['lung', 'p1', 'pret', 'pret 2', 'p2']);
    });

    it('un sir neintrerupt de preturi nu tine o productie pe loc la nesfarsit', async () => {
      const { order, run } = await warm({ timeoutMs: 6_000 });
      let on = true;
      let prices = 0;
      const stream = Array.from({ length: 3 }, async () => { while (on) { await run('pret', { kind: 'spin', ms: 40 }); prices++; } });
      const t = Date.now();
      await run('productie', { kind: 'production', ms: 30 }).finally(() => { on = false; });
      const waited = Date.now() - t;
      await Promise.all(stream);
      // intai preturile, apoi (dupa 2 s din 6) randul ei
      expect(waited).toBeGreaterThan(1_500);
      expect(waited).toBeLessThan(5_000);
      expect(prices).toBeGreaterThan(5);
      expect(order).toContain('productie');
    });
  });

  it('o lucrare mica pornita tarziu si oprita la timp e „ocupat” (se reia), nu „proiect prea mare”', async () => {
    const p = pool({ workerPath: TEST_WORKER, workers: 1, timeoutMs: 600 });
    await p.run({ kind: 'echo', value: 0 } as never); // workerul pornit inainte: pornirea lui nu intra in timpii testului
    const running = p.run({ kind: 'spin', ms: 450 } as never);
    // asteapta ~450 ms, apoi ruleaza ~150 ms din 600: a rulat mai putin de jumatate din timp
    const late = p.run({ kind: 'spin', ms: 400 } as never).catch((e: unknown) => e);
    await expect(running).resolves.toBe('spun');
    const err = await late;
    expect(err).toBeInstanceOf(EngineBusyError);
    expect((err as EngineBusyError).reason).toBe('WAITED_TOO_LONG');
  });

  it('un worker care nu poate porni da 503 ocupat, fara sa arunce din piscina', async () => {
    const p = pool({ workerPath: TEST_WORKER });
    (p as unknown as { spawn: () => never }).spawn = () => { throw Object.assign(new Error('no thread'), { code: 'ERR_WORKER_INIT_FAILED' }); };
    await expect(p.run({ kind: 'echo', value: 1 } as never)).rejects.toMatchObject({ name: 'EngineBusyError', reason: 'WORKER_LOST' });
    expect(p.stats()).toMatchObject({ running: 0, queued: 0 });
  });

  it('worker cazut si niciun worker nou: toata coada primeste WORKER_LOST imediat, nu dupa timpul maxim', async () => {
    const p = pool({ workerPath: TEST_WORKER, workers: 1, timeoutMs: 5_000 });
    await p.run({ kind: 'echo', value: 0 } as never);
    (p as unknown as { spawn: () => never }).spawn = () => { throw new Error('no thread'); };
    const t = Date.now();
    const all = [p.run({ kind: 'crash' } as never), p.run({ kind: 'echo', value: 1 } as never), p.run({ kind: 'echo', value: 2 } as never)].map((x) => x.catch((e: unknown) => e));
    const errs = (await Promise.all(all)) as EngineBusyError[];
    expect(errs.map((e) => e.reason)).toEqual(['WORKER_LOST', 'WORKER_LOST', 'WORKER_LOST']);
    expect(Date.now() - t).toBeLessThan(2_000);
  });

  it('timpul se numara de la intrarea in coada: o lucrare care a asteptat prea mult nu mai porneste', async () => {
    const p = pool({ workerPath: TEST_WORKER, workers: 1, timeoutMs: 400 });
    const running = p.run({ kind: 'spin', ms: 250 } as never);
    // asteapta in coada; inainte sa porneasca, timpul ei scade sub ce i-a ramas
    const waiting = p.run({ kind: 'echo', value: 'w' } as never, { timeoutMs: 100 });
    await expect(waiting).rejects.toMatchObject({ name: 'EngineBusyError', reason: 'WAITED_TOO_LONG' });
    await expect(running).resolves.toBe('spun');
  });

  it('workerul cazut → ocupat, se poate reincerca (WORKER_LOST); fara memorie → proiect prea mare (MEMORY); worker nou dupa', async () => {
    const p = pool({ workerPath: TEST_WORKER, maxHeapMb: 128 });
    await expect(p.run({ kind: 'crash' } as never)).rejects.toMatchObject({ name: 'EngineBusyError', reason: 'WORKER_LOST' });
    await expect(p.run({ kind: 'echo', value: 1 } as never)).resolves.toMatchObject({ echo: 1 });
    await expect(p.run({ kind: 'oom' } as never)).rejects.toMatchObject({ name: 'EngineTimeoutError', reason: 'MEMORY' });
    await expect(p.run({ kind: 'echo', value: 2 } as never)).resolves.toMatchObject({ echo: 2 });
  });

  it('inchiderea opreste workerii; lucrarile ramase si cele noi primesc CLOSED', async () => {
    const p = pool({ workerPath: TEST_WORKER });
    const running = p.run({ kind: 'spin' } as never).catch((e: unknown) => e);
    await new Promise((r) => setTimeout(r, 50));
    await p.close();
    await expect(running).resolves.toMatchObject({ reason: 'CLOSED' });
    await expect(p.run({ kind: 'echo' } as never)).rejects.toMatchObject({ reason: 'CLOSED' });
    expect(p.stats()).toEqual({ workers: 0, running: 0, queued: 0 });
  });
});
