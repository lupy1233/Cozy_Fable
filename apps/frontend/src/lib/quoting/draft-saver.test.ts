import { describe, expect, it } from 'vitest';
import { AUTOSAVE_DELAY_MS, DraftSaver, KEEPALIVE_MAX_BYTES, SAVE_RETRY_BASE_MS, isAccessRefusal, type SaveResult } from './draft-saver';

// OR-4 — salvarea automata (B, „nicio editare pierduta”): editarea / revenirea in timpul unui PUT, demontarea cu o
// salvare in zbor, erorile cu motiv si reincercare, 409, 403 doar citire, keepalive.
type D = { v: number; big?: string };

function harness() {
  let t = 0;
  let nextId = 1;
  const timers: { at: number; fn: () => void; id: number }[] = [];
  const calls: { draft: D; revision: number; keepalive: boolean; resolve: (r: SaveResult) => void; reject: (e: unknown) => void }[] = [];
  const saved: { draft: D; rev: number }[] = [];
  const refused: unknown[] = [];
  let rev = 1;
  const saver = new DraftSaver<D>({
    send: (draft, revision, o) =>
      new Promise<SaveResult>((resolve, reject) => {
        calls.push({ draft, revision, keepalive: o.keepalive, resolve, reject });
      }),
    keyOf: (d) => JSON.stringify(d),
    onSaved: (draft, r) => saved.push({ draft, rev: r.draftRevision }),
    onAccessRefused: (e) => refused.push(e),
    now: () => t,
    setTimer: (fn, ms) => {
      const id = nextId++;
      timers.push({ at: t + ms, fn, id });
      return id;
    },
    clearTimer: (h) => {
      const i = timers.findIndex((x) => x.id === h);
      if (i >= 0) timers.splice(i, 1);
    },
  });
  const flush = async () => {
    for (let i = 0; i < 10; i++) await Promise.resolve();
  };
  const advance = async (ms: number) => {
    await flush();
    const end = t + ms;
    for (;;) {
      timers.sort((a, b) => a.at - b.at);
      const due = timers[0];
      if (!due || due.at > end) break;
      timers.shift();
      t = due.at;
      due.fn();
      await flush();
    }
    t = end;
    await flush();
  };
  // serverul accepta ultima cerere: revizia creste
  const ok = async (i = calls.length - 1) => {
    rev += 1;
    calls[i].resolve({ draftRevision: rev, updatedAt: 'x' });
    await flush();
  };
  return { saver, calls, saved, refused, advance, flush, ok, time: () => t };
}

