import { CONSENT_STORAGE_KEY } from './consent';

// Inventarul a tot ce salveaza Platforma in browser — sursa tabelelor din Politica de cookie-uri
// (/cookies). Textele (scop, durata) sunt in Legal.cookies.rows.<id>, RO + EN.
// Numele sunt scrise aici, nu importate: pagina publica nu trebuie sa traga dupa ea store-ul
// formularului. cookie-inventory.test.ts le compara cu constantele reale din cod — cine redenumeste
// o cheie sau adauga una noua actualizeaza si acest fisier, si textele.
// Cookie-urile de autentificare sunt puse de backend (apps/backend/src/modules/auth/auth.constants.ts).

export type CookieKind = 'cookie' | 'local' | 'session';
export type CookieProvider = 'cozy' | 'google' | 'meta';

export type CookieRow = {
  // cheia din Legal.cookies.rows
  id: string;
  // numele afisate; „…” = urmat de un identificator
  names: readonly string[];
  kind: CookieKind;
  provider: CookieProvider;
};

// Strict necesare: autentificare, limba si alegerea privind cookie-urile
export const NECESSARY_ROWS: readonly CookieRow[] = [
  { id: 'access', names: ['mm_access'], kind: 'cookie', provider: 'cozy' },
  { id: 'refresh', names: ['mm_refresh'], kind: 'cookie', provider: 'cozy' },
  { id: 'session', names: ['mm_session'], kind: 'cookie', provider: 'cozy' },
  { id: 'locale', names: ['NEXT_LOCALE'], kind: 'cookie', provider: 'cozy' },
  { id: 'consent', names: [CONSENT_STORAGE_KEY], kind: 'local', provider: 'cozy' },
];

// Stocarea browserului folosita de functiile Platformei (nu pleaca de pe dispozitiv)
export const STORAGE_ROWS: readonly CookieRow[] = [
  { id: 'configurator', names: ['mm_configurator_v1'], kind: 'local', provider: 'cozy' },
  { id: 'draftToken', names: ['mm_draft_token'], kind: 'local', provider: 'cozy' },
  { id: 'localOwner', names: ['mm_local_owner'], kind: 'local', provider: 'cozy' },
  { id: 'studio', names: ['mm_studio_v3', 'mm_studio_v3_copie'], kind: 'local', provider: 'cozy' },
  { id: 'snapshotFiles', names: ['mm_edit_snapshot_files_v1:…'], kind: 'local', provider: 'cozy' },
  { id: 'dimensionUnit', names: ['cozy.dimensionUnit'], kind: 'local', provider: 'cozy' },
  { id: 'productionFiles', names: ['mm_production_files'], kind: 'local', provider: 'cozy' },
  { id: 'editDraft', names: ['mm_configurator_edit_v1:…'], kind: 'session', provider: 'cozy' },
  { id: 'navHistory', names: ['mm_configurator_nav_v1:…'], kind: 'session', provider: 'cozy' },
  { id: 'oneTime', names: ['mm_draft_continue', 'mm_publish_notice'], kind: 'session', provider: 'cozy' },
];

// Statistici — doar cu acord (Google Analytics 4)
export const STATISTICS_ROWS: readonly CookieRow[] = [
  { id: 'ga', names: ['_ga'], kind: 'cookie', provider: 'google' },
  { id: 'gaContainer', names: ['_ga_…'], kind: 'cookie', provider: 'google' },
];

// Publicitate — doar cu acord (Google Ads, Meta Pixel)
export const MARKETING_ROWS: readonly CookieRow[] = [
  { id: 'gclAu', names: ['_gcl_au'], kind: 'cookie', provider: 'google' },
  { id: 'googleAds', names: ['IDE'], kind: 'cookie', provider: 'google' },
  { id: 'fbp', names: ['_fbp'], kind: 'cookie', provider: 'meta' },
  { id: 'fbc', names: ['_fbc'], kind: 'cookie', provider: 'meta' },
  // pe domeniul facebook.com, nu pe al nostru: site-ul nu il poate sterge (la fel ca IDE)
  { id: 'metaAds', names: ['fr'], kind: 'cookie', provider: 'meta' },
];

export const ALL_COOKIE_ROWS: readonly CookieRow[] = [
  ...NECESSARY_ROWS,
  ...STORAGE_ROWS,
  ...STATISTICS_ROWS,
  ...MARKETING_ROWS,
];
