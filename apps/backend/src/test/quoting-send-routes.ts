import type { CompanyPermission } from '@marketplace/shared';
import type { QuotingAccessKind } from '../modules/quoting/quoting-access.guard';

// OR-6 — lista COMPLETA a rutelor din QuotingSendController, clasificata de mana (ca QUOTING_DOCUMENTS_ROUTES).
// Optiunile sunt READ (motivul se arata si in doar citire); trimiterea e WRITE (D-OR-16 / D-OR-27).
export const QUOTING_SEND_ROUTES: Record<string, { access: QuotingAccessKind; permission: CompanyPermission }> = {
  sendOptions: { access: 'READ', permission: 'QUOTING_USE' },
  send: { access: 'WRITE', permission: 'QUOTING_USE' },
};
