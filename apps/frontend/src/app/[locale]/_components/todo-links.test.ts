import type { DashboardActionItemDto, DashboardActionKind } from '@marketplace/shared';
import { describe, expect, it } from 'vitest';
import en from '../../../messages/en.json';
import ro from '../../../messages/ro.json';
import { TODO_DUE_KEY, todoHref } from './todo-links';

const item = (kind: DashboardActionKind, claimSlotId: string | null = null): DashboardActionItemDto => ({ kind, requestId: 'r', claimSlotId, title: 'Dulap dormitor', count: null, dueAt: null });

describe('lucrurile de facut', () => {
  it('fiecare duce la pagina unde se rezolva', () => {
    expect([
      item('OFFERS_TO_REVIEW'),
      item('DELIVERY_TO_CONFIRM'),
      item('CLARIFICATION_TO_ANSWER'),
      item('REQUEST_EXPIRING'),
      item('UNASSIGNED_CLAIM', 's'),
      item('SLA_DUE_SOON', 's'),
      // preluarea a disparut intre timp
      item('SLA_DUE_SOON'),
    ].map(todoHref)).toEqual([
      '/requests/r/offers',
      '/requests/r/offers',
      '/requests/r/offers',
      '/requests/r',
      '/marketplace/claims/s',
      '/marketplace/claims/s',
      '/marketplace/claims',
    ]);
  });

  it('termenul fiecaruia se citeste in ambele limbi', () => {
    for (const key of Object.values(TODO_DUE_KEY)) for (const messages of [ro, en]) expect(messages.Dashboard.todo[key]).toContain('{when}');
  });
});
