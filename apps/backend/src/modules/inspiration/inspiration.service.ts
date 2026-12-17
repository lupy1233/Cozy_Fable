import { BadRequestException, HttpException, Injectable, NotFoundException } from '@nestjs/common';
import {
  InspirationColor,
  InspirationPhoto,
  ItemSystem,
  Material,
  Prisma,
  RoomType,
} from '@prisma/client';
import {
  ERROR_CODES,
  INSPIRATION_COLORS,
  ITEM_SYSTEMS,
  MATERIALS,
  ROOM_TYPES,
  type InspirationPhotoDto,
} from '@marketplace/shared';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { EntitlementsService } from '../entitlements/entitlements.service';
import { StorageService } from '../../infra/storage/storage.service';
import { UploadsService } from '../uploads/uploads.service';
import {
  CreateInspirationPhotoDto,
  ListInspirationQueryDto,
  PresignInspirationImageDto,
  UpdateInspirationPhotoDto,
} from './dto/inspiration.dto';

// Galeria de inspiratie (F6, item 3). Publicul vede doar pozele publicate,
// nesterse, cu imagine; adminul vede tot. Imaginile uploadate se servesc cu
// presigned GET (invarianta 3.4) — niciodata URL static.

const ENTITY_TYPE = 'inspiration_photo';
// o poza pastreaza cel mult cateva atasamente (inlocuiri); nu e flux de fisiere per cerere
const MAX_IMAGE_ATTACHMENTS = 5;

export type PhotoWithCompany = InspirationPhoto & { company: { id: string; name: string } };

// parseaza un CSV din query si pastreaza doar valorile din enum (whitelist)
function parseCsv<T extends string>(raw: string | undefined, allowed: readonly T[]): T[] {
  if (!raw) return [];
  const set = new Set<string>(allowed);
  return raw
    .split(',')
    .map((v) => v.trim())
    .filter((v): v is T => set.has(v));
}

function lockedCompanyPhoto(): HttpException {
  return new HttpException(
    { code: ERROR_CODES.INSPIRATION_COMPANY_PHOTO_LOCKED, message: 'Company photos change only through the company or review' },
    409,
  );
}

