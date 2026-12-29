import { notFound } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { CozyHomeLogo } from '@/components/brand/logo';
import { SafeRender } from '@/components/media/render-picture';
import { PictureChip } from '@/components/media/room-cover';

// Pagina de lucru: de aici se face poza care insoteste linkul primei pagini (public/og/og-home-ro.jpg si -en.jpg): bucataria
// si cuvintele primului ecran. Se deschide la 1200x630, se fotografiaza #share si se salveaza JPEG, sub
// 300 kB. Se reface cand se schimba bucataria sau titlul (LandingV2.hero). DOAR in dev: in productie 404.
export default function SharePicturePage() {
  if (process.env.NODE_ENV === 'production') notFound();
  return <SharePicture />;
}

// Bucataria intreaga in dreapta, hartia ei se pierde in fondul paginii; cuvintele raman mari si cand poza e cat un timbru.
function SharePicture() {
  const t = useTranslations('LandingV2.hero');
  const fade = 'linear-gradient(to right, transparent 60px, #000 300px)';
  return (
    <main id="share" className="fixed inset-0 z-[100] h-[630px] w-[1200px] overflow-hidden bg-background">
      <div className="absolute -right-6 bottom-0 top-0 w-[945px]" style={{ maskImage: fade, WebkitMaskImage: fade }}>
        <SafeRender name={['kitchen-mix', 'kitchen-finished']} alt="" sizes="945px" priority className="h-full w-full object-cover" />
      </div>
      <div className="relative flex h-full flex-col justify-between py-14 pl-16">
        <span className="origin-left scale-[1.7]">
          <CozyHomeLogo />
        </span>
        <h1 className="font-serif leading-[1.12]" style={{ fontSize: 57 }}>
          <span className="kicker mb-3 block font-sans text-lg text-walnut">{t('kicker')}</span>
          <span className="block">{t('title1')}</span>
          <span className="block text-walnut">{t('title2')}</span>
        </h1>
      </div>
      <PictureChip className="absolute bottom-7 right-7 h-7 px-3 text-sm">{t('picture')}</PictureChip>
    </main>
  );
}
