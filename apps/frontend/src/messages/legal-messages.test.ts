import { describe, expect, it } from 'vitest';
import en from './en.json';
import ro from './ro.json';
import {
  COOKIES_SECTIONS,
  COOKIES_SUMMARY,
  FIRM_RULES_SECTIONS,
  FIRM_RULES_SUMMARY,
  FIRM_TERMS_SECTIONS,
  FIRM_TERMS_SUMMARY,
  PRIVACY_SECTIONS,
  PRIVACY_SUMMARY,
  TERMS_SECTIONS,
  TERMS_SUMMARY,
} from '../app/[locale]/_components/legal-sections';

// E-admin-platform-2: textele juridice nu mai au placeholdere, ambele limbi au aceleasi chei
// si singurele argumente ICU din corpul Termenilor/Politicii sunt {operator} si {contactEmail}.
type Tree = { [k: string]: string | Tree };

const flatten = (o: Tree, prefix = ''): string[] =>
  Object.entries(o).flatMap(([k, v]) => (typeof v === 'string' ? [prefix + k] : flatten(v, `${prefix}${k}.`)));

const strings = (o: Tree): string[] =>
  Object.values(o).flatMap((v) => (typeof v === 'string' ? [v] : strings(v)));

const locales = { ro: ro as unknown as Record<string, Tree>, en: en as unknown as Record<string, Tree> };

