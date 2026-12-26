import { EngineBusyError } from '../engine/engine-pool';
import { PdfQueue } from './production-pdf-queue';

/* docs/23 — randul PDF-urilor de productie: unul odata, in ordinea venirii, cu limite pe firma, pe rand si pe asteptare */
const gate = () => {
  let open!: () => void;
  const wait = new Promise<void>((resolve) => (open = resolve));
  return { wait, open };
};
const reason = (p: Promise<unknown>) => p.then(() => null, (e: unknown) => (e instanceof EngineBusyError ? e.reason : e));
const tick = () => new Promise((resolve) => setImmediate(resolve));

describe('PdfQueue', () => {
  it('unul odata, in ordinea venirii; o lucrare ratata nu opreste randul', async () => {
    const q = new PdfQueue({ waitingMax: 5, perKeyMax: 3, waitMs: 1_000 });
    const order: string[] = [];
    const a = gate();
    const jobs = [
      q.run('a', async () => { order.push('a+'); await a.wait; order.push('a-'); throw new Error('ratat'); }),
      q.run('b', async () => { order.push('b'); return 2; }),
      q.run('a', async () => { order.push('a2'); return 3; }),
    ];
    const settled = Promise.allSettled(jobs);
    await tick();
    expect([order, q.idle]).toEqual([['a+'], false]);
    a.open();
    expect((await settled).map((r) => (r.status === 'fulfilled' ? r.value : (r.reason as Error).message))).toEqual(['ratat', 2, 3]);
    expect([order, q.idle]).toEqual([['a+', 'a-', 'b', 'a2'], true]);
  });

  it('peste limita firmei sau a randului se refuza pe loc; locurile se elibereaza', async () => {
    const q = new PdfQueue({ waitingMax: 2, perKeyMax: 2, waitMs: 1_000 });
    const g = gate();
    const first = q.run('a', () => g.wait), second = q.run('a', async () => 'a2');
    expect(await reason(q.run('a', async () => 'a3'))).toBe('KEY_LIMIT');
    const third = q.run('b', async () => 'b');
    expect(await reason(q.run('c', async () => 'c'))).toBe('QUEUE_FULL');
    g.open();
    expect(await Promise.all([first, second, third])).toEqual([undefined, 'a2', 'b']);
    expect(await q.run('a', async () => 'din nou')).toBe('din nou');
  });

  it('cine asteapta prea mult e refuzat si nu mai porneste; urmatorii nu se pierd', async () => {
    const q = new PdfQueue({ waitingMax: 5, perKeyMax: 2, waitMs: 30 });
    const g = gate();
    const started: string[] = [];
    const first = q.run('a', () => g.wait);
    const late = reason(q.run('b', async () => { started.push('b'); }));
    expect(await late).toBe('WAITED_TOO_LONG');
    const next = q.run('c', async () => { started.push('c'); });
    g.open();
    await Promise.all([first, next]);
    expect([started, q.idle]).toEqual([['c'], true]);
  });
});
