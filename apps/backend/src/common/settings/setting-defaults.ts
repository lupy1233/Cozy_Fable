import { AI_SKETCH_READ_MESSAGES_DEFAULT, CLAIM_COST_DEFAULTS, QUOTING_AI_DEFAULT_MODEL } from '@marketplace/shared';

// Valori implicite pentru cheile system_settings citite si de enforcement si de pagina publica
// "Reguli pentru firme" (E-company-9). O singura sursa: fallback-ul din cod nu poate diverge de cel afisat.
export const SETTING_DEFAULTS = {
  company_penalty_threshold: 12,
  company_suspension_months: 6,
  max_claims_per_request: 3,
  // E-admin-platform-10 / a1 (PO 2026-11-13): cererea ramane claimabila dupa prima oferta
  // (varianta A) pana se ocupa locurile. Comutatorul ramane in Admin.
  claims_open_after_first_offer: true,
  // E-company-3; PL-2 (D-OR-34, aplicat dupa cuvintele PO, de confirmat): AFTER_GRACE e implicit —
  // firma nu vede datele clientului in gratia de retragere gratuita (I18, 30 min) decat daca alege
  // "Vezi datele acum". ON_CLAIM = W1 (contacte la claim). 0 = fara prag dupa livrare.
  claim_contact_reveal_policy: 'AFTER_GRACE',
  completed_claim_contact_retention_days: 0,
  // E-admin-platform-45 (DECIZIE NECESARA PO): contacte scrise in texte libere. MASK = publicarea
  // trece, firmele fara acces vad tokenul; BLOCK = publicarea/editarea e refuzata (400).
  pre_claim_contact_text_policy: 'MASK',
  // E-client-9 (DECIZIE NECESARA PO): distanta pre-claim in km intregi (BAND = doar benzi),
  // plafon de locatii per firma si schimbari de locatii pe 24h (anti-trilaterare).
  marketplace_distance_display: 'KM',
  company_locations_max: 10,
  company_location_changes_per_day: 20,
  // E-company-21, 0 = fara plafon; DECIZIE NECESARA PO (valorile min/max ale costului unei preluari)
  credit_value_ron: CLAIM_COST_DEFAULTS.creditValueRon,
  claim_cost_min: 1,
  claim_cost_max: 0,
  trial_enabled: true,
  trial_plan: 'GOLD',
  trial_duration_days: 30,
  trial_bonus_credits: 10,
  // E-company-24 DECIZIE NECESARA PO: zile pana la reminder / anulare automata a comenzilor
  // platite prin transfer bancar; 0 = oprit
  bank_transfer_reminder_days: 0,
  bank_transfer_expiry_days: 0,
  // Hotfix 2026-10-04 (PO): re-acceptarea Termenilor/Politicii pentru conturile existente —
  // OPRITA pana la revizuirea avocatului (conturile noi accepta oricum la inregistrare)
  legal_reaccept_existing_users: false,
  // e1-3 (PO 2026-11-13): "Marcheaza ca livrata" doar dupa N zile de la acceptare; 0 = fara limita
  delivery_min_days_after_accept: 7,
  // OR-5 (D-OR-8 / D-OR-13): modelul Claude si pozele clientului la AI (OPRIT implicit, pana la Politica actualizata)
  quoting_ai_model: QUOTING_AI_DEFAULT_MODEL,
  quoting_ai_client_photos_enabled: false,
  // D-OR-41: cate mesaje AI cumparate ia o citire de schita (un mesaj in chatul 3D ia mereu unul)
  ai_sketch_read_messages: AI_SKETCH_READ_MESSAGES_DEFAULT,
  // D-E15-3 (PO 2026-12-18): pozele de pe site-urile firmelor — OPRIT pana sunt actualizati Termenii pentru firme
  company_site_photos_enabled: false,
  // f6-1 (PO 2026-11-13): ciornele neatinse se sterg — vizitatori (fara cont) / clienti cu cont; minim 1
  guest_draft_retention_days: 7,
  client_draft_retention_days: 90,
} as const;
