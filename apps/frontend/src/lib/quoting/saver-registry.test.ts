import { afterEach, describe, expect, it } from 'vitest';
import type { QuotingDraft } from '@marketplace/shared';
import { DraftSaver } from './draft-saver';
import { clearQuotingMemory, dropSaver, flushAllSaves, keepUnsaved, keptUnsaved, OWNER_STORAGE_KEY, registerSaver, resumeAllSavers, unsavedSummary } from './saver-registry';

// OR-4 c1 runda 2 — registrul salvarilor: ce s-ar pierde la deconectare, salvarea tuturor cu limita de timp, reluarea
// dupa o citire FULL a accesului si uitarea proiectului sters.
const corp = (id: string, latime = 600) => ({ id, tip: 'buc_baza', latime, inaltime: 720, adancime: 560 });
const draftOf = (corpuri: ReturnType<typeof corp>[]) => ({ camere: [], corpuri, extra: [], ajustari: {} }) as unknown as QuotingDraft;

function saver(send: () => Promise<{ draftRevision: number }>) {
  return new DraftSaver<QuotingDraft>({ send, keyOf: (d) => JSON.stringify(d) });
}
afterEach(() => { clearQuotingMemory(); localStorage.clear(); });

describe('saver-registry', () => {
  it('unsavedSummary: proiectele cu editari si corpurile adaugate / schimbate / sterse', () => {
    const s = saver(() => new Promise(() => undefined));
    registerSaver('u:p1', s);
    s.load(draftOf([corp('a'), corp('b'), corp('c')]), 1);
    expect(unsavedSummary()).toEqual({ projects: 0, cabinets: 0 });
    s.edit(draftOf([corp('a', 700), corp('c'), corp('d')]));
    // a schimbat, b sters, d adaugat
    expect(unsavedSummary()).toEqual({ projects: 1, cabinets: 3 });
  });

  it('flushAllSaves: salvarea reuseste → nimic ramas; serverul nu raspunde → ramane, dupa limita de timp', async () => {
    const ok = saver(async () => ({ draftRevision: 2 }));
    const stuck = saver(() => new Promise(() => undefined));
    registerSaver('u:ok', ok);
    registerSaver('u:stuck', stuck);
    ok.load(draftOf([corp('a')]), 1);
    stuck.load(draftOf([corp('x')]), 1);
    ok.edit(draftOf([corp('a', 650)]));
    expect(await flushAllSaves(50)).toEqual({ projects: 0, cabinets: 0 });
    stuck.edit(draftOf([corp('x', 650)]));
    const t0 = Date.now();
    expect(await flushAllSaves(50)).toEqual({ projects: 1, cabinets: 1 });
    expect(Date.now() - t0).toBeLessThan(1_000);
  });

  it('resumeAllSavers: o salvare oprita doar de un 403 (accesul inca necitit doar citire) se reia cand accesul se citeste FULL, si cu proiectul inchis', async () => {
    let calls = 0;
    const s = saver(async () => {
      calls += 1;
      if (calls === 1) throw { status: 403, code: 'SUBSCRIPTION_INACTIVE' };
      return { draftRevision: 2 };
    });
    registerSaver('u:p', s);
    s.load(draftOf([corp('a')]), 1);
    s.edit(draftOf([corp('a', 650)]));
    s.flush();
    await s.settled();
    expect(s.currentState).toBe('readonly');
    resumeAllSavers();
    s.flush();
    await s.settled();
    expect(calls).toBe(2);
    expect(s.hasUnsaved()).toBe(false);
  });

  // etapa 2a (held-edits-closed-project-not-resumed-on-full, docs/19 „Probleme cunoscute dupa OR-4, punctul 1”, 1):
  // abonamentul expira cu proiectul deschis (pagina pune doar citire), omul iese din proiect si reinnoieste
  it('resumeAllSavers: editarile tinute ale unui proiect parasit in doar citire pleaca la citirea FULL; cu proiectul deschis decide pagina', async () => {
    let calls = 0;
    const s = saver(async () => {
      calls += 1;
      return { draftRevision: 2 };
    });
    registerSaver('u:p', s);
    s.load(draftOf([corp('a')]), 1);
    const unsubscribe = s.subscribe(() => undefined);
    s.setReadOnly(true);
    s.edit(draftOf([corp('a', 650)]));
    // proiectul inca deschis: reluarea e a paginii (setReadOnly(false)), nu a registrului
    resumeAllSavers();
    s.flush();
    await s.settled();
    expect(s.currentState).toBe('readonly');
    expect(calls).toBe(0);
    // proiectul parasit (fara componenta), apoi citirea FULL
    unsubscribe();
    resumeAllSavers();
    expect(s.currentState).toBe('dirty');
    s.flush();
    await s.settled();
    expect(calls).toBe(1);
    expect(s.hasUnsaved()).toBe(false);
  });

  it('keepUnsaved: ce s-a scris pe alta pagina se da inapoi doar in sesiunea in care s-a scris; iesirea din cont il uita', () => {
    localStorage.setItem(OWNER_STORAGE_KEY, 'maria');
    keepUnsaved('raspunsuri', { q: 120 });
    expect(keptUnsaved('raspunsuri')).toEqual({ q: 120 });
    expect(keptUnsaved('altceva')).toBeUndefined();
    /* alt membru, intrat in alta fila a aceluiasi browser */
    localStorage.setItem(OWNER_STORAGE_KEY, 'ion');
    expect(keptUnsaved('raspunsuri')).toBeUndefined();
    localStorage.setItem(OWNER_STORAGE_KEY, 'maria');
    clearQuotingMemory();
    expect(keptUnsaved('raspunsuri')).toBeUndefined();
  });

  it('dropSaver: proiectul sters nu mai conteaza la deconectare', () => {
    const s = saver(() => new Promise(() => undefined));
    registerSaver('u:gone', s);
    s.load(draftOf([corp('a')]), 1);
    s.edit(draftOf([corp('a', 650)]));
    dropSaver('u:gone');
    expect(unsavedSummary()).toEqual({ projects: 0, cabinets: 0 });
  });
});
