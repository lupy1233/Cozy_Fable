'use client';

import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Sheet, SheetBody, SheetContent, SheetFooter, SheetHeader } from '@/components/ui/sheet';
import { FILTER_GROUPS, FilterOptions, useFilterLabels } from './filter-groups';
import { chosenCount, type IdeaFilters } from './idea-filters';

// Telefon: cele trei panouri intr-o singura foaie. Alegerile se aplica pe loc, in spatele ei; „Vezi ideile” o inchide.
export function FilterSheet({ filters, onChange, onClose }: { filters: IdeaFilters; onChange: (next: IdeaFilters) => void; onClose: () => void }) {
  const t = useTranslations('Inspiration');
  const labels = useFilterLabels();
  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent>
        <SheetHeader title={t('filtersButton')} />
        <SheetBody className="flex flex-col gap-6">
          {FILTER_GROUPS.map((group) => (
            <section key={group}>
              <h3 aria-hidden className="mb-2.5 text-sm font-semibold">
                {labels.group(group)}
              </h3>
              <FilterOptions group={group} filters={filters} onChange={onChange} />
            </section>
          ))}
        </SheetBody>
        <SheetFooter>
          <Button type="button" variant="walnut" size="xl" className="w-full sm:w-auto" onClick={onClose}>
            {t('showResults')}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="xl"
            className="w-full sm:w-auto"
            disabled={chosenCount(filters) === 0}
            onClick={() => onChange({ ...filters, colors: [], materials: [], systems: [] })}
          >
            {t('clearFilters')}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
