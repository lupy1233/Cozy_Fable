import { PATH_METADATA } from '@nestjs/common/constants';
import type { CompanyPermission } from '@marketplace/shared';
import type { QuotingAccessKind } from '../modules/quoting/quoting-access.guard';

// OR-3 — lista COMPLETA a rutelor din QuotingController (celelalte controllere /quoting au fiecare tabelul lor),
// clasificata de mana. O ruta noua pica testul pana e trecuta aici
// cu felul ei (D-OR-12: READ ramane deschisa dupa expirare) si cu permisiunea din firma (D-OR-7).
export const QUOTING_ROUTES: Record<string, { access: QuotingAccessKind; permission: CompanyPermission }> = {
  resolvedCatalog: { access: 'READ', permission: 'QUOTING_USE' },
  catalogOverview: { access: 'READ', permission: 'QUOTING_USE' },
  searchSupplier: { access: 'READ', permission: 'QUOTING_CATALOG_MANAGE' },
  upsertSelection: { access: 'WRITE', permission: 'QUOTING_CATALOG_MANAGE' },
  createItem: { access: 'WRITE', permission: 'QUOTING_CATALOG_MANAGE' },
  updateItem: { access: 'WRITE', permission: 'QUOTING_CATALOG_MANAGE' },
  archiveItem: { access: 'WRITE', permission: 'QUOTING_CATALOG_MANAGE' },
  setRoleDefault: { access: 'WRITE', permission: 'QUOTING_CATALOG_MANAGE' },
  clearRoleDefault: { access: 'WRITE', permission: 'QUOTING_CATALOG_MANAGE' },
  recipes: { access: 'READ', permission: 'QUOTING_USE' },
  upsertRecipe: { access: 'WRITE', permission: 'QUOTING_CATALOG_MANAGE' },
  removeRecipe: { access: 'WRITE', permission: 'QUOTING_CATALOG_MANAGE' },
  exportCatalog: { access: 'READ', permission: 'QUOTING_CATALOG_MANAGE' },
  listImports: { access: 'READ', permission: 'QUOTING_CATALOG_MANAGE' },
  getImport: { access: 'READ', permission: 'QUOTING_CATALOG_MANAGE' },
  previewImport: { access: 'WRITE', permission: 'QUOTING_CATALOG_MANAGE' },
  applyImport: { access: 'WRITE', permission: 'QUOTING_CATALOG_MANAGE' },
  discardImport: { access: 'WRITE', permission: 'QUOTING_CATALOG_MANAGE' },
  rules: { access: 'READ', permission: 'QUOTING_COSTS_VIEW' },
  updateRules: { access: 'WRITE', permission: 'QUOTING_CATALOG_MANAGE' },
  // docs/23 §11: raspunsurile din ecranul intrebarilor, cu aceleasi drepturi ca salvarea regulilor
  answerRules: { access: 'WRITE', permission: 'QUOTING_CATALOG_MANAGE' },
  templates: { access: 'READ', permission: 'QUOTING_USE' },
  // OR-4 2c: sabloanele se scriu doar cu QUOTING_CATALOG_MANAGE (paginile catalogului, regulilor si sabloanelor)
  createTemplate: { access: 'WRITE', permission: 'QUOTING_CATALOG_MANAGE' },
  updateTemplate: { access: 'WRITE', permission: 'QUOTING_CATALOG_MANAGE' },
  archiveTemplate: { access: 'WRITE', permission: 'QUOTING_CATALOG_MANAGE' },
  listProjects: { access: 'READ', permission: 'QUOTING_USE' },
  createProject: { access: 'WRITE', permission: 'QUOTING_USE' },
  getProject: { access: 'READ', permission: 'QUOTING_USE' },
  updateProject: { access: 'WRITE', permission: 'QUOTING_USE' },
  removeProject: { access: 'WRITE', permission: 'QUOTING_USE' },
  calculate: { access: 'READ', permission: 'QUOTING_USE' },
  estimate: { access: 'WRITE', permission: 'QUOTING_USE' },
  listVersions: { access: 'READ', permission: 'QUOTING_USE' },
  freeze: { access: 'WRITE', permission: 'QUOTING_USE' },
  getVersion: { access: 'READ', permission: 'QUOTING_USE' },
  exportProject: { access: 'READ', permission: 'QUOTING_USE' },
  usage: { access: 'READ', permission: 'QUOTING_USE' },
};

export function routeHandlers(controller: { prototype: object }): string[] {
  const proto = controller.prototype as Record<string, unknown>;
  return Object.getOwnPropertyNames(proto).filter(
    (name) => name !== 'constructor' && typeof proto[name] === 'function' && Reflect.getMetadata(PATH_METADATA, proto[name] as object) !== undefined,
  );
}
