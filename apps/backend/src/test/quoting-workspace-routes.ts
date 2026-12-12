import type { CompanyPermission } from '@marketplace/shared';
import type { QuotingAccessKind } from '../modules/quoting/quoting-access.guard';

// OR-4 — lista COMPLETA a rutelor din QuotingWorkspaceController, clasificata de mana (ca QUOTING_ROUTES pentru OR-3).
// access: null = ruta fara QuotingAccessGuard (raspunde si firmei fara QUOTING_TOOL, cu modul NONE).
export const QUOTING_WORKSPACE_ROUTES: Record<string, { access: QuotingAccessKind | null; permission: CompanyPermission }> = {
  access: { access: null, permission: 'QUOTING_USE' },
  engine: { access: 'WRITE', permission: 'QUOTING_COSTS_VIEW' },
};
