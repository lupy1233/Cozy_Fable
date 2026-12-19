import { Link } from '@/i18n/routing';

// Marca din meniu: casa cu fum a consolelor, desenata exact ca in designul Ivoriu (37 x 41 px).
export function Brand({ href, subtitle }: { href: string; subtitle: string }) {
  return (
    <Link className="adm-flex" href={href}>
      <svg width="37" height="41" viewBox="0 0 40 44" fill="none" aria-hidden="true">
        <path
          d="M3 19 20 4l17 15M8 16v22h24V16M15 38V23l5-4 5 4v15"
          stroke="hsl(var(--foreground))"
          strokeWidth="3"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
        <circle cx="20" cy="29" r="2" fill="hsl(var(--walnut))" />
      </svg>
      <div>
        <b>Cozy Home</b>
        <small>{subtitle}</small>
      </div>
    </Link>
  );
}
