'use client';

import type { InspirationColor } from '@marketplace/shared';
import { ChevronDown, Search, SlidersHorizontal, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import dynamic from 'next/dynamic';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { FILTER_GROUPS, FilterOptions, Swatch, useFilterLabels, type FilterGroupKey } from './filter-groups';
import { chosenCount, type IdeaFilters } from './idea-filters';

const loadSheet = () => import('./filter-sheet').then((m) => m.FilterSheet);
const FilterSheet = dynamic(loadSheet, { ssr: false });

const countDot = 'grid h-5 min-w-5 place-items-center rounded-full bg-walnut px-1.5 text-xs font-semibold tabular-nums text-primary-foreground';

// Cautarea si filtrele: pe telefon un camp si butonul „Filtre” (foaie de jos), de la 768px trei panouri mici.
export function FilterBar({
  query,
  onQuery,
  filters,
  onFilters,
  count,
}: {
  query: string;
  onQuery: (query: string) => void;
  filters: IdeaFilters;
  onFilters: (next: IdeaFilters) => void;
  /** cate idei sunt pe pagina; `null` cat nu se stie (se incarca, eroare sau mai sunt pagini de adus) */
  count: number | null;
}) {
  const t = useTranslations('Inspiration');
  const labels = useFilterLabels();
  const [sheet, setSheet] = useState(false);
  const [panel, setPanel] = useState<FilterGroupKey | null>(null);
  const chosen = chosenCount(filters);

  return (
    <div className="flex items-center gap-2 md:gap-2.5">
      <div className="relative min-w-0 flex-1 md:max-w-[400px]">
        <Search aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 size-[18px] -translate-y-1/2 text-muted-foreground" />
        <Input
          type="search"
          value={query}
          onChange={(e) => onQuery(e.target.value)}
          // rezultatele apar pe loc: „Caută” de pe tastatura telefonului doar o strange
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          enterKeyHint="search"
          spellCheck={false}
          aria-label={t('searchLabel')}
          placeholder={t('searchPlaceholder')}
          className="h-12 text-ellipsis pl-10 md:h-11 [&::-webkit-search-cancel-button]:grayscale"
        />
      </div>

      <Button
        type="button"
        variant="outline"
        className={cn('h-12 shrink-0 px-4 md:hidden', chosen > 0 && 'border-walnut')}
        onPointerDown={() => void loadSheet()}
        onClick={() => setSheet(true)}
      >
        <SlidersHorizontal aria-hidden />
        {t('filtersButton')}
        {chosen > 0 && (
          <>
            <span aria-hidden className={countDot}>
              {chosen}
            </span>
            <span className="sr-only">{t('filtersChosen', { count: chosen })}</span>
          </>
        )}
      </Button>
      {sheet && <FilterSheet filters={filters} onChange={onFilters} onClose={() => setSheet(false)} />}

      <div className="hidden items-center gap-2.5 md:flex">
        {FILTER_GROUPS.map((group) => {
          const n = filters[group].length;
          return (
            <Popover key={group} open={panel === group} onOpenChange={(o) => setPanel(o ? group : null)}>
              <PopoverTrigger asChild>
                <Button type="button" variant="outline" className={cn('h-11 px-4', (n > 0 || panel === group) && 'border-walnut')}>
                  {labels.group(group)}
                  {n > 0 && (
                    <>
                      <span aria-hidden className={countDot}>
                        {n}
                      </span>
                      <span className="sr-only">{t('filtersChosen', { count: n })}</span>
                    </>
                  )}
                  <ChevronDown aria-hidden className={cn('text-muted-foreground transition-transform', panel === group && 'rotate-180')} />
                </Button>
              </PopoverTrigger>
              <PopoverContent align="start" width="lg" className="p-4">
                <FilterOptions group={group} filters={filters} onChange={onFilters} />
              </PopoverContent>
            </Popover>
          );
        })}
      </div>
      <p role="status" className="ml-auto text-sm tabular-nums text-muted-foreground max-md:sr-only">
        {count !== null && t('shownCount', { count })}
      </p>
    </div>
  );
}

export interface ActiveFilter {
  key: string;
  label: string;
  swatch?: InspirationColor;
  remove: () => void;
}

/** filtrele alese, scoase una cate una; randul exista doar cat e ceva ales */
export function ActiveFilters({ items, onClear }: { items: ActiveFilter[]; onClear: () => void }) {
  const t = useTranslations('Inspiration');
  if (items.length === 0) return null;
  return (
    <div className="-mx-4 flex items-center gap-2 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0">
      {items.map((f) => (
        <button
          key={f.key}
          type="button"
          onClick={f.remove}
          aria-label={t('removeFilter', { name: f.label })}
          className="inline-flex h-11 shrink-0 items-center gap-2 rounded-full bg-walnut-soft pl-4 pr-3 text-sm text-walnut-deep outline-none transition-colors hover:bg-surface-3 focus-visible:ring-2 focus-visible:ring-walnut md:h-9"
        >
          {f.swatch && <Swatch color={f.swatch} />}
          {f.label}
          <X aria-hidden className="size-4" />
        </button>
      ))}
      <button type="button" onClick={onClear} className="quiet-link shrink-0 px-1.5 text-sm">
        {t('clearFilters')}
      </button>
    </div>
  );
}