describe('texte juridice', () => {
  it.each(Object.entries(locales))('%s: niciun placeholder [CUI]/[ADRESA]/[DENUMIRE]/[EMAIL]', (_l, messages) => {
    const bad = strings(messages as unknown as Tree).filter((s) => /\[(CUI|ADRES|DENUMIRE|EMAIL)[^\]]*\]/.test(s));
    expect(bad).toEqual([]);
  });

  // 2026-12-04: Termeni pentru clienti, Termeni pentru firme, Politica de confidentialitate si
  // Politica de cookie-uri — aceleasi garantii pentru toate cele patru documente.
  const documents = [
    ['terms', TERMS_SECTIONS],
    ['firmTerms', FIRM_TERMS_SECTIONS],
    ['privacy', PRIVACY_SECTIONS],
    ['cookies', COOKIES_SECTIONS],
  ] as const;

  it.each(Object.entries(locales))('%s: fiecare sectiune are h si b', (_l, messages) => {
    const legal = messages.Legal as unknown as Record<string, { title: unknown; sections: Tree }>;
    for (const [doc, sections] of documents) {
      expect(typeof legal[doc].title).toBe('string');
      for (const key of sections) {
        expect(typeof (legal[doc].sections[key] as Tree)?.h, `${doc}.${key}.h`).toBe('string');
        expect(typeof (legal[doc].sections[key] as Tree)?.b, `${doc}.${key}.b`).toBe('string');
      }
      expect(Object.keys(legal[doc].sections)).toHaveLength(sections.length);
    }
  });

  // trimiterile din text („sectiunea 12”, „potrivit sectiunii 14”) se bazeaza pe aceasta numerotare
  it.each(Object.entries(locales))('%s: sectiunile Termenilor si ale Politicii de cookie-uri sunt numerotate in ordine', (_l, messages) => {
    const legal = messages.Legal as unknown as Record<string, { sections: Record<string, { h: string }> }>;
    for (const [doc, sections] of documents) {
      if (doc === 'privacy') continue;
      sections.forEach((key, i) => {
        expect(legal[doc].sections[key].h.startsWith(`${i + 1}. `), `${doc}.${key}: ${legal[doc].sections[key].h}`).toBe(true);
      });
    }
  });

  it('textele juridice, navigarea si metadatele au aceleasi chei in RO si EN', () => {
    for (const ns of ['Legal', 'LegalAcceptance', 'CookieConsent', 'Nav'] as const) {
      expect(flatten(locales.ro[ns]).sort()).toEqual(flatten(locales.en[ns]).sort());
    }
    const pages = (m: Record<string, Tree>) => (m.Meta as unknown as { pages: Tree }).pages;
    expect(flatten(pages(locales.ro)).sort()).toEqual(flatten(pages(locales.en)).sort());
    for (const page of ['terms', 'firmTerms', 'privacy', 'cookies', 'firmRules']) {
      expect(typeof (pages(locales.ro)[page] as Tree)?.title).toBe('string');
      expect(typeof (pages(locales.ro)[page] as Tree)?.description).toBe('string');
    }
  });

  it.each(Object.entries(locales))('%s: argumentele ICU din corpul Termenilor/Politicilor sunt doar operator/contactEmail', (_l, messages) => {
    const legal = messages.Legal as unknown as Record<string, { sections: Tree }>;
    const allowed = new Set(['operator', 'contactEmail']);
    for (const [doc] of documents) {
      for (const text of strings(legal[doc].sections)) {
        for (const m of text.matchAll(/\{(\w+)\}/g)) expect(allowed.has(m[1]), `${doc}: {${m[1]}}`).toBe(true);
        // in documentele noi: paranteze unghiulare sau apostrof drept ar strica analiza ICU / a tagurilor
        if (doc !== 'privacy') expect(text, doc).not.toMatch(/[<>']/);
      }
    }
  });

  it.each(Object.entries(locales))('%s: textele noi spun „firma”, nu „atelier”', (_l, messages) => {
    const legal = messages.Legal as unknown as Record<string, Tree>;
    const texts = [
      ...strings(legal.terms),
      ...strings(legal.firmTerms),
      ...strings(legal.cookies),
      ...strings(messages.CookieConsent as Tree),
    ];
    for (const text of texts) expect(text).not.toMatch(/atelier|workshop/i);
  });

  // dialogul de re-acceptare si bifa de la inregistrare trimit firmele la documentele lor
  it.each(Object.entries(locales))('%s: variantele pentru firme au linkurile catre Termeni, Reguli si Politica', (_l, messages) => {
    const acceptance = messages.LegalAcceptance as unknown as { body: string; bodyCompany: string };
    const auth = messages.Auth as unknown as { termsLabel: string; termsLabelCompany: string };
    for (const text of [acceptance.body, auth.termsLabel]) {
      expect(text).toMatch(/<terms>.+<\/terms>/);
      expect(text).toMatch(/<privacy>.+<\/privacy>/);
      expect(text).not.toContain('<rules>');
    }
    for (const text of [acceptance.bodyCompany, auth.termsLabelCompany]) {
      expect(text).toMatch(/<terms>.+<\/terms>/);
      expect(text).toMatch(/<rules>.+<\/rules>/);
      expect(text).toMatch(/<privacy>.+<\/privacy>/);
    }
  });

  // E-company-9: "Reguli pentru firme" — aceleasi garantii ca Termenii + argumente ICU pe allowlist.
  it.each(Object.entries(locales))('%s: Legal.firmRules are fiecare sectiune cu h si b (+ cazurile speciale)', (_l, messages) => {
    const rules = (messages.Legal as unknown as { firmRules: { sections: Tree } }).firmRules;
    for (const key of FIRM_RULES_SECTIONS) {
      const sec = rules.sections[key] as Tree;
      expect(typeof sec?.h).toBe('string');
      expect(typeof sec?.b).toBe('string');
    }
    const pen = rules.sections.penalties as Tree;
    expect(typeof (pen.items as Tree).SLA_MISS).toBe('string');
    expect(typeof (pen.items as Tree).VOLUNTARY_WITHDRAWAL).toBe('string');
    expect(typeof pen.after).toBe('string');
    expect(typeof (rules.sections.trial as Tree).bOff).toBe('string');
    // E-admin-platform-10: regula de preluare dupa prima oferta, in ambele variante
    expect(typeof (rules.sections.credits as Tree).afterOfferClosed).toBe('string');
    expect(typeof (rules.sections.credits as Tree).afterOfferOpen).toBe('string');
    // E-company-3: cand se vad contactele clientului, ambele politici + pragul dupa livrare
    const wd = rules.sections.withdrawals as Tree;
    expect(typeof wd.contactsOnClaim).toBe('string');
    expect(typeof wd.contactsAfterGrace).toBe('string');
    expect(typeof wd.contactsRetention).toBe('string');
    // D-OR-34: „Vezi datele acum” (aratate doar cu AFTER_GRACE)
    for (const key of ['freeException', 'lateException', 'revealNow', 'contactPerson']) expect(typeof wd[key]).toBe('string');
    expect(Object.keys(rules.sections)).toHaveLength(FIRM_RULES_SECTIONS.length);
  });

  it.each(Object.entries(locales))('%s: argumentele ICU din Legal.firmRules sunt pe allowlist', (_l, messages) => {
    const allowed = new Set([
      'reapplyMonths', 'plan', 'durationDays', 'bonusCredits', 'maxClaims', 'assignMinutes', 'autoCompleteDays',
      'small', 'medium', 'large', 'clarificationDays', 'graceHours', 'slaMissPoints', 'graceMinutes',
      'withdrawalPoints', 'unresponsiveHours', 'points', 'windowDays', 'threshold', 'months', 'contactEmail',
      // E-company-3: pragul de retentie dupa livrare (sections.withdrawals.contactsRetention)
      'days',
      // E-company-21: intervalul costului unei preluari (sections.credits.costRange / costMin)
      'min', 'max',
      // i3 (etapa 12): termenele fara repetitii si consecintele fara „0 puncte” (calculate in componenta)
      'terms', 'slaMiss', 'withdrawalLate',
      // D-OR-34: exceptia „Vezi datele acum” (gol cu ON_CLAIM)
      'freeException', 'lateException',
      // unitatile de plural primesc doar {n}
      'n',
    ]);
    const rules = (messages.Legal as unknown as { firmRules: Tree }).firmRules;
    for (const text of strings(rules)) {
      // doar argumentele de nivel superior: `{nume}` sau `{nume,` (in interiorul cazurilor de plural nu exista alte argumente)
      for (const m of text.matchAll(/(?:^|[^{])\{(\w+)\s*[},]/g)) expect(allowed.has(m[1])).toBe(true);
    }
  });

  // Design 2026-11: cardul „Pe scurt” — text nou, in afara lui `sections` (numarul de sectiuni ramane cel de mai sus).
  it.each(Object.entries(locales))('%s: cardul „Pe scurt” are fiecare rand, pe toate paginile', (_l, messages) => {
    const legal = messages.Legal as unknown as {
      toc: unknown;
      summary: Tree;
      terms: { summary: Tree };
      firmTerms: { summary: Tree };
      privacy: { summary: Tree };
      cookies: { summary: Tree };
      firmRules: { summary: { title: unknown; rows: Tree; values: Tree } };
    };
    expect(typeof legal.toc).toBe('string');
    expect(typeof legal.summary.title).toBe('string');
    expect(typeof legal.summary.note).toBe('string');
    for (const key of TERMS_SUMMARY) expect(typeof legal.terms.summary[key]).toBe('string');
    for (const key of FIRM_TERMS_SUMMARY) expect(typeof legal.firmTerms.summary[key]).toBe('string');
    for (const key of PRIVACY_SUMMARY) expect(typeof legal.privacy.summary[key]).toBe('string');
    for (const key of COOKIES_SUMMARY) expect(typeof legal.cookies.summary[key]).toBe('string');
    expect(Object.keys(legal.terms.summary)).toHaveLength(TERMS_SUMMARY.length);
    expect(Object.keys(legal.firmTerms.summary)).toHaveLength(FIRM_TERMS_SUMMARY.length);
    expect(Object.keys(legal.privacy.summary)).toHaveLength(PRIVACY_SUMMARY.length);
    expect(Object.keys(legal.cookies.summary)).toHaveLength(COOKIES_SUMMARY.length);
    expect(typeof legal.firmRules.summary.title).toBe('string');
    for (const key of FIRM_RULES_SUMMARY) expect(typeof legal.firmRules.summary.rows[key]).toBe('string');
    expect(Object.keys(legal.firmRules.summary.rows)).toHaveLength(FIRM_RULES_SUMMARY.length);
    for (const key of ['freeWithdrawal', 'pointsAndCredits', 'creditsConsumed', 'suspension', 'reapply']) {
      expect(typeof legal.firmRules.summary.values[key]).toBe('string');
    }
  });

  it.each(Object.entries(locales))('%s: rezumatul Termenilor/Politicilor nu are argumente ICU', (_l, messages) => {
    const legal = messages.Legal as unknown as Record<string, { summary: Tree }>;
    for (const doc of ['terms', 'firmTerms', 'privacy', 'cookies']) {
      for (const text of strings(legal[doc].summary)) expect(text).not.toMatch(/[{}]/);
    }
  });

  // cifrele din rezumatul Regulilor pentru firme vin doar din argumente (aceleasi ca in text), niciodata scrise de mana
  it.each(Object.entries(locales))('%s: rezumatul Regulilor pentru firme nu are cifre scrise de mana', (_l, messages) => {
    const rules = (messages.Legal as unknown as { firmRules: { summary: Tree } }).firmRules;
    for (const text of strings(rules.summary)) expect(text).not.toMatch(/\d/);
  });
});
