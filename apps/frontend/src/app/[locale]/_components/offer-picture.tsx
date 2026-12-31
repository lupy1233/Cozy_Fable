'use client';

import type { QuoteDto, QuoteVersionDto } from '@marketplace/shared';
import { Rotate3d } from 'lucide-react';
import { useTranslations } from 'next-intl';
import dynamic from 'next/dynamic';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Photo, photoFile } from '@/components/media/photo';
import { Scene3dDialog } from '@/components/quoting3d';
import { Quiet, useNear, useSceneStill } from '@/components/quoting3d/scene-still';
import { holdStills } from '@/components/quoting3d/stills';
import { useQuoteScene3d } from '@/hooks/use-quotes';
import { useArSupport } from '@/lib/ar/support';
import { cn } from '@/lib/utils';
import { firstImage, useImagesLarge } from './offer-images';

// Imaginea unei oferte, mereu a firmei: mobila din 3D-ul ei, altfel prima poza trimisa de ea. Randarile noastre nu apar aici
// niciodata: ar arata altceva decat vinde firma. Cat se face imaginea, o schita se deseneaza singura; fara imagine ramane schita.
//   OfferThumb  capul de coloana din comparatie (decorativ: numele firmei sta langa)
//   OfferHero   sus, in oferta deschisa: camerele si „Rotește în 3D”

const OfferAr = dynamic(() => import('./offer-ar'), { ssr: false, loading: () => null });

/* fondul scenei 3D: imaginea se pierde in caseta ei */
const GROUND = 'bg-[#f7f3ec]';

const LINES = [
  'M4 67H18M103 61H116',
  'M18 44H68V67H18z',
  'M18 44 25 38H75',
  'M43 44V67M39 49V53M47 49V53',
  'M75 16H97V67H75z',
  'M75 16 82 11H104L97 16M104 11V61L97 67',
  'M86 16V67M83.5 40V46M88.5 40V46',
  'M24 14H62V26H24z',
  'M24 14 30 9.5H67.5L62 14M67.5 9.5V21L62 26',
] as const;

/** schita unor corpuri; `drawing` = se traseaza singura, cat se face imaginea; `started` = primul corp e tras, restul abia se
 *  ghiceste (firma inca lucreaza la oferta) */
export function FurnitureSketch({ drawing = false, started = false, className }: { drawing?: boolean; started?: boolean; className?: string }) {
  return (
    <svg viewBox="0 0 120 80" fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round" aria-hidden className={cn('h-full w-full', drawing && 'plan-draw', className)}>
      {LINES.map((d, i) => (
        <path key={d} d={d} vectorEffect="non-scaling-stroke"
          {...(drawing ? { 'data-draw': '', pathLength: 1, style: { '--d': i * 160 } as React.CSSProperties } : started && i > 2 ? { strokeDasharray: '1 5' } : {})} />
      ))}
    </svg>
  );
}

/** poza peste schita: apare lin cand e gata, fara sa miste nimic */
function Picture({ src, alt, waiting, className }: { src: string | null; alt: string; waiting: boolean; className?: string }) {
  return (
    <>
      {!src && <FurnitureSketch drawing={waiting} className="absolute inset-0 p-[7%] text-walnut/40" />}
      {src && (
        // o adresa noua semnata a aceleiasi poze nu o ia de la capat
        <Photo key={photoFile(src)} src={src} alt={alt} draggable={false} className={cn('absolute inset-0 h-full w-full animate-in fade-in-0 object-cover duration-500', className)}
          fallback={<FurnitureSketch className="absolute inset-0 p-[7%] text-walnut/40" />} />
      )}
    </>
  );
}

export interface OfferThumbProps {
  quote: QuoteDto | undefined;
  version: QuoteVersionDto | undefined;
  /** a cata imagine se face */
  rank: number;
  className?: string;
}

