'use client';

import { cloneElement, isValidElement, useId, type InputHTMLAttributes, type ReactElement, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { ChevronDown, Search } from 'lucide-react';
import { cn } from '@/lib/utils';

// Campurile consolei. <FormField> leaga eticheta, explicatia si eroarea de control (htmlFor,
// aria-describedby, aria-invalid); controalele de mai jos deseneaza doar cutia.

type Box = { invalid?: boolean; changed?: boolean; boxClassName?: string };
const box = ({ invalid, changed, boxClassName }: Box) => cn('adm-field', changed && 'adm-changed', invalid && 'adm-invalid', boxClassName);

export function TextInput({ unit, invalid, changed, boxClassName, ...props }: InputHTMLAttributes<HTMLInputElement> & Box & { unit?: ReactNode }) {
  return (
    <div className={box({ invalid, changed, boxClassName })}>
      <input aria-invalid={invalid || undefined} {...props} />
      {unit}
    </div>
  );
}

export function TextArea({ invalid, changed, boxClassName, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement> & Box) {
  return (
    <div className={box({ invalid, changed, boxClassName })}>
      <textarea aria-invalid={invalid || undefined} {...props} />
    </div>
  );
}

export function SelectInput({ invalid, changed, boxClassName, children, ...props }: SelectHTMLAttributes<HTMLSelectElement> & Box) {
  return (
    <div className={cn(box({ invalid, changed, boxClassName }), 'adm-selectbox')}>
      <select aria-invalid={invalid || undefined} {...props}>
        {children}
      </select>
      <ChevronDown size={16} />
    </div>
  );
}

export function FormField({
  label,
  hint,
  error,
  className,
  children,
}: {
  label: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  className?: string;
  children: ReactElement<{ id?: string; invalid?: boolean; 'aria-describedby'?: string }>;
}) {
  const auto = useId();
  const id = (isValidElement(children) && children.props.id) || auto;
  const noteId = `${id}-note`;
  const note = error ?? hint;
  return (
    <div className={cn('adm-formfield', className)}>
      <label htmlFor={id}>{label}</label>
      {cloneElement(children, { id, ...(error ? { invalid: true } : null), ...(note ? { 'aria-describedby': noteId } : null) })}
      {note && (
        <small id={noteId} className={error ? 'adm-error' : undefined} role={error ? 'alert' : undefined}>
          {note}
        </small>
      )}
    </div>
  );
}

export function SearchInput({ label, className, ...props }: Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & { label: string }) {
  return (
    <label className={cn('adm-search', className)}>
      <Search size={19} />
      <input type="search" placeholder={label} aria-label={label} {...props} />
    </label>
  );
}

export function SwitchInput({
  checked,
  onChange,
  disabled,
  ...aria
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  id?: string;
  'aria-label'?: string;
  'aria-labelledby'?: string;
  'aria-describedby'?: string;
}) {
  return (
    <button type="button" role="switch" aria-checked={checked} disabled={disabled} className="adm-switch" onClick={() => onChange(!checked)} {...aria}>
      <span />
    </button>
  );
}

export function CheckField({ label, ...props }: Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & { label: ReactNode }) {
  return (
    <label className="adm-flex">
      <input type="checkbox" className="adm-check" {...props} />
      {label}
    </label>
  );
}