@Injectable()
export class InspirationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly uploads: UploadsService,
    private readonly entitlements: EntitlementsService,
  ) {}

  // PL-3 (D-OR-36): ce poate vedea publicul (Caiet, alegerea pe cerere, colectii). Pozele din Admin: ca pana acum.
  // Pozele trimise de firme: doar aprobate, ale unei firme aprobate si doar cat planul ei activ are PORTFOLIO_INSPIRATION
  // (aceeasi rezolvare ca EntitlementsService.forCompany). Iesirea din Platinum le ascunde, fara sa le stearga.
  async visiblePhotoWhere(now: Date = new Date()): Promise<Prisma.InspirationPhotoWhereInput> {
    const candidates = await this.prisma.inspirationPhoto.findMany({
      where: { source: 'COMPANY', reviewStatus: 'APPROVED', published: true, deletedAt: null },
      distinct: ['companyId'],
      select: { companyId: true },
    });
    const allowed = await this.entitlements.companiesWithFeature(
      candidates.map((c) => c.companyId),
      'PORTFOLIO_INSPIRATION',
      this.prisma,
      now,
    );
    return {
      published: true,
      deletedAt: null,
      company: { deletedAt: null },
      OR: [
        { source: 'ADMIN' },
        { source: 'COMPANY', reviewStatus: 'APPROVED', companyId: { in: [...allowed] }, company: { status: 'APPROVED' } },
      ],
    };
  }

  // ---- public ----

  async listPublic(query: ListInspirationQueryDto): Promise<InspirationPhotoDto[]> {
    const roomType = parseCsv(query.type, ROOM_TYPES)[0];
    const colors = parseCsv(query.colors, INSPIRATION_COLORS);
    const materials = parseCsv(query.materials, MATERIALS);
    const systems = parseCsv(query.systems, ITEM_SYSTEMS);
    const ids = (query.ids ?? '')
      .split(',')
      .map((v) => v.trim())
      .filter(Boolean)
      .slice(0, 50);

    const where: Prisma.InspirationPhotoWhereInput = {
      AND: [
        await this.visiblePhotoWhere(),
        // fara imagine nu are ce afisa publicul
        { OR: [{ imageUrl: { not: null } }, { attachmentId: { not: null } }] },
      ],
      ...(query.company ? { companyId: query.company } : {}),
      ...(roomType ? { roomType: roomType as RoomType } : {}),
      ...(colors.length ? { colors: { hasSome: colors as InspirationColor[] } } : {}),
      ...(materials.length ? { materials: { hasSome: materials as Material[] } } : {}),
      ...(systems.length ? { systems: { hasSome: systems as ItemSystem[] } } : {}),
      ...(ids.length ? { id: { in: ids } } : {}),
    };

    // paginare (idee 6 PO r2): id-ul sparge egalitatea de createdAt ca paginile
    // sa fie stabile; fara limit, capul vechi de 200 ramane (compatibilitate)
    const photos = await this.prisma.inspirationPhoto.findMany({
      where,
      include: { company: { select: { id: true, name: true } } },
      orderBy: [{ featured: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
      take: query.limit ?? 200,
      skip: query.offset ?? 0,
    });
    return this.toDtos(photos);
  }

  // valideaza pozele alese de client pe o cerere (publish/edit). Pozele retrase
  // sau sterse intre timp sunt numite in details.photoIds, ca FE sa le scoata din
  // draft si sa ceara republicarea (E-client-2).
  async assertSelectable(ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    const unique = [...new Set(ids)];
    const rows = await this.prisma.inspirationPhoto.findMany({
      where: { AND: [{ id: { in: unique } }, await this.visiblePhotoWhere()] },
      select: { id: true },
    });
    const found = new Set(rows.map((r) => r.id));
    const unavailable = unique.filter((id) => !found.has(id));
    if (unavailable.length > 0) {
      throw new BadRequestException({
        code: ERROR_CODES.INSPIRATION_UNAVAILABLE,
        message: 'One or more inspiration photos are unavailable',
        details: { photoIds: unavailable },
      });
    }
  }

  // ---- admin ----

  // Lista admin cu utilizarea pozei (cereri active + colectii), ca adminul sa fie
  // avertizat inainte sa retraga/stearga o poza folosita (E-client-2).
  async listAdmin(): Promise<InspirationPhotoDto[]> {
    const photos = await this.prisma.inspirationPhoto.findMany({
      where: { deletedAt: null },
      include: {
        company: { select: { id: true, name: true } },
        _count: {
          select: {
            requests: {
              where: { request: { deletedAt: null, status: { notIn: ['COMPLETED', 'CANCELLED', 'EXPIRED'] } } },
            },
            boardItems: true,
          },
        },
      },
      // PL-3: intai cele care asteapta verificarea
      orderBy: [{ reviewStatus: { sort: 'asc', nulls: 'last' } }, { createdAt: 'desc' }],
    });
    const usage = new Map(
      photos.map((p) => [p.id, { activeRequests: p._count.requests, boards: p._count.boardItems }]),
    );
    const dtos = await this.toDtos(photos);
    const review = new Map(photos.map((p) => [p.id, p]));
    const withFeature = await this.entitlements.companiesWithFeature(
      photos.filter((p) => p.source === 'COMPANY').map((p) => p.companyId),
      'PORTFOLIO_INSPIRATION',
    );
    return dtos.map((dto) => {
      const p = review.get(dto.id)!;
      return {
        ...dto,
        usage: usage.get(dto.id),
        source: p.source,
        reviewStatus: p.reviewStatus,
        rejectionReason: p.rejectionReason,
        submittedAt: p.submittedAt?.toISOString() ?? null,
        ...(p.source === 'COMPANY' ? { companyHasPortfolioFeature: withFeature.has(p.companyId) } : {}),
      };
    });
  }

  async create(dto: CreateInspirationPhotoDto): Promise<InspirationPhotoDto> {
    await this.assertCompany(dto.companyId);
    const photo = await this.prisma.inspirationPhoto.create({
      data: {
        companyId: dto.companyId,
        title: dto.title,
        roomType: dto.roomType,
        colors: dto.colors ?? [],
        materials: dto.materials ?? [],
        systems: dto.systems ?? [],
        imageUrl: dto.imageUrl || null,
        sourceUrl: dto.sourceUrl || null,
        published: dto.published ?? false,
        featured: dto.featured ?? false,
      },
      include: { company: { select: { id: true, name: true } } },
    });
    return (await this.toDtos([photo]))[0];
  }

  async update(id: string, dto: UpdateInspirationPhotoDto): Promise<InspirationPhotoDto> {
    const current = await this.findAlive(id);
    // PL-3: la o poza a firmei adminul corecteaza etichetele; firma, poza si publicarea trec doar prin aprobare
    if (current.source === 'COMPANY' && (dto.companyId !== undefined || dto.imageUrl !== undefined || dto.published !== undefined)) {
      throw lockedCompanyPhoto();
    }
    if (dto.companyId) await this.assertCompany(dto.companyId);
    const photo = await this.prisma.inspirationPhoto.update({
      where: { id },
      data: {
        ...(dto.companyId !== undefined ? { companyId: dto.companyId } : {}),
        ...(dto.title !== undefined ? { title: dto.title } : {}),
        ...(dto.roomType !== undefined ? { roomType: dto.roomType } : {}),
        ...(dto.colors !== undefined ? { colors: dto.colors } : {}),
        ...(dto.materials !== undefined ? { materials: dto.materials } : {}),
        ...(dto.systems !== undefined ? { systems: dto.systems } : {}),
        ...(dto.imageUrl !== undefined ? { imageUrl: dto.imageUrl || null } : {}),
        ...(dto.sourceUrl !== undefined ? { sourceUrl: dto.sourceUrl || null } : {}),
        ...(dto.published !== undefined ? { published: dto.published } : {}),
        ...(dto.featured !== undefined ? { featured: dto.featured } : {}),
      },
      include: { company: { select: { id: true, name: true } } },
    });
    return (await this.toDtos([photo]))[0];
  }

  // soft delete: pozele pot fi referite de cereri publicate
  async remove(id: string): Promise<{ ok: true }> {
    await this.findAlive(id);
    await this.prisma.inspirationPhoto.update({
      where: { id },
      data: { deletedAt: new Date(), published: false },
    });
    return { ok: true };
  }

  // upload imagine prin fluxul presign standard (invarianta 3.4)
  async presignImage(id: string, dto: PresignInspirationImageDto) {
    await this.findAliveAdminPhoto(id);
    return this.uploads.presign(
      ENTITY_TYPE,
      id,
      { filename: dto.filename, mimeType: dto.mimeType, sizeBytes: dto.sizeBytes },
      MAX_IMAGE_ATTACHMENTS,
    );
  }

  async confirmImage(id: string, attachmentId: string): Promise<InspirationPhotoDto> {
    await this.findAliveAdminPhoto(id);
    const attachment = await this.uploads.confirm(ENTITY_TYPE, id, attachmentId);
    if (attachment.status !== 'SAFE') throw new BadRequestException({ code: ERROR_CODES.FILE_SCAN_BLOCKED, message: 'Image is not ready' });
    const photo = await this.prisma.inspirationPhoto.update({
      where: { id },
      data: { attachmentId },
      include: { company: { select: { id: true, name: true } } },
    });
    return (await this.toDtos([photo]))[0];
  }

  async completeImage(id: string, attachmentId: string) {
    await this.findAliveAdminPhoto(id);
    const attachment = await this.uploads.confirm(ENTITY_TYPE, id, attachmentId);
    return { ...attachment, downloadUrl: null };
  }

  // PL-3: verificarea adminului pentru o poza trimisa de firma. Aprobarea o publica; respingerea o ascunde, cu motivul
  // aratat firmei. O cerere schimbata intre timp de firma (alta stare) nu se suprascrie: 409.
  // `seenSubmittedAt` = versiunea pe care a vazut-o adminul (`submittedAt` din lista admin). Orice schimbare a
  // firmei (etichete, poza noua) rescrie `submittedAt`: decizia pe o versiune veche → 409, nu se publica nevazut.
  async approve(id: string, seenSubmittedAt: string): Promise<InspirationPhotoDto> {
    return this.review(id, 'APPROVED', null, seenSubmittedAt);
  }

  async reject(id: string, reason: string, seenSubmittedAt: string): Promise<InspirationPhotoDto> {
    return this.review(id, 'REJECTED', reason.trim(), seenSubmittedAt);
  }

  private async review(
    id: string,
    status: 'APPROVED' | 'REJECTED',
    reason: string | null,
    seenSubmittedAt: string,
  ): Promise<InspirationPhotoDto> {
    const current = await this.findAlive(id);
    if (current.source !== 'COMPANY') {
      throw new BadRequestException({ code: ERROR_CODES.VALIDATION_ERROR, message: 'Only company photos are reviewed' });
    }
    const seen = new Date(seenSubmittedAt);
    if (!current.submittedAt || Number.isNaN(seen.getTime()) || current.submittedAt.getTime() !== seen.getTime()) {
      throw new HttpException({ code: ERROR_CODES.CONCURRENT_MODIFICATION, message: 'Photo changed meanwhile, reload' }, 409);
    }
    if (status === 'APPROVED' && !current.attachmentId) {
      throw new BadRequestException({ code: ERROR_CODES.INSPIRATION_PORTFOLIO_IMAGE_MISSING, message: 'Photo has no image' });
    }
    // conditionat pe versiunea vazuta: o modificare a firmei intre citire si decizie nu e aprobata pe nevazute
    const res = await this.prisma.inspirationPhoto.updateMany({
      where: {
        id,
        deletedAt: null,
        source: 'COMPANY',
        reviewStatus: current.reviewStatus,
        attachmentId: current.attachmentId,
        submittedAt: current.submittedAt,
      },
      data: {
        reviewStatus: status,
        published: status === 'APPROVED',
        rejectionReason: reason,
        reviewedAt: new Date(),
      },
    });
    if (res.count === 0) {
      throw new HttpException({ code: ERROR_CODES.CONCURRENT_MODIFICATION, message: 'Photo changed meanwhile, reload' }, 409);
    }
    const photo = await this.prisma.inspirationPhoto.findUniqueOrThrow({
      where: { id },
      include: { company: { select: { id: true, name: true } } },
    });
    return (await this.toDtos([photo]))[0];
  }

  // ---- helpers ----

  private async findAliveAdminPhoto(id: string): Promise<InspirationPhoto> {
    const photo = await this.findAlive(id);
    if (photo.source === 'COMPANY') throw lockedCompanyPhoto();
    return photo;
  }

  private async findAlive(id: string): Promise<InspirationPhoto> {
    const photo = await this.prisma.inspirationPhoto.findFirst({
      where: { id, deletedAt: null },
    });
    if (!photo) {
      throw new NotFoundException({
        code: ERROR_CODES.NOT_FOUND,
        message: 'Inspiration photo not found',
      });
    }
    return photo;
  }

  private async assertCompany(companyId: string): Promise<void> {
    const company = await this.prisma.company.findUnique({ where: { id: companyId } });
    if (!company) {
      throw new NotFoundException({ code: ERROR_CODES.NOT_FOUND, message: 'Company not found' });
    }
  }

  // rezolva imaginile in batch: attachment SAFE → presigned GET; altfel imageUrl
  // Reutilizat de colectiile de salvari (boards): aceleasi reguli de servire a
  // imaginilor (presigned GET pentru upload-uri, URL extern altfel).
  async photosToDtos(photos: PhotoWithCompany[]): Promise<InspirationPhotoDto[]> {
    return this.toDtos(photos);
  }

  private async toDtos(photos: PhotoWithCompany[]): Promise<InspirationPhotoDto[]> {
    const attachmentIds = photos.map((p) => p.attachmentId).filter((v): v is string => !!v);
    const attachments = attachmentIds.length
      ? await this.prisma.attachment.findMany({
          where: { id: { in: attachmentIds }, status: 'SAFE' },
        })
      : [];
    const urlByAttachment = new Map<string, string>();
    await Promise.all(
      attachments.map(async (a) => {
        urlByAttachment.set(a.id, await this.storage.getPresignedDownloadUrl(a.storageKey));
      }),
    );

    return photos.map((p) => ({
      id: p.id,
      title: p.title,
      roomType: p.roomType,
      colors: p.colors,
      materials: p.materials,
      systems: p.systems,
      imageUrl: (p.attachmentId ? urlByAttachment.get(p.attachmentId) : undefined) ?? p.imageUrl,
      sourceUrl: p.sourceUrl,
      company: p.company,
      published: p.published,
      featured: p.featured,
      createdAt: p.createdAt.toISOString(),
    }));
  }
}
