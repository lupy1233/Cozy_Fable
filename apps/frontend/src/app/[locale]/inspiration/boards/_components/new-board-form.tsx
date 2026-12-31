'use client';

import { Loader2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { useCreateBoard } from '@/hooks/use-inspiration-boards';
import { ApiError } from '@/lib/api';
import { BOARD_NAME_MAX } from '../../_components/board-picker';

// Formularul „Colecție nouă”: acelasi in pagina (cand nu exista nicio colectie) si in foaia de pe butonul din antet.
export function useNewBoard(onDone?: () => void) {
  const t = useTranslations('Inspiration');
  const create = useCreateBoard();
  const [name, setName] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const err = create.error instanceof ApiError ? create.error.code : create.isError ? 'UNKNOWN' : null;
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (create.isPending) return;
    // butonul nu sta stins de la inceput: fara nume, te duce la camp
    if (!trimmed) return input.current?.focus();
    create.mutate(trimmed, {
      onSuccess: () => {
        setName('');
        onDone?.();
      },
    });
  };
  const field = (
    <Field
      label={t('boardNameLabel')}
      // limita se spune abia cand te apropii de ea
      hint={name.length > BOARD_NAME_MAX - 15 ? t('boardNameHint', { max: BOARD_NAME_MAX }) : undefined}
      error={err && <span role="alert">{err === 'BOARD_NAME_TAKEN' ? t('boardNameTaken') : t('boardError')}</span>}
    >
      <Input
        ref={input}
        aria-required
        value={name}
        onChange={(e) => {
          setName(e.target.value);
          // eroarea tine de numele trimis; la editare dispare
          if (create.isError) create.reset();
        }}
        placeholder={t('boardNamePlaceholder')}
        maxLength={BOARD_NAME_MAX}
        autoComplete="off"
        className="h-12 sm:h-11"
      />
    </Field>
  );
  const button = (
    <Button type="submit" variant="walnut" size="xl" className="w-full sm:w-auto" disabled={create.isPending}>
      {create.isPending && <Loader2 aria-hidden className="animate-spin" />}
      {t('createBoardCta')}
    </Button>
  );
  return { submit, field, button, focusField: () => input.current?.focus() };
}

export function NewBoardForm({ labelledBy, children }: { labelledBy: string; children?: ReactNode }) {
  const { submit, field, button } = useNewBoard();
  return (
    <form onSubmit={submit} aria-labelledby={labelledBy} className="flex max-w-md flex-col gap-4">
      {field}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
        {button}
        {children}
      </div>
    </form>
  );
}
