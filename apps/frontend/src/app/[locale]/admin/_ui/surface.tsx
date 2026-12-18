import type { HTMLAttributes, ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

// Suprafetele consolei: antetul de pagina, cardul, antetul de card, eticheta, pictograma in patrat
// si perechea nume – valoare. Aceeasi structura ca in designul Ivoriu.

export type Tone = 'green' | 'orange' | 'red' | 'blue' | 'purple' | 'silver' | '';

export function PageHead({ title, note, badge, children }: { title: ReactNode; note?: ReactNode; badge?: ReactNode; children?: ReactNode }) {
  return (
    <div className="adm-pagehead adm-between">
      <div>
        {badge ? (
          <div className="adm-flex adm-wrap">
            <h1>{title}</h1>
            {badge}
          </div>
        ) : (
          <h1>{title}</h1>
        )}
        {note && <p>{note}</p>}
      </div>
      {children}
    </div>
  );
}

export function Card({ as: Tag = 'section', className, ...props }: HTMLAttributes<HTMLElement> & { as?: 'section' | 'div' | 'article' }) {
  return <Tag className={cn('adm-card', className)} {...props} />;
}

export function Head({ title, id, children }: { title: ReactNode; id?: string; children?: ReactNode }) {
  return (
    <div className="adm-head">
      <h2 id={id}>{title}</h2>
      {children}
    </div>
  );
}

export function Badge({ tone = '', dot = false, className, ...props }: HTMLAttributes<HTMLSpanElement> & { tone?: Tone; dot?: boolean }) {
  return <span className={cn('adm-badge', tone && `adm-${tone}`, dot && 'adm-dot', className)} {...props} />;
}

export function Tile({ icon: Icon, tone = '' }: { icon: LucideIcon; tone?: Tone }) {
  return (
    <span className={cn('adm-tile', tone && `adm-${tone}`)}>
      <Icon size={22} />
    </span>
  );
}

export function Pair({ name, children }: { name: ReactNode; children: ReactNode }) {
  return (
    <div className="adm-between adm-pair">
      <span>{name}</span>
      <b>{children}</b>
    </div>
  );
}
