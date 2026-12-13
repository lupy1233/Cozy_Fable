import { NotFoundException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { UserRole } from '@prisma/client';
import { priceOfferV2, sampleKitchenL } from '@marketplace/pricing';
import { GOLDEN_TODAY, goldenCatalog } from '../../test/quoting-fixtures';
import { ROLES_KEY } from '../auth/decorators/roles.decorator';
import { ClientQuoteSceneController, QuoteSceneService } from './quote-scene.controller';

// OR-7a — ruta clientului pentru 3D-ul ofertei: doar clientul cererii, doar variantele plecate din Ofertare (legatura
// quoting_project_sends); altfel 404 fara sa spuna ce exista. Raspunsul vine din versiunea inghetata.

const CLIENT = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const OTHER = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const QUOTE = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const VERSION = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';

function service(row: unknown) {
  const findFirst = jest.fn(async () => row);
  return { svc: new QuoteSceneService({ quoteVersion: { findFirst } } as never), findFirst };
}

describe('OR-7a — GET /client/quotes/:id/versions/:versionId/scene-3d', () => {
  const draft = sampleKitchenL();
  const result = priceOfferV2(draft as never, goldenCatalog() as never, { today: GOLDEN_TODAY });
  const linked = { quote: { request: { clientUserId: CLIENT } }, quotingSend: { projectVersion: { data: draft, result, priceSnapshot: { visuals: {} } } } };

  it('ruta e doar pentru CLIENT', () => {
    expect(new Reflector().get(ROLES_KEY, ClientQuoteSceneController)).toEqual([UserRole.CLIENT]);
  });

  it('clientul cererii primeste scena versiunii inghetate; cautarea e legata de oferta', async () => {
    const { svc, findFirst } = service(linked);
    const dto = await svc.sceneForClient(CLIENT, QUOTE, VERSION);
    expect(dto.rooms[0].panels.length).toBeGreaterThan(100);
    expect(findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: VERSION, quoteId: QUOTE } }));
  });

  it('alt client, varianta fara legatura cu Ofertarea sau inexistenta: 404', async () => {
    await expect(service(linked).svc.sceneForClient(OTHER, QUOTE, VERSION)).rejects.toBeInstanceOf(NotFoundException);
    await expect(service({ ...linked, quotingSend: null }).svc.sceneForClient(CLIENT, QUOTE, VERSION)).rejects.toBeInstanceOf(NotFoundException);
    await expect(service(null).svc.sceneForClient(CLIENT, QUOTE, VERSION)).rejects.toBeInstanceOf(NotFoundException);
  });
});
