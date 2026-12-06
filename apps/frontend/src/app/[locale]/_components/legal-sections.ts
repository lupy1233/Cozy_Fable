// E-admin-platform-2: ordinea sectiunilor din Legal.* (h + b in messages), comuna paginilor si testului de paritate.
// 2026-12-04: Termenii s-au despartit in doua documente — pentru clienti (/terms) si pentru firme (/terms/firms).

// Ruta Termenilor pentru firme. NU sub /company: robots.ts blocheaza acel prefix.
export const FIRM_TERMS_PATH = '/terms/firms';
export const COOKIES_PATH = '/cookies';

// Legal.terms.sections — Termeni si conditii pentru clienti
export const TERMS_SECTIONS = [
  'intro',
  'service',
  'account',
  'requests',
  'offers',
  'completion',
  'reviews',
  'messages',
  'conduct',
  'content',
  'liability',
  'suspension',
  'changes',
  'complaints',
  'law',
] as const;

// Legal.firmTerms.sections — Termeni si conditii pentru firme (contract B2B; valorile in vigoare
// raman in Legal.firmRules, pagina /firm-rules).
export const FIRM_TERMS_SECTIONS = [
  'intro',
  'eligibility',
  'service',
  'fees',
  'claims',
  'clients',
  'data',
  'conduct',
  'content',
  'ranking',
  'restrictions',
  'termination',
  'liability',
  'changes',
  'complaints',
] as const;

export const PRIVACY_SECTIONS = [
  'intro',
  'data',
  'usage',
  'marketing',
  'sharing',
  'transfers',
  'rights',
  'retention',
  'cookies',
  'contact',
] as const;

// Legal.cookies.sections — Politica de cookie-uri (/cookies). Tabelele de sub sectiuni vin din cookie-inventory.ts.
export const COOKIES_SECTIONS = [
  'intro',
  'necessary',
  'storage',
  'statistics',
  'marketing',
  'thirdParty',
  'manage',
  'changes',
] as const;

// E-company-9: ordinea sectiunilor din Legal.firmRules.sections (pagina /firm-rules + testul de paritate).
export const FIRM_RULES_SECTIONS = [
  'verification',
  'trial',
  'credits',
  'settlement',
  'sla',
  'withdrawals',
  'penalties',
  'suspension',
  'changes',
] as const;

// Design 2026-11: randurile cardului „Pe scurt” (Legal.<pagina>.summary.*). Text nou, in afara
// lui `sections` (textul juridic versionat); fiecare rand reia o afirmatie din sectiunile de mai sus.
export const TERMS_SUMMARY = ['free', 'contract', 'contacts', 'decisions', 'complaints'] as const;

export const FIRM_TERMS_SUMMARY = ['b2b', 'clients', 'noRefund', 'data', 'notice'] as const;

export const PRIVACY_SUMMARY = ['contacts', 'masked', 'accessEnds', 'marketing'] as const;

export const COOKIES_SUMMARY = ['necessary', 'optional', 'change'] as const;

// Legal.firmRules.summary.rows.* — valorile vin din aceleasi argumente ca textul sectiunilor.
export const FIRM_RULES_SUMMARY = [
  'freeWithdrawal',
  'slaMiss',
  'voluntaryWithdrawal',
  'suspension',
  'reapply',
] as const;
