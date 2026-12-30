import { production } from '@marketplace/pricing';
import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';
import en from '../../../../../../messages/en.json';
import ro from '../../../../../../messages/ro.json';
import { QUESTION_CHAPTERS, QUESTIONS, type QuestionField } from './registry';

// Cheile acestea se compun la rulare din registru (packages/pricing/src/production/questions.ts), deci testul comun al cheilor nu le
// vede: aici fiecare intrebare, camp, optiune si cuvant al corpului de proba are text in romana si in engleza.
type Tree = Record<string, unknown>;
const at = (o: unknown, path: string): unknown => path.split('.').reduce<unknown>((x, k) => (x as Tree | undefined)?.[k], o);
const LANGS = { ro: ro.Quoting, en: en.Quoting } as const;
const missing = (keys: readonly string[]) => Object.entries(LANGS).flatMap(([lang, m]) => keys.filter((k) => { const v = at(m, k); return typeof v !== 'string' || !v.trim(); }).map((k) => `${lang}: ${k}`));
const hasOwn = (path: string) => at(LANGS.ro, path) !== undefined;

const optionKeys = (f: QuestionField): string[] => (f.choices ?? []).map((c) => (hasOwn(`howWeWork.fields.${f.path}.options`) ? `howWeWork.fields.${f.path}.options.${c}` : `howWeWork.bandPlaces.${c}`));

