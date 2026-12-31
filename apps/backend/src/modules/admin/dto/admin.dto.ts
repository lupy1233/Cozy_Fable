import { UserRole } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsDefined,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  Min,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { PLAN_CODE_RE } from '@marketplace/shared';

// Pasul 6 (D-L1-2): filtrele listei de utilizatori din consola admin.
export class AdminUsersQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  q?: string;

  @IsOptional()
  @IsEnum(UserRole)
  role?: UserRole;
}

export class UpdateSettingDto {
  @IsString()
  @MaxLength(500)
  value: string;
}

export class UpdatePenaltyRuleDto {
  @IsOptional()
  @IsInt()
  @Min(0)
  points?: number;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpsertCreditPackageDto {
  @IsInt()
  @Min(1)
  credits: number;

  @IsInt()
  @Min(1)
  priceRon: number;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

// D-OR-41: pachetul de mesaje AI (marimea, pretul fara TVA, in vanzare)
export class UpdateAiMessagePackageDto {
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100_000)
  messages?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(10_000_000)
  priceRon?: number;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateCreditPackageDto {
  @IsOptional()
  @IsInt()
  @Min(1)
  credits?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  priceRon?: number;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

// E-admin-platform-58 — planuri ca date (oglinda createPlanSchema / updatePlanSchema din shared).
export class PlanFeatureToggleDto {
  @IsBoolean() enabled: boolean;
}

export class PlanFeatureUpdateDto {
  @IsBoolean() enabled: boolean;
  // limita tehnica INT4 (coloana limit_value), ca sa nu ajunga un 500 din Postgres
  @IsOptional() @IsInt() @Min(0) @Max(2_147_483_647) limit?: number | null;
}

// OR-3 (D-OR-7): la cheile contorizate (AI_SKETCH_READS) limita e obligatorie, >= 0, niciodata null
export class MeteredPlanFeatureDto {
  @IsBoolean() enabled: boolean;
  @IsDefined() @IsInt() @Min(0) @Max(2_147_483_647) limit: number;
}

// la creare accesul la marketplace e obligatoriu (alegere explicita a adminului); unealta si citirile
// AI sunt optionale (lipsa = inchise, limita 0)
export class CreatePlanFeaturesDto {
  @IsDefined() @ValidateNested() @Type(() => PlanFeatureToggleDto) MARKETPLACE_ACCESS: PlanFeatureToggleDto;
  @IsOptional() @ValidateNested() @Type(() => PlanFeatureToggleDto) QUOTING_TOOL?: PlanFeatureToggleDto;
  @IsOptional() @ValidateNested() @Type(() => MeteredPlanFeatureDto) AI_SKETCH_READS?: MeteredPlanFeatureDto;
  // PL-1: chatul AI pe 3D (contorizat) si avantajele Platinum (lipsa = inchise)
  @IsOptional() @ValidateNested() @Type(() => MeteredPlanFeatureDto) AI_3D_CHAT?: MeteredPlanFeatureDto;
  @IsOptional() @ValidateNested() @Type(() => PlanFeatureToggleDto) PORTFOLIO_INSPIRATION?: PlanFeatureToggleDto;
  @IsOptional() @ValidateNested() @Type(() => PlanFeatureToggleDto) BRANDED_REQUEST_FORM?: PlanFeatureToggleDto;
}

export class UpdatePlanFeaturesDto {
  @IsOptional() @ValidateNested() @Type(() => PlanFeatureUpdateDto) MARKETPLACE_ACCESS?: PlanFeatureUpdateDto;
  @IsOptional() @ValidateNested() @Type(() => PlanFeatureUpdateDto) QUOTING_TOOL?: PlanFeatureUpdateDto;
  @IsOptional() @ValidateNested() @Type(() => MeteredPlanFeatureDto) AI_SKETCH_READS?: MeteredPlanFeatureDto;
  @IsOptional() @ValidateNested() @Type(() => MeteredPlanFeatureDto) AI_3D_CHAT?: MeteredPlanFeatureDto;
  @IsOptional() @ValidateNested() @Type(() => PlanFeatureUpdateDto) PORTFOLIO_INSPIRATION?: PlanFeatureUpdateDto;
  @IsOptional() @ValidateNested() @Type(() => PlanFeatureUpdateDto) BRANDED_REQUEST_FORM?: PlanFeatureUpdateDto;
}

export class CreatePlanDto {
  @IsString() @Matches(PLAN_CODE_RE) code: string;
  @IsOptional() @IsString() @MaxLength(60) nameRo?: string;
  @IsOptional() @IsString() @MaxLength(60) nameEn?: string;
  @IsInt() @Min(0) @Max(10_000_000) priceRon: number;
  @IsInt() @Min(0) @Max(100_000) includedCredits: number;
  @IsOptional() @IsBoolean() isActive?: boolean;
  @IsDefined() @ValidateNested() @Type(() => CreatePlanFeaturesDto) features: CreatePlanFeaturesDto;
}

export class UpdatePlanDto {
  // pretul 0 = plan gratuit (nu se cumpara online; grant admin / trial_plan)
  @IsOptional() @IsInt() @Min(0) @Max(10_000_000) priceRon?: number;
  @IsOptional() @IsInt() @Min(0) @Max(2_147_483_647) includedCredits?: number;
  @IsOptional() @IsBoolean() isActive?: boolean;
  // null sterge numele (se afiseaza codul)
  @IsOptional() @IsString() @MaxLength(60) nameRo?: string | null;
  @IsOptional() @IsString() @MaxLength(60) nameEn?: string | null;
  @IsOptional() @ValidateNested() @Type(() => UpdatePlanFeaturesDto) features?: UpdatePlanFeaturesDto;
}

export class UpdateThresholdDto {
  @IsOptional() @IsInt() @Min(0) minScore?: number;
  @IsOptional() @IsInt() @Min(0) maxScore?: number | null;
}
