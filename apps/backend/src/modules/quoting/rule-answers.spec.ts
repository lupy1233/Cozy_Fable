import { production } from '@marketplace/pricing';
import { productionRulesSchema, QUOTING_LATER_QUESTIONS_MAX, quotingRuleAnswersSchema, type QuotingRuleAnswersInput } from '@marketplace/shared';
import { applyAnswers, keepAnswerGroups } from './rule-answers';

/* docs/23 §11 — raspunsurile firmei peste cele salvate. Ecranul intrebarilor face aceeasi imbinare inainte sa salveze
   (production.applyAnswers), deci amandoua trebuie sa dea acelasi rezultat, iar tot ce trimite el trebuie sa treaca de schema cererii. */
type Rec = Record<string, unknown>;
const body = (b: Partial<QuotingRuleAnswersInput>) => quotingRuleAnswersSchema.parse({ production: {}, ...b });
const STORED = {
  joinery: { frontMm: 45, grid: 'EVEN' },
  hand: { countersinkMm: 10 },
  construction: { fronts: { gapMm: 4 }, drawers: { sideHeightsMm: [60, 200] } },
  lists: { codes: { SIDE_LEFT: 'LAT' } },
  later: ['band-thin', 'fronts-gap'],
};

describe('PATCH: raspunsurile trimise peste cele salvate', () => {
  it('cheie cu cheie, la orice adancime; listele se inlocuiesc intregi; restul ramane', () => {
    const before = structuredClone(STORED);
    const out = applyAnswers(STORED, body({ production: { construction: { fronts: { oneDoorUpToMm: 650 }, drawers: { sideHeightsMm: [90] } }, lists: { codes: { SIDE_RIGHT: 'LAD' } }, machine: { drills: [5, 8] } } }));
    expect(out).toEqual({
      ...STORED,
      construction: { fronts: { gapMm: 4, oneDoorUpToMm: 650 }, drawers: { sideHeightsMm: [90] } },
      lists: { codes: { SIDE_LEFT: 'LAT', SIDE_RIGHT: 'LAD' } },
      machine: { drills: [5, 8] },
    });
    // ce era salvat nu se schimba in memorie
    expect(STORED).toEqual(before);
  });

  it('un raspuns egal cu valoarea de pornire se scrie; „nu facem” (null) e raspuns, nu stergere', () => {
    const out = applyAnswers({}, body({ production: { construction: { fronts: { gapMm: 3 } }, hand: { countersinkMm: null } } }));
    expect(out).toEqual({ construction: { fronts: { gapMm: 3 } }, hand: { countersinkMm: null } });
    expect(applyAnswers(STORED, body({ production: { hand: { countersinkMm: null } } })).hand).toEqual({ countersinkMm: null });
  });

  it('unset sterge doar raspunsul de la cale; grupa ramasa goala dispare; o cale fara raspuns nu face nimic', () => {
    expect(applyAnswers(STORED, body({ unset: ['joinery.grid', 'construction.fronts.gapMm', 'lists.codes.SIDE_LEFT', 'machine.drills'] }))).toEqual({
      joinery: { frontMm: 45 }, hand: STORED.hand, construction: { drawers: { sideHeightsMm: [60, 200] } }, later: STORED.later,
    });
    expect(applyAnswers(STORED, body({ unset: ['construction.legs.kitchenMm', 'shelves.frontMm'] }))).toEqual(STORED);
    // o grupa intreaga, cu calea ei
    expect(applyAnswers(STORED, body({ unset: ['construction.fronts'] })).construction).toEqual({ drawers: { sideHeightsMm: [60, 200] } });
  });

  it('ordinea: raspunsurile, apoi stergerile, apoi lista intreaga a intrebarilor sarite', () => {
    const out = applyAnswers(STORED, body({ production: { joinery: { frontMm: 60 } }, unset: ['joinery.frontMm'], later: ['legs-height'] }));
    expect([out.joinery, out.later]).toEqual([{ grid: 'EVEN' }, ['legs-height']]);
    expect(applyAnswers(STORED, body({ later: [] })).later).toEqual([]);
    expect(applyAnswers(STORED, body({})).later).toEqual(STORED.later);
  });

  it('ce era salvat stricat nu opreste raspunsul nou', () => {
    for (const stored of [null, undefined, 'x', [1], { construction: 'x' }, { construction: { fronts: [1] } }]) {
      expect(applyAnswers(stored, body({ production: { construction: { fronts: { gapMm: 4 } } } }))).toMatchObject({ construction: { fronts: { gapMm: 4 } } });
    }
  });
});