describe('DraftSaver (OR-4, salvarea automata)', () => {
  it('salveaza la 1,5 s dupa ultima editare, cu revizia stiuta; dupa raspuns revizia e cea noua', async () => {
    const h = harness();
    h.saver.load({ v: 0 }, 1);
    h.saver.edit({ v: 1 });
    h.saver.edit({ v: 2 });
    await h.advance(AUTOSAVE_DELAY_MS - 1);
    expect(h.calls).toHaveLength(0);
    expect(h.saver.getSnapshot()).toMatchObject({ state: 'dirty', unsaved: true });
    await h.advance(1);
    expect(h.calls.map((c) => [c.draft.v, c.revision])).toEqual([[2, 1]]);
    expect(h.saver.getSnapshot().state).toBe('saving');
    await h.ok();
    expect(h.saver.getSnapshot()).toMatchObject({ state: 'saved', unsaved: false });
    expect(h.saver.knownRevision).toBe(2);
    expect(h.saved).toEqual([{ draft: { v: 2 }, rev: 2 }]);
  });

  it('editare in timpul unui PUT: dupa raspuns pleaca inca un PUT, cu revizia noua, dupa pauza obisnuita (inflight-unmount-drops-later-edit, follow-up-put-not-debounced)', async () => {
    const h = harness();
    h.saver.load({ v: 0 }, 1);
    h.saver.edit({ v: 1 });
    await h.advance(AUTOSAVE_DELAY_MS);
    h.saver.edit({ v: 2 });
    // nimic in plus cat timp primul e in zbor
    await h.advance(AUTOSAVE_DELAY_MS * 3);
    expect(h.calls).toHaveLength(1);
    await h.ok(0);
    // runda 2: nu imediat (editarea continua ar trimite PUT dupa PUT), ci la AUTOSAVE_DELAY_MS
    expect(h.calls).toHaveLength(1);
    expect(h.saver.getSnapshot()).toMatchObject({ state: 'dirty', unsaved: true });
    await h.advance(AUTOSAVE_DELAY_MS);
    expect(h.calls.map((c) => [c.draft.v, c.revision])).toEqual([
      [1, 1],
      [2, 2],
    ]);
    await h.ok(1);
    expect(h.saver.getSnapshot()).toMatchObject({ state: 'saved', unsaved: false });
  });

  it('revenire la valoarea veche in timpul unui PUT: si revenirea se salveaza (revert-during-inflight-not-saved)', async () => {
    const h = harness();
    h.saver.load({ v: 0 }, 1);
    h.saver.edit({ v: 1 });
    await h.advance(AUTOSAVE_DELAY_MS);
    h.saver.edit({ v: 0 });
    await h.ok(0);
    await h.advance(AUTOSAVE_DELAY_MS);
    expect(h.calls.map((c) => c.draft.v)).toEqual([1, 0]);
    await h.ok(1);
    expect(h.saver.current()).toEqual({ v: 0 });
    expect(h.saved.at(-1)).toEqual({ draft: { v: 0 }, rev: 3 });
  });

  it('demontarea cu o salvare in zbor (flush): ultima editare pleaca dupa ea, chiar fara componenta', async () => {
    const h = harness();
    h.saver.load({ v: 0 }, 1);
    h.saver.edit({ v: 1 });
    await h.advance(AUTOSAVE_DELAY_MS);
    h.saver.edit({ v: 2 });
    // componenta pleaca: flush cu salvarea in zbor nu trimite a doua cerere cu revizia veche (ar da 409)
    h.saver.flush();
    expect(h.calls).toHaveLength(1);
    expect(h.saver.hasUnsaved()).toBe(true);
    await h.ok(0);
    expect(h.calls.map((c) => [c.draft.v, c.revision])).toEqual([
      [1, 1],
      [2, 2],
    ]);
    await h.ok(1);
    expect(h.saver.hasUnsaved()).toBe(false);
  });

  it('flush fara salvare in zbor: pleaca imediat (keepalive la inchiderea tabului, sub 64 KB)', async () => {
    const h = harness();
    h.saver.load({ v: 0 }, 1);
    h.saver.edit({ v: 1 });
    h.saver.flush(true);
    expect(h.calls.map((c) => [c.draft.v, c.keepalive])).toEqual([[1, true]]);
    await h.ok();
    // corp peste limita: fara keepalive (ramane avertizarea beforeunload, vezi useProjectDraft)
    h.saver.edit({ v: 2, big: 'ă'.repeat(KEEPALIVE_MAX_BYTES / 2 + 10) });
    h.saver.flush(true);
    expect(h.calls[1].keepalive).toBe(false);
  });

  it('eroare trecatoare (retea / 5xx): starea „error” cu motivul, apoi reincercare singura cu pauza dubla', async () => {
    const h = harness();
    h.saver.load({ v: 0 }, 1);
    h.saver.edit({ v: 1 });
    await h.advance(AUTOSAVE_DELAY_MS);
    const netErr = new TypeError('Failed to fetch');
    h.calls[0].reject(netErr);
    await h.flush();
    expect(h.saver.getSnapshot()).toMatchObject({ state: 'error', error: netErr, retryAt: AUTOSAVE_DELAY_MS + SAVE_RETRY_BASE_MS });
    await h.advance(SAVE_RETRY_BASE_MS);
    expect(h.calls).toHaveLength(2);
    h.calls[1].reject({ status: 503 });
    await h.flush();
    await h.advance(SAVE_RETRY_BASE_MS * 2 - 1);
    expect(h.calls).toHaveLength(2);
    await h.advance(1);
    expect(h.calls).toHaveLength(3);
    await h.ok();
    expect(h.saver.getSnapshot()).toMatchObject({ state: 'saved', error: null, retryAt: null });
  });

  it('400 (ciorna respinsa): eroare cu motivul, fara reincercare singura; „Reincearca” trimite din nou', async () => {
    const h = harness();
    h.saver.load({ v: 0 }, 1);
    h.saver.edit({ v: 1 });
    await h.advance(AUTOSAVE_DELAY_MS);
    h.calls[0].reject({ status: 400, code: 'VALIDATION_ERROR' });
    await h.advance(10 * 60_000);
    expect(h.calls).toHaveLength(1);
    expect(h.saver.getSnapshot()).toMatchObject({ state: 'error', retryAt: null, unsaved: true });
    h.saver.retry();
    expect(h.calls).toHaveLength(2);
  });

  it('409: conflict, nu se mai trimite nimic; editarile raman in instanta', async () => {
    const h = harness();
    h.saver.load({ v: 0 }, 1);
    h.saver.edit({ v: 1 });
    await h.advance(AUTOSAVE_DELAY_MS);
    h.calls[0].reject({ status: 409, code: 'QUOTING_DRAFT_CONFLICT' });
    await h.flush();
    h.saver.edit({ v: 2 });
    h.saver.flush();
    await h.advance(60_000);
    expect(h.calls).toHaveLength(1);
    expect(h.saver.getSnapshot()).toMatchObject({ state: 'conflict', unsaved: true });
    expect(h.saver.current()).toEqual({ v: 2 });
  });

  it('403 doar citire (abonament expirat): anunta interfata, se opreste, pastreaza editarile; la reinnoire le salveaza', async () => {
    const h = harness();
    h.saver.load({ v: 0 }, 1);
    h.saver.edit({ v: 1 });
    await h.advance(AUTOSAVE_DELAY_MS);
    const refusal = { status: 403, code: 'SUBSCRIPTION_INACTIVE', details: { readOnly: true } };
    h.calls[0].reject(refusal);
    await h.flush();
    expect(h.refused).toEqual([refusal]);
    expect(h.saver.getSnapshot()).toMatchObject({ state: 'readonly', unsaved: true });
    h.saver.edit({ v: 2 });
    await h.advance(60_000);
    expect(h.calls).toHaveLength(1);
    h.saver.setReadOnly(false);
    await h.advance(AUTOSAVE_DELAY_MS);
    expect(h.calls.map((c) => [c.draft.v, c.revision])).toEqual([
      [1, 1],
      [2, 1],
    ]);
  });

  it('isAccessRefusal: doar 403 SUBSCRIPTION_INACTIVE / PLAN_FEATURE_REQUIRED', () => {
    expect(isAccessRefusal({ status: 403, code: 'SUBSCRIPTION_INACTIVE' })).toBe(true);
    expect(isAccessRefusal({ status: 403, code: 'PLAN_FEATURE_REQUIRED' })).toBe(true);
    expect(isAccessRefusal({ status: 403, code: 'FORBIDDEN' })).toBe(false);
    expect(isAccessRefusal({ status: 400, code: 'SUBSCRIPTION_INACTIVE' })).toBe(false);
    expect(isAccessRefusal(null)).toBe(false);
  });

  it('settled asteapta si salvarea pornita imediat dupa cea in zbor (iesire / deconectare ceruta in zbor)', async () => {
    const h = harness();
    h.saver.load({ v: 0 }, 1);
    h.saver.edit({ v: 1 });
    await h.advance(AUTOSAVE_DELAY_MS);
    h.saver.edit({ v: 2 });
    h.saver.flush();
    let done = false;
    void h.saver.settled().then(() => (done = true));
    await h.ok(0);
    expect(done).toBe(false);
    await h.ok(1);
    await h.flush();
    expect(done).toBe(true);
  });

  /* ------------------------------ runda 2 (G6, G5) ------------------------------ */
  it('editarea continua peste zboruri: PUT-urile urmeaza pauza de 1,5 s, nu ritmul raspunsurilor (follow-up-put-not-debounced)', async () => {
    const h = harness();
    h.saver.load({ v: 0 }, 1);
    h.saver.edit({ v: 1 });
    await h.advance(AUTOSAVE_DELAY_MS);
    // 5 s de sageti (o editare la 100 ms), serverul raspunde in 150 ms
    for (let i = 2; i <= 51; i++) {
      h.saver.edit({ v: i });
      await h.advance(100);
      const open = h.calls.findIndex((c, j) => j >= h.saved.length && c);
      if (open >= 0 && h.time() % 200 === 0) await h.ok(open);
    }
    // vechiul cod: un PUT la fiecare raspuns (~25); acum cel mult unul la 1,5 s
    expect(h.calls.length).toBeLessThanOrEqual(5);
  });

  it('400 cu o editare facuta in zbor: corectura pleaca singura, la 1,5 s (save-400-inflight-edit-not-resent)', async () => {
    const h = harness();
    h.saver.load({ v: 0 }, 1);
    h.saver.edit({ v: -1 });
    await h.advance(AUTOSAVE_DELAY_MS);
    h.saver.edit({ v: 5 });
    h.calls[0].reject({ status: 400, code: 'VALIDATION_ERROR' });
    await h.flush();
    expect(h.saver.getSnapshot().state).toBe('error');
    await h.advance(AUTOSAVE_DELAY_MS);
    expect(h.calls.map((c) => c.draft.v)).toEqual([-1, 5]);
    await h.ok(1);
    expect(h.saver.getSnapshot()).toMatchObject({ state: 'saved', unsaved: false });
  });

  it('load pastreaza doar citirea (o incarcare dupa setReadOnly(true) nu porneste salvarile)', async () => {
    const h = harness();
    h.saver.setReadOnly(true);
    h.saver.load({ v: 0 }, 1);
    expect(h.saver.getSnapshot().state).toBe('readonly');
    h.saver.edit({ v: 1 });
    await h.advance(AUTOSAVE_DELAY_MS * 2);
    expect(h.calls).toHaveLength(0);
  });

  it('403 la salvare, apoi modul citit FULL (resume): editarile pastrate se salveaza; doar citirea ceruta de interfata ramane', async () => {
    const h = harness();
    h.saver.load({ v: 0 }, 1);
    h.saver.edit({ v: 1 });
    await h.advance(AUTOSAVE_DELAY_MS);
    h.calls[0].reject({ status: 403, code: 'SUBSCRIPTION_INACTIVE' });
    await h.flush();
    expect(h.saver.getSnapshot()).toMatchObject({ state: 'readonly', unsaved: true });
    // /access FULL (reinnoit intre timp), proprietatea readOnly a ramas false tot timpul
    h.saver.resume();
    await h.advance(AUTOSAVE_DELAY_MS);
    expect(h.calls).toHaveLength(2);
    await h.ok(1);
    expect(h.saver.getSnapshot()).toMatchObject({ state: 'saved', unsaved: false });
    // cu doar citire ceruta de interfata si proiectul deschis (o componenta abonata), resume nu face nimic: iesirea e a
    // paginii (etapa 2a: fara componenta, resume o reia — saver-registry.test.ts)
    h.saver.subscribe(() => undefined);
    h.saver.setReadOnly(true);
    h.saver.edit({ v: 2 });
    h.saver.resume();
    await h.advance(AUTOSAVE_DELAY_MS * 2);
    expect(h.calls).toHaveLength(2);
  });

  it('refuzuri repetate: reluarea asteapta din ce in ce mai mult (fara bucla PUT → 403)', async () => {
    const h = harness();
    h.saver.load({ v: 0 }, 1);
    h.saver.edit({ v: 1 });
    await h.advance(AUTOSAVE_DELAY_MS);
    h.calls[0].reject({ status: 403, code: 'SUBSCRIPTION_INACTIVE' });
    await h.flush();
    h.saver.resume();
    await h.advance(AUTOSAVE_DELAY_MS);
    h.calls[1].reject({ status: 403, code: 'SUBSCRIPTION_INACTIVE' });
    await h.flush();
    h.saver.resume();
    // al doilea refuz: 3 s
    await h.advance(AUTOSAVE_DELAY_MS);
    expect(h.calls).toHaveLength(2);
    await h.advance(AUTOSAVE_DELAY_MS);
    expect(h.calls).toHaveLength(3);
  });

  it('404 (proiect sters): fara reincercare, instanta „pierduta” nu mai cere confirmare', async () => {
    const h = harness();
    h.saver.load({ v: 0 }, 1);
    h.saver.edit({ v: 1 });
    await h.advance(AUTOSAVE_DELAY_MS);
    h.calls[0].reject({ status: 404, code: 'QUOTING_PROJECT_NOT_FOUND' });
    await h.flush();
    expect(h.saver.isGone).toBe(true);
    expect(h.saver.atRisk()).toBe(false);
    h.saver.flush(true);
    await h.advance(SAVE_RETRY_BASE_MS * 4);
    expect(h.calls).toHaveLength(1);
  });

  it('atRisk: un conflict cu pagina inchisa nu mai cere confirmare; cu pagina deschisa da', async () => {
    const h = harness();
    h.saver.load({ v: 0 }, 1);
    h.saver.edit({ v: 1 });
    await h.advance(AUTOSAVE_DELAY_MS);
    h.calls[0].reject({ status: 409, code: 'QUOTING_DRAFT_CONFLICT' });
    await h.flush();
    expect(h.saver.atRisk()).toBe(false);
    const off = h.saver.subscribe(() => undefined);
    expect(h.saver.atRisk()).toBe(true);
    off();
  });

  it('revenirea la ciorna salvata inainte de termen: nicio cerere, starea „salvat”', async () => {
    const h = harness();
    h.saver.load({ v: 0 }, 1);
    h.saver.edit({ v: 1 });
    h.saver.edit({ v: 0 });
    await h.advance(AUTOSAVE_DELAY_MS * 2);
    expect(h.calls).toHaveLength(0);
    expect(h.saver.getSnapshot()).toMatchObject({ unsaved: false });
  });
  // runda 3 (R3-4): modul doar citire citit cat un PUT era in zbor; continuarea nu suprascrie „doar citire”
  describe('doar citire venit in timpul unui PUT (R3-4, follow-up-put-overrides-readonly-state)', () => {
    it('PUT reusit cu o editare facuta in zbor: starea ramane „doar citire”, nu pleaca niciun PUT; dupa iesire pleaca ultima ciorna o data', async () => {
      const h = harness();
      h.saver.load({ v: 0 }, 1);
      h.saver.edit({ v: 1 });
      await h.advance(AUTOSAVE_DELAY_MS);
      expect(h.calls).toHaveLength(1);
      h.saver.edit({ v: 2 });
      h.saver.setReadOnly(true);
      await h.ok(0);
      expect(h.saver.getSnapshot()).toMatchObject({ state: 'readonly', unsaved: true });
      await h.advance(AUTOSAVE_DELAY_MS * 4);
      expect(h.calls).toHaveLength(1);
      expect(h.saver.getSnapshot().state).toBe('readonly');
      // keepalive la ascunderea filei: tot nimic
      h.saver.flush(true);
      await h.flush();
      expect(h.calls).toHaveLength(1);
      h.saver.setReadOnly(false);
      await h.advance(AUTOSAVE_DELAY_MS * 4);
      expect(h.calls.map((c) => [c.draft.v, c.revision])).toEqual([[1, 1], [2, 2]]);
      await h.ok(1);
      expect(h.saver.getSnapshot()).toMatchObject({ state: 'saved', unsaved: false });
    });

    it('400 cu o editare facuta in zbor: corectura nu pleaca in doar citire; starea ramane „doar citire”', async () => {
      const h = harness();
      h.saver.load({ v: 0 }, 1);
      h.saver.edit({ v: -1 });
      await h.advance(AUTOSAVE_DELAY_MS);
      h.saver.edit({ v: 5 });
      h.saver.setReadOnly(true);
      h.calls[0].reject({ status: 400, code: 'VALIDATION_ERROR' });
      await h.flush();
      expect(h.saver.getSnapshot().state).toBe('readonly');
      await h.advance(AUTOSAVE_DELAY_MS * 4);
      expect(h.calls).toHaveLength(1);
      h.saver.setReadOnly(false);
      await h.advance(AUTOSAVE_DELAY_MS * 4);
      expect(h.calls.map((c) => c.draft.v)).toEqual([-1, 5]);
    });

    it('eroare trecatoare in doar citire: reincercarea armata de fail se anuleaza', async () => {
      const h = harness();
      h.saver.load({ v: 0 }, 1);
      h.saver.edit({ v: 1 });
      await h.advance(AUTOSAVE_DELAY_MS);
      h.saver.setReadOnly(true);
      h.calls[0].reject({ status: 503, code: 'SERVICE_UNAVAILABLE' });
      await h.flush();
      expect(h.saver.getSnapshot()).toMatchObject({ state: 'readonly', retryAt: null });
      await h.advance(SAVE_RETRY_BASE_MS * 8);
      expect(h.calls).toHaveLength(1);
    });

    it('conflict sau proiect sters raman ce sunt, si in doar citire', async () => {
      const c = harness();
      c.saver.load({ v: 0 }, 1);
      c.saver.edit({ v: 1 });
      await c.advance(AUTOSAVE_DELAY_MS);
      c.saver.setReadOnly(true);
      c.calls[0].reject({ status: 409, code: 'QUOTING_DRAFT_CONFLICT' });
      await c.flush();
      expect(c.saver.getSnapshot().state).toBe('conflict');
      const g = harness();
      g.saver.load({ v: 0 }, 1);
      g.saver.edit({ v: 1 });
      await g.advance(AUTOSAVE_DELAY_MS);
      g.saver.setReadOnly(true);
      g.calls[0].reject({ status: 404, code: 'QUOTING_PROJECT_NOT_FOUND' });
      await g.flush();
      expect(g.saver.getSnapshot().state).toBe('error');
      expect(g.saver.atRisk()).toBe(false);
    });
  });
});
