import { z } from 'zod';

// PL-3 (D-OR-36): formularul de cerere cu brandul firmei, la /f/<slug>. Doar link: fara iframe sau script.

export const BRANDED_FORM_SLUG_MIN = 3;
export const BRANDED_FORM_SLUG_MAX = 40;
export const BRANDED_FORM_TITLE_MAX = 80;
export const BRANDED_FORM_WELCOME_MAX = 600;
// litere mici, cifre, cratima doar intre ele (aceeasi regula ca CHECK-ul din DB)
export const BRANDED_FORM_SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
export const BRANDED_FORM_COLOR_RE = /^#[0-9a-f]{6}$/;

// nume care ar putea pacali clientul ca pagina e a platformei sau care sunt rute / roluri
export const BRANDED_FORM_RESERVED_SLUGS: readonly string[] = [
  'admin', 'administrator', 'api', 'app', 'auth', 'cont', 'account', 'login', 'logout', 'register', 'signup',
  'cozy', 'cozyhome', 'cozy-home', 'cozyhome-ro', 'oficial', 'official', 'suport', 'support', 'help', 'ajutor',
  'contact', 'firme', 'firma', 'companies', 'company', 'client', 'clienti', 'marketplace', 'inspiration',
  'inspiratie', 'requests', 'cereri', 'cerere', 'new', 'nou', 'test', 'demo', 'www', 'mail', 'static', 'public',
  'termeni', 'terms', 'privacy', 'confidentialitate', 'billing', 'plata', 'payment', 'security', 'securitate',
];

export const brandedFormSlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(BRANDED_FORM_SLUG_MIN)
  .max(BRANDED_FORM_SLUG_MAX)
  .regex(BRANDED_FORM_SLUG_RE);

export function isReservedBrandedFormSlug(slug: string): boolean {
  return BRANDED_FORM_RESERVED_SLUGS.includes(slug.trim().toLowerCase());
}

const optionalText = (max: number) =>
  z.string().trim().max(max).nullable().optional().transform((v) => (v === undefined ? undefined : v || null));

// ce poate schimba proprietarul firmei (si adminul): culoarea si textele; logo-ul are rutele lui
export const brandedFormSettingsSchema = z.object({
  primaryColor: z.string().trim().toLowerCase().regex(BRANDED_FORM_COLOR_RE).nullable().optional(),
  titleRo: optionalText(BRANDED_FORM_TITLE_MAX),
  titleEn: optionalText(BRANDED_FORM_TITLE_MAX),
  welcomeRo: optionalText(BRANDED_FORM_WELCOME_MAX),
  welcomeEn: optionalText(BRANDED_FORM_WELCOME_MAX),
});
export type BrandedFormSettingsInput = z.infer<typeof brandedFormSettingsSchema>;

// adminul: in plus comutatorul si slug-ul
export const adminBrandedFormSchema = brandedFormSettingsSchema.extend({
  slug: brandedFormSlugSchema,
  enabled: z.boolean(),
});
export type AdminBrandedFormInput = z.infer<typeof adminBrandedFormSchema>;

export type BrandedFormLogoStatus = 'NONE' | 'PENDING' | 'BLOCKED' | 'SAFE';

// randul vazut de firma si de admin
export interface BrandedFormDto {
  slug: string;
  enabled: boolean;
  // planul activ al firmei include BRANDED_REQUEST_FORM
  planIncludesFeature: boolean;
  // enabled + plan + firma aprobata = linkul merge acum
  available: boolean;
  primaryColor: string | null;
  titleRo: string | null;
  titleEn: string | null;
  welcomeRo: string | null;
  welcomeEn: string | null;
  logo: { status: BrandedFormLogoStatus; url: string | null };
  updatedAt: string;
}

// raspunsul public pentru /f/<slug>: acelasi `{ available: false }` pentru necunoscut, oprit sau fara plan
export type BrandedFormPublicDto =
  | { available: false }
  | {
      available: true;
      slug: string;
      companyName: string;
      primaryColor: string | null;
      title: { ro: string | null; en: string | null };
      welcome: { ro: string | null; en: string | null };
      logoUrl: string | null;
    };

// pe cererea clientului / ciorna: cererea merge doar la aceasta firma
export interface DirectRequestTargetDto {
  companyId: string;
  companyName: string;
  slug: string | null;
}