// raspunsurile din grupele vechi le apara If-Match, cerut la PUT cu `production` (quoting-rules.spec.ts)
describe('PUT cu sectiunea production: o grupa noua care lipseste din corp nu se sterge', () => {
  it('grupele noi care lipsesc din corp raman cele salvate; grupele vechi, ca pana acum, se inlocuiesc cu ce s-a trimis', () => {
    expect(keepAnswerGroups({ joinery: { frontMm: 60 } }, STORED)).toEqual({ joinery: { frontMm: 60 }, construction: STORED.construction, lists: STORED.lists, later: STORED.later });
    expect(keepAnswerGroups({}, STORED)).toEqual({ construction: STORED.construction, lists: STORED.lists, later: STORED.later });
  });

  it('o grupa noua trimisa e cea trimisa, si goala: asa se sterge', () => {
    expect(keepAnswerGroups({ construction: { legs: { otherMm: 90 } }, lists: {}, later: [] }, STORED)).toEqual({ construction: { legs: { otherMm: 90 } }, lists: {}, later: [] });
  });

  it('ce nu e obiect trece mai departe neschimbat, la validare', () => {
    for (const sent of [null, 'x', 5, [1]]) expect(keepAnswerGroups(sent, STORED)).toBe(sent);
    expect(keepAnswerGroups({ joinery: {} }, null)).toEqual({ joinery: {} });
  });
});

describe('ecranul intrebarilor si serverul (docs/23 §11)', () => {
  const { QUESTIONS, agreeAll, answerBody, firmRules, laterBody } = production;
  const firms: [string, Rec][] = [['firma noua', {}], ['cu raspunsuri', STORED], ['cu toate intrebarile sarite', { later: QUESTIONS.map((q) => q.id) }]];
  /** corpul trimis trece de schema, iar serverul salveaza exact ce arata ecranul; ce iese e o sectiune buna */
  const saved = (stored: Rec, sent: production.AnswersBody): Rec => {
    const out = applyAnswers(stored, quotingRuleAnswersSchema.parse(JSON.parse(JSON.stringify(sent))));
    expect(out).toEqual(production.applyAnswers(stored, sent));
    expect(productionRulesSchema.parse(out)).toEqual(out);
    return out;
  };

  it('fiecare intrebare: raspunsul propus si „Nu stiu acum” se pot salva', () => {
    for (const [name, stored] of firms) {
      const firm = firmRules(stored);
      for (const q of QUESTIONS) {
        const answered = saved(stored, answerBody(firm, q));
        expect([name, q.id, production.questionState(firmRules(answered), q)]).toEqual([name, q.id, 'ANSWERED']);
        expect([name, q.id, (saved(stored, laterBody(firm, q)).later as string[]).includes(q.id)]).toEqual([name, q.id, true]);
      }
    }
  });

  it('variantele gata facute si „toate raspunsurile propuse sunt ale noastre” se pot salva', () => {
    for (const q of QUESTIONS) for (const preset of q.presets) {
      const firm = firmRules(STORED);
      saved(STORED, answerBody(firm, q, production.readWith(firm, preset.values)));
    }
    for (const [name, stored] of firms) {
      const { body: sent, left } = agreeAll(firmRules(stored));
      const all = firmRules(saved(stored, sent));
      expect([name, left, production.questionProgress(all, QUESTIONS).open]).toEqual([name, [], 0]);
    }
  });

  it('toate intrebarile sarite deodata incap in lista', () => {
    expect(QUESTIONS.length).toBeLessThanOrEqual(QUOTING_LATER_QUESTIONS_MAX);
    expect(body({ later: QUESTIONS.map((q) => q.id) }).later).toHaveLength(QUESTIONS.length);
  });
});
