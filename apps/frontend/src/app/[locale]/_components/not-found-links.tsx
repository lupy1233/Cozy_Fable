'use client';

import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/routing';
import { useSessionRole } from '@/hooks/use-auth';

// Iesirile secundare din pagina 404 (canvas design 2026-11-12): pe langa "Inapoi la prima
// pagina", patru drumuri spre ce cauta de obicei omul. Insula client, ca sa tina cont de
// sesiune la fel ca PublicHeader: "Cere oferte" doar pentru vizitatori si clienti, iar cine e
// deja autentificat primeste drumul spre contul lui, cu numele din antet: "Acasa" la client,
// "Contul meu" la firma si administrator. "Acasa" inseamna deci peste tot acelasi loc.
export function NotFoundLinks() {
  const t = useTranslations('NotFound');
  const tn = useTranslations('Nav');
  const { role } = useSessionRole();

  const links = [
    ...(!role || role === 'CLIENT' ? [{ href: '/requests/new', label: tn('createRequest') }] : []),
    { href: '/inspiration', label: tn('inspiration') },
    { href: '/partners', label: t('partners') },
    role ? { href: '/dashboard', label: tn(role === 'CLIENT' ? 'home' : 'dashboard') } : { href: '/login', label: tn('login') },
  ];

  return (
    <nav
      aria-label={t('moreLinks')}
      // sub cardul cu poza: pe telefon doua cate doua, de la 640 px pe un rand
      className="mt-6 grid w-full grid-cols-2 justify-items-center gap-x-4 sm:mt-8 sm:flex sm:justify-center sm:gap-x-8"
    >
      {links.map((l) => (
        <Link
          key={l.href}
          href={l.href}
          className="inline-flex min-h-11 items-center font-medium text-walnut underline underline-offset-4 hover:text-walnut-deep"
        >
          {l.label}
        </Link>
      ))}
    </nav>
  );
}
