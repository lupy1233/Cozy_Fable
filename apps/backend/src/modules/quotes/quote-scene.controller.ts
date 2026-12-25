import { Controller, Get, Injectable, NotFoundException, Param, ParseUUIDPipe, UseInterceptors } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { ERROR_CODES, type Scene3dDto } from '@marketplace/shared';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { NoStoreInterceptor } from '../../common/http/no-store.interceptor';
import type { AccessTokenPayload } from '../auth/auth.constants';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { versionDraft } from '../quoting/production/production-rules';
import { clientSceneDto, sceneOf, snapshotVisuals } from '../quoting/scene/quoting-scene.model';

/* OR-7a (D-OR-9, partea a doua) — vizualizarea 3D a ofertei primite de client.
   Doar clientul care detine cererea (aceeasi regula ca GET /client/quotes/:id); varianta trebuie sa fie a ofertei si sa fi
   plecat din Ofertare Rapida (legatura quoting_project_sends → versiunea inghetata). Raspunsul e lista alba Scene3dDto:
   geometria si aspectul materialelor, fara preturi, costuri, id-uri de catalog, surse sau note. Datele clientului nu sunt
   implicate: scena vine din proiectul firmei (deja mascat la import, PL-2). */
@Injectable()
export class QuoteSceneService {
  constructor(private readonly prisma: PrismaService) {}

  async sceneForClient(userId: string, quoteId: string, versionId: string): Promise<Scene3dDto> {
    const v = await this.prisma.quoteVersion.findFirst({
      where: { id: versionId, quoteId },
      select: {
        quote: { select: { request: { select: { clientUserId: true } } } },
        quotingSend: { select: { projectVersion: { select: { data: true, result: true, priceSnapshot: true } } } },
      },
    });
    // alta cerere, alta oferta, varianta fara 3D: acelasi 404 (nu spunem ce exista)
    if (!v || v.quote.request.clientUserId !== userId || !v.quotingSend) {
      throw new NotFoundException({ code: ERROR_CODES.NOT_FOUND, message: 'Scene not found' });
    }
    const pv = v.quotingSend.projectVersion;
    return clientSceneDto(sceneOf(versionDraft(pv), pv.result), snapshotVisuals(pv.priceSnapshot));
  }
}

@Controller('client/quotes')
@Roles(UserRole.CLIENT)
@UseInterceptors(NoStoreInterceptor)
export class ClientQuoteSceneController {
  constructor(private readonly scenes: QuoteSceneService) {}

  @Get(':id/versions/:versionId/scene-3d')
  scene(
    @CurrentUser() user: AccessTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('versionId', ParseUUIDPipe) versionId: string,
  ): Promise<Scene3dDto> {
    return this.scenes.sceneForClient(user.sub, id, versionId);
  }
}
