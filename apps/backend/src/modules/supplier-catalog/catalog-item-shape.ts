import { BadRequestException } from '@nestjs/common';
import { UNITS_BY_GROUP, acceptedGroups, roleDefaultMismatch, unitAllowed } from '@marketplace/pricing';
import { ERROR_CODES } from '@marketplace/shared';
import type { CatalogItemGroup, CatalogItemUnit, Prisma } from '@prisma/client';
import type { PrismaService } from '../../infra/prisma/prisma.service';

type Db = PrismaService | Prisma.TransactionClient;

// catalog-unit-1: motorul citeste pretul dupa grupa (placa = pret pe placa, front MDF / sticla = pe m², blat / cant = pe ml)
// si cauta articolele unui rol in lista grupei. Deci:
//  - unitatea trebuie sa fie cea pe care o citeste motorul pentru grupa (UNITS_BY_GROUP);
//  - rolul trebuie sa fie din aceeasi grupa (un HINGE in grupa SHEET ajunge la placi si retetele nu-l mai gasesc).
//    Exceptie: corpul si frontul primesc si MDF_FINISHED — motorul le cauta in ambele liste (pal si mdf). Spatele si
//    fundul de sertar nu: spatele se citeste doar din lista pfl (catalog-unit-1, runda 2).
// Regula (ROLE_EXTRA_GROUPS / acceptedGroups / roleDefaultMismatch) e in @marketplace/pricing: aceeasi la scriere (aici)
// si la citire (buildEngineCatalog sare peste un articol implicit care nu o mai respecta — runda 3).
export { ROLE_EXTRA_GROUPS, acceptedGroups } from '@marketplace/pricing';

export interface CatalogItemShape {
  roleCode: string;
  group: CatalogItemGroup;
  unit: CatalogItemUnit;
}
export interface ShapeProblem {
  field: 'unit' | 'roleCode' | 'group' | 'item';
  message: string;
  allowed?: readonly string[];
  /* doar la articolul implicit pe rol (role-default-no-role-check) */
  reason?: 'UNKNOWN_ROLE' | 'ROLE_GROUP_MISMATCH' | 'ROLE_LIST_MISMATCH';
}

export type RoleGroups = Map<string, CatalogItemGroup>;

// rolurile active vazute de firma (ale platformei + ale ei) sau de admin (doar ale platformei)
export async function roleGroups(db: Db, companyId: string | null): Promise<RoleGroups> {
  const roles = await db.catalogRole.findMany({
    where: { isActive: true, OR: [{ companyId: null }, ...(companyId ? [{ companyId }] : [])] },
    select: { code: true, group: true },
  });
  return new Map(roles.map((r) => [r.code, r.group]));
}

export function shapeProblem(row: CatalogItemShape, roles: RoleGroups): ShapeProblem | null {
  if (!unitAllowed(row.group, row.unit)) {
    return { field: 'unit', message: `unit ${row.unit} does not fit group ${row.group} (the engine reads its price per ${UNITS_BY_GROUP[row.group].join(' / ')})`, allowed: UNITS_BY_GROUP[row.group] };
  }
  const roleGroup = roles.get(row.roleCode);
  if (!roleGroup) return { field: 'roleCode', message: `unknown roleCode ${row.roleCode}` };
  const accepts = acceptedGroups(row.roleCode, roleGroup);
  if (!accepts.includes(row.group)) return { field: 'group', message: `roleCode ${row.roleCode} belongs to group ${roleGroup}, not ${row.group}`, allowed: accepts };
  return null;
}

// role-default-no-role-check: articolul implicit al unui rol trebuie sa fie unul pe care motorul il cauta pentru rol:
// din grupa rolului (sau MDF la corp / front) si in lista in care se cauta rolul (spatele: doar lista pfl). Se verifica
// grupa, nu rolul articolului: aceeasi placa poate fi implicita pentru corp si pentru front.
export function roleDefaultProblem(roleCode: string, item: Pick<CatalogItemShape, 'roleCode' | 'group'>, roles: RoleGroups): ShapeProblem | null {
  const roleGroup = roles.get(roleCode);
  if (!roleGroup) return { field: 'roleCode', reason: 'UNKNOWN_ROLE', message: `unknown roleCode ${roleCode}` };
  const m = roleDefaultMismatch(roleCode, roleGroup, item);
  return m ? { field: 'item', reason: m.reason, message: m.message, allowed: m.allowed } : null;
}

export async function assertCatalogItemShape(db: Db, row: CatalogItemShape, companyId: string | null): Promise<void> {
  const p = shapeProblem(row, await roleGroups(db, companyId));
  if (p) throw new BadRequestException({ code: ERROR_CODES.VALIDATION_ERROR, message: p.message, details: { field: p.field, allowed: p.allowed ?? null } });
}
