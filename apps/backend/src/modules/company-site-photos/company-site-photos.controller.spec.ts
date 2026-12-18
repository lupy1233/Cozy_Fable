import { GUARDS_METADATA } from '@nestjs/common/constants';
import { ROLES_KEY } from '../auth/decorators/roles.decorator';
import { CompanyApprovedGuard } from '../../common/guards/company-approved.guard';
import { COMPANY_PERMISSION_KEY, CompanyPermissionGuard } from '../../common/guards/company-permission.guard';
import { PLAN_FEATURE_KEY, PlanFeatureGuard } from '../entitlements/plan-feature.guard';
import { AdminCompanySiteController, CompanySitePhotosController } from './company-site-photos.controller';

// D-E15-3: portile rutelor (firma aprobata, dreptul pe profil, functia de plan) stau doar in decoratori.
describe('rutele pozelor de pe site', () => {
  const handlers = CompanySitePhotosController.prototype;

  it.each(['save', 'search', 'add', 'dismiss'] as const)('%s cere firma aprobata, dreptul pe profil si planul, in ordinea asta', (name) => {
    expect(Reflect.getMetadata(GUARDS_METADATA, handlers[name])).toEqual([CompanyApprovedGuard, CompanyPermissionGuard, PlanFeatureGuard]);
    expect(Reflect.getMetadata(COMPANY_PERMISSION_KEY, handlers[name])).toBe('COMPANY_PROFILE_EDIT');
    expect(Reflect.getMetadata(PLAN_FEATURE_KEY, handlers[name])).toBe('PORTFOLIO_INSPIRATION');
  });

  it.each(['get', 'withdraw'] as const)('%s merge si fara plan: rolul se verifica in serviciu', (name) => {
    expect(Reflect.getMetadata(GUARDS_METADATA, handlers[name])).toBeUndefined();
  });

  it('rolurile: firma, respectiv admin', () => {
    expect(Reflect.getMetadata(ROLES_KEY, CompanySitePhotosController)).toEqual(['COMPANY_USER']);
    expect(Reflect.getMetadata(ROLES_KEY, AdminCompanySiteController)).toEqual(['ADMIN']);
  });
});
