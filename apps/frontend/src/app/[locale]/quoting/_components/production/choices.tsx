'use client';

import { useTranslations } from 'next-intl';
import type { QuotingDraft } from '@marketplace/shared';
import { cabinetChoices, type Cabinet } from '@/lib/quoting/production-model';
import { updateCabinet, type DraftCabinet } from '@/lib/quoting/workspace-model';
import { Segmented } from './bits';

// docs/23 — „Alegeri pentru găurire”: partea balamalelor pe fiecare usa si sertarele deasupra sau sub usi. Se scriu in
// ciorna, pe corp (`production`), prin editarea obisnuita a spatiului de lucru: se salveaza, apoi productia se recalculeaza.
// Pretul nu se schimba.
type Side = 'LEFT' | 'RIGHT';
type Edit = (fn: (d: QuotingDraft) => QuotingDraft, group?: string | null) => void;

/** alegerea scrisa pe corp: locul din lista = numarul usii; celelalte usi raman cum erau (null = dupa regula) */
export function withHinge(production: DraftCabinet['production'], door: number, side: Side): NonNullable<DraftCabinet['production']> {
  const hinges: (Side | null)[] = [...(production?.hinges ?? [])];
  while (hinges.length <= door) hinges.push(null);
  hinges[door] = side;
  return { ...production, hinges };
}

export function DrillingChoices({ cabinet, draft, edit, stale }: { cabinet: Cabinet; draft: QuotingDraft; edit: Edit; stale: boolean }) {
  const t = useTranslations('Quoting.production.choices');
  const own = (draft.corpuri as DraftCabinet[]).find((c) => c.id === cabinet.id);
  const choices = own ? cabinetChoices(cabinet, own) : null;
  if (!own || !choices) return null;
  // cat se recalculeaza: ce a ales omul; altfel ce a folosit calculul (o alegere pe care motorul nu o poate urma se vede)
  const hingeOf = (door: number, side: Side): Side => (stale ? (own.production?.hinges?.[door] ?? side) : side);
  const write = (next: NonNullable<DraftCabinet['production']>) => edit((d) => updateCabinet(d, cabinet.id, { production: next }));
  const sides = [{ value: 'LEFT' as Side, label: t('LEFT') }, { value: 'RIGHT' as Side, label: t('RIGHT') }];
  return (
    <section className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-border px-3 py-1.5" aria-label={t('title')} title={t('hint')} data-testid="production-choices">
      <h3 className="text-meta font-medium text-muted-foreground">{t('title')}</h3>
      {choices.hinges.map(({ door, side }) => (
        <div key={door} className="flex items-center gap-1.5 text-xs">
          <span>{t('hinges', { n: door + 1 })}</span>
          <Segmented label={t('hinges', { n: door + 1 })} value={hingeOf(door, side)} options={sides} onChange={(v) => write(withHinge(own.production, door, v))} testId={`choice-hinge-${door + 1}`} />
        </div>
      ))}
      {choices.drawersAt && (
        <div className="flex items-center gap-1.5 text-xs">
          <span>{t('drawers')}</span>
          <Segmented
            label={t('drawers')}
            value={(stale && own.production?.drawersAt) || choices.drawersAt}
            options={[{ value: 'TOP' as const, label: t('TOP') }, { value: 'BOTTOM' as const, label: t('BOTTOM') }]}
            onChange={(v) => write({ ...own.production, drawersAt: v })}
            testId="choice-drawers"
          />
        </div>
      )}
    </section>
  );
}
