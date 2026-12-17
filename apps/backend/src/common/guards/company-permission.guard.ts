import { CanActivate, ExecutionContext, ForbiddenException, Injectable, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ERROR_CODES, type CompanyPermission } from '@marketplace/shared';
import { companyCan, type RequestWithCompany } from '../company-context/company-context';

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
    // OR-4 2b (D-OR-26): permisiunea tine cont de setarile firmei (QUOTING_COSTS_VIEW pentru angajatul obisnuit)
    if (!companyCan(context.switchToHttp().getRequest<RequestWithCompany>().companyContext, permission)) {
      throw new ForbiddenException({
        code: ERROR_CODES.FORBIDDEN,
        message: 'Your role in the company does not allow this action',
        details: { permission },
      });
    }
    return true;
  }
}
