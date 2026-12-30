'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useMemo } from 'react';
import { numberText } from '../../../_components/settings-fields';
import { fieldsNow, readWith, sameAnswer, toShown, usedNow, type FirmRules, type Question, type QuestionField, type ReadAnswer, type RuleKey } from './registry';

type Preset = Question['presets'][number];
/** varianta gata facuta care se potriveste cu valorile de acum */
export const presetOf = (q: Question, read: ReadAnswer): Preset | undefined => q.presets.find((p) => Object.entries(p.values).every(([path, v]) => sameAnswer(read(path as RuleKey), v)));

/* optiunile sunt propozitii scurte; intr-un rand cu „Laterale: …” continua fraza. Ø, cifrele si marcile raman */
const lower = (s: string, locale: string): string => (/^[A-ZĂÂÎȘȚ]([a-zăâîșț\s]|$)/.test(s) && !/^(Blum|Häfele)/.test(s) ? s.charAt(0).toLocaleLowerCase(locale) + s.slice(1) : s);

/* alegerea de care tin celelalte cote ale intrebarii: numele ei ar repeta titlul („Polita fixa: Prinderea: …”) */
const LEAD = new Set<RuleKey>(['construction.joints.screw', 'joinery.seen', 'joinery.fixedShelf', 'joinery.boxJoint', 'hinges.screwPattern', 'legs.holes', 'runners.ball', 'runners.box']);

/** raspunsurile in cuvinte: la fel in capitole, in lista, in ferestre si langa intrebare */
export function useAnswerText() {
  const t = useTranslations('Quoting.howWeWork');
  const locale = useLocale();
  return useMemo(() => {
    const amount = (n: number, unit: QuestionField['unit']) => (unit ? t(`value.${unit}`, { value: numberText(n, locale) }) : numberText(n, locale));
    /* cantul are aceleasi patru variante pe toate piesele, in afara de cutia sertarului */
    const option = (path: RuleKey, value: string) => (t.has(`fields.${path}.options.${value}`) ? t(`fields.${path}.options.${value}`) : t(`bandPlaces.${value}`));
    /* „Da / Nu”, daca intrebarea nu are cuvintele ei */
    const yesNo = (path: RuleKey, value: boolean) => (t.has(`fields.${path}.options.${value}`) ? t(`fields.${path}.options.${value}`) : t(value ? 'yes' : 'no'));
    const field = (f: QuestionField, value: unknown, read: ReadAnswer): string => {
      switch (f.kind) {
        case 'NUMBER': return typeof value === 'number' ? amount(toShown(f, value, read), f.unit) : String(value ?? '');
        case 'SWITCH': return lower(yesNo(f.path, !!value), locale);
        case 'CHOICE': return lower(option(f.path, String(value)), locale);
        case 'NUMBERS': return Array.isArray(value) ? t('value.MM', { value: value.map((n) => numberText(Number(n), locale)).join(' · ') }) : '';
        case 'HINGES': return Array.isArray(value)
          ? (value as { maxHeightMm: number | null; hinges: number }[]).map((r) => (r.maxHeightMm === null ? t('value.above', { n: r.hinges }) : t('value.upTo', { mm: numberText(r.maxHeightMm, locale), n: r.hinges }))).join(' · ')
          : '';
        case 'CODES': { const codes = Object.values((value ?? {}) as Record<string, string>); return codes.length > 4 ? t('value.codes', { list: codes.slice(0, 4).join(', '), count: codes.length - 4 }) : codes.join(', '); }
        default: return String(value ?? '');
      }
    };
    const label = (path: RuleKey) => t(`fields.${path}.label`);
    const preset = (q: Question, id: string) => t(`q.${q.id}.presets.${id}`);
    return {
      amount, option, yesNo, field, label, preset,
      short: (q: Question) => t(`q.${q.id}.short`),
      ask: (q: Question) => t(`q.${q.id}.ask`),
      /** raspunsul intreg al unei intrebari, intr-un rand */
      answer(q: Question, read: ReadAnswer): string {
        const ready = presetOf(q, read), fields = fieldsNow(q, read);
        if (ready) return lower(preset(q, ready.id), locale);
        return fields.map((f) => { const value = field(f, read(f.path), read); return fields.length === 1 || LEAD.has(f.path) ? value : t('value.pair', { label: label(f.path), value }); }).join(' · ');
      },
      /** dupa ce se lucreaza acum si, cand e altceva, ce propune intrebarea: gaurile legate de o marca nu se dau pana nu raspunde firma */
      now(firm: FirmRules, q: Question): { value: string; suggested: string | null } {
        const used = usedNow(firm, q), shown = this.answer(q, readWith(firm));
        return used ? { value: used.off ? t('value.notDrilled') : this.answer(q, used.read), suggested: shown } : { value: shown, suggested: null };
      },
      /** „Laterale: stau pe fund” */
      line(firm: FirmRules, q: Question): string { return t('value.pair', { label: t(`q.${q.id}.short`), value: this.answer(q, readWith(firm)) }); },
    };
  }, [t, locale]);
}
export type AnswerText = ReturnType<typeof useAnswerText>;
