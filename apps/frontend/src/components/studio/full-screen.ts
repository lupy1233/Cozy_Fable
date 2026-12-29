/* Ecranul complet al Studioului are doua feluri: cel al browserului (ascunde si barele telefonului), iar unde nu se poate, un strat
   peste pagina. Aici se hotaraste ce face Studioul cand browserul intra sau iese singur. */

export interface FullScreenNow {
  /** ce tine browserul acum pe tot ecranul */
  element: Element | null;
  /** ce tinea inainte */
  was: Element | null;
  /** pagina intreaga: ce cere Studioul pe tot ecranul */
  page: Element;
  /** Studioul se vrea pe tot ecranul */
  wanted: boolean;
  /** ceva e deschis (o piesa aleasa, o fereastra) sau tocmai s-a inchis cu Esc: browserul a iesit din cauza aceluiasi Esc */
  busy: boolean;
  /** se deschide camera telefonului: browserul iese intai din ecranul complet */
  camera: boolean;
}

/** `leave` = scoate browserul din ecranul complet; `close` = inchide si stratul Studioului; null = ramane tot cum e */
export function onFullScreen({ element, was, page, wanted, busy, camera }: FullScreenNow): 'leave' | 'close' | null {
  // pe Android, camera telefonului isi pune vederea ei pe tot ecranul: nu e a noastra, deci nici intrarea, nici iesirea ei
  if (element) return element === page && !wanted ? 'leave' : null;
  if (was && was !== page) return null;
  return wanted && (busy || camera) ? null : 'close';
}
