import { productionRulesSchema, type QuotingRuleAnswersInput } from '@marketplace/shared';
import { z } from 'zod';

/* docs/23 §11 — raspunsurile firmei din sectiunea `production` a regulilor: cheia prezenta = raspuns dat, chiar si egal cu valoarea de
   pornire. Obiectele se fac din perechi, niciodata prin `o[cheie] = …` cu o cheie venita din cerere. */
type Rec = Record<string, unknown>;
const isObject = (v: unknown): v is Rec => !!v && typeof v === 'object' && !Array.isArray(v);
const has = (o: Rec, key: string): boolean => Object.prototype.hasOwnProperty.call(o, key);

/* burghiele masinii: un diametru iesit din limite nu devine altul, ci lipseste */
const DRILL_LISTS: readonly string[] = ['drills', 'edgeDrills'];
const inner = (s: z.ZodTypeAny): z.ZodTypeAny => (s instanceof z.ZodOptional || s instanceof z.ZodNullable ? inner(s.unwrap() as z.ZodTypeAny) : s);
/* undefined = nu a ramas nimic din lista, deci cheia lipseste, ca la o firma care nu a raspuns */
function fit(schema: z.ZodTypeAny, value: unknown, key = ''): unknown {
  const s = inner(schema);
  if (s instanceof z.ZodNumber && typeof value === 'number') return Math.min(s.maxValue ?? value, Math.max(s.minValue ?? value, value));
  if (s instanceof z.ZodArray && Array.isArray(value)) {
    const next = value.map((v) => fit(s.element as z.ZodTypeAny, v));
    if (next.every((v, i) => v === value[i])) return value;
    const kept = DRILL_LISTS.includes(key) ? value.filter((v, i) => v === next[i]) : next;
    return kept.length ? kept : undefined;
  }
  if (s instanceof z.ZodObject && isObject(value)) {
    const shape = s.shape as Record<string, z.ZodTypeAny>;
    const next = Object.entries(value).map(([k, v]): [string, unknown] => [k, has(shape, k) ? fit(shape[k], v, k) : v]);
    return next.every(([k, v]) => v === value[k]) ? value : Object.fromEntries(next.filter(([, v]) => v !== undefined));
  }
  return value;
}
/** Sectiunea salvata, cu numerele aduse in limitele de scris de azi. Ele se pot strange intre timp, iar la salvare regulile se verifica
    intregi: un singur numar vechi ar opri orice alt raspuns. Ce incape deja iese neatins, chiar acelasi obiect. Doar regulile vii ale
    firmei trec pe aici; o versiune inghetata ramane cu numerele ei */
export const withinLimits = (stored: Rec): Rec => fit(productionRulesSchema, stored) as Rec;

/** grupele pe care o fila deschisa dinaintea ecranului de intrebari nu le stie */
const ANSWER_GROUPS = ['construction', 'lists', 'machine', 'later'] as const;

/** PUT inlocuieste sectiunea intreaga, dar o grupa noua care lipseste din corp ramane cea salvata: lipsa ei nu inseamna stergere.
    Se sterge doar trimisa goala ({} sau []) */
export function keepAnswerGroups(sent: unknown, stored: unknown): unknown {
  if (!isObject(sent) || !isObject(stored)) return sent;
  return { ...Object.fromEntries(ANSWER_GROUPS.filter((g) => has(stored, g)).map((g) => [g, stored[g]])), ...sent };
}

/** cheie cu cheie; listele si valorile se inlocuiesc intregi */
function merge(stored: unknown, sent: Rec): Rec {
  const base = isObject(stored) ? stored : {};
  return { ...base, ...Object.fromEntries(Object.entries(sent).map(([k, v]) => [k, isObject(v) ? merge(has(base, k) ? base[k] : undefined, v) : v])) };
}

/** fara regula de la cale; grupa ramasa goala dispare si ea */
function without(o: Rec, [key, ...rest]: string[]): Rec {
  if (!has(o, key)) return o;
  const value = o[key];
  const inner = rest.length && isObject(value) ? without(value, rest) : {};
  const others = Object.entries(o).filter(([k]) => k !== key);
  return Object.fromEntries(Object.keys(inner).length ? [...others, [key, inner]] : others);
}

/** PATCH: raspunsurile trimise peste cele salvate, apoi cele sterse, apoi lista intreaga a intrebarilor sarite */
export function applyAnswers(stored: unknown, { production, unset = [], later }: QuotingRuleAnswersInput): Rec {
  const answers = unset.reduce((o, path) => without(o, path.split('.')), merge(stored, production));
  return later ? { ...answers, later } : answers;
}
