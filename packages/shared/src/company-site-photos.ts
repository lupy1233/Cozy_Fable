import { z } from 'zod';

// D-E15-3 (PO 2026-12-18): pozele aduse de pe site-ul firmei. Firma isi scrie adresa si isi da acordul in profil;
// pozele intra intr-o zona privata, din care firma alege ce pune in portofoliu. Oprit implicit din Admin.
export const COMPANY_SITE_PHOTOS_SETTING_KEY = 'company_site_photos_enabled';

// Versiunea textului de langa bifa (Company.sitePhotos.consent). Se schimba odata cu textul: acordul pastrat
// spune exact ce a acceptat firma.
export const COMPANY_SITE_CONSENT_VERSION = '2026-12-18';

export const COMPANY_SITE_URL_MAX = 300;
// firma poate cere o cautare noua cel mult o data pe ora
export const COMPANY_SITE_SEARCH_COOLDOWN_MS = 60 * 60 * 1000;

/**
 * Adresa scrisa de firma → adresa curata (https implicit, fara # si fara utilizator:parola) sau null.
 * Doar forma: serverul verifica separat, la fiecare conectare, ca adresa duce pe internetul public.
 */
export function normalizeCompanySiteUrl(raw: string): string | null {
  const text = raw.trim();
  if (!text || text.length > COMPANY_SITE_URL_MAX || /\s/.test(text)) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (url.username || url.password || url.port) return null;
  // un nume de domeniu cu extensie din litere: fara adrese IP, fara nume interne
  if (!/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:[a-z]{2,63}|xn--[a-z0-9-]{1,59})$/.test(url.hostname)) return null;
  url.hash = '';
  return url.href.length <= COMPANY_SITE_URL_MAX ? url.href : null;
}

export const companySiteSourceSchema = z.object({
  websiteUrl: z
    .string()
    .max(COMPANY_SITE_URL_MAX)
    .refine((v) => normalizeCompanySiteUrl(v) !== null, 'websiteInvalid'),
  consent: z.literal(true),
});
export type CompanySiteSourceInput = z.infer<typeof companySiteSourceSchema>;

export const companySitePhotoAddSchema = z.object({ title: z.string().trim().min(2, 'titleTooShort').max(150) });
export type CompanySitePhotoAddInput = z.infer<typeof companySitePhotoAddSchema>;

export const COMPANY_SITE_IMPORT_STATUSES = ['QUEUED', 'DONE', 'FAILED'] as const;
export type CompanySiteImportStatus = (typeof COMPANY_SITE_IMPORT_STATUSES)[number];

// De ce nu s-a putut citi site-ul (textele: Company.sitePhotos.failure.*)
export const COMPANY_SITE_FAILURES = ['UNREACHABLE', 'BLOCKED_ADDRESS', 'OTHER_SITE', 'NOT_A_PAGE'] as const;
export type CompanySiteFailure = (typeof COMPANY_SITE_FAILURES)[number];

export interface CompanySitePhotosDto {
  // functia e pornita din Admin; false = interfata nu o arata deloc
  available: boolean;
  websiteUrl: string | null;
  consentAt: string | null;
  status: CompanySiteImportStatus | null;
  failure: CompanySiteFailure | null;
  lastRunAt: string | null;
  // cate poze noi a adus ultima cautare reusita
  lastAdded: number;
  // de cand se poate cere din nou o cautare (null = acum)
  nextSearchAt: string | null;
  photos: { id: string; imageUrl: string }[];
}

// Ce vede adminul pe fisa firmei
export interface AdminCompanySiteDto {
  websiteUrl: string;
  consentAt: string | null;
}
