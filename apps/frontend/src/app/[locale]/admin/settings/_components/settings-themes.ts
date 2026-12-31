import { settingDef } from './setting-catalog';
import type { SectionId } from './settings-drafts';

// Setari pe teme (design 2026-12-18, PO: „usor de citit / umblat prin setari”): prima pagina arata
// temele cu valorile de acum; o tema deschisa arata doar sectiunile ei. Totul sta pe O SINGURA ruta
// (/admin/settings), cu tema in #, ca valorile nesalvate sa nu se piarda la trecerea dintre teme.
export type ThemeId = 'money' | 'requests' | 'offers' | 'subscriptions' | 'firms' | 'sizing' | 'legal' | 'tools';

export interface SettingsTheme {
  id: ThemeId;
  sections: readonly SectionId[];
  /** cheile din system_settings aratate pe cartonasul temei (cele lipsa din baza se sar) */
  glance: readonly string[];
}

export const SETTINGS_THEMES: readonly SettingsTheme[] = [
  { id: 'money', sections: ['currency', 'billing', 'fiscal'], glance: ['eur_ron_rate', 'vat_rate', 'invoice_series'] },
  { id: 'requests', sections: ['claims'], glance: ['credit_value_ron', 'max_claims_per_request', 'bank_transfer_expiry_days'] },
  {
    id: 'offers',
    sections: ['quotes'],
    glance: ['quote_validity_default_days', 'delivery_min_days_after_accept', 'expired_offer_autoclose_enabled'],
  },
  { id: 'subscriptions', sections: ['plans', 'packages', 'aiPackages', 'trial'], glance: ['trial_plan', 'trial_duration_days'] },
  { id: 'firms', sections: ['penalties', 'contact'], glance: ['company_penalty_threshold', 'claim_contact_reveal_policy', 'company_locations_max'] },
  { id: 'sizing', sections: ['thresholds'], glance: [] },
  { id: 'legal', sections: ['legal'], glance: ['legal_identity_published', 'legal_reaccept_existing_users'] },
  { id: 'tools', sections: ['tools', 'other'], glance: [] },
];

const THEME_IDS = new Set<string>(SETTINGS_THEMES.map((t) => t.id));

export function themeOfSection(section: SectionId): ThemeId {
  return SETTINGS_THEMES.find((t) => t.sections.includes(section))?.id ?? 'tools';
}

// Ancora unei setari pe pagina temei ei (cautarea si linkurile duc direct la rand).
export const settingAnchor = (key: string) => `s-${key}`;

export interface SettingsView {
  theme: ThemeId | null;
  /** id-ul de pe pagina la care se deruleaza (sectiune sau rand), daca exista */
  anchor: string | null;
}

// Ce arata pagina pentru un # dat: gol = prima pagina; o tema; o sectiune (linkurile vechi
// /admin/settings#plans, #fiscal, #thresholds raman valabile); un rand de setare (#s-vat_rate).
export function parseSettingsHash(hash: string): SettingsView {
  const raw = decodeURIComponent(hash.replace(/^#/, ''));
  if (!raw) return { theme: null, anchor: null };
  if (THEME_IDS.has(raw)) return { theme: raw as ThemeId, anchor: null };
  const section = SETTINGS_THEMES.flatMap((t) => t.sections).find((s) => s === raw);
  if (section) return { theme: themeOfSection(section), anchor: section };
  if (raw.startsWith('s-')) {
    const def = settingDef(raw.slice(2));
    // o cheie necunoscuta sta la „Alte setari” (tema Instrumente)
    return { theme: def ? themeOfSection(def.group) : 'tools', anchor: raw };
  }
  return { theme: null, anchor: null };
}

// Cautare fara diacritice si fara majuscule („Taxa” gaseste „Taxă”).
export function foldText(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();
}
