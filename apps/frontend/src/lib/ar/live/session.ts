/* Sesiunea AR: cererea ei, din apasarea omului, si stratul in care deseneaza three. */

/* fara hit-test nu gasim podeaua, fara dom-overlay nu avem unde scrie si unde pune butoanele. Imaginea camerei nu o cerem si nu o
   primim (ar fi „camera-access”): telefonul o pune singur in spatele desenului nostru */
const ASK = { requiredFeatures: ['hit-test', 'dom-overlay'], optionalFeatures: ['light-estimation', 'anchors'] } satisfies XRSessionInit;

/** de chemat chiar in apasare: browserul deschide camera doar la cererea omului */
export const askForCamera = (xr: Pick<XRSystem, 'requestSession'>, root: Element): Promise<XRSession> => xr.requestSession('immersive-ar', { ...ASK, domOverlay: { root } });

/** Chrome (Android, din versiunea 147) are si straturile noi, WebXR Layers, iar three r169 le alege de indata ce le vede. Cu ele au
 *  fost telefoane care se opreau sau pe care mobila nu se vedea; stratul obisnuit (XRWebGLLayer) merge peste tot. Cat isi pregateste
 *  three sesiunea, starea ei se arata fara cele noi. */
export async function onPlainLayer<T>(session: XRSession, run: () => Promise<T>): Promise<T> {
  if (session.renderState.layers === undefined) return run();
  const from = Object.getPrototypeOf(session) as object;
  Object.defineProperty(session, 'renderState', {
    configurable: true,
    get: () => { const { baseLayer, depthNear, depthFar } = Reflect.get(from, 'renderState', session) as XRRenderState; return { baseLayer, depthNear, depthFar }; },
  });
  try { return await run(); } finally { delete (session as { renderState?: XRRenderState }).renderState; }
}
