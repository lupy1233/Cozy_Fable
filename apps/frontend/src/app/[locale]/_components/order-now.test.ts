import type { ExecutionStage } from '@marketplace/shared';
import { describe, expect, it } from 'vitest';
import { nextStage, orderNow, type OrderFacts, type OrderNow } from './order-now';

// Propozitia din capul comenzii trebuie sa fie adevarata pentru starea ei: tabelul spune ce apare cand.

const ALL: ExecutionStage[] = ['MEASUREMENTS', 'CONTRACT', 'PRODUCTION', 'INSTALLATION'];
const ticked = (...done: ExecutionStage[]) =>
  ALL.map((stage) => ({ stage, done: done.includes(stage), completedAt: null, completedByName: null }));
const mine = { openedBy: 'CLIENT', response: null } as const;
const theirs = { openedBy: 'COMPANY', response: null } as const;

const now = (over: Partial<OrderFacts>): OrderNow =>
  orderNow({ status: 'IN_EXECUTION', stages: ticked(), openCase: null, overdue: false, asksReview: false, ...over });

describe('nextStage', () => {
  it('urmeaza etapa de dupa ultima bifata, chiar daca firma a sarit peste una', () => {
    expect(nextStage(ticked())).toBe('MEASUREMENTS');
    expect(nextStage(ticked('MEASUREMENTS'))).toBe('CONTRACT');
    // contractul a ramas nebifat, dar productia e gata: nu-l mai trimitem pe client la contract
    expect(nextStage(ticked('MEASUREMENTS', 'PRODUCTION'))).toBe('INSTALLATION');
    expect(nextStage(ticked(...ALL))).toBeNull();
    expect(nextStage([])).toBe(null);
  });
});

describe('orderNow', () => {
  it.each<[string, Partial<OrderFacts>, OrderNow]>([
    ['proaspat acceptata', { status: 'ACCEPTED' }, 'MEASUREMENTS'],
    ['fara etape trimise de server', { status: 'ACCEPTED', stages: [] }, 'START'],
    ['doua etape bifate', { stages: ticked('MEASUREMENTS', 'CONTRACT') }, 'PRODUCTION'],
    ['toate bifate, nelivrata', { stages: ticked(...ALL) }, 'DELIVERY'],
    ['data din oferta a trecut', { overdue: true, stages: ticked('MEASUREMENTS') }, 'OVERDUE'],
    ['firma a raportat, clientul n-a raspuns', { openCase: theirs, overdue: true }, 'ANSWER'],
    ['firma a raportat, clientul a raspuns', { openCase: { ...theirs, response: 'CONTESTED' } }, 'ANSWERED'],
    ['raportul clientului, in lucru', { openCase: mine }, 'REPORTED'],
    ['livrata', { status: 'DELIVERED_BY_COMPANY' }, 'DELIVERED'],
    ['livrata, cu un raport vechi al firmei: tot confirmarea e mutarea clientului', { status: 'DELIVERED_BY_COMPANY', openCase: theirs }, 'DELIVERED'],
    ['livrata, cu raportul clientului', { status: 'DELIVERED_BY_COMPANY', openCase: mine }, 'REPORTED'],
    ['finalizata fara recenzie', { status: 'COMPLETED', asksReview: true }, 'REVIEW'],
    ['finalizata, cu raport in garantie: raportul trece inaintea recenziei', { status: 'COMPLETED', asksReview: true, openCase: mine }, 'REPORTED'],
    ['finalizata cu recenzie', { status: 'COMPLETED' }, 'COMPLETED'],
    ['in disputa', { status: 'DISPUTED', openCase: mine }, 'DISPUTED'],
    ['anulata', { status: 'CANCELLED', openCase: theirs }, 'CANCELLED'],
  ])('%s', (_name, over, expected) => {
    expect(now(over)).toBe(expected);
  });
});
