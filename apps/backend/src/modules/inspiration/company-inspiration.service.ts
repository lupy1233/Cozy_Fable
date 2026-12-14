import { BadRequestException, HttpException, Injectable, NotFoundException } from '@nestjs/common';
import type { InspirationPhoto, Prisma } from '@prisma/client';
import { ERROR_CODES, type CompanyInspirationSubmissionDto } from '@marketplace/shared';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { runTx } from '../../infra/prisma/tx';
import { StorageService } from '../../infra/storage/storage.service';
import { PORTFOLIO_ENTITY_TYPE } from '../uploads/uploads.service';
import type { CompanyInspirationSubmitDto, CompanyInspirationUpdateDto } from './dto/inspiration.dto';
import { InspirationService } from './inspiration.service';

type Tx = Prisma.TransactionClient;

// PL-3 (D-OR-36), cu cuvintele PO: „Firma isi selecteaza lucrari din portofoliu ... eu in caietul de idei vreau sa le dau
// clientilor un fel de pinterest” + „aprobare in admin”. O lucrare din portofoliu are o singura poza (D-E11-5), deci o
// lucrare aleasa = un cartonas in Caiet, cu camera si etichetele lui. Pozele trimise stau PENDING pana le aproba adminul;
// orice schimbare a firmei (etichete sau poza lucrarii) le readuce la PENDING si le ascunde.
@Injectable()
export class CompanyInspirationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly inspiration: InspirationService,
  ) {}

  async list(companyId: string): Promise<CompanyInspirationSubmissionDto[]> {
    const photos = await this.prisma.inspirationPhoto.findMany({
      where: { companyId, source: 'COMPANY', deletedAt: null },
      orderBy: [{ submittedAt: 'desc' }, { id: 'desc' }],
    });
    return this.toDtos(photos);
  }

  // Trimiterea unei lucrari. Lucrarea trebuie sa fie a firmei si sa aiba poza incarcata si scanata curat. O lucrare
  // retrasa mai demult (rand sters logic) se poate trimite din nou: randul vechi ramane in istoric, fara legatura.
  async submit(companyId: string, dto: CompanyInspirationSubmitDto): Promise<CompanyInspirationSubmissionDto> {
    const photo = await runTx(this.prisma, 'write', async (tx) => {
      // acelasi lacat ca inlocuirea pozei lucrarii (PortfolioImagesService.attachInTx)
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`portfolio_item:${dto.portfolioItemId}`}, 0))::text`;
      const item = await tx.companyPortfolioItem.findFirst({
        where: { id: dto.portfolioItemId, companyId },
        select: { id: true },
      });
      if (!item) throw new NotFoundException({ code: ERROR_CODES.NOT_FOUND, message: 'Portfolio item not found' });
      const attachmentId = await this.currentImageId(tx, item.id);
      const existing = await tx.inspirationPhoto.findUnique({ where: { portfolioItemId: item.id } });
      if (existing && existing.deletedAt === null) {
        throw new HttpException(
          { code: ERROR_CODES.INSPIRATION_ALREADY_SUBMITTED, message: 'Portfolio item already submitted', details: { photoId: existing.id } },
          409,
        );
      }
      // randul retras ramane in istoric (cereri / colectii vechi), dar elibereaza lucrarea si poza
      if (existing) {
        await tx.inspirationPhoto.update({ where: { id: existing.id }, data: { portfolioItemId: null, attachmentId: null } });
      }
      return tx.inspirationPhoto.create({
        data: {
          companyId,
          source: 'COMPANY',
          portfolioItemId: item.id,
          attachmentId,
          title: dto.title.trim(),
          roomType: dto.roomType,
          colors: dto.colors ?? [],
          materials: dto.materials ?? [],
          systems: [],
          published: false,
          reviewStatus: 'PENDING',
          submittedAt: new Date(),
        },
      });
    });
    return (await this.toDtos([photo]))[0];
  }

  async update(companyId: string, id: string, dto: CompanyInspirationUpdateDto): Promise<CompanyInspirationSubmissionDto> {
    const res = await this.prisma.inspirationPhoto.updateMany({
      where: { id, companyId, source: 'COMPANY', deletedAt: null },
      data: {
        title: dto.title.trim(),
        roomType: dto.roomType,
        colors: dto.colors ?? [],
        materials: dto.materials ?? [],
        // o eticheta noua = o poza noua de verificat
        reviewStatus: 'PENDING',
        published: false,
        rejectionReason: null,
        reviewedAt: null,
        submittedAt: new Date(),
      },
    });
    if (res.count === 0) throw notFound();
    const photo = await this.prisma.inspirationPhoto.findUniqueOrThrow({ where: { id } });
    return (await this.toDtos([photo]))[0];
  }

  // Retragerea din Caiet: stergere logica (cererile publicate si colectiile o pot referi, ca la Admin)
  async withdraw(companyId: string, id: string): Promise<{ ok: true }> {
    const res = await this.prisma.inspirationPhoto.updateMany({
      where: { id, companyId, source: 'COMPANY', deletedAt: null },
      data: { deletedAt: new Date(), published: false, portfolioItemId: null, attachmentId: null },
    });
    if (res.count === 0) throw notFound();
    return { ok: true };
  }

  private async currentImageId(tx: Tx, itemId: string): Promise<string> {
    const image = await tx.attachment.findFirst({
      where: { entityType: PORTFOLIO_ENTITY_TYPE, entityId: itemId, status: 'SAFE' },
      orderBy: { createdAt: 'desc' },
      select: { id: true },
    });
    if (!image) {
      throw new BadRequestException({
        code: ERROR_CODES.INSPIRATION_PORTFOLIO_IMAGE_MISSING,
        message: 'Portfolio item has no checked image',
      });
    }
    return image.id;
  }

  private async toDtos(photos: InspirationPhoto[]): Promise<CompanyInspirationSubmissionDto[]> {
    if (photos.length === 0) return [];
    const visible = await this.prisma.inspirationPhoto.findMany({
      where: { AND: [{ id: { in: photos.map((p) => p.id) } }, await this.inspiration.visiblePhotoWhere()] },
      select: { id: true },
    });
    const visibleIds = new Set(visible.map((v) => v.id));
    const attachmentIds = photos.map((p) => p.attachmentId).filter((v): v is string => !!v);
    const attachments = attachmentIds.length
      ? await this.prisma.attachment.findMany({ where: { id: { in: attachmentIds }, status: 'SAFE' } })
      : [];
    const urls = new Map<string, string>();
    await Promise.all(attachments.map(async (a) => urls.set(a.id, await this.storage.getPresignedDownloadUrl(a.storageKey))));
    return photos.map((p) => ({
      id: p.id,
      portfolioItemId: p.portfolioItemId,
      title: p.title,
      roomType: p.roomType,
      colors: p.colors,
      materials: p.materials,
      imageUrl: p.attachmentId ? urls.get(p.attachmentId) ?? null : null,
      reviewStatus: p.reviewStatus ?? 'PENDING',
      rejectionReason: p.rejectionReason,
      publiclyVisible: visibleIds.has(p.id),
      submittedAt: p.submittedAt?.toISOString() ?? null,
    }));
  }
}

function notFound(): NotFoundException {
  return new NotFoundException({ code: ERROR_CODES.NOT_FOUND, message: 'Inspiration submission not found' });
}
