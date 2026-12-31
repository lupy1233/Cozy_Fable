'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { hasRender, SafeRender } from '@/components/media/render-picture';
import { cn } from '@/lib/utils';
import { glue } from './glue';
import styles from './road.module.css';
import { ANCHOR, SECTION_TITLE, space, WRAP } from './section';

const STEPS = [
  { n: 1, state: 'sketch', alt: 'sketch' },
  { n: 2, state: 'exploded', alt: 'boards' },
  { n: 3, state: 'finished', alt: 'finished' },
] as const;
type Step = (typeof STEPS)[number]['n'];
// still = fara trecere (asezarea dinainte de a fi vazut), play = se deruleaza singur, tap = apasat de om
type Pace = 'still' | 'play' | 'tap';

// Cat sta fiecare stare. Tot drumul tine sub 5 s, deci nu are nevoie de buton de oprire (WCAG 2.2.2).
const SKETCH_FOR = 900;
const BOARDS_FOR = 1900;
// cat din scena trebuie sa se vada ca sa porneasca
const SEEN = 0.6;
// daca imaginile nu vin, nu se asteapta: ramane bucataria gata
const LOAD_LIMIT = 4000;

/** Cele trei imagini trebuie sa vina din acelasi set: distanta camerei difera intre seturi, iar un amestec ar sari. */
const frames = () => (STEPS.every((s) => hasRender(`story-${s.state}`)) ? 'story' : 'kitchen');

// Drumul pana la mobila ta: aceeasi bucatarie trece din desen in placi si apoi in camera, langa cei trei pasi. id="proces"
//  - serverul trimite starea finala: fara script sau cu miscare redusa se vede bucataria gata si toate cuvintele
//  - scena se da inapoi la schita doar cat e sub ecran, nevazuta; la prima aparitie se deruleaza o data si ramane gata
//  - fiecare pas e un buton care arata starea lui si opreste derularea
export function Road() {
  const t = useTranslations('LandingV2');
  const [step, setStep] = useState<Step>(3);
  const [pace, setPace] = useState<Pace>('still');
  const stage = useRef<HTMLDivElement>(null);
  const stop = useRef<() => void>(() => undefined);

  useEffect(() => {
    const el = stage.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const images = [...el.querySelectorAll('img')];
    // deja pe ecran (ancora din adresa, reincarcare) sau trecut de el: nu se da nimic inapoi sub ochii omului
    if (images.length < STEPS.length || el.getBoundingClientRect().top < window.innerHeight) return;

    let over = false;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const after = (ms: number, run: () => void) => timers.push(setTimeout(() => !over && run(), ms));
    const rest = () => {
      over = true;
      observer.disconnect();
      timers.forEach(clearTimeout);
    };
    const play = () => {
      const loaded = Promise.all(images.map((image) => image.decode()));
      const late = new Promise((_, reject) => after(LOAD_LIMIT, () => reject(new Error('late'))));
      Promise.race([loaded, late]).then(
        () => {
          if (over) return;
          setPace('play');
          // placile se numara de cand au venit, nu de la inceput: daca telefonul se blocheaza o clipa, trecerile nu se calca
          after(SKETCH_FOR, () => {
            setStep(2);
            after(BOARDS_FOR, () => {
              setStep(3);
              rest();
            });
          });
        },
        () => {
          if (over) return;
          rest();
          setPace('tap');
          setStep(3);
        },
      );
    };
    let started = false;
    const observer = new IntersectionObserver(
      (entries) => {
        if (started) return;
        // la o derulare repede vin mai multe treceri intr-un singur apel: conteaza cea mai noua
        const { intersectionRatio, intersectionRect, rootBounds, isIntersecting, boundingClientRect } = entries[entries.length - 1];
        // pe un telefon mic, culcat, scena e mai inalta decat ecranul: acolo e destul sa il umple
        const fills = !!rootBounds && intersectionRect.height >= rootBounds.height * 0.8;
        if (intersectionRatio >= SEEN || fills) {
          started = true;
          play();
        } else if (!isIntersecting && boundingClientRect.bottom < 0) {
          // s-a trecut repede peste ea: la intoarcere e bucataria gata, nu o schita uitata
          rest();
          setStep(3);
        }
      },
      // porneste cand scena se vede intreaga, cu primii pasi langa ea, nu cand abia ii apare marginea
      { threshold: [0, 0.1, 0.2, 0.3, 0.4, 0.5, SEEN], rootMargin: '0px 0px -25% 0px' },
    );
    stop.current = rest;
    setStep(1);
    observer.observe(el);
    return rest;
  }, []);

  const show = (next: Step) => {
    stop.current();
    setPace('tap');
    setStep(next);
  };

  const set = frames();
  return (
    <section
      id="proces"
      aria-labelledby="road-title"
      data-pace={pace}
      className={cn(ANCHOR, space('normal'), styles.road)}
    >
      <div className={cn(WRAP, styles.grid)}>
        <h2 id="road-title" className={cn(SECTION_TITLE, styles.title)}>
          {t('road.title')}
        </h2>
        <div ref={stage} data-step={step} className={cn('-mx-4 mt-6 sm:-mx-6 md:mx-0 lg:mt-9', styles.stage)}>
          {STEPS.map(({ n, state, alt }) => (
            // doar starea la vedere se citeste; celelalte stau dedesubt, incarcate
            <div key={state} aria-hidden={n !== step} className={cn(styles.frame, n === 1 && styles.sketch, n === 2 && styles.boards, n === 3 && styles.finished)}>
              <SafeRender
                name={`${set}-${state}`}
                phone={`kitchen-${state}`}
                alt={t(`alt.${alt}`)}
                sizes="(min-width: 1800px) 1140px, (min-width: 1280px) 1020px, 100vw"
                // cat se incarca, schita e hartie goala: neclara, ar fi o pata gri
                style={n === 1 ? { background: 'none' } : undefined}
              />
            </div>
          ))}
          {/* lumina care merge odata cu marginea fiecarei treceri */}
          <span aria-hidden className={cn(styles.light, styles.lightBoards)} />
          <span aria-hidden className={cn(styles.light, styles.lightFinished)} />
        </div>
        <ol className={cn('mt-7 md:mt-8', styles.steps)}>
          {STEPS.map(({ n }) => (
            <li key={n} className={styles.step} {...(n === step ? { 'data-now': '' } : {})} {...(n < step ? { 'data-passed': '' } : {})}>
              <h3>
                <button type="button" aria-pressed={n === step} onClick={() => show(n)} className={styles.button}>
                  <span className={styles.dot}>{n}</span> <span className={styles.name}>{t(`road.${n}.title`)}</span>
                </button>
              </h3>
              <p className="mt-0.5 text-ui font-medium text-ink-2">{t(`road.${n}.who`)}</p>
              <p className="mt-1 text-pretty text-lead text-muted-foreground">{glue(t(`road.${n}.body`))}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
