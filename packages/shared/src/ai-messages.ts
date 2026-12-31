import { z } from 'zod';
import type { MeteredPlanFeatureKey } from './plan-features';

/* D-OR-41 (PO, 2026-12-30: „facem pachete de mesaje”) — mesajele AI cumparate de firma.
   - Se folosesc DUPA limita lunara a planului: intai unitatile din abonament, apoi soldul cumparat.
   - O singura moneda pentru toata unealta: un mesaj in chatul 3D = 1; o citire (schita sau propunerea din cerere) = setarea
     `ai_sketch_read_messages` din Admin. Creditele marketplace (preluarile) raman separate: alt sold, alt registru.
   - Nu expira, dar se pot folosi si cumpara doar cu un abonament activ care include AI-ul (ca la credite, docs/03 §4.16).
   - Pachetele stau in baza (`ai_message_packages`) si pornesc OPRITE: PO le pune in vanzare din Admin. */

export const AI_MESSAGE_SETTING_KEYS = { perSketchRead: 'ai_sketch_read_messages' } as const;
export const AI_SKETCH_READ_MESSAGES_DEFAULT = 3;
export const AI_SKETCH_READ_MESSAGES_MAX = 50;

export type AiMessagesPerUse = Record<MeteredPlanFeatureKey, number>;

/** cate mesaje cumparate ia o folosire a fiecarei functii; o setare stricata cade pe valoarea de pornire */
export function aiMessagesPerUse(perSketchRead: number): AiMessagesPerUse {
  const ok = Number.isInteger(perSketchRead) && perSketchRead >= 1 && perSketchRead <= AI_SKETCH_READ_MESSAGES_MAX;
  return { AI_SKETCH_READS: ok ? perSketchRead : AI_SKETCH_READ_MESSAGES_DEFAULT, AI_3D_CHAT: 1 };
}

/** soldul cumparat, asa cum il vede o functie AI: cat ia o folosire si daca firma poate cumpara acum */
export interface AiPackUsageDto {
  balance: number;
  perUse: number;
  canBuy: boolean;
}

/** cate folosiri mai are functia luna asta: din abonament si, dupa ele, din mesajele cumparate */
export function aiUsesLeft(u: { enabled: boolean; limit: number; used: number; pack: Pick<AiPackUsageDto, 'balance' | 'perUse'> }): { plan: number; pack: number } {
  if (!u.enabled) return { plan: 0, pack: 0 };
  return { plan: Math.max(0, u.limit - u.used), pack: u.pack.perUse > 0 ? Math.max(0, Math.floor(u.pack.balance / u.pack.perUse)) : 0 };
}

export const purchaseAiMessagesSchema = z.object({ aiMessagePackageId: z.string().uuid() });
export type PurchaseAiMessagesInput = z.infer<typeof purchaseAiMessagesSchema>;

/** un pachet in vanzare; TVA-ul si totalul vin calculate din backend, ca la pachetele de credite */
export interface AiMessagePackageDto {
  id: string;
  messages: number;
  priceRon: number; // fara TVA
  vatRate: number;
  vatRon: number;
  totalRon: number;
}

/** de ce nu se pot cumpara mesaje acum: nu primim bani pe ceva ce firma nu poate folosi (aceeasi regula ca h2-3 la credite) */
export const AI_MESSAGES_BLOCK_REASONS = ['NO_ACTIVE_SUBSCRIPTION', 'PLAN_WITHOUT_AI', 'AI_NOT_CONFIGURED'] as const;
export type AiMessagesBlockReason = (typeof AI_MESSAGES_BLOCK_REASONS)[number];

export interface AiMessagesPlanUsageDto {
  feature: MeteredPlanFeatureKey;
  enabled: boolean;
  limit: number;
  used: number;
}

/** GET /billing/ai-messages — soldul firmei, ce da abonamentul luna asta si pachetele puse in vanzare */
export interface AiMessagesDto {
  balance: number;
  perUse: AiMessagesPerUse;
  periodStart: string;
  plan: AiMessagesPlanUsageDto[];
  /** null = firma poate cumpara */
  blocked: AiMessagesBlockReason | null;
  packages: AiMessagePackageDto[];
}

export const AI_MESSAGE_TRANSACTION_TYPES = ['PURCHASE', 'USE', 'REFUND'] as const;
export type AiMessageTransactionType = (typeof AI_MESSAGE_TRANSACTION_TYPES)[number];

export interface AiMessageHistoryItemDto {
  id: string;
  createdAt: string;
  type: AiMessageTransactionType;
  /** marimea miscarii, mereu pozitiva: PURCHASE si REFUND adauga, USE scade */
  amount: number;
  feature: MeteredPlanFeatureKey | null;
  /** cine a folosit mesajele; doar pentru proprietar si manageri */
  memberName: string | null;
}

/** GET /billing/ai-messages/history — miscarile soldului, cele mai noi primele */
export interface AiMessageHistoryPageDto {
  items: AiMessageHistoryItemDto[];
  nextCursor: string | null;
}

export const updateAiMessagePackageSchema = z.object({
  messages: z.number().int().positive().max(100_000).optional(),
  priceRon: z.number().int().positive().max(10_000_000).optional(),
  isActive: z.boolean().optional(),
});
export type UpdateAiMessagePackageInput = z.infer<typeof updateAiMessagePackageSchema>;

export interface AdminAiMessagePackageDto {
  id: string;
  messages: number;
  priceRon: number;
  isActive: boolean;
}
