import type { CompanyPermission } from '@marketplace/shared';
import type { QuotingAccessKind } from '../modules/quoting/quoting-access.guard';

// OR-5 — lista COMPLETA a rutelor din QuotingAiController, clasificata de mana (ca QUOTING_IMPORT_ROUTES).
// Citirea schitei si propunerea din cerere sunt unealta oricarui membru (QUOTING_USE, ca importul); consuma din limita
// lunara AI_SKETCH_READS a firmei. Raspunsurile au doar pretul de vanzare propus, niciun cost (D-OR-26).
export const QUOTING_AI_ROUTES: Record<string, { access: QuotingAccessKind; permission: CompanyPermission }> = {
  usage: { access: 'READ', permission: 'QUOTING_USE' },
  listSketches: { access: 'READ', permission: 'QUOTING_USE' },
  presignSketch: { access: 'WRITE', permission: 'QUOTING_USE' },
  confirmSketch: { access: 'WRITE', permission: 'QUOTING_USE' },
  deleteSketch: { access: 'WRITE', permission: 'QUOTING_USE' },
  readSketch: { access: 'WRITE', permission: 'QUOTING_USE' },
  proposeFromRequest: { access: 'WRITE', permission: 'QUOTING_USE' },
  importProposal: { access: 'WRITE', permission: 'QUOTING_USE' },
  // OR-7c: chatul AI pe 3D (limita lunara AI_3D_CHAT, separata); contorul e o citire
  chat3dUsage: { access: 'READ', permission: 'QUOTING_USE' },
  chat3d: { access: 'WRITE', permission: 'QUOTING_USE' },
};
