import type { DashboardActionItemDto, DashboardActionKind } from '@marketplace/shared';

// E-admin-platform-44 — „De facut acum”: unde se rezolva fiecare lucru si cum se citeste termenul lui.

export const TODO_DUE_KEY: Record<DashboardActionKind, 'due' | 'autoConfirm' | 'autoCancel' | 'expires'> = {
  OFFERS_TO_REVIEW: 'due',
  DELIVERY_TO_CONFIRM: 'autoConfirm',
  CLARIFICATION_TO_ANSWER: 'due',
  REQUEST_EXPIRING: 'expires',
  UNASSIGNED_CLAIM: 'autoCancel',
  SLA_DUE_SOON: 'due',
};

export function todoHref(item: DashboardActionItemDto): string {
  switch (item.kind) {
    case 'OFFERS_TO_REVIEW':
    case 'DELIVERY_TO_CONFIRM':
    case 'CLARIFICATION_TO_ANSWER':
      return `/requests/${item.requestId}/offers`;
    case 'REQUEST_EXPIRING':
      return `/requests/${item.requestId}`;
    case 'UNASSIGNED_CLAIM':
    case 'SLA_DUE_SOON':
      return item.claimSlotId ? `/marketplace/claims/${item.claimSlotId}` : '/marketplace/claims';
  }
}
