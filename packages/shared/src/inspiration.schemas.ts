import { z } from 'zod';
import { INSPIRATION_COLORS, ITEM_SYSTEMS, MATERIALS, ROOM_TYPES } from './enums';

// Galeria de inspiratie (F6, item 3): fotografii reale de mobilier facut de
// atelierele partenere. Adminul le incarca si le eticheteaza; clientii filtreaza
// dupa tip/culoare/material/deschidere si le pot atasa cererii ca inspiratie.


// Meta unei poze — create/update din admin. Imaginea vine separat: ori upload
// prin fluxul presign (attachment), ori URL extern (seed/demo).
export const inspirationPhotoInputSchema = z.object({
  companyId: z.string().uuid(),
  title: z.string().trim().min(3, 'titleTooShort').max(150),
  roomType: z.enum(ROOM_TYPES),
  colors: z.array(z.enum(INSPIRATION_COLORS)).max(INSPIRATION_COLORS.length).default([]),
  materials: z.array(z.enum(MATERIALS)).max(MATERIALS.length).default([]),
  systems: z.array(z.enum(ITEM_SYSTEMS)).max(ITEM_SYSTEMS.length).default([]),
  imageUrl: z.string().trim().url('invalidUrl').max(2000).optional().or(z.literal('')),
  // linkul proiectului-sursa din portofoliul atelierului ("Vezi proiectul")
  sourceUrl: z.string().trim().url('invalidUrl').max(2000).optional().or(z.literal('')),
  published: z.boolean().optional(),
  featured: z.boolean().optional(),
});
export type InspirationPhotoInput = z.infer<typeof inspirationPhotoInputSchema>;

export interface InspirationPhotoDto {
  id: string;
  title: string;
  roomType: (typeof ROOM_TYPES)[number];
  colors: (typeof INSPIRATION_COLORS)[number][];
  materials: (typeof MATERIALS)[number][];
  systems: (typeof ITEM_SYSTEMS)[number][];
  // URL servibil: presigned GET (5 min) pentru upload-uri, altfel URL-ul extern
  imageUrl: string | null;
  // linkul proiectului-sursa (portofoliul atelierului), afisat ca "Vezi proiectul"
  sourceUrl: string | null;
  company: { id: string; name: string };
  published: boolean;
  featured: boolean;
  createdAt: string;
  // doar in lista admin: cate cereri active si colectii folosesc poza
  usage?: { activeRequests: number; boards: number };
  // PL-3, doar in lista admin: de unde vine poza si verificarea ei (COMPANY = trimisa de firma din portofoliu)
  source?: InspirationPhotoSource;
  reviewStatus?: InspirationReviewStatus | null;
  rejectionReason?: string | null;
  // PL-3, doar in lista admin: versiunea trimisa de firma (se trimite inapoi la aprobare / respingere)
  submittedAt?: string | null;
  // PL-3, doar in lista admin: firma are azi planul cu portofoliul in Caiet (altfel poza aprobata nu apare public)
  companyHasPortfolioFeature?: boolean;
}

// --- PL-3 (D-OR-36): lucrarile trimise de firme in Caietul de idei ---

export const INSPIRATION_PHOTO_SOURCES = ['ADMIN', 'COMPANY'] as const;
export type InspirationPhotoSource = (typeof INSPIRATION_PHOTO_SOURCES)[number];
export const INSPIRATION_REVIEW_STATUSES = ['PENDING', 'APPROVED', 'REJECTED'] as const;
export type InspirationReviewStatus = (typeof INSPIRATION_REVIEW_STATUSES)[number];
export const INSPIRATION_REJECTION_REASON_MAX = 300;

