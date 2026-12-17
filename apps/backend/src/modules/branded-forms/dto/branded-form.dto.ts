import { IsBoolean, IsOptional, IsString, Matches, MaxLength, MinLength, ValidateIf } from 'class-validator';
import {
  BRANDED_FORM_COLOR_RE,
  BRANDED_FORM_SLUG_MAX,
  BRANDED_FORM_SLUG_MIN,
  BRANDED_FORM_SLUG_RE,
  BRANDED_FORM_TITLE_MAX,
  BRANDED_FORM_WELCOME_MAX,
} from '@marketplace/shared';

// PL-3: aceleasi reguli ca brandedFormSettingsSchema / adminBrandedFormSchema din packages/shared.
// null = sterge valoarea; lipsa = nu se schimba.
export class BrandedFormSettingsDto {
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @Matches(BRANDED_FORM_COLOR_RE)
  primaryColor?: string | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(BRANDED_FORM_TITLE_MAX)
  titleRo?: string | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(BRANDED_FORM_TITLE_MAX)
  titleEn?: string | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(BRANDED_FORM_WELCOME_MAX)
  welcomeRo?: string | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(BRANDED_FORM_WELCOME_MAX)
  welcomeEn?: string | null;
}

export class AdminBrandedFormDto extends BrandedFormSettingsDto {
  @IsString()
  @MinLength(BRANDED_FORM_SLUG_MIN)
  @MaxLength(BRANDED_FORM_SLUG_MAX)
  @Matches(BRANDED_FORM_SLUG_RE)
  slug: string;

  @IsBoolean()
  enabled: boolean;
}
