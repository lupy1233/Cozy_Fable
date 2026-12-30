/* Limitele stranse ale valorilor noi (docs/23 §11): cand rules.ts are tabelul lor, intrebarile il iau singure, iar o cota salvata de
   dinainte se arata asa cum e, pana cand firma salveaza alt raspuns. Tabelul de aici e inventat, iar datele nu trec prin server: acolo
   o cota veche e adusa inauntrul limitelor inca de la citire (withinLimits). */
import { describe, expect, it, vi } from 'vitest';
import { agreeAll, answerBody, answerProblem, applyAnswers, fieldsNow, firmRules, inputLimits, outgrown, questionById, questionProblems, questionState, readWith, shownValue } from '../src/production/questions';
import { PRODUCTION_RULE_LIMITS } from '../src/production/rules';

vi.mock('../src/production/rules', async (original) => ({ ...(await original<typeof import('../src/production/rules')>()), PRODUCTION_INPUT_LIMITS: { 'legs.depthMm': [8, 13] } }));

describe('doua tabele de limite', () => {
  const q = questionById('legs.holes')!, depth = 'legs.depthMm', saved = firmRules({ legs: { holes: 'AXILO_PRESS', depthMm: 15 } });
  it('ce se scrie acum trece prin tabelul strans; ce nu e in el ramane la cel larg', () => {
    expect(inputLimits(depth)).toEqual([8, 13]);
    expect(inputLimits('joinery.rafixDepthMm')).toBe(PRODUCTION_RULE_LIMITS['joinery.rafixDepthMm']);
    const field = fieldsNow(q, readWith(saved)).find((f) => f.path === depth)!;
    expect([field.limits, answerProblem(field, 15), answerProblem(field, 13)]).toEqual([[8, 13], 'RANGE', null]);
  });
  it('cota salvata de dinainte se arata si se foloseste asa cum e; se cere alta doar cand se salveaza intrebarea', () => {
    expect([shownValue(saved, depth), saved.rules.legs.depthMm, questionState(saved, q)]).toEqual([15, 15, 'ANSWERED']);
    expect(outgrown(saved, q).map((f) => f.path)).toEqual([depth]);
    expect(questionProblems(q, readWith(saved))).toEqual({ [depth]: 'RANGE' });
    /* „toate raspunsurile propuse” nu atinge ce a scris firma */
    expect(agreeAll(saved).body.production).not.toHaveProperty('legs.depthMm');
    const fixed = firmRules(applyAnswers(saved.stored, answerBody(saved, q, readWith(saved, { [depth]: 12 }))));
    expect([shownValue(fixed, depth), outgrown(fixed, q)]).toEqual([12, []]);
  });
});
