'use client';

import type { InspirationColor, ItemSystem, Material } from '@marketplace/shared';
import { useTranslations } from 'next-intl';
import { FilterChips } from '@/components/ui/filter-chips';
import { cn } from '@/lib/utils';
import { COLOR_FILTERS, COLOR_SWATCH, MATERIAL_FILTERS, SYSTEM_FILTERS, type IdeaFilters } from './idea-filters';

// Cele trei grupuri de filtre, ca pastile: aceleasi in foaia de pe telefon si in panourile de pe ecranul lat.
export type FilterGroupKey = 'colors' | 'materials' | 'systems';
export const FILTER_GROUPS: readonly FilterGroupKey[] = ['colors', 'materials', 'systems'];

export function Swatch({ color, className }: { color: InspirationColor; className?: string }) {
  return <span aria-hidden className={cn('inline-block size-4 shrink-0 rounded-full border border-black/10', className)} style={{ background: COLOR_SWATCH[color] }} />;
}

/** numele unui grup si al optiunilor lui; serverul poate trimite o valoare pe care pagina nu o stie inca (null) */
export function useFilterLabels() {
  const t = useTranslations('Inspiration');
  const tc = useTranslations('Configurator.common');
  const known = (has: boolean, text: () => string) => (has ? text() : null);
  return {
    group: (key: FilterGroupKey) => t(key === 'colors' ? 'filters.color' : key === 'materials' ? 'filters.material' : 'filters.opening'),
    color: (c: InspirationColor) => known(t.has(`colors.${c}`), () => t(`colors.${c}`)),
    material: (m: Material) => known(tc.has(`materials.${m}.label`), () => tc(`materials.${m}.label`)),
    system: (s: ItemSystem) => known(tc.has(`systems.${s}.label`), () => tc(`systems.${s}.label`)),
  };
}

export function FilterOptions({ group, filters, onChange }: { group: FilterGroupKey; filters: IdeaFilters; onChange: (next: IdeaFilters) => void }) {
  const labels = useFilterLabels();
  const label = labels.group(group);
  if (group === 'colors') {
    return (
      <FilterChips<InspirationColor>
        multiple
        label={label}
        value={filters.colors}
        onChange={(colors) => onChange({ ...filters, colors })}
        options={COLOR_FILTERS.map((c) => ({ value: c, label: labels.color(c), icon: <Swatch color={c} /> }))}
      />
    );
  }
  if (group === 'materials') {
    return (
      <FilterChips<Material>
        multiple
        label={label}
        value={filters.materials}
        onChange={(materials) => onChange({ ...filters, materials })}
        options={MATERIAL_FILTERS.map((m) => ({ value: m, label: labels.material(m) }))}
      />
    );
  }
  return (
    <FilterChips<ItemSystem>
      multiple
      label={label}
      value={filters.systems}
      onChange={(systems) => onChange({ ...filters, systems })}
      options={SYSTEM_FILTERS.map((s) => ({ value: s, label: labels.system(s) }))}
    />
  );
}
