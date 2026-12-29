import { ArrowLeft } from 'lucide-react';
import { Link } from '@/i18n/routing';
import { cn } from '@/lib/utils';

// PageHeader — un singur h1 per pagina (AppShell nu are h1). Acelasi antet pe toate paginile clientului:
// primul rand incepe la aceeasi inaltime peste tot (fara spatii in plus puse de pagina).
// `kicker` doar cand spune ceva ce titlul nu spune.
export interface PageHeaderProps {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  kicker?: React.ReactNode;
  back?: { href: string; label: string };
  actions?: React.ReactNode;
  /** in randul link-ului inapoi, la dreapta (ex. StatusBadge) */
  meta?: React.ReactNode;
  className?: string;
  titleClassName?: string;
}

export function PageHeader({
  title,
  subtitle,
  kicker,
  back,
  actions,
  meta,
  className,
  titleClassName,
}: PageHeaderProps) {
  return (
    <header className={cn('flex flex-col gap-3', className)}>
      {(back || meta) && (
        // linkul are 44px, dar randul ocupa cat scrisul lui: titlul nu coboara
        <div className={cn('flex flex-wrap items-center justify-between gap-3', back && '-mb-2 -mt-3')}>
          {back ? (
            <Link href={back.href} className="quiet-link text-sm">
              <ArrowLeft aria-hidden className="size-4" />
              {back.label}
            </Link>
          ) : (
            <span />
          )}
          {meta}
        </div>
      )}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          {kicker && <div className="kicker mb-2">{kicker}</div>}
          <h1 className={cn('page-title break-words', titleClassName)}>{title}</h1>
          {subtitle && <p className="page-lead mt-2">{subtitle}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </header>
  );
}
