'use client';

import { useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { afterCatalogChange, QUOTING_SETTINGS_KEYS } from '@/hooks/use-quoting-settings';
import { api, ApiError } from '@/lib/api';
import type { QuotingRulesDto, RuleSectionsDto } from '@/lib/quoting/types';
import { firmRules, sameAnswer, type AnswersBody, type FirmRules } from './registry';

const RULES = QUOTING_SETTINGS_KEYS.rules;

export const rulesOf = (d: QuotingRulesDto): FirmRules => firmRules(d.sections.production, d.sections.advanced);
/** regulile dupa care se lucreaza sunt altele: preturile, gaurile si fisierele de pe celelalte pagini se refac. Un raspuns confirmat
    asa cum era completat nu schimba nimic, in afara de gaurile legate de o marca, care pornesc abia atunci */
export const worksDifferently = (before: FirmRules, after: FirmRules): boolean => !sameAnswer([before.construction, before.rules], [after.construction, after.rules]);

/** altcineva a schimbat regulile de cand le-a vazut omul: nu s-a salvat nimic, iar regulile sunt deja citite din nou */
export const isChangedMeanwhile = (e: unknown): boolean => e instanceof ApiError && e.code === 'CONCURRENT_MODIFICATION';
/** serverul primeste cel mult cateva zeci de salvari pe minut de la un om; nu s-a salvat nimic, dar se poate incerca iar */
export const isTooOften = (e: unknown): boolean => e instanceof ApiError && e.code === 'RATE_LIMITED';

interface RulesWrite<T> {
  body: T;
  /** regulile de pe ecran, cele din care a iesit `body` */
  seen: QuotingRulesDto;
}
function useRulesWrite<T>(method: 'PATCH' | 'PUT', path: string, renew: (qc: QueryClient, before: QuotingRulesDto | undefined, after: QuotingRulesDto) => void) {
  const qc = useQueryClient();
  return useMutation({
    /* fara semnal cererea pleaca si pica pe loc: omul afla de ce, iar raspunsul ramane scris. Altfel ar astepta retea, cu pagina oprita */
    networkMode: 'always',
    mutationFn: ({ body, seen }: RulesWrite<T>) => api<QuotingRulesDto>(path, { method, headers: { 'If-Match': seen.updatedAt ?? 'none' }, body: JSON.stringify(body) }),
    onSuccess: async (data) => {
      const before = qc.getQueryData<QuotingRulesDto>(RULES);
      // o citire pornita inainte de salvare ar aduce inapoi regulile de dinainte
      await qc.cancelQueries({ queryKey: RULES });
      qc.setQueryData(RULES, data);
      renew(qc, before, data);
    },
    onError: async (e) => {
      if (isChangedMeanwhile(e)) await qc.refetchQueries({ queryKey: RULES });
    },
  });
}

// Raspunsurile se salveaza unul cate unul: serverul le imbina cheie cu cheie peste cele salvate, deci doi oameni pe capitole
// diferite nu isi sterg raspunsurile. Confirmarea unei valori de pornire nu schimba nimic in proiecte, deci nu le recalculeaza.
export const useRuleAnswers = () => useRulesWrite<AnswersBody>('PATCH', '/quoting/rules/answers', (qc, before, after) => { if (!before || worksDifferently(rulesOf(before), rulesOf(after))) afterCatalogChange(qc); });
/** sectiuni intregi, din pagina regulilor: serverul le inlocuieste, deci versiunea din care s-au umplut conteaza si mai mult */
export const useRuleSections = () => useRulesWrite<Partial<RuleSectionsDto>>('PUT', '/quoting/rules', (qc) => afterCatalogChange(qc));
