'use client';

import { useMemo } from 'react';
import { cn } from '@/lib/utils';
import { HowWeWorkDrawing } from '../../../_components/how-we-work-drawings';
import { answerBody, applyAnswers, firmRules, type FirmRules, type Question, type ReadAnswer, type RuleKey } from './registry';

interface Props {
  firm: FirmRules;
  q: Question;
  advanced: Record<string, unknown>;
  read: ReadAnswer;
  /** cota la care se lucreaza acum: desenul o scoate in evidenta */
  path: RuleKey;
  className?: string;
}

/** Desenul intrebarii, cu raspunsul de pe ecran, inca nesalvat. Isi spune singur continutul cititorului de ecran.
    Pe telefon tine toata latimea cardului: cotele lui sunt scrise pentru o coala de 340 */
export function DrawingSlot({ firm, q, advanced, read, path, className }: Props) {
  const { rules, construction } = useMemo(() => firmRules(applyAnswers(firm.stored, answerBody(firm, q, read)), advanced), [firm, q, advanced, read]);
  return (
    <div className={cn('-mx-4 flex justify-center border-y border-border bg-surface px-1 py-3 sm:mx-0 sm:rounded-lg sm:border-x sm:px-3', className)} data-testid="question-drawing">
      <HowWeWorkDrawing id={q.id} path={path} value={read(path)} rules={rules} construction={construction} />
    </div>
  );
}
