// Codurile de eroare canonice (docs/ERROR_CODES.md, invarianta 3.10).
// Frontend mapeaza codul la mesaje localizate; `message` din raspuns e doar fallback.

// Codurile din `details.pricing` ale unui 400 VALIDATION_ERROR la calculul unui proiect de ofertare
// (POST /quoting/projects/:id/calculate, /versions): eroarea de intrare a motorului de pret. Aceeasi lista ca
// PRICING_ERROR_CODES din @marketplace/pricing (un test din backend le compara).
export const PRICING_INPUT_ERROR_CODES = [
  'TODAY_REQUIRED',
  'NEGATIVE_DISCOUNT',
  'INVALID_DISCOUNT',
  'INSTALL_METHOD_CONFLICT',
  'NO_SHEET_MATERIAL',
  'TOO_MANY_PIECES',
  'CABINET_COUNT_TOO_LARGE',
  'DUPLICATE_ROOM_ID',
  'TOO_MANY_RECIPE_LINES',
] as const;
export type PricingInputErrorCode = (typeof PRICING_INPUT_ERROR_CODES)[number];

export const ERROR_CODES = {
  // Generale
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  UNAUTHORIZED: 'UNAUTHORIZED',
  FORBIDDEN: 'FORBIDDEN',
  NOT_FOUND: 'NOT_FOUND',
  RATE_LIMITED: 'RATE_LIMITED',
  DEPLOYMENT_STANDBY: 'DEPLOYMENT_STANDBY',
  IDEMPOTENCY_CONFLICT: 'IDEMPOTENCY_CONFLICT',
  // E-company-2: Prisma P2028 (timeout tranzactie) / P2024 (pool) → 503 reincercabil
  DATABASE_BUSY: 'DATABASE_BUSY',
  INTERNAL_ERROR: 'INTERNAL_ERROR',

  // Auth
  INVALID_CREDENTIALS: 'INVALID_CREDENTIALS',
  EMAIL_ALREADY_REGISTERED: 'EMAIL_ALREADY_REGISTERED',
  EMAIL_NOT_VERIFIED: 'EMAIL_NOT_VERIFIED',
  // D-L1-2 (2026-08-23): cont blocat de admin (users.blocked_at)
  ACCOUNT_BLOCKED: 'ACCOUNT_BLOCKED',
  // E-admin-platform-5: prea multe parole gresite pe acelasi email (429, uniform)
  LOGIN_COOLDOWN: 'LOGIN_COOLDOWN',
  REFRESH_TOKEN_INVALID: 'REFRESH_TOKEN_INVALID',
  REFRESH_TOKEN_REUSED: 'REFRESH_TOKEN_REUSED',
  SESSION_SUPERSEDED: 'SESSION_SUPERSEDED',
  TWO_FACTOR_REQUIRED: 'TWO_FACTOR_REQUIRED',
  TWO_FACTOR_INVALID_CODE: 'TWO_FACTOR_INVALID_CODE',

  // Companii
  COMPANY_NOT_APPROVED: 'COMPANY_NOT_APPROVED',
  COMPANY_SUSPENDED: 'COMPANY_SUSPENDED',
  COMPANY_REAPPLY_BLOCKED: 'COMPANY_REAPPLY_BLOCKED',
  CUI_ALREADY_REGISTERED: 'CUI_ALREADY_REGISTERED',
  MEMBER_ALREADY_EXISTS: 'MEMBER_ALREADY_EXISTS',
  // h1-1 (etapa 11): e-mailul nu are cont de tip Firma (inexistent sau cont de client — acelasi raspuns)
  MEMBER_NO_COMPANY_ACCOUNT: 'MEMBER_NO_COMPANY_ACCOUNT',
  LAST_OWNER_CANNOT_LEAVE: 'LAST_OWNER_CANNOT_LEAVE',

  // Cereri
  DRAFT_TOKEN_INVALID: 'DRAFT_TOKEN_INVALID',
  REQUEST_NOT_EDITABLE: 'REQUEST_NOT_EDITABLE',
  EDIT_LIMIT_PRE_CLAIM_REACHED: 'EDIT_LIMIT_PRE_CLAIM_REACHED',
  EDIT_LIMIT_POST_CLAIM_REACHED: 'EDIT_LIMIT_POST_CLAIM_REACHED',
  EDIT_BLOCKED_OFFER_RECEIVED: 'EDIT_BLOCKED_OFFER_RECEIVED',
  REQUEST_EXPIRED: 'REQUEST_EXPIRED',
  REPOST_ALREADY_USED: 'REPOST_ALREADY_USED',
  GEOCODING_FAILED: 'GEOCODING_FAILED',
  CONFIGURATOR_ANSWERS_INVALID: 'CONFIGURATOR_ANSWERS_INVALID',
  CONFIGURATOR_FLOW_VERSION_UNSUPPORTED: 'CONFIGURATOR_FLOW_VERSION_UNSUPPORTED',
  CONFIGURATOR_STATE_TOO_LARGE: 'CONFIGURATOR_STATE_TOO_LARGE',

  // Claim
  CLAIM_NOT_ALLOWED: 'CLAIM_NOT_ALLOWED',
  CLAIM_SLOTS_FULL: 'CLAIM_SLOTS_FULL',
  INSUFFICIENT_CREDITS: 'INSUFFICIENT_CREDITS',
  SUBSCRIPTION_INACTIVE: 'SUBSCRIPTION_INACTIVE',
  OUT_OF_COVERAGE_AREA: 'OUT_OF_COVERAGE_AREA',
  COMPANY_EXCLUDED_FROM_REQUEST: 'COMPANY_EXCLUDED_FROM_REQUEST',
  ACTIVE_CLAIM_WITHOUT_OFFER_EXISTS: 'ACTIVE_CLAIM_WITHOUT_OFFER_EXISTS',
  MANAGER_UNASSIGNED_CAP_REACHED: 'MANAGER_UNASSIGNED_CAP_REACHED',
  ASSIGNED_USER_HAS_ACTIVE_CLAIM: 'ASSIGNED_USER_HAS_ACTIVE_CLAIM',
  ASSIGNED_USER_PENALTY_BLOCKED: 'ASSIGNED_USER_PENALTY_BLOCKED',
  CLAIM_ALREADY_EXISTS: 'CLAIM_ALREADY_EXISTS',
  // a1: cererea nu mai poate fi preluata (details: RequestNoLongerClaimableDetails)
  REQUEST_NO_LONGER_CLAIMABLE: 'REQUEST_NO_LONGER_CLAIMABLE',
  // a7: rolul din firma nu poate prelua (angajatul fara acces complet, EMPLOYEE_MANAGED)
  CLAIM_ROLE_NOT_ALLOWED: 'CLAIM_ROLE_NOT_ALLOWED',
  // g4: documentul PDF (oferta, proforma, factura) nu s-a putut genera acum (503)
  DOCUMENT_RENDER_FAILED: 'DOCUMENT_RENDER_FAILED',

  // Retrageri
  WITHDRAWAL_REASON_NOT_VALIDATED: 'WITHDRAWAL_REASON_NOT_VALIDATED',
  WITHDRAWAL_ALREADY_PENDING: 'WITHDRAWAL_ALREADY_PENDING',
  WITHDRAWAL_GRACE_EXPIRED: 'WITHDRAWAL_GRACE_EXPIRED',
  WITHDRAWAL_ALREADY_DECIDED: 'WITHDRAWAL_ALREADY_DECIDED',
  CLAIM_NOT_WITHDRAWABLE: 'CLAIM_NOT_WITHDRAWABLE',
  // PL-2 (D-OR-34): "Vezi datele acum" nu se aplica (politica ON_CLAIM, preluare inchisa/decontata,
  // retragere in asteptare)
  CLIENT_DATA_REVEAL_NOT_AVAILABLE: 'CLIENT_DATA_REVEAL_NOT_AVAILABLE',
  REQUEST_NOT_DELETABLE: 'REQUEST_NOT_DELETABLE',

  // Oferte
  QUOTE_VERSION_LIMIT_REACHED: 'QUOTE_VERSION_LIMIT_REACHED',
  QUOTE_ALREADY_SENT: 'QUOTE_ALREADY_SENT',
  CHANGE_REQUEST_ALREADY_REJECTED: 'CHANGE_REQUEST_ALREADY_REJECTED',
  CHANGE_REQUEST_NOT_PENDING: 'CHANGE_REQUEST_NOT_PENDING',
  QUOTE_EXPIRED: 'QUOTE_EXPIRED',
  QUOTE_WITHDRAW_WINDOW_CLOSED: 'QUOTE_WITHDRAW_WINDOW_CLOSED',
  VALIDITY_EXTENSION_LIMIT_REACHED: 'VALIDITY_EXTENSION_LIMIT_REACHED',
  OFFER_FIELD_NOT_EDITABLE: 'OFFER_FIELD_NOT_EDITABLE',
  CONSULTATION_INVITE_EXPIRED: 'CONSULTATION_INVITE_EXPIRED',
  NEGOTIATION_ENDED: 'NEGOTIATION_ENDED',
  QUOTE_ACCEPT_NOT_ALLOWED: 'QUOTE_ACCEPT_NOT_ALLOWED',
  // E-company-2: actiune de firma pe o oferta WITHDRAWN/ACCEPTED/SUPERSEDED sau slot inchis
  QUOTE_NOT_MODIFIABLE: 'QUOTE_NOT_MODIFIABLE',

  // Chat / upload
  THREAD_READ_ONLY: 'THREAD_READ_ONLY',
  FILE_TOO_LARGE: 'FILE_TOO_LARGE',
  FILE_LIMIT_REACHED: 'FILE_LIMIT_REACHED',
  FILE_TYPE_NOT_ALLOWED: 'FILE_TYPE_NOT_ALLOWED',
  FILE_SCAN_BLOCKED: 'FILE_SCAN_BLOCKED',
  UPLOAD_NOT_FOUND_IN_STORAGE: 'UPLOAD_NOT_FOUND_IN_STORAGE',

  // SLA / clarificari
  CLARIFICATION_ALREADY_PENDING: 'CLARIFICATION_ALREADY_PENDING',
  SLA_ALREADY_BREACHED: 'SLA_ALREADY_BREACHED',

  // Plati / credite
  PAYMENT_SIGNATURE_INVALID: 'PAYMENT_SIGNATURE_INVALID',
  PAYMENT_ALREADY_CONFIRMED: 'PAYMENT_ALREADY_CONFIRMED',
  PAYMENT_NOT_FOUND: 'PAYMENT_NOT_FOUND',
  CREDIT_PACKAGE_INACTIVE: 'CREDIT_PACKAGE_INACTIVE',
  CREDITS_EXPIRED: 'CREDITS_EXPIRED',

  // Livrare / finalizare
  DELIVERY_NOT_ALLOWED: 'DELIVERY_NOT_ALLOWED',
  COMPLETION_NOT_ALLOWED: 'COMPLETION_NOT_ALLOWED',
  // e1-3: "livrat" doar dupa delivery_min_days_after_accept zile de la acceptare
  DELIVERY_TOO_EARLY: 'DELIVERY_TOO_EARLY',
  // e1-2: etapele se bifeaza doar pe oferta acceptata, in ACCEPTED / IN_EXECUTION / DELIVERED_BY_COMPANY
  EXECUTION_STAGE_NOT_EDITABLE: 'EXECUTION_STAGE_NOT_EDITABLE',

  // Review / dispute
  REVIEW_NOT_ALLOWED_YET: 'REVIEW_NOT_ALLOWED_YET',
  REVIEW_ALREADY_SUBMITTED: 'REVIEW_ALREADY_SUBMITTED',
  DISPUTE_ALREADY_DECIDED: 'DISPUTE_ALREADY_DECIDED',

  // Admin
  SETTING_KEY_UNKNOWN: 'SETTING_KEY_UNKNOWN',
  AUDIT_LOG_IMMUTABLE: 'AUDIT_LOG_IMMUTABLE',
  ADMIN_DECISION_REQUIRED_FIELDS: 'ADMIN_DECISION_REQUIRED_FIELDS',

  // Inspiratie / colectii
  BOARD_NAME_TAKEN: 'BOARD_NAME_TAKEN',

  // Studio 3D / drafturi in cont
  STUDIO_DRAFT_NAME_TAKEN: 'STUDIO_DRAFT_NAME_TAKEN',
  STUDIO_DRAFT_LIMIT_REACHED: 'STUDIO_DRAFT_LIMIT_REACHED',
  STUDIO_DRAFT_INVALID: 'STUDIO_DRAFT_INVALID',
  STUDIO_DRAFT_TOO_LARGE: 'STUDIO_DRAFT_TOO_LARGE',

  // Auth — L0-A (reset/schimbare parola, termeni)
  RESET_TOKEN_INVALID: 'RESET_TOKEN_INVALID',
  PASSWORD_INCORRECT: 'PASSWORD_INCORRECT',
  TERMS_NOT_ACCEPTED: 'TERMS_NOT_ACCEPTED',
  // L0-B — integritate business (2026-08-19)
  // cererea nu mai primeste oferte (status in afara CLAIMED_*/OFFERS_RECEIVED/NEGOTIATION sau stearsa)
  REQUEST_NOT_OPEN_FOR_OFFERS: 'REQUEST_NOT_OPEN_FOR_OFFERS',
  // conflict de concurenta la scriere (serialization failure P2034) — clientul poate reincerca
  CONCURRENT_MODIFICATION: 'CONCURRENT_MODIFICATION',
  // Plati Stripe (L0-D)
  PAYMENT_PROVIDER_UNAVAILABLE: 'PAYMENT_PROVIDER_UNAVAILABLE',
  PAYMENT_NOT_PENDING: 'PAYMENT_NOT_PENDING',
  // h3 (etapa 9) — firma nu mai poate anula comanda dupa ce a apasat "Am platit" (409)
  PAYMENT_REPORTED_PAID: 'PAYMENT_REPORTED_PAID',
  // E-admin-platform-3 — proiect acceptat blocat / oferte expirate (409)
  PROJECT_NOT_CLOSABLE: 'PROJECT_NOT_CLOSABLE',
  PROJECT_CASE_ALREADY_OPEN: 'PROJECT_CASE_ALREADY_OPEN',
  PROJECT_CASE_NOT_OPEN: 'PROJECT_CASE_NOT_OPEN',
  // e2-2 — raportarea dupa finalizare e permisa doar in fereastra de garantie (409)
  WARRANTY_REPORT_WINDOW_CLOSED: 'WARRANTY_REPORT_WINDOW_CLOSED',
  QUOTE_EXTENSION_NOT_REQUESTABLE: 'QUOTE_EXTENSION_NOT_REQUESTABLE',
  // E-admin-platform-2 - versiune texte juridice depasita (409)
  LEGAL_VERSION_MISMATCH: 'LEGAL_VERSION_MISMATCH',
  // E-admin-platform-4 - date fiscale furnizor incomplete/placeholder (503)
  BILLING_NOT_CONFIGURED: 'BILLING_NOT_CONFIGURED',
  // E-client-1 - clientul a confirmat o versiune care nu mai e ultima (409)
  QUOTE_VERSION_CHANGED: 'QUOTE_VERSION_CHANGED',
  // E-company-6 (409) - retragere oferta dupa SLA+gratie fara confirmare explicita /
  // rezultatul retragerii preluarii s-a schimbat fata de cel confirmat
  QUOTE_WITHDRAW_SLA_ACK_REQUIRED: 'QUOTE_WITHDRAW_SLA_ACK_REQUIRED',
  WITHDRAWAL_OUTCOME_CHANGED: 'WITHDRAWAL_OUTCOME_CHANGED',
  // E-client-2 (400) - "Am deja un proiect" fara fisier de proiect SAFE /
  // poze de inspiratie retrase sau sterse din galerie (details.photoIds)
  REQUEST_PROJECT_FILE_REQUIRED: 'REQUEST_PROJECT_FILE_REQUIRED',
  INSPIRATION_UNAVAILABLE: 'INSPIRATION_UNAVAILABLE',
  // E-admin-platform-25 (409) - exista deja o zi in calendarul de lucru pentru data ceruta
  CALENDAR_DATE_EXISTS: 'CALENDAR_DATE_EXISTS',
  // 2026-12-10 (503) - cursul BNR nu a putut fi citit acum (cursul pastrat ramane neschimbat)
  EXCHANGE_RATE_SOURCE_UNAVAILABLE: 'EXCHANGE_RATE_SOURCE_UNAVAILABLE',
  // E-admin-platform-45 (400) - politica BLOCK: telefon/email/link in texte libere;
  // details = [{ roomIndex, stepId, messageKey } | { field: 'description', messageKey }]
  REQUEST_CONTACT_INFO_IN_TEXT: 'REQUEST_CONTACT_INFO_IN_TEXT',
  // E-client-9 - plafonul de locatii al firmei (409) / prea multe schimbari de
  // locatii in ultimele 24h (429)
  COMPANY_LOCATION_LIMIT_REACHED: 'COMPANY_LOCATION_LIMIT_REACHED',
  COMPANY_LOCATION_CHANGE_LIMIT: 'COMPANY_LOCATION_CHANGE_LIMIT',
  // h1 (etapa 11) - plafonul de lucrari din portofoliul firmei atins (409, details.max)
  COMPANY_PORTFOLIO_LIMIT_REACHED: 'COMPANY_PORTFOLIO_LIMIT_REACHED',
  // E-admin-platform-58 - planul abonamentului activ nu include functia ceruta (403,
  // details.feature) / plan gratuit (0 lei) cumparat online (409) / cod de plan deja folosit (409)
  PLAN_FEATURE_REQUIRED: 'PLAN_FEATURE_REQUIRED',
  PLAN_NOT_PURCHASABLE: 'PLAN_NOT_PURCHASABLE',
  PLAN_CODE_TAKEN: 'PLAN_CODE_TAKEN',
  // h2 (2026-11-13) - cumparare de credite fara abonament activ (403); creditele se pot
  // folosi doar cu abonament, deci pachetele sunt oprite pana la reactivare
  CREDITS_REQUIRE_ACTIVE_SUBSCRIPTION: 'CREDITS_REQUIRE_ACTIVE_SUBSCRIPTION',
  // D-OR-41 - pachet de mesaje AI scos din vanzare (409) / mesajele nu s-ar putea folosi acum (409;
  // details.reason = AI_MESSAGES_BLOCK_REASONS), deci nu primim bani pe ele
  AI_MESSAGE_PACKAGE_INACTIVE: 'AI_MESSAGE_PACKAGE_INACTIVE',
  AI_MESSAGES_NOT_AVAILABLE: 'AI_MESSAGES_NOT_AVAILABLE',
  // f2 (2026-11-13) - publicarea unei cereri dintr-un cont care nu e de client (firma / admin) (403)
  REQUEST_PUBLISH_CLIENT_ONLY: 'REQUEST_PUBLISH_CLIENT_ONLY',
  // a4 (2026-11-13) - refuz pe o oferta care nu mai e SENT (acceptata / retrasa / expirata /
  // inlocuita / deja refuzata) sau pe o cerere inchisa (409)
  QUOTE_NOT_DECLINABLE: 'QUOTE_NOT_DECLINABLE',

  // OR-3 — Ofertare Rapida (docs/19 §11)
  // proiect inexistent / sters / al altei firme (404)
  QUOTING_PROJECT_NOT_FOUND: 'QUOTING_PROJECT_NOT_FOUND',
  // salvarea ciornei cu If-Match vechi sau lipsa (409 / 428; details.currentRevision)
  QUOTING_DRAFT_CONFLICT: 'QUOTING_DRAFT_CONFLICT',
  // o versiune inghetata nu se modifica (409)
  QUOTING_VERSION_IMMUTABLE: 'QUOTING_VERSION_IMMUTABLE',
  // OR-4 2b (D-OR-28): proiectul are deja 50 de fisiere (schite, poze, documente); un document nou e refuzat (409;
  // details.limit). Regenerarea aceluiasi document din aceeasi versiune il inlocuieste si nu e refuzata.
  QUOTING_PROJECT_FILES_LIMIT: 'QUOTING_PROJECT_FILES_LIMIT',
  // OR-5a: import din cerere fara loc de preluare activ al firmei sau la preluare limitata (403)
  QUOTING_REQUEST_NOT_CLAIMED: 'QUOTING_REQUEST_NOT_CLAIMED',
  // OR-5a: o piesa bifata s-a schimbat in cerere intre pasul 1 si pasul 2 al importului (409; details.keys)
  QUOTING_IMPORT_SOURCE_CHANGED: 'QUOTING_IMPORT_SOURCE_CHANGED',
  // OR-6: trimiterea unei versiuni nu e posibila acum (409; details.reason = QUOTING_SEND_BLOCK_REASONS / PATH_CHANGED /
  // VAT_MODE / ROOM_SPLIT / IMAGE) — motivul se arata pe ecran. QUOTING_ROOM_MAPPING_INCOMPLETE ramane rezervat.
  QUOTING_SEND_NOT_ALLOWED: 'QUOTING_SEND_NOT_ALLOWED',
  QUOTING_ROOM_MAPPING_INCOMPLETE: 'QUOTING_ROOM_MAPPING_INCOMPLETE',
  // OR-P (D-OR-32): versiunea are produse cu „pret de completat” (fara pret / inactive / lipsa din catalog); oferta
  // pentru client (PDF, trimiterea din OR-6) e refuzata pana se completeaza pretul (409; details.items = [{corpId, nume}])
  QUOTING_PRICE_TO_COMPLETE: 'QUOTING_PRICE_TO_COMPLETE',
  // regulile firmei nu trec validarea (400; details = problemele pe sectiune)
  QUOTING_RULES_INVALID: 'QUOTING_RULES_INVALID',
  // limita lunara a unei chei contorizate atinsa (403; details.feature, details.limit, details.periodStart); D-OR-41: si
  // mesajele cumparate nu ajung (details.packBalance, details.packPerUse)
  PLAN_LIMIT_REACHED: 'PLAN_LIMIT_REACHED',
  // articol de catalog inexistent / arhivat / al altei firme (404)
  CATALOG_ITEM_NOT_FOUND: 'CATALOG_ITEM_NOT_FOUND',
  // fisier de import ilizibil sau cu randuri invalide (400; details = randurile cu probleme)
  CATALOG_IMPORT_INVALID: 'CATALOG_IMPORT_INVALID',
  // D-OR-10: lotul previzualizat nu mai corespunde catalogului (alt import / o editare intre timp) (409)
  CATALOG_IMPORT_STALE: 'CATALOG_IMPORT_STALE',
  // OR-5: furnizorul AI nu raspunde / nu e configurat / raspunsul nu trece schema; citirea se restituie (503;
  // details.reason = NOT_CONFIGURED | UNAVAILABLE | TIMEOUT | REFUSED | TRUNCATED | INVALID_RESPONSE)
  AI_PROVIDER_UNAVAILABLE: 'AI_PROVIDER_UNAVAILABLE',
  // OR-5: propunerea AI trimisa la „Adauga” nu are semnatura buna, e expirata sau nu e a firmei / proiectului (400)
  QUOTING_AI_PROPOSAL_INVALID: 'QUOTING_AI_PROPOSAL_INVALID',
  // OR-5: schita nu e a proiectului, nu e scanata curat sau nu e imagine (400; details.attachmentIds)
  QUOTING_SKETCH_INVALID: 'QUOTING_SKETCH_INVALID',
  // PR-1: piscina de calcul e plina (coada, limita firmei), lucrarea a asteptat prea mult sau workerul a cazut — se
  // poate reincerca (503, Retry-After; details.reason = QUEUE_FULL | KEY_LIMIT | WAITED_TOO_LONG | WORKER_LOST | CLOSED)
  QUOTING_ENGINE_BUSY: 'QUOTING_ENGINE_BUSY',
  // PR-1: calculul a fost oprit — a rulat peste timpul maxim sau peste memoria workerului: proiectul e prea greu
  // (503, fara reincercare automata; details.reason = TIME | MEMORY, details.limitMs)
  QUOTING_ENGINE_TIMEOUT: 'QUOTING_ENGINE_TIMEOUT',
  // PL-3: lucrarea din portofoliu nu are o poza incarcata si verificata (doar pozele scanate curat ajung in Caietul de idei; 400)
  INSPIRATION_PORTFOLIO_IMAGE_MISSING: 'INSPIRATION_PORTFOLIO_IMAGE_MISSING',
  // PL-3: lucrarea e deja trimisa in Caietul de idei (o poza de inspiratie pe lucrare; 409, details.photoId)
  INSPIRATION_ALREADY_SUBMITTED: 'INSPIRATION_ALREADY_SUBMITTED',
  // PL-3: poza trimisa de o firma: adminul nu-i schimba firma, poza sau publicarea direct — doar aproba / respinge (409)
  INSPIRATION_COMPANY_PHOTO_LOCKED: 'INSPIRATION_COMPANY_PHOTO_LOCKED',
  // PL-3: slug-ul formularului cu brand e folosit de alta firma (409)
  BRANDED_FORM_SLUG_TAKEN: 'BRANDED_FORM_SLUG_TAKEN',
  // PL-3: slug rezervat (nume de ruta / al platformei; 400)
  BRANDED_FORM_SLUG_RESERVED: 'BRANDED_FORM_SLUG_RESERVED',
  // PL-3: formularul firmei nu e disponibil (oprit, fara plan, firma neaprobata; 409). Acelasi raspuns oricare ar fi motivul
  BRANDED_FORM_UNAVAILABLE: 'BRANDED_FORM_UNAVAILABLE',
  // PL-3: cererea directa nu se poate trimite in marketplace acum (nu e directa sau firma o are preluata; 409)
  REQUEST_DIRECT_RELEASE_NOT_ALLOWED: 'REQUEST_DIRECT_RELEASE_NOT_ALLOWED',
  // D-E15-3: aducerea pozelor de pe site-ul firmei e oprita din Admin (409)
  COMPANY_SITE_PHOTOS_DISABLED: 'COMPANY_SITE_PHOTOS_DISABLED',
  // D-E15-3: nu exista un acord in vigoare pentru copierea pozelor (409)
  COMPANY_SITE_CONSENT_REQUIRED: 'COMPANY_SITE_CONSENT_REQUIRED',
  // D-E15-3: cautarea s-a cerut de mai putin de o ora (409, details.nextSearchAt)
  COMPANY_SITE_SEARCH_TOO_SOON: 'COMPANY_SITE_SEARCH_TOO_SOON',
} as const;

export type ErrorCode = (typeof ERROR_CODES)[keyof typeof ERROR_CODES];

export interface ApiErrorBody {
  error: {
    code: ErrorCode;
    message: string;
    details?: unknown;
    timestamp: string;
    traceId: string;
  };
}