/** 3:2, cat latimea coloanei; o schita nu trece drept mobila firmei: are scris dedesubt ce e */
export function OfferThumb({ quote, version, rank, className }: OfferThumbProps) {
  const t = useTranslations('Quotes.picture');
  const box = useRef<HTMLSpanElement>(null), near = useNear(box);
  return (
    <span ref={box} aria-hidden className={cn('photo-frame relative block aspect-[3/2] overflow-hidden rounded-lg', GROUND, className)}>
      {!quote || !version ? (
        <FurnitureSketch started className="absolute inset-0 p-[7%] text-walnut/40" />
      ) : version.has3d ? (
        <ThumbStill quote={quote} version={version} rank={rank} on={near} />
      ) : (
        <OwnPhoto version={version} words={t('noneShort')} />
      )}
    </span>
  );
}
function ThumbStill({ quote, version, rank, on }: { quote: QuoteDto; version: QuoteVersionDto; rank: number; on: boolean }) {
  const t = useTranslations('Quotes.picture');
  const still = useSceneStill({ quoteId: quote.id, versionId: version.id, rank, on });
  if (still.status === 'none') return <OwnPhoto version={version} words={t('in3d')} />;
  return <Picture src={still.src} alt="" waiting={still.status === 'wait'} />;
}
function OwnPhoto({ version, words }: { version: QuoteVersionDto; words: string }) {
  const image = firstImage(version);
  if (image) return <Picture src={image.downloadUrl} alt="" waiting={false} />;
  return (
    <span className="absolute inset-0 flex flex-col items-center justify-center p-[5%]">
      <FurnitureSketch className="min-h-0 flex-1 text-walnut/40" />
      <span className="text-xs leading-4 text-muted-foreground">{words}</span>
    </span>
  );
}

export interface OfferHeroProps {
  quote: QuoteDto;
  version: QuoteVersionDto;
  /** duce la conversatia cu firma (cand nu exista nicio imagine) */
  onAsk?: () => void;
}

export function OfferHero(props: OfferHeroProps) {
  return props.version.has3d ? <HeroStill {...props} /> : <HeroPhoto {...props} />;
}

function Frame({ children, caption }: { children: ReactNode; caption: ReactNode }) {
  return (
    <figure>
      {/* de la 1024px mai scunda, iar explicatia sta pe randul camerelor: suma ofertei incape deasupra barei de jos */}
      <div className={cn('photo-frame relative aspect-[3/2] overflow-hidden lg:aspect-[5/3]', GROUND)}>{children}</div>
      <figcaption className="flex flex-col gap-x-5 gap-y-1.5 px-5 pt-3 text-ui text-muted-foreground sm:px-6 lg:flex-row lg:flex-wrap lg:items-center">{caption}</figcaption>
    </figure>
  );
}

function HeroPhoto({ quote, version, onAsk }: OfferHeroProps) {
  const t = useTranslations('Quotes.picture');
  const image = firstImage(version), { open, viewer } = useImagesLarge(version);
  if (image) {
    return (
      <Frame caption={t('sentBy', { company: quote.companyName })}>
        <button type="button" onClick={() => open(0)} className="absolute inset-0 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-walnut">
          <Picture src={image.downloadUrl} alt={image.filename} waiting={false} />
        </button>
        {viewer}
      </Frame>
    );
  }
  return (
    <div className="flex items-center gap-4 border-b border-border px-5 py-3.5 sm:px-6">
      <span aria-hidden className={cn('relative block aspect-[3/2] w-[72px] shrink-0 overflow-hidden rounded-lg text-walnut/50', GROUND)}>
        <FurnitureSketch className="absolute inset-0 p-1.5" />
      </span>
      <div className="min-w-0 text-ui text-muted-foreground">
        <p className="text-pretty">{t('none')}</p>
        {onAsk && (
          <button type="button" onClick={onAsk} className="quiet-link -mb-2">
            {t('ask')}
          </button>
        )}
      </div>
    </div>
  );
}

