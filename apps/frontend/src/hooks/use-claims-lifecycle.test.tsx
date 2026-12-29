import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { api } from '@/lib/api';
import { useAnswerClarification } from './use-claims-lifecycle';

vi.mock('@/lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api')>()),
  api: vi.fn(),
}));

describe('useAnswerClarification', () => {
  it('dupa raspuns, „acasă” nu mai cere acelasi raspuns: si lista de lucruri de facut se reincarca', async () => {
    vi.mocked(api).mockResolvedValue({ id: 'q1', status: 'ANSWERED' } as never);
    const client = new QueryClient();
    const todo = ['requests', 'dashboard-stats'];
    const questions = ['lifecycle', 'clarifications', 'request', 'r1'];
    client.setQueryData(todo, { actions: [] });
    client.setQueryData(questions, []);
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    const answer = renderHook(() => useAnswerClarification(), { wrapper });
    await act(async () => void (await answer.result.current.mutateAsync({ id: 'q1', answerText: 'Da' })));
    expect(api).toHaveBeenCalledWith('/client/clarifications/q1/answer', { method: 'POST', body: JSON.stringify({ answerText: 'Da' }) });
    expect(client.getQueryState(todo)?.isInvalidated).toBe(true);
    expect(client.getQueryState(questions)?.isInvalidated).toBe(true);
  });
});
