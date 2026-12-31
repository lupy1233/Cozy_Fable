import type { production } from '@marketplace/pricing';

// Ce placa e front. Fisier separat, doar cu tipuri din motor: butonul „Vezi in camera ta” il cere si pe pagini publice, iar
// viewer-model.ts ar aduce acolo tot motorul de pret.
const FRONT_KINDS: ReadonlySet<production.BoardKind> = new Set(['DOOR', 'SLIDING_DOOR', 'FLAP', 'DRAWER_FRONT', 'PULLOUT_FRONT', 'APPLIANCE_FRONT']);
export const isFront = (kind: production.BoardKind): boolean => FRONT_KINDS.has(kind);
