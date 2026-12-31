import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/routing';
import { PictureHeader } from '@/components/media/picture-header';
import { SafeRender } from '@/components/media/render-picture';
import { Button } from '@/components/ui/button';
import { NotFoundLinks } from './_components/not-found-links';
import { PublicShell } from './_components/public-shell';

// 404 in cadrul paginilor publice (header + footer), RO/EN din i18n
// (audit 2026-08-19 P1). Se randeaza pentru orice ruta necunoscuta din
// /ro|/en (prin [...rest]/page.tsx) si pentru notFound() apelat din pagini
// (ex. dev/piece-3d in productie, colectii inexistente).
// 2026-12-28: imaginea spune acelasi lucru ca textul — mobila cu piesele departate, inca nepusa la un loc.
// O iesire principala (prima pagina) + patru secundare (NotFoundLinks).
// Next trimite acest continut cu FIECARE pagina din /ro|/en, deci ramane mic (fara `priority`, fara poze in plus).
export default function NotFoundPage() {
  const t = useTranslations('NotFound');
  return (
    <PublicShell>
      <PictureHeader
        variant="card"
        picture={<SafeRender name={['cabinet-exploded', 'kitchen-exploded']} alt="" sizes="(min-width: 1024px) 640px, 100vw" eager />}
        kicker="404"
        title={t('title')}
        subtitle={t('body')}
        actions={
          <Button asChild variant="walnut" size="xl" className="w-full sm:w-auto">
            <Link href="/">{t('home')}</Link>
          </Button>
        }
      />
      <NotFoundLinks />
    </PublicShell>
  );
}
