import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  IsUrl,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { Type } from 'class-transformer';
import { InspirationColor, ItemSystem, Material, RoomType } from '@prisma/client';
import {
  INSPIRATION_COLORS,
  INSPIRATION_NOTE_MAX,
  INSPIRATION_REJECTION_REASON_MAX,
  MATERIALS,
  MAX_ATTACHMENT_BYTES,
  MAX_BOARD_NAME_LENGTH,
} from '@marketplace/shared';

// Colectie de salvari (item 8): numele vine de la utilizator.
export class BoardNameDto {
  @IsString()
  @MinLength(1)
  @MaxLength(MAX_BOARD_NAME_LENGTH)
  name: string;
}

export class BoardItemDto {
  @IsUUID()
  photoId: string;
}

// Mutarea unui pin salvat in alta colectie (idee 4 PO r2).
export class BoardMoveDto {
  @IsUUID()
  targetBoardId: string;
}

// E-client-34: notita/camera unei salvari; null sterge valoarea (IsOptional accepta null)
export class BoardItemMetaDto {
  @IsOptional()
  @IsString()
  @MaxLength(INSPIRATION_NOTE_MAX)
  note?: string | null;

  @IsOptional()
  @IsEnum(RoomType)
  roomType?: RoomType | null;
}

// Meta unei poze de inspiratie (F6, item 3) — create/update din admin.
// Imaginea vine separat: upload prin presign (attachment) sau URL extern.
export class CreateInspirationPhotoDto {
  @IsUUID()
  companyId: string;

  @IsString()
  @MinLength(3)
  @MaxLength(150)
  title: string;

  @IsEnum(RoomType)
  roomType: RoomType;

  @IsOptional()
  @IsArray()
  @IsEnum(InspirationColor, { each: true })
  colors?: InspirationColor[];

  @IsOptional()
  @IsArray()
  @IsEnum(Material, { each: true })
  materials?: Material[];

  @IsOptional()
  @IsArray()
  @IsEnum(ItemSystem, { each: true })
  systems?: ItemSystem[];

  @IsOptional()
  @IsUrl()
  @MaxLength(2000)
  imageUrl?: string;

  // linkul proiectului-sursa din portofoliul atelierului
  @IsOptional()
  @IsUrl()
  @MaxLength(2000)
  sourceUrl?: string;

  @IsOptional()
  @IsBoolean()
  published?: boolean;

  @IsOptional()
  @IsBoolean()
  featured?: boolean;
}

export class UpdateInspirationPhotoDto {
  @IsOptional()
  @IsUUID()
  companyId?: string;

  @IsOptional()
  @IsString()
  @MinLength(3)
  @MaxLength(150)
  title?: string;

  @IsOptional()
  @IsEnum(RoomType)
  roomType?: RoomType;

  @IsOptional()
  @IsArray()
  @IsEnum(InspirationColor, { each: true })
  colors?: InspirationColor[];

  @IsOptional()
  @IsArray()
  @IsEnum(Material, { each: true })
  materials?: Material[];

  @IsOptional()
  @IsArray()
  @IsEnum(ItemSystem, { each: true })
  systems?: ItemSystem[];

  @IsOptional()
  @IsUrl()
  @MaxLength(2000)
  imageUrl?: string;

  // linkul proiectului-sursa din portofoliul atelierului
  @IsOptional()
  @IsUrl()
  @MaxLength(2000)
  sourceUrl?: string;

  @IsOptional()
  @IsBoolean()
  published?: boolean;

  @IsOptional()
  @IsBoolean()
  featured?: boolean;
}

// Interogarea publica: filtre CSV in query (ex. ?colors=WHITE,GREEN) — valorile
// necunoscute sunt ignorate in service (whitelist pe enum-uri).
export class ListInspirationQueryDto {
  @IsOptional()
  @IsString()
  type?: string;

  @IsOptional()
  @IsString()
  colors?: string;

  @IsOptional()
  @IsString()
  materials?: string;

  @IsOptional()
  @IsString()
  systems?: string;

  @IsOptional()
  @IsString()
  ids?: string;

  // PL-3: ideile unei singure firme („Vezi toate ideile firmei”)
  @IsOptional()
  @IsUUID()
  company?: string;

  // paginare (idee 6 PO r2): fara parametri, comportamentul ramane cel vechi
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  offset?: number;
}

export class ConfirmInspirationImageDto {
  @IsUUID()
  attachmentId: string;
}

// doar imagini pentru galerie (subsetul de MIME din fluxul de atasamente)
const IMAGE_MIME = ['image/jpeg', 'image/png', 'image/webp'] as const;

export class PresignInspirationImageDto {
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  filename: string;

  @IsIn([...IMAGE_MIME])
  mimeType: (typeof IMAGE_MIME)[number];

  @IsInt()
  @Min(1)
  @Max(MAX_ATTACHMENT_BYTES)
  sizeBytes: number;
}

// PL-3 (D-OR-36): firma trimite o lucrare din portofoliu in Caietul de idei, cu etichetele ei (schema comuna:
// companyInspirationSubmissionSchema). Sistemele de deschidere raman doar ale adminului.
export class CompanyInspirationUpdateDto {
  @IsString()
  @MinLength(3)
  @MaxLength(150)
  title: string;

  @IsEnum(RoomType)
  roomType: RoomType;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(INSPIRATION_COLORS.length)
  @IsEnum(InspirationColor, { each: true })
  colors?: InspirationColor[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MATERIALS.length)
  @IsEnum(Material, { each: true })
  materials?: Material[];
}

export class CompanyInspirationSubmitDto extends CompanyInspirationUpdateDto {
  @IsUUID()
  portfolioItemId: string;
}

// PL-3: versiunea vazuta de admin (`submittedAt` din lista admin); alta versiune → 409 CONCURRENT_MODIFICATION
export class ReviewInspirationPhotoDto {
  @IsISO8601({ strict: true })
  submittedAt: string;
}

export class RejectInspirationPhotoDto extends ReviewInspirationPhotoDto {
  @IsString()
  @MinLength(3)
  @MaxLength(INSPIRATION_REJECTION_REASON_MAX)
  reason: string;
}
