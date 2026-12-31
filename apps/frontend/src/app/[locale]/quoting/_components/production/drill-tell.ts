import { production } from '@marketplace/pricing';
import { useTranslations } from 'next-intl';
import { holeRuns } from '@/lib/quoting/drill-steps';
import { useMeasuredFrom, useMm } from './player-parts';

// docs/23 — ce trebuie stiut la o grupa de gauri, in cuvinte. Sfaturile si numerele lor vin din motor (production/work.ts),
// aceleasi ca pe fisa tiparita; aici se aleg doar propozitiile scurte de pe ecran.

export type Work = production.WorkStep;

/** sfaturile grupei, cel care nu se mai poate repara primul. Opritorul si proba pe un rest sunt acelasi gest: o propozitie */
export function useTell(): (work: Work | null) => string[] {
  const t = useTranslations('Quoting.production.drill.tell');
  const mm = useMm();
  return (work) => {
    const notes = new Map((work?.notes ?? []).map((n) => [n.kind, n]));
    const only = notes.get('ONLY_THIS_PART');
    const stop = notes.get('STOP_COLLAR');
    const sink = notes.get('COUNTERSINK');
    const scrap = notes.has('TRY_ON_SCRAP');
    return [
      only?.kind === 'ONLY_THIS_PART' && t('ONLY_THIS_PART', { pair: only.pair }),
      stop?.kind === 'STOP_COLLAR' ? t(scrap ? 'STOP_AND_TRY' : 'STOP_COLLAR', { left: stop.left }) : scrap && t('TRY_ON_SCRAP'),
      sink?.kind === 'COUNTERSINK' && t(`COUNTERSINK.${sink.head}`, { d: mm(sink.d) }),
      notes.has('SCRAP_UNDER') && t('SCRAP_UNDER'),
      notes.has('KEEP_SQUARE') && t('KEEP_SQUARE'),
    ].filter((x): x is string => typeof x === 'string');
  };
}

/** peste atatea gauri pe un rand, cine asculta afla capetele si pasul, nu fiecare cota */
const SAY_ALL = 8;

/** unde vin gaurile grupei, pentru cine nu vede ecranul: „X, de la muchia din FAȚĂ: 37. Y, de la muchia de JOS: 9, 333, 2131.”
    Aceleasi cuvinte si aceleasi cote ca pe card */
export function useSpokenPlaces(): (work: Work | null) => string[] {
  const t = useTranslations('Quoting.production.drill');
  const mm = useMm();
  const from = useMeasuredFrom();
  const list = (sizes: string[]) => sizes.join(sizes.some((s) => s.includes(',')) ? '; ' : ', ');
  const sizes = (values: readonly number[]): string => {
    if (values.length <= SAY_ALL) return list(values.map(mm));
    const runs = holeRuns(values);
    const rows = runs.filter((r) => r.step !== null);
    const run = (step: number) => t('run', { step: mm(step) });
    // sirurile la fel: pasul lor se spune o data, la urma
    const every = rows.length > 1 && rows.every((r) => r.n === rows[0].n && r.step === rows[0].step) ? rows[0] : null;
    const said = runs.map((r) => (r.step === null ? mm(r.from) : `${t('span', { from: mm(r.from), to: mm(r.to) })}${every ? '' : `, ${run(r.step)}`}`));
    return [...said, ...(every ? [t('each', { what: `${t('count', { n: every.n })}, ${run(every.step!)}` })] : [])].join('; ');
  };
  return (work) =>
    (work?.lines ?? []).map((l) => {
      const middle = l.axis === 'Z' && l.at.every((z) => work!.heights.some((h) => h.middle && h.mm === z));
      return `${from(l.axis, work)}: ${list(l.at.map(mm))}${middle ? `, ${t('middle')}` : ''}. ${from(l.along, work)}: ${sizes(l.values)}.`;
    });
}

/** sfaturile unui program intreg: o propozitie o data, cu semnele grupelor la care e valabila; cele de felul cum tii masina, fara semne */
export function useProgramTell(): (work: readonly Work[]) => { text: string; marks: string[] }[] {
  const tell = useTell();
  return (work) => {
    const said = new Map<string, string[]>();
    for (const general of [false, true]) {
      for (const w of work) {
        for (const text of tell({ ...w, notes: w.notes.filter((n) => production.isGeneralNote(n.kind) === general) })) said.set(text, [...(said.get(text) ?? []), ...(general ? [] : [w.mark])]);
      }
    }
    return [...said].map(([text, marks]) => ({ text, marks }));
  };
}
