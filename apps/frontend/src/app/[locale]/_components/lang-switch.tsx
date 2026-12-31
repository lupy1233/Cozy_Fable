'use client';

import { useLocale } from 'next-intl';
import { usePathname, useRouter } from '@/i18n/routing';
import { cn } from '@/lib/utils';

// LangSwitch — comutator ro|en din topbar. Un singur buton: click oriunde pe
// pastila trece pe cealalta limba, nu mai trebuie tintita eticheta exacta.
// Pastreaza pathname-ul. B3: alegerea se salveaza in cookie (NEXT_LOCALE,
// 1 an) — middleware-ul o aplica la urmatoarele vizite pe "/", deci limba
// supravietuieste reload-urilor.
// F11 (2026-12-28): pastreaza si parametrii adresei. Fara ei, linkul de resetare a parolei isi pierdea tokenul, iar
// /register?role=company, /login?redirect=… si filtrele isi pierdeau intelesul. Se citesc la apasare, nu cu
// useSearchParams, care ar cere o granita Suspense pe fiecare pagina cu antet.
export function useSwitchLocale() {
  const router = useRouter();
  const pathname = usePathname();
  return (next: 'ro' | 'en', search = window.location.search) => {
    document.cookie = `NEXT_LOCALE=${next}; path=/; max-age=31536000; samesite=lax`;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    router.replace(`${pathname}${search}` as any, { locale: next });
  };
}

// /reset-password isi scoate tokenul din adresa imediat dupa deschidere (sa nu ramana in istoric si in Referer). La
// schimbarea limbii pagina porneste din nou, deci tokenul se ia din adresa cu care s-a deschis; altfel linkul din e-mail
// ar muri la prima apasare pe „en”. Pagina il scoate iar din adresa, ca prima data. Traieste cat fila (nu in stocare).
const RESET_PATH = '/reset-password';
let resetQuery: string | undefined;
function useResetQuery(): string | undefined {
  const pathname = usePathname();
  if (pathname !== RESET_PATH) return undefined;
  // citit la randare, inainte ca pagina sa-si curete adresa (ea o face intr-un efect)
  if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('token')) resetQuery = window.location.search;
  return resetQuery;
}

export function LangSwitch() {
  const locale = useLocale();
  const switchTo = useSwitchLocale();
  const resetSearch = useResetQuery();
  const locales = ['ro', 'en'] as const;
  const next = locale === 'ro' ? 'en' : 'ro';

  return (
    <button
      type="button"
      // eticheta in limba-tinta: cine cauta switch-ul intelege exact ce primeste
      aria-label={next === 'en' ? 'Switch to English' : 'Schimbă în română'}
      title={next === 'en' ? 'English' : 'Română'}
      onClick={() => switchTo(next, resetSearch)}
      // sub 1024 px are 44 px (tinta de atins), dar in pagina ocupa tot 38, ca paginile de cont sa nu se miste
      className="group inline-flex shrink-0 items-center rounded-full border border-border-2 bg-surface p-[3px] font-mono text-xs transition-colors hover:border-muted-2 max-lg:-my-[3px]"
    >
      {locales.map((l) => (
        <span
          key={l}
          className={cn(
            'grid h-9 min-w-9 place-items-center rounded-full px-2 transition-colors lg:h-[30px]',
            locale === l
              ? 'bg-foreground text-background'
              : 'text-muted-foreground group-hover:text-foreground',
          )}
        >
          {l}
        </span>
      ))}
    </button>
  );
}
