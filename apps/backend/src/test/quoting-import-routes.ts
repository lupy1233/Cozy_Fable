import type { CompanyPermission } from '@marketplace/shared';
import type { QuotingAccessKind } from '../modules/quoting/quoting-access.guard';

// OR-5a — lista COMPLETA a rutelor din QuotingImportController, clasificata de mana (ca QUOTING_ROUTES).
// Importul e unealta de lucru a oricarui membru (QUOTING_USE, ca ciorna); raspunsurile nu au costuri (D-OR-26).
// Previzualizarea ruleaza motorul si nu poate merge in doar citire: WRITE, ca /calculate.
export const QUOTING_IMPORT_ROUTES: Record<string, { access: QuotingAccessKind; permission: CompanyPermission }> = {
  importPreview: { access: 'WRITE', permission: 'QUOTING_USE' },
  importPieces: { access: 'WRITE', permission: 'QUOTING_USE' },
  createFromStudio: { access: 'WRITE', permission: 'QUOTING_USE' },
  undoImport: { access: 'WRITE', permission: 'QUOTING_USE' },
  requestSources: { access: 'READ', permission: 'QUOTING_USE' },
};