describe('textele intrebarilor', () => {
  it('fiecare intrebare are intrebarea, „de ce conteaza” si numele scurt; fiecare camp, optiune si varianta are cuvintele ei', () => {
    const keys = QUESTIONS.flatMap((q) => [
      ...['ask', 'why', 'short'].map((k) => `howWeWork.q.${q.id}.${k}`),
      ...(q.presets.length ? [...q.presets.map((p) => p.id), 'OWN'].map((id) => `howWeWork.q.${q.id}.presets.${id}`) : []),
      ...q.fields.flatMap((f) => [`howWeWork.fields.${f.path}.label`, ...optionKeys(f)]),
    ]);
    expect(missing(keys)).toEqual([]);
  });

  it('nu raman texte ale unor intrebari sau campuri care nu mai exista', () => {
    const leaves = (o: unknown, end: string, path = ''): string[] => (o && typeof o === 'object' ? (typeof (o as Tree)[end] === 'string' ? [path] : Object.entries(o).flatMap(([k, v]) => leaves(v, end, path ? `${path}.${k}` : k))) : []);
    expect(leaves(ro.Quoting.howWeWork.q, 'ask').sort()).toEqual(QUESTIONS.map((q) => q.id).sort());
    expect(leaves(ro.Quoting.howWeWork.fields, 'label').sort()).toEqual(QUESTIONS.flatMap((q) => q.paths).sort());
    for (const m of [ro, en]) for (const q of QUESTIONS) {
      expect(Object.keys((at(m.Quoting.howWeWork.q, `${q.id}.presets`) as Tree | undefined) ?? {}).sort(), q.id).toEqual((q.presets.length ? [...q.presets.map((p) => p.id), 'OWN'] : []).sort());
    }
  });

  it('capitolele, iesirile, corpurile de proba, codurile de piese si starile au nume', () => {
    expect(missing([
      ...QUESTION_CHAPTERS.map((c) => `howWeWork.chapters.${c}`),
      ...production.QUESTION_OUTPUTS.map((o) => `howWeWork.outputs.${o}`),
      ...production.QUESTION_SAMPLES.map((s) => `howWeWork.samples.${s}`),
      ...production.PART_CODE_KEYS.map((k) => `howWeWork.partCodes.${k}`),
      ...['ANSWERED', 'CHANGED', 'LATER', 'OPEN', 'BRAND', 'CONFIRM', 'OLD'].map((s) => `howWeWork.state.${s}`),
      ...['CHANGED', 'LATER', 'BRAND', 'ALL'].flatMap((f) => [`howWeWork.list.${f}`, `howWeWork.list.empty${f}`]),
      ...['agree', 'save', 'next', 'agreeOnly', 'agreeBrand', 'saveOnly', 'toList'].map((k) => `howWeWork.actions.${k}`),
      ...['EMPTY', 'RANGE', 'TOO_MANY', 'CODE', 'CODE_BAND', 'STEPS', 'THIN_THICK', 'MIN_MAX', 'SCREW_HOLD', 'RANGE_HINGES'].map((k) => `howWeWork.problems.${k}`),
    ])).toEqual([]);
  });

  it('randurile corpului de proba: gaurile, feroneria, locurile si felurile de cant', () => {
    expect(missing([
      ...production.HOLE_PURPOSES.map((h) => `howWeWork.holes.${h}`),
      ...['CONFIRMAT', 'CAM', 'DOWEL', 'SEEN_JOINT', 'RAFIX', 'HINGE', 'RUNNER', 'LEG'].map((k) => `howWeWork.hardware.${k}`),
      ...['FRONT', 'END', 'BACK', 'SIDE', 'HINGE_EDGE'].map((k) => `howWeWork.change.from.${k}`),
      ...['NONE', 'FRONT', 'FRONT_ENDS', 'ENDS_PART', 'TOP', 'TOP_ENDS', 'TOP_ENDS_PART', 'ALL', 'OTHER'].map((k) => `howWeWork.change.bands.${k}`),
      ...production.BOARD_KINDS.map((k) => `production.kinds.${k}`),
    ])).toEqual([]);
  });

  it('„de ce conteaza” e o singura propozitie, iar textele nu spun „implicit”', () => {
    for (const m of [ro, en]) for (const q of QUESTIONS) {
      const why = String(at(m.Quoting.howWeWork.q, `${q.id}.why`));
      expect(why.match(/[.!?](?=\s|$)/g)?.length, `${q.id}: ${why}`).toBe(1);
    }
    expect(JSON.stringify(ro.Quoting.howWeWork)).not.toMatch(/implicit/i);
    expect(JSON.stringify(en.Quoting.howWeWork)).not.toMatch(/default/i);
  });

  it('pluralele romanesti: „un raspuns”, „3 raspunsuri”, „21 de raspunsuri”', () => {
    const t = createTranslator({ locale: 'ro', messages: ro, namespace: 'Quoting.howWeWork' });
    expect([1, 3, 21].map((count) => t('agreeAll.done', { count }).split('.')[0])).toEqual(['Am salvat un răspuns', 'Am salvat 3 răspunsuri', 'Am salvat 21 de răspunsuri']);
    expect(t('chaptersView.first', { done: 4, total: 21 })).toBe('Primul corp: 4 din 21 de răspunsuri');
    expect(t('band.text', { count: 2 })).toContain('Răspunde la 2 întrebări,');
    /* si verbul merge cu numarul */
    const left = (count: number) => t('agreeChapter.left', { count, list: 'x' });
    expect(left(1)).toBe('O întrebare rămâne de răspuns separat, fiindcă ține de o marcă sau trebuie verificată: x.');
    expect([left(3), left(21)].map((s) => s.replace(/^\D*\d+ (de )?întrebări /, ''))).toEqual(Array(2).fill('rămân de răspuns pe rând, fiindcă țin de o marcă sau trebuie verificate: x.'));
    /* desenele trimit numarul gata scris */
    for (const as of [Number, String]) expect([1, 2, 30].map((n) => t('drawings.zoom', { n: as(n) as number }))).toEqual(['mărit o dată', 'mărit de 2 ori', 'mărit de 30 de ori']);
  });

  it('capitolele spun ce lipseste, cu chiar cuvantul de pe rand', () => {
    for (const [locale, messages] of [['ro', ro], ['en', en]] as const) {
      const t = createTranslator({ locale, messages, namespace: 'Quoting.howWeWork' });
      expect(t('chaptersView.restLead', { count: 5 })).toContain(`${locale === 'ro' ? '„' : '“'}${t('state.BRAND')}”`);
      expect(t('state.CONFIRM')).not.toBe(t('state.BRAND'));
    }
  });
});
