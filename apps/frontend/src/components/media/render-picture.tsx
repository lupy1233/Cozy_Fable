import type { CSSProperties, ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { RENDERS } from './renders.generated';

// Imaginile redate din motorul nostru (tools/render), servite ca AVIF + WebP pe mai multe latimi.
// `phone` = alta incadrare a aceleiasi scene sub 768 px. `priority` doar pentru imaginea din primul ecran:
// o cere din <head>; toate celelalte se incarca abia cand se apropie de ecran.
export type RenderName = keyof typeof RENDERS;

type RenderInfo = {
  width: number;
  height: number;
  hash: string;
  widths: readonly number[];
  tone: string;
  blur?: string;
};

export const PHONE_MEDIA = '(max-width: 767px)';
const DESKTOP_MEDIA = '(min-width: 768px)';

export const renderInfo = (name: RenderName): RenderInfo => RENDERS[name];

/** imaginea exista deja? (se publica pe rand, deci un nume bun poate lipsi azi) */
export const hasRender = (name: string): name is RenderName => Object.hasOwn(RENDERS, name);
/** primul nume publicat, in ordinea preferintei; null = niciunul */
export const firstRender = (names: string | readonly string[]): RenderName | null =>
  (typeof names === 'string' ? [names] : names).find(hasRender) ?? null;

export function renderUrl(name: RenderName, width: number, format: 'avif' | 'webp' = 'webp'): string {
  const { hash, widths } = renderInfo(name);
  const fit = widths.find((w) => w >= width) ?? widths[widths.length - 1];
  return `/renders/${name}.${hash}.${fit}.${format}`;
}

const srcSet = (name: RenderName, format: 'avif' | 'webp') =>
  renderInfo(name)
    .widths.map((w) => `/renders/${name}.${renderInfo(name).hash}.${w}.${format} ${w}w`)
    .join(', ');

type Props = {
  name: RenderName;
  phone?: RenderName;
  // gol = imagine decorativa
  alt: string;
  // latimea pe ecran a imaginii, ca la <img sizes>
  sizes: string;
  phoneSizes?: string;
  priority?: boolean;
  // tot in primul ecran, dar nu cea mai mare: se incarca imediat, fara sa fure latimea de banda a celei cu `priority`
  eager?: boolean;
  className?: string;
  style?: CSSProperties;
};

export type SafeRenderProps = Omit<Props, 'name' | 'phone'> & {
  name: string | readonly string[];
  phone?: string | readonly string[];
  fallback?: ReactNode;
};

// RenderPicture pentru paginile scrise inainte sa existe toate imaginile: primeste orice nume (sau mai multe,
// in ordinea preferintei) si arata `fallback` cand niciunul nu e publicat. Nu strica nici tipurile, nici pagina.
export function SafeRender({ name, phone, fallback = null, ...rest }: SafeRenderProps) {
  const found = firstRender(name);
  if (!found) return <>{fallback}</>;
  const tall = phone ? firstRender(phone) : null;
  return <RenderPicture name={found} {...(tall ? { phone: tall } : {})} {...rest} />;
}

export function RenderPicture({ name, phone, alt, sizes, phoneSizes = '100vw', priority = false, eager = false, className, style }: Props) {
  const info = renderInfo(name);
  const picture = (
    // <source> e `display: none`: altfel, asezata direct intr-un grid sau flex, imaginea ar ocupa si locuri goale
    <picture className="contents [&>source]:hidden">
      {phone && (
        <>
          <source type="image/avif" media={PHONE_MEDIA} srcSet={srcSet(phone, 'avif')} sizes={phoneSizes} width={renderInfo(phone).width} height={renderInfo(phone).height} />
          <source type="image/webp" media={PHONE_MEDIA} srcSet={srcSet(phone, 'webp')} sizes={phoneSizes} width={renderInfo(phone).width} height={renderInfo(phone).height} />
        </>
      )}
      <source type="image/avif" srcSet={srcSet(name, 'avif')} sizes={sizes} />
      {/* eslint-disable-next-line @next/next/no-img-element -- seturile sunt deja facute la dimensiunile potrivite */}
      <img
        src={renderUrl(name, 1200)}
        srcSet={srcSet(name, 'webp')}
        sizes={sizes}
        width={info.width}
        height={info.height}
        alt={alt}
        loading={priority || eager ? 'eager' : 'lazy'}
        decoding={priority ? 'sync' : 'async'}
        {...(priority ? { fetchPriority: 'high' as const } : {})}
        className={cn('h-auto w-full', className)}
        // o poza decupata (fara blur) sta direct pe fundalul paginii: o culoare dedesubt s-ar vedea ca un dreptunghi
        style={{ ...(info.blur ? { backgroundColor: info.tone, backgroundImage: `url(${info.blur})`, backgroundSize: 'cover', backgroundPosition: 'center' } : {}), ...style }}
      />
    </picture>
  );
  if (!priority) return picture;
  // legaturile stau inaintea lui <picture>: in el, browserul porneste intai si varianta webp, apoi o opreste
  return (
    <>
      <link
        rel="preload"
        as="image"
        type="image/avif"
        fetchPriority="high"
        imageSrcSet={srcSet(name, 'avif')}
        imageSizes={sizes}
        {...(phone ? { media: DESKTOP_MEDIA } : {})}
      />
      {phone && (
        <link
          rel="preload"
          as="image"
          type="image/avif"
          fetchPriority="high"
          imageSrcSet={srcSet(phone, 'avif')}
          imageSizes={phoneSizes}
          media={PHONE_MEDIA}
        />
      )}
      {picture}
    </>
  );
}
