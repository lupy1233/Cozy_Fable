import type { ClientFulfillmentDto, ExecutionStage, ProjectCaseDto, RequestStatus } from '@marketplace/shared';

// Unde e comanda si a cui e mutarea, din date, nu doar din status. Un raport deschis poate fi al firmei, conversatia poate
// fi inchisa, iar firma bifeaza etapele in orice ordine: textele stau in Fulfillment.order.now.<cheie>.

const ORDER_STATUSES: ReadonlySet<RequestStatus> = new Set<RequestStatus>([
  'ACCEPTED',
  'IN_EXECUTION',
  'DELIVERED_BY_COMPANY',
  'COMPLETED',
  'DISPUTED',
  // o cerere se anuleaza doar dupa o oferta acceptata (project-closure.service)
  'CANCELLED',
]);

/** a ales clientul o oferta? Pana atunci nu exista comanda */
export function isOrderStatus(status: RequestStatus): boolean {
  return ORDER_STATUSES.has(status);
}

export type OrderNow =
  | 'START'
  | ExecutionStage
  | 'DELIVERY'
  | 'OVERDUE'
  | 'ANSWER'
  | 'ANSWERED'
  | 'REPORTED'
  | 'DELIVERED'
  | 'REVIEW'
  | 'COMPLETED'
  | 'DISPUTED'
  | 'CANCELLED';

type Stages = ClientFulfillmentDto['stages'];

export const lastTicked = (stages: Stages): number => stages.map((s) => s.done).lastIndexOf(true);

/** etapa care urmeaza dupa ultima bifata; null = dupa ultima etapa mai ramane doar livrarea */
export function nextStage(stages: Stages): ExecutionStage | null {
  return stages[lastTicked(stages) + 1]?.stage ?? null;
}

export interface OrderFacts {
  status: RequestStatus;
  stages: Stages;
  /** raportul inca deschis, al oricarei parti */
  openCase: Pick<ProjectCaseDto, 'openedBy' | 'response'> | null;
  /** data livrarii din oferta a trecut */
  overdue: boolean;
  /** comanda finalizata, fara recenzie */
  asksReview: boolean;
}

export function orderNow({ status, stages, openCase, overdue, asksReview }: OrderFacts): OrderNow {
  if (status === 'CANCELLED') return 'CANCELLED';
  // disputa vine numai din recenzia clientului
  if (status === 'DISPUTED') return 'DISPUTED';
  if (openCase?.openedBy === 'CLIENT') return 'REPORTED';
  if (status === 'COMPLETED') return asksReview ? 'REVIEW' : 'COMPLETED';
  if (status === 'DELIVERED_BY_COMPANY') return 'DELIVERED';
  if (openCase) return openCase.response ? 'ANSWERED' : 'ANSWER';
  if (overdue) return 'OVERDUE';
  if (stages.length === 0) return 'START';
  return nextStage(stages) ?? 'DELIVERY';
}
