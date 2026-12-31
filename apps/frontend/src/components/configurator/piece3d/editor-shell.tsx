'use client';

import type { LucideIcon } from 'lucide-react';
import { ArrowRight } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useId, useRef, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import { cn } from '@/lib/utils';
import { isNarrow, useClearOfStage, type EditorLayout } from './editor-layout';

// Rama editorului 3D. Ingust (telefon, tableta): modelul si randul de parti lipite sus, sub ele
// panoul partii alese. Lat: modelul in stanga, toate partile deschise in dreapta. Acelasi arbore in
// ambele cazuri: scena 3D nu se demonteaza cand se schimba latimea.

export interface EditorPart {
  id: string;
  label: string;
  icon?: LucideIcon;
  content: ReactNode;
}

export function EditorShell({
  layout, root, sticky, panel, top, stage, beside, parts, part, onPart, footer,
}: {
  layout: EditorLayout;
  root: RefObject<HTMLDivElement | null>;
  sticky: RefObject<HTMLDivElement | null>;
  panel: RefObject<HTMLDivElement | null>;
  top: number;
  stage: ReactNode;
  // pe lat: desenul din fata, sub model
  beside?: ReactNode;
  parts: readonly EditorPart[];
  part?: string;
  onPart?: (id: string) => void;
  footer: ReactNode;
}) {
  const t = useTranslations('Configurator.config3d');
  const id = useId();
  const narrow = isNarrow(layout);
  useClearOfStage({ sticky, panel, top, narrow });
  const current = parts.find((p) => p.id === part) ?? parts[0];
  const tabs = narrow && parts.length > 1;
  const next = tabs ? parts[parts.indexOf(current) + 1] : undefined;
  // loc pentru doua coloane de comenzi: dimensiunile si aspectul langa model, interiorul alaturi
  const three = layout === 'large' && parts.length > 2;
  return (
    <div
      ref={root}
      data-piece3d
      data-layout={layout}
      className={cn(
        narrow ? 'flex flex-col' : 'grid items-start',
        layout === 'wide' && 'grid-cols-[minmax(0,1fr)_19.5rem] gap-x-5',
        layout === 'large' && (three ? 'grid-cols-[minmax(0,1fr)_38.25rem] gap-x-5' : 'grid-cols-[minmax(0,1fr)_36rem] gap-x-6'),
      )}
    >
      <div ref={sticky} className={cn('sticky min-w-0 bg-surface', narrow ? 'z-10 -mt-2 py-2' : 'flex flex-col gap-3')} style={{ top: narrow ? top : top + 12 }}>
        {stage}
        {tabs && <PartTabs id={id} parts={parts} current={current.id} onPart={onPart} label={t('parts.label')} />}
        {!narrow && beside}
        {!narrow && footer}
      </div>
      <div className="flex min-w-0 flex-col [&_:is(button,input,select)]:scroll-mb-24 [&_:is(button,input,select)]:scroll-mt-[var(--clear-top,5rem)]">
        {narrow ? (
          <div
            ref={panel}
            id={`${id}-panel`}
            {...(tabs ? { role: 'tabpanel', 'aria-labelledby': `${id}-${current.id}` } : {})}
            className="pt-1"
          >
            {current.content}
            {next && (
              <button
                type="button"
                onClick={() => onPart?.(next.id)}
                className="mt-3 flex min-h-12 w-full touch-manipulation items-center justify-center gap-2 rounded-md border border-border-2 bg-surface px-4 text-sm font-medium text-walnut shadow-sm hover:border-muted-2 hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut"
              >
                {t('parts.next', { part: next.label })}
                <ArrowRight aria-hidden className="h-4 w-4" />
              </button>
            )}
          </div>
        ) : (
          <div ref={panel} className={three ? 'grid grid-cols-[19rem_18rem] grid-rows-[auto_1fr] gap-x-5' : 'flex flex-col'}>
            {parts.map((p, i) => (
              <section
                key={p.id}
                data-part={p.id}
                aria-labelledby={parts.length > 1 ? `${id}-${p.id}` : undefined}
                className={cn(
                  'scroll-mt-20',
                  three
                    ? i === 1 ? 'col-start-2 row-span-2 row-start-1 border-l border-border pl-4' : i === 2 && 'mt-3 border-t border-border pt-3'
                    : i > 0 && 'mt-2.5 border-t border-border pt-2.5',
                )}
              >
                {parts.length > 1 && (
                  <h3 id={`${id}-${p.id}`} className="heading-card mb-1">
                    {p.label}
                  </h3>
                )}
                {p.content}
              </section>
            ))}
          </div>
        )}
        {narrow && footer}
      </div>
    </div>
  );
}

function PartTabs({ id, parts, current, onPart, label }: { id: string; parts: readonly EditorPart[]; current: string; onPart?: (id: string) => void; label: string }) {
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  const onKey = (e: KeyboardEvent, index: number) => {
    const to = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: parts.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    const target = parts[(to + parts.length) % parts.length];
    onPart?.(target.id);
    buttons.current.get(target.id)?.focus();
  };
  return (
    <div role="tablist" aria-label={label} className="mt-2 flex gap-1 rounded-xl bg-surface-2 p-1 shadow-well">
      {parts.map(({ id: value, label: name, icon: Icon }, index) => {
        const chosen = value === current;
        return (
          <button
            key={value}
            ref={(el) => { if (el) buttons.current.set(value, el); else buttons.current.delete(value); }}
            type="button"
            role="tab"
            id={`${id}-${value}`}
            aria-selected={chosen}
            aria-controls={`${id}-panel`}
            tabIndex={chosen ? 0 : -1}
            onClick={() => onPart?.(value)}
            onKeyDown={(e) => onKey(e, index)}
            className={cn(
              'flex min-h-11 flex-1 touch-manipulation items-center justify-center gap-1.5 rounded-lg px-1 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-walnut',
              chosen ? 'bg-surface font-semibold text-walnut-deep shadow-sm' : 'font-medium text-ink-2 hover:text-foreground',
            )}
          >
            {Icon && <Icon aria-hidden className="h-4 w-4 max-[359px]:hidden" />}
            {name}
          </button>
        );
      })}
    </div>
  );
}
