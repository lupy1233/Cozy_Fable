'use client';

import { lazy, useState } from 'react';
import { useSessionRole } from '@/hooks/use-auth';
import { useHydrated } from '@/hooks/use-hydrated';
import { loadedAppHeader } from './loaded-header';
import { PublicHeader, QuietHeader } from './public-header';

// Antetul contului (clopotel, meniul contului, conexiunea live) vine doar la clientul conectat: 45 kB comprimati pe care
// vizitatorul nu ii descarca. Serverul il randeaza ca pana acum, deci clientul il vede din prima.
// `lazy`, nu next/dynamic: acela pune un <Suspense> al lui (bara clipea la incarcare) si scripturi fara nonce, pe care
// politica de securitate le refuza. Din acelasi motiv SiteHeader nu se pune intr-un <Suspense>: ar clipi tot ce e in el.
// Pe o retea slaba bucata se poate pierde, iar o componenta `lazy` esuata ar da jos toata pagina: inca o incercare, apoi antetul public.
const later = () => new Promise<void>((done) => setTimeout(done, 1500));
/** incarca o bucata a paginii; pierduta o data, o mai cere o singura data, dupa `wait` */
export const loadTwice = <T,>(load: () => Promise<T>, wait: () => Promise<void> = later): Promise<T> => load().catch(() => wait().then(load));
const AppHeader = lazy(() => loadTwice(() => import('./app-header').then((m) => ({ default: m.AppHeader }))).catch(() => ({ default: PublicHeader })));

// Antetul oricarei pagini publice: clientul conectat vede antetul contului lui (cererile, clopotelul, meniul), ca o
// pagina publica sa nu para o iesire din cont; vizitatorii, firmele si adminul vad antetul public.
// Rolul vine din indiciul de sesiune randat pe server, deci nu sare la hidratare.
export type SiteHeaderVariant = 'auto' | 'quiet';

export function SiteHeader({ variant = 'auto' }: { variant?: SiteHeaderVariant }) {
  const { role } = useSessionRole();
  const hydrated = useHydrated();
  // venit din cont, fara reincarcare: antetul e deja in pagina. Peste HTML-ul serverului ramane varianta de acolo
  const [Loaded] = useState(() => (hydrated ? loadedAppHeader() : null));
  if (variant === 'quiet') return <QuietHeader />;
  if (role !== 'CLIENT') return <PublicHeader />;
  return Loaded ? <Loaded /> : <AppHeader />;
}
