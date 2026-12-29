'use client';

import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/routing';
import { Button } from '@/components/ui/button';
import { useSessionRole } from '@/hooks/use-auth';
import { cn } from '@/lib/utils';
import { glue } from './glue';

export const REQUEST_HREF = '/requests/new';

// Un singur buton principal pe toata pagina, cu un singur nume. Cererile le publica doar clientii (docs/03, 1.3):
// firma sau adminul conectat vad „Contul meu”, nu un buton care nu le foloseste la nimic. Rolul vine din indiciul
// de sesiune randat pe server, deci nu sare nimic la hidratare.
export function useLandingAction() {
  const t = useTranslations('LandingV2');
  const { role } = useSessionRole();
  const canAsk = role === null || role === 'CLIENT';
  return canAsk
    ? // clientul conectat are deja cont: pentru el e adevarata doar jumatatea a doua a randului
      { canAsk, href: REQUEST_HREF, label: t('hero.cta'), note: t(role === null ? 'hero.note' : 'hero.noteClient') }
    : { canAsk, href: '/dashboard', label: t('company.cta'), note: t('company.note') };
}

export function LandingCta({
  label,
  note = false,
  main = false,
  onNuc = false,
  className,
  buttonClassName,
  noteClassName,
}: {
  // alt text pe buton pentru cine poate cere oferte (camerele alese); firma vede mereu „Contul meu”
  label?: string;
  // randul mic de langa buton: `true` = „Fără cont la început…”, sau alt text pentru cine poate cere oferte
  note?: boolean | string;
  // butonul primului ecran: cat se vede, „Cere oferte” din antet sta linistit (public-header.tsx)
  main?: boolean;
  // pe banda de nuc: butonul e coala de hartie, nu nuc pe nuc
  onNuc?: boolean;
  className?: string;
  buttonClassName?: string;
  noteClassName?: string;
}) {
  const action = useLandingAction();
  return (
    <div className={cn('flex flex-col gap-2', className)}>
      <Button
        asChild
        variant={onNuc ? 'onWalnut' : 'walnut'}
        size="xl"
        className={cn('h-[52px] font-semibold', buttonClassName)}
      >
        <Link href={action.href} data-main-cta={main || undefined}>
          {(action.canAsk && label) || action.label}
        </Link>
      </Button>
      {note && (
        // un rand care se schimba dupa alegerea camerelor se si citeste
        <p
          aria-live={typeof note === 'string' ? 'polite' : undefined}
          className={cn('text-sm text-muted-foreground', onNuc && 'text-on-walnut/90', noteClassName)}
        >
          {glue((action.canAsk && typeof note === 'string' && note) || action.note)}
        </p>
      )}
    </div>
  );
}
