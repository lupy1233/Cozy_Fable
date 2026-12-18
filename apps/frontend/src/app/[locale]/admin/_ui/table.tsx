import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

// Tabelul consolei: pe telefon fiecare rand devine o fisa, iar fiecare valoare isi poarta numele
// coloanei (data-label). De aceea coloanele au mereu un nume text.
export interface Column {
  label: string;
  /** numele coloanei doar pentru cititoarele de ecran (ex. Actiuni) */
  hidden?: boolean;
  num?: boolean;
}

export interface TableRow {
  id: string;
  cells: ReactNode[];
  className?: string;
  testId?: string;
}

export function DataTable({
  label,
  columns,
  rows,
  empty,
  compact = false,
  className,
}: {
  label: string;
  columns: Column[];
  rows: TableRow[];
  empty?: ReactNode;
  /** tabele mici, in carduri: fara latimea minima de lista */
  compact?: boolean;
  className?: string;
}) {
  return (
    <div className={cn('adm-card adm-tablebox', className)} tabIndex={0} role="region" aria-label={label}>
      <table className={cn('adm-table', compact && 'adm-compact')}>
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c.label} scope="col" className={c.num ? 'adm-num' : undefined}>
                {c.hidden ? <span className="sr-only">{c.label}</span> : c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className={r.className} data-testid={r.testId}>
              {r.cells.map((cell, i) => (
                <td key={columns[i].label} data-label={columns[i].label} className={columns[i].num ? 'adm-num' : undefined}>
                  <div>{cell}</div>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length === 0 && empty && <div className="adm-empty">{empty}</div>}
    </div>
  );
}
