import type { ReactNode } from 'react';
import { Smartphone } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { Link } from '@/i18n/routing';
import { firstRender, hasRender, SafeRender } from '@/components/media/render-picture';
import { RoomCover } from '@/components/media/room-cover';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { glue } from './glue';
import { InAppNote } from './in-app-note';
import { ANCHOR, isCutout, SECTION_TITLE, space, WRAP } from './section';

// „Vezi mobila inainte sa existe”: Studio 3D si oferta in 3D, fara 3D viu in pagina (ar aduce three.js). id="3d"
// Fara corpul desfacut apar placile bucatariei. Cu captura ofertei in 3D a clientului (offer-phone), corpul iese din al
// doilea telefon.
export function SeeIt() {
  const t = useTranslations('LandingV2');
  const locale = useLocale();
  return (
    <section id="3d" aria-labelledby="see-title" className={cn(ANCHOR, space('normal', 'none'), 'overflow-x-clip')}>
      <div className={WRAP}>
        <h2 id="see-title" className={SECTION_TITLE}>
          {t('see.title')}
        </h2>
      </div>

      {/* Studioul: camera iese pana in marginea ecranului, telefonul sta peste coltul ei */}
      <div className="relative mt-6 lg:mb-10 lg:mt-10 lg:min-h-[480px] xl:min-h-[540px]">
        <div className="h-[290px] shadow-sheet sm:h-[420px] lg:absolute lg:inset-y-0 lg:left-0 lg:h-auto lg:w-[calc(50%+24px)] lg:rounded-r-xl">
          <RoomCover roomTypes={['LIVING']} size="hero" ratio="fill" sizes="(min-width:1024px) 60vw, 100vw" className="rounded-none max-lg:after:shadow-none lg:rounded-r-xl" />
        </div>
        {/* pe telefon atarna sub imagine: televizorul si amandoua bibliotecile raman la vedere deasupra lui */}
        <PhoneFrame
          className="absolute right-4 top-[150px] w-[172px] max-[379px]:w-[144px] sm:right-6 sm:top-[190px] sm:w-[200px] lg:left-[calc(50%-24px)] lg:right-auto lg:top-[120px] lg:w-[200px] xl:left-[calc(50%-80px)] xl:top-[138px] xl:w-[224px]"
          names={capture('studio-phone', locale)}
          alt={t('alt.studio')}
        />
        <div className={cn(WRAP, 'lg:flex lg:min-h-[480px] lg:items-center xl:min-h-[540px]')}>
          <div className="pt-5 lg:ml-[calc(50%+208px)] lg:pt-0 xl:ml-[calc(50%+184px)]">
            {/* locul telefonului care atarna sub imagine: scrisul curge pe langa el si trece apoi pe toata latimea */}
            <div aria-hidden className="float-right h-[200px] w-[190px] max-[379px]:h-[140px] max-[379px]:w-[158px] sm:h-[176px] sm:w-[228px] lg:hidden" />
            <h3 className="text-balance font-serif text-2xl leading-tight lg:text-3xl lg:leading-tight">{t('see.studio.title')}</h3>
            <p className="mt-2 text-pretty text-base text-muted-foreground lg:mt-3 lg:text-lg lg:leading-7">{glue(t('see.studio.body'))}</p>
            {/* butonul din Studio apare doar pe telefoanele care stiu, deci nu il promitem tuturor */}
            <p className="mt-3 flex items-start gap-2.5 text-pretty text-base lg:mt-4 lg:text-lg lg:leading-7">
              <Smartphone aria-hidden className="mt-0.5 h-5 w-5 shrink-0 text-walnut lg:mt-1" />
              <span>
                {glue(t('see.studio.ar'))}
                <InAppNote text={glue(t('see.studio.arInApp'))} />
              </span>
            </p>
            <p className="mt-2 text-pretty text-sm text-muted-foreground">{glue(t('see.studio.kitchen'))}</p>
            {/* toata scena duce in Studio, dar in pagina e un singur link */}
            <Button asChild variant="outline" size="xl" className="mt-5 w-full border-walnut/45 text-walnut-deep sm:w-auto">
              <Link href="/studio" className="after:absolute after:inset-0 after:content-['']">
                {t('see.studio.cta')}
              </Link>
            </Button>
          </div>
        </div>
      </div>

      <div className={cn(WRAP, 'mt-14 md:mt-16 md:grid md:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)] md:items-center md:gap-x-10 lg:mt-16 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] lg:gap-x-8')}>
        <OfferPicture alt={t(hasRender('cabinet-exploded') ? 'alt.cabinet' : 'alt.boards')}>
          <PhoneFrame
            className="absolute left-4 top-1/2 w-[118px] -translate-y-1/2 sm:left-0 md:w-[130px] lg:w-[190px]"
            names={capture('offer-phone', locale)}
            alt={t('alt.offer')}
          />
        </OfferPicture>
        <div className="mt-4 md:order-first md:mt-0">
          <h3 className="text-balance font-serif text-2xl leading-tight lg:text-3xl lg:leading-tight">{t('see.offer.title')}</h3>
          <p className="mt-2 text-pretty text-base text-muted-foreground lg:mt-3 lg:text-lg lg:leading-7">{glue(t('see.offer.body'))}</p>
        </div>
      </div>
    </section>
  );
}

// captura unei pagini adevarate, in limba paginii; cea romaneasca ramane plasa de siguranta
const capture = (name: string, locale: string) => (locale === 'en' ? [`${name}-en`, name] : [name]);

// corpul desfacut pluteste direct pe pagina, langa telefonul cu oferta (`children`); placile bucatariei stau in rama, fara telefon
function OfferPicture({ alt, children }: { alt: string; children: ReactNode }) {
  const names = ['cabinet-exploded', 'kitchen-exploded'];
  const cutout = isCutout(firstRender(names));
  return (
    <div className={cn('relative -mx-4 sm:mx-0', cutout ? 'lg:-mr-14' : 'overflow-hidden bg-surface-3 shadow-sheet sm:rounded-xl')}>
      <SafeRender
        name={names}
        alt={alt}
        sizes="(min-width:1152px) 780px, (min-width:768px) 66vw, 100vw"
        className={cn(
          'aspect-[3/2] w-full object-cover',
          // umbra din poza se termina drept, ca o cutie: o margine ovala o pierde in pagina, piesele raman intregi
          cutout && '[mask-image:radial-gradient(47.5%_54%_at_50%_50%,#000_80%,transparent)]',
          cutout && hasRender('offer-phone') && 'translate-x-[17%] lg:translate-x-[7%]',
        )}
      />
      {cutout && children}
    </div>
  );
}

// Pana se incarca, ecranul e gol, pe ivoriu: butoanele aratate neclar ar parea stricate.
function PhoneFrame({ names, alt, className }: { names: string[]; alt: string; className?: string }) {
  if (!firstRender(names)) return null;
  return (
    // pe telefon scrisul curge pe langa rama: umbra cade doar in jos, ca sa nu il intunece
    <div className={cn('overflow-hidden rounded-[26px] bg-foreground p-[5px] shadow-sheet lg:rounded-[34px] lg:p-1.5 lg:shadow-lg', className)}>
      <div className="overflow-hidden rounded-[21px] bg-surface-2 lg:rounded-[28px]">
        <SafeRender name={names} alt={alt} sizes="(min-width:1024px) 224px, 200px" className="block" style={{ background: 'none' }} />
      </div>
    </div>
  );
}
