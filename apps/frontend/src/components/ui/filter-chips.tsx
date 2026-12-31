'use client';
import * as React from 'react';
import { cn } from '@/lib/utils';

// FilterChips — pastile de filtru: un singur stil, grup etichetat, aria-pressed.
export interface FilterChipOption<V extends string> {
  value: V;
  label: React.ReactNode;
  count?: number;
  /** inainte de eticheta */
  icon?: React.ReactNode;
  /** dupa eticheta (ex. punct de necitit) */
  indicator?: React.ReactNode;
  /** retras cand neselectat (ex. numar 0): chenar punctat, fara fond; scrisul ramane lizibil */
  dimmed?: boolean;
  disabled?: boolean;
}

type SingleProps<V extends string> = {
  multiple?: false;
  value: V | null;
  onChange: (value: V | null) => void;
  /** click pe cel activ → onChange(null) */
  allowDeselect?: boolean;
};
type MultiProps<V extends string> = {
  multiple: true;
  value: V[];
  onChange: (value: V[]) => void;
};

export type FilterChipsProps<V extends string> = (SingleProps<V> | MultiProps<V>) & {
  options: readonly FilterChipOption<V>[];
  /** aria-label pe grup */
  label: string;
  size?: 'sm' | 'md';
  /**
   * pe telefon un singur rand, derulabil in lateral si intins pana la marginile ecranului (ultima pastila
   * se vede taiata); de la 640px pastilele curg normal. Cere un parinte cu `px-4` (paginile clientului).
   */
  scroll?: boolean;
  className?: string;
};

export function FilterChips<V extends string>(props: FilterChipsProps<V>) {
  const { options, label, size = 'md', scroll = false, className } = props;

  const isSelected = (v: V) => (props.multiple ? props.value.includes(v) : props.value === v);

  const toggle = (v: V) => {
    if (props.multiple) {
      props.onChange(props.value.includes(v) ? props.value.filter((x) => x !== v) : [...props.value, v]);
    } else if (props.value === v && props.allowDeselect) {
      props.onChange(null);
    } else {
      props.onChange(v);
    }
  };

  return (
    <div
      role="group"
      aria-label={label}
      className={cn(
        'flex flex-wrap gap-2',
        // py: inelul de focus nu se taie in randul derulabil
        scroll &&
          'max-sm:-mx-4 max-sm:-my-1 max-sm:flex-nowrap max-sm:overflow-x-auto max-sm:overscroll-x-contain max-sm:px-4 max-sm:py-1 max-sm:[scrollbar-width:none]',
        className,
      )}
    >
      {options.map((o) => {
        const selected = isSelected(o.value);
        return (
          <button
            key={o.value}
            type="button"
            aria-pressed={selected}
            disabled={o.disabled}
            onClick={() => toggle(o.value)}
            className={cn(
              'inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border transition-colors disabled:opacity-50',
              // md = tinta de 44px pe telefon, 40px de la 640px; sm ramane compact pentru randuri dense
              size === 'sm' ? 'px-3 py-1 text-xs' : 'min-h-11 px-3.5 py-1.5 text-sm sm:min-h-10',
              selected
                ? 'border-walnut bg-walnut text-primary-foreground'
                : 'border-border-2 bg-surface text-muted-foreground hover:border-muted-2 hover:text-foreground',
              o.dimmed && !selected && 'border-dashed bg-transparent',
            )}
          >
            {o.icon}
            {o.label}
            {o.count !== undefined && <span className="ml-0.5 text-xs tabular-nums">{o.count}</span>}
            {o.indicator}
          </button>
        );
      })}
    </div>
  );
}
