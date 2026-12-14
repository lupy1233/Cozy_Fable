import 'reflect-metadata';
import { UserRole } from '@prisma/client';
import { COMPANY_PERMISSION_KEY } from '../../common/guards/company-permission.guard';
import { ROLES_KEY } from '../auth/decorators/roles.decorator';
import { PLAN_FEATURE_KEY } from '../entitlements/plan-feature.guard';
import { BRANDED_FORM_LOGO_ENTITY_TYPE } from '../uploads/uploads.service';
import { AdminBrandedFormController, CompanyBrandedFormController } from './branded-forms.controller';
import { BrandedFormsService } from './branded-forms.service';

// PL-3 (D-OR-36): logo-ul formularului cu brandul firmei si gardurile rutelor firmei.
//  - firma schimba logo-ul doar cu formularul pornit de admin; adminul si inainte (dar doar pe un rand existent);
//  - doar JPEG / PNG / WebP de cel mult 2 MB; stergerea scoate si obiectul din storage;
//  - rutele de modificare ale firmei cer planul cu BRANDED_REQUEST_FORM si dreptul de editare a profilului.
function setup(row: { enabled: boolean } | null) {
  const prisma = {
    companyBrandedForm: { findUnique: jest.fn().mockResolvedValue(row) },
    attachment: {
      findMany: jest.fn().mockResolvedValue([{ id: 'a1', storageKey: 'branded/a1.png', status: 'SAFE', createdAt: new Date() }]),
      deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
  };
  const storage = { deleteObject: jest.fn().mockResolvedValue(undefined) };
  const uploads = { presign: jest.fn().mockResolvedValue({ attachmentId: 'a2', uploadUrl: 'https://storage.example.test/put' }), confirm: jest.fn() };
  const service = new BrandedFormsService(prisma as never, storage as never, uploads as never, {} as never);
  return { service, prisma, storage, uploads };
}
const png = { filename: 'logo.png', mimeType: 'image/png', sizeBytes: 1000 };

describe('BrandedFormsService — logo-ul', () => {
  it('firma, formular oprit → 409 BRANDED_FORM_UNAVAILABLE, nimic presemnat', async () => {
    const { service, uploads } = setup({ enabled: false });
    await expect(service.presignLogo('c1', png, 'COMPANY')).rejects.toMatchObject({ status: 409, response: { code: 'BRANDED_FORM_UNAVAILABLE' } });
    await expect(service.removeLogo('c1', 'COMPANY')).rejects.toMatchObject({ status: 409 });
    expect(uploads.presign).not.toHaveBeenCalled();
  });

  it('adminul, formular oprit → presemnat pe tipul logo-ului formularului', async () => {
    const { service, uploads } = setup({ enabled: false });
    await service.presignLogo('c1', png, 'ADMIN');
    expect(uploads.presign).toHaveBeenCalledWith(BRANDED_FORM_LOGO_ENTITY_TYPE, 'c1', png, expect.any(Number));
  });

  it('fara rand (formular necreat) → refuzat si pentru admin', async () => {
    const { service, uploads } = setup(null);
    await expect(service.presignLogo('c1', png, 'ADMIN')).rejects.toMatchObject({ status: 409 });
    expect(uploads.presign).not.toHaveBeenCalled();
  });

  it.each([
    [{ ...png, mimeType: 'image/svg+xml' }, 'FILE_TYPE_NOT_ALLOWED'],
    [{ ...png, mimeType: 'image/gif' }, 'FILE_TYPE_NOT_ALLOWED'],
    [{ ...png, sizeBytes: 2 * 1024 * 1024 + 1 }, 'FILE_TOO_LARGE'],
    [{ ...png, sizeBytes: 0 }, 'FILE_TOO_LARGE'],
  ])('%o → 400 %s', async (input, code) => {
    const { service, uploads } = setup({ enabled: true });
    await expect(service.presignLogo('c1', input, 'COMPANY')).rejects.toMatchObject({ status: 400, response: { code } });
    expect(uploads.presign).not.toHaveBeenCalled();
  });

  it('stergerea scoate randul si obiectul din storage', async () => {
    const { service, prisma, storage } = setup({ enabled: true });
    await expect(service.removeLogo('c1', 'COMPANY')).resolves.toEqual({ removed: 1 });
    expect(prisma.attachment.deleteMany).toHaveBeenCalledWith({ where: { id: 'a1', storageKey: 'branded/a1.png' } });
    expect(storage.deleteObject).toHaveBeenCalledWith('branded/a1.png');
  });
});

describe('rutele formularului — gardurile', () => {
  const meta = (key: string, target: object) => Reflect.getMetadata(key, target) as unknown;
  const companyProto = CompanyBrandedFormController.prototype as unknown as Record<string, object>;

  it('controllerul firmei: doar COMPANY_USER; modificarile cer planul si dreptul de editare a profilului', () => {
    expect(meta(ROLES_KEY, CompanyBrandedFormController)).toEqual([UserRole.COMPANY_USER]);
    for (const name of ['update', 'presignLogo', 'confirmLogo', 'removeLogo']) {
      expect([name, meta(PLAN_FEATURE_KEY, companyProto[name]), meta(COMPANY_PERMISSION_KEY, companyProto[name])]).toEqual([
        name, 'BRANDED_REQUEST_FORM', 'COMPANY_PROFILE_EDIT',
      ]);
    }
  });

  it('controllerul de Admin: doar ADMIN', () => {
    expect(meta(ROLES_KEY, AdminBrandedFormController)).toEqual([UserRole.ADMIN]);
  });
});
