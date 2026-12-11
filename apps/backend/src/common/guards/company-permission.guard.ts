import { CanActivate, ExecutionContext, ForbiddenException, Injectable, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ERROR_CODES, can, type CompanyPermission } from '@marketplace/shared';
import type { RequestWithCompany } from '../company-context/company-context';

export const COMPANY_PERMISSION_KEY = 'requiredCompanyPermission';

// OR-3 (D-OR-7): ruta cere o permisiune din matricea COMPANY_ROLE_PERMISSIONS (shared).
// Pe handler bate clasa. Ruleaza DUPA CompanyApprovedGuard (companyContext setat).
export const RequireCompanyPermission = (permission: CompanyPermission) => SetMetadata(COMPANY_PERMISSION_KEY, permission);

@Injectable()
export class CompanyPermissionGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const permission = this.reflector.getAllAndOverride<CompanyPermission | undefined>(COMPANY_PERMISSION_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!permission) return true;
    const role = context.switchToHttp().getRequest<RequestWithCompany>().companyContext?.memberRole;
    if (!can(role, permission)) {
      throw new ForbiddenException({
        code: ERROR_CODES.FORBIDDEN,
        message: 'Your role in the company does not allow this action',
        details: { permission },
      });
    }
    return true;
  }
}
