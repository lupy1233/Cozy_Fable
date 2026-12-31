// Semnul pus de server in locul unui contact ascuns (CONTACT_MASK_TOKEN). Copiat, nu importat: clopotelul din antetul contului il
// foloseste si el, iar antetul nu aduce pachetul comun in browser (public-bundle.test.ts); contact-mask.test.ts le tine egale.
const MARK = '⟦contact⟧';

/** Textul acolo unde nu incape eticheta din `ContactSafeText`: numele unei zone, un parametru de traducere, o notificare. */
export const plainContactText = (text: string): string => text.replaceAll(MARK, '…');
