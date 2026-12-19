import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { Head } from '../admin/_ui';

// Sectiune a paginilor lungi (Portofel, Firma mea): un card cu titlul si actiunea in antet, o nota
// scurta dedesubt, apoi continutul. `id` e tinta navigarii din pagina si a legaturilor #sectiune.
export function FirmSection({
  id,
  title,
  aside,
  note,
  padded = false,
  className,
  children,
}: {
  id: string;
  title: ReactNode;
  aside?: ReactNode;
  note?: ReactNode;
  /** continutul primeste marginea cardului; listele cu randuri o au deja */
  padded?: boolean;
  className?: string;
  children?: ReactNode;
}) {
  const titleId = `${id}-title`;
  return (
    <section id={id} aria-labelledby={titleId} className={cn('adm-card adm-firmsection', className)}>
      <Head id={titleId} title={title}>
        {typeof aside === 'string' ? <small>{aside}</small> : aside}
      </Head>
      {note && <div className="adm-cardnote">{note}</div>}
      {padded ? <div className="adm-padded adm-stack">{children}</div> : children}
    </section>
  );
}