function HeroStill({ quote, version }: OfferHeroProps) {
  const t = useTranslations('Quotes.picture');
  const ts = useTranslations('Scene3d');
  const box = useRef<HTMLDivElement>(null), near = useNear(box);
  const [room, setRoom] = useState(0);
  const [open, setOpen] = useState(false);
  const still = useSceneStill({ quoteId: quote.id, versionId: version.id, room, on: near });
  const { rooms, view, why } = still;
  // o versiune noua poate avea mai putine camere: se arata prima (ca in fereastra 3D)
  if (rooms.length > 0 && room >= rooms.length) setRoom(0);
  const ar = useArSupport();
  const shown = rooms[room];
  const image = still.status === 'none' ? firstImage(version) : null;
  const src = still.src ?? image?.downloadUrl ?? null;
  const caption = image
    ? t('sentBy', { company: quote.companyName })
    : why === 'saver'
      ? t('saver')
      : why
        ? t('failed')
        : t(shown?.approximate ? 'from3dApprox' : 'from3d');
  return (
    <div ref={box}>
      <Frame
        caption={
          <>
            {rooms.length > 1 && !why && (
              <div role="group" aria-label={ts('rooms')} className="-mx-5 flex gap-2 overflow-x-auto px-5 pb-1 sm:-mx-6 sm:px-6 lg:mx-0 lg:max-w-full lg:px-0 lg:pb-0">
                {rooms.map((r, i) => (
                  <button key={i} type="button" aria-pressed={i === room} onClick={() => setRoom(i)}
                    className={cn('inline-flex min-h-11 max-w-60 shrink-0 items-center rounded-full border px-4 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut', i === room ? 'border-walnut-soft bg-walnut-soft text-walnut-deep' : 'border-border-2 bg-surface text-ink-2 hover:bg-secondary')}>
                    <span className="truncate">{r.name}</span>
                  </button>
                ))}
              </div>
            )}
            <p className="text-pretty lg:min-w-[240px] lg:flex-1">{caption}</p>
            {ar && view && near && <Quiet><OfferAr view={view} room={room} /></Quiet>}
          </>
        }
      >
        <Picture src={src} alt={image ? image.filename : t('alt', { company: quote.companyName, room: shown?.name ?? '' })} waiting={still.status === 'wait'} />
        {/* toata imaginea se apasa; pastila e doar numele ei, de aceea poate fi mica si nu acopera mobila */}
        <button type="button" onClick={() => setOpen(true)} data-testid="offer-3d-open"
          className="group absolute inset-0 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-walnut">
          <span className="absolute bottom-2.5 right-2.5 inline-flex min-h-9 items-center gap-1.5 rounded-full bg-surface px-3 text-ui font-medium text-foreground shadow transition-colors group-hover:bg-walnut-soft lg:bottom-4 lg:right-4 lg:min-h-10 lg:gap-2 lg:px-4 lg:text-sm">
            <Rotate3d aria-hidden className="size-4 text-walnut lg:size-[18px]" />
            {t(why === 'saver' || why === 'failed' || why === 'webgl' ? 'open' : 'rotate')}
          </span>
        </button>
      </Frame>
      {open && <Offer3dWindow quoteId={quote.id} versionId={version.id} title={t('window', { company: quote.companyName })} room={room} onClose={() => setOpen(false)} />}
    </div>
  );
}

/** fereastra 3D a ofertei; cat e deschisa, imaginile asteapta (o singura scena vie in pagina) */
function Offer3dWindow({ quoteId, versionId, title, room, onClose }: { quoteId: string; versionId: string; title: string; room: number; onClose: () => void }) {
  const scene = useQuoteScene3d(quoteId, versionId, true);
  const [free, setFree] = useState(false);
  useEffect(() => {
    const release = holdStills();
    // scena ascunsa isi inchide contextul in clipa asta
    const timer = setTimeout(() => setFree(true), 30);
    return () => { clearTimeout(timer); release(); };
  }, []);
  if (!free) return null;
  return (
    <Scene3dDialog
      mode="client"
      title={title}
      view={scene.data ?? null}
      loading={scene.isPending}
      error={scene.isError}
      onRetry={() => void scene.refetch()}
      onClose={onClose}
      startRoom={room}
    />
  );
}
