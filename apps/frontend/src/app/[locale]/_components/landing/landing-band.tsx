import { useTranslations } from 'next-intl';
import { pictureSlot } from '@/components/media/picture-slot';
import { hasRender, SafeRender } from '@/components/media/render-picture';
import { cn } from '@/lib/utils';
import { glue } from './glue';
import { LandingCta } from './landing-cta';
import { LandingSection } from './section';

// Banda de incheiere a clientului: motivul pentru care a venit (cat costa) si acelasi buton ca in primul ecran, inversat
// pe nuc. Pe telefon coala de nuc sta peste marginea de jos a dormitorului; de la 1024px, in dreapta lui, in partea goala.
export function LandingBand() {
  const t = useTranslations('LandingV2.band');
  // pana apare poza facuta pentru banda, dormitorul obisnuit se mareste putin din coltul din dreapta jos
  const wide = hasRender('band-bedroom');
  return (
    <LandingSection top="normal" bottom="normal" labelledBy="band-title">
      <div className="relative">
        <div className={cn(pictureSlot, 'photo-frame aspect-[3/2] rounded-xl sm:aspect-auto sm:h-[340px] lg:h-[424px]')}>
          <SafeRender
            name={['band-bedroom', 'room-bedroom']}
            phone="room-bedroom"
            alt=""
            sizes={wide ? '(min-width: 1152px) 1104px, 100vw' : '(min-width: 1152px) 1240px, 100vw'}
            // banda are mobila in stanga si perete gol in dreapta: pe tableta, unde coala e dedesubt, ramane partea cu mobila
            className={wide ? 'md:max-lg:object-left' : 'md:origin-bottom-right md:scale-[1.12]'}
          />
        </div>
        <div className="walnut-ground relative mx-3 -mt-10 flex flex-col gap-6 rounded-xl px-6 py-8 text-on-walnut shadow-lg [--ring:var(--on-walnut)] sm:mx-6 sm:px-9 lg:absolute lg:inset-y-8 lg:right-8 lg:m-0 lg:w-[360px] lg:justify-between lg:p-9 xl:inset-y-10 xl:right-10 xl:w-[400px] xl:p-10">
          <div>
            <h2 id="band-title" className="text-balance font-serif text-3xl leading-[1.16] lg:text-4xl lg:leading-[1.14]">
              {t('title')}
            </h2>
            <p className="mt-3 text-pretty text-base text-on-walnut/90">{glue(t('body'))}</p>
          </div>
          <LandingCta onNuc buttonClassName="w-full" />
        </div>
      </div>
    </LandingSection>
  );
}
