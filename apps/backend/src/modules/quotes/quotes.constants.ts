// Sprint 6 — constante backend pentru ofertare (4.13). Limitele de business sunt in shared.
export const QUOTE_ATTACHMENT_ENTITY = 'QUOTE_VERSION';
export const WITHDRAW_WINDOW_WORKING_DAYS = 1; // retragere oferta in 1 zi lucratoare (4.13)

// chei system_settings (docs/04 §5.4)
export const SETTING_VALIDITY_DAYS = 'quote_validity_default_days'; // 14
export const SETTING_CONSULTATION_DAYS = 'consultation_invite_expiry_days'; // 7
export const SETTING_EUR_RON_RATE = 'eur_ron_rate'; // cursul BNR al zilei (pana la prima citire: 5.2)
// data cursului BNR (YYYY-MM-DD); goala = curs scris de mana din Admin. O scrie doar jobul BNR.
export const SETTING_EUR_RON_RATE_DATE = 'eur_ron_rate_date';

export const DEFAULT_VALIDITY_DAYS = 14;
export const DEFAULT_CONSULTATION_DAYS = 7;
export const DEFAULT_EUR_RON_RATE = 5.2;