// Firma alege o lucrare din portofoliu (o lucrare = o poza) si o eticheteaza ca in Caiet: camera, culori, materiale.
export const companyInspirationSubmissionSchema = z.object({
  portfolioItemId: z.string().uuid(),
  title: z.string().trim().min(3, 'titleTooShort').max(150),
  roomType: z.enum(ROOM_TYPES),
  colors: z.array(z.enum(INSPIRATION_COLORS)).max(INSPIRATION_COLORS.length).default([]),
  materials: z.array(z.enum(MATERIALS)).max(MATERIALS.length).default([]),
});
export type CompanyInspirationSubmissionInput = z.infer<typeof companyInspirationSubmissionSchema>;
// modificarea etichetelor (lucrarea ramane aceeasi); orice modificare o trimite din nou la verificare
export const companyInspirationUpdateSchema = companyInspirationSubmissionSchema.omit({ portfolioItemId: true });
export type CompanyInspirationUpdateInput = z.infer<typeof companyInspirationUpdateSchema>;

// Ce vede firma despre o lucrare trimisa. `publiclyVisible` = apare acum in Caiet (aprobata si planul o include).
export interface CompanyInspirationSubmissionDto {
  id: string;
  portfolioItemId: string | null;
  title: string;
  roomType: (typeof ROOM_TYPES)[number];
  colors: (typeof INSPIRATION_COLORS)[number][];
  materials: (typeof MATERIALS)[number][];
  imageUrl: string | null;
  reviewStatus: InspirationReviewStatus;
  rejectionReason: string | null;
  publiclyVisible: boolean;
  submittedAt: string | null;
}

export const inspirationRejectSchema = z.object({
  reason: z.string().trim().min(3, 'reasonTooShort').max(INSPIRATION_REJECTION_REASON_MAX),
});
export type InspirationRejectInput = z.infer<typeof inspirationRejectSchema>;

// Filtrele acceptate de GET /inspiration (toate optionale, combinabile).
export interface InspirationFilters {
  roomType?: (typeof ROOM_TYPES)[number];
  colors?: (typeof INSPIRATION_COLORS)[number][];
  materials?: (typeof MATERIALS)[number][];
  systems?: (typeof ITEM_SYSTEMS)[number][];
  ids?: string[];
  // PL-3: toate ideile unei firme (linkul „Vezi ideile firmei”)
  companyId?: string;
}

// --- Colectii de salvari (item 8, stil Pinterest) ---

export const MAX_BOARD_NAME_LENGTH = 60;

// E-client-34: plafoane comune (FE picker/store, zod, class-validator, VARCHAR(200))
export const INSPIRATION_NOTE_MAX = 200;
export const MAX_REQUEST_INSPIRATION_PHOTOS = 10;

// PATCH /inspiration/boards/:id/items/:photoId — cel putin un camp; null = sterge
export const boardItemMetaSchema = z
  .object({
    note: z.string().trim().max(INSPIRATION_NOTE_MAX, 'inspirationNoteTooLong').nullable().optional(),
    roomType: z.enum(ROOM_TYPES).nullable().optional(),
  })
  .refine((v) => v.note !== undefined || v.roomType !== undefined, 'emptyPatch');
export type BoardItemMetaInput = z.infer<typeof boardItemMetaSchema>;

export interface InspirationBoardItemMetaDto {
  photoId: string;
  note: string | null;
  roomType: (typeof ROOM_TYPES)[number] | null;
}

export interface InspirationBoardDto {
  id: string;
  name: string;
  itemsCount: number;
  // colaj de coperta: pana la 3 imagini servibile din colectie (cea mai noua prima)
  coverUrls: string[];
  createdAt: string;
  updatedAt: string;
}

export interface InspirationBoardDetailDto extends InspirationBoardDto {
  photos: InspirationPhotoDto[];
  // E-client-34: meta per salvare (aceeasi multime ca photos, cheie photoId)
  items: InspirationBoardItemMetaDto[];
}

// Toate salvarile utilizatorului: o intrare per (poza, colectie) — starea "Salvat" pe pin-uri.
export interface InspirationSaveDto {
  photoId: string;
  boardId: string;
}
