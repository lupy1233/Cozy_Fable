import { useTranslations } from 'next-intl';
import { cn } from '@/lib/utils';
import { glue } from './glue';
import s from './room-block.module.css';
import { RoomPicker } from './room-picker';
import { ANCHOR, SECTION_TITLE, WRAP } from './section';

// „Ce vrei să mobilezi?”: casa din sigla, deschisa. Pe telefon titlul, randul, casa si butonul stau in acelasi ecran, deci
// raspunsul butonului se vede chiar cand atingi o camera; restul cuvintelor vin sub el. id="camere"
export function RoomBlock() {
  const t = useTranslations('LandingV2.rooms');
  return (
    <section id="camere" aria-labelledby="rooms-title" className={cn(ANCHOR, s.block)}>
      <div className={WRAP}>
        <div className={s.lead}>
          <h2 id="rooms-title" className={SECTION_TITLE}>
            {t('title')}
          </h2>
          <p className={cn('text-pretty text-muted-foreground', s.line)}>{glue(t('body'))}</p>
        </div>
        <RoomPicker frameClassName={s.house} ctaClassName={s.cta} ctaButtonClassName="w-full md:w-auto md:min-w-[320px]" />
        <p className={cn('text-pretty text-muted-foreground', s.all)}>{glue(t('all'))}</p>
      </div>
    </section>
  );
}
