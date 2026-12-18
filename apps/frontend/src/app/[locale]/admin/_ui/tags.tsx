'use client';

import { cn } from '@/lib/utils';

// Filtrele cu eticheta: numarul sta lipit de nume („Aprobate 9”), filtrul ales e marcat si pentru
// cititoarele de ecran (aria-pressed). Varianta multipla e pentru etichetele pozelor.
export interface TagOption<T extends string> {
  value: T;
  label: string;
  count?: number | null;
}

export function Tags<T extends string>({
  label,
  options,
  value,
  onChange,
  className,
}: {
  label: string;
  options: TagOption<T>[];
  value: T;
  onChange: (value: T) => void;
  className?: string;
}) {
  return (
    <div className={cn('adm-flex adm-wrap', className)} role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={o.value === value} className={cn('adm-tag', o.value === value && 'adm-selected')} onClick={() => onChange(o.value)}>
          {o.count == null ? o.label : `${o.label} ${o.count}`}
        </button>
      ))}
    </div>
  );
}

export function MultiTags<T extends string>({ label, options, value, onChange }: { label: string; options: TagOption<T>[]; value: T[]; onChange: (value: T[]) => void }) {
  return (
    <div className="adm-flex adm-wrap" role="group" aria-label={label}>
      {options.map((o) => {
        const on = value.includes(o.value);
        return (
          <button
            key={o.value}
            type="button"
            aria-pressed={on}
            className={cn('adm-tag', on && 'adm-selected')}
            onClick={() => onChange(on ? value.filter((v) => v !== o.value) : [...value, o.value])}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
