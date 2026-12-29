import { useId, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** O alegere din cateva: randuri de 44px cu chenar (pe ecran lat, doua pe rand), nu butoane radio mici. */
export function RadioOptions<T extends string>({
  legend,
  options,
  value,
  onChange,
  children,
}: {
  legend: string;
  options: readonly { value: T; label: string }[];
  value: T | null;
  onChange: (value: T) => void;
  /** sub optiuni, tot in grup (de ex. „Fără motiv”) */
  children?: ReactNode;
}) {
  const name = useId();
  return (
    <fieldset className="text-sm">
      <legend className="mb-2.5 font-medium">{legend}</legend>
      <div className="grid gap-2 sm:grid-cols-2">
        {options.map((o) => (
          <label
            key={o.value}
            className={cn(
              'flex min-h-11 cursor-pointer items-center gap-3 rounded-md border px-3.5 py-2 transition-colors',
              value === o.value ? 'border-walnut bg-walnut-soft' : 'border-border-2 bg-surface hover:border-muted-2',
            )}
          >
            <input
              type="radio"
              name={name}
              value={o.value}
              checked={value === o.value}
              onChange={() => onChange(o.value)}
              className="size-4 shrink-0 accent-walnut"
            />
            {o.label}
          </label>
        ))}
      </div>
      {children}
    </fieldset>
  );
}
