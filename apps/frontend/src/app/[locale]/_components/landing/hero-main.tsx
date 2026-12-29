import { useTranslations } from 'next-intl';
import { SafeRender } from '@/components/media/render-picture';
import { cn } from '@/lib/utils';
import { glue } from './glue';
import s from './hero-main.module.css';
import { LandingCta } from './landing-cta';

// Primul ecran: o singura bucatarie, jumatate in creion, jumatate in nuc (un singur fisier, tools/render/mix.mjs), si
// cuvintele pe hartia care urca peste ea. Imaginea incepe sub antetul straveziu. Nimic nu se misca si nimic nu porneste
// transparent: fara script ecranul e intreg.
export function HeroMain() {
  const t = useTranslations('LandingV2.hero');
  return (
    <section className={s.hero}>
      <div className={s.picture}>
        <SafeRender
          name={['kitchen-wide-mix', 'kitchen-mix', 'kitchen-finished']}
          phone="kitchen-mix-tall"
          alt=""
          sizes="(min-width: 1280px) 100vw, 118vw"
          priority
          className={cn('h-full w-full object-cover', s.image)}
        />
        {/* pe ecranele late sta pe perete, sub tablouri, ca eticheta dintr-o expozitie */}
        <p className={s.label}>{t('picture')}</p>
      </div>
      <div className={s.frame}>
        <div className={s.sheet}>
          <h1 className={s.title}>
            <span className={cn('kicker text-xs text-walnut', s.kicker)}>{t('kicker')}</span>{' '}
            <span className="block">{t('title1')}</span>{' '}
            <span className="block text-walnut">{t('title2')}</span>
          </h1>
          <p className={cn('text-pretty text-muted-foreground', s.sub)}>{glue(t('sub'))}</p>
          <LandingCta main note className={s.cta} buttonClassName="w-full sm:w-auto sm:self-start lg:shrink-0 lg:self-auto" noteClassName="lg:text-balance" />
        </div>
      </div>
    </section>
  );
}
