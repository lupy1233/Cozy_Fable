import type { CompanyPermission } from '@marketplace/shared';
import type { QuotingAccessKind } from '../modules/quoting/quoting-access.guard';

// OR-4 2b — lista COMPLETA a rutelor din QuotingDocumentsController, clasificata de mana (ca QUOTING_ROUTES).
// Generarea e READ (D-OR-27: din versiunile inghetate si in doar citire); stergerea e WRITE.
export const QUOTING_DOCUMENTS_ROUTES: Record<string, { access: QuotingAccessKind; permission: CompanyPermission }> = {
  documentHeader: { access: 'READ', permission: 'QUOTING_USE' },
  listDocuments: { access: 'READ', permission: 'QUOTING_USE' },
  generateDocument: { access: 'READ', permission: 'QUOTING_USE' },
  downloadDocument: { access: 'READ', permission: 'QUOTING_USE' },
  removeDocument: { access: 'WRITE', permission: 'QUOTING_USE' },
};
