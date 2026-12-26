/* Variantele de corp din old-look.json si textul din care se face amprenta desenului (production-old-versions.test.ts). */
export const OLD_LOOK_VARIANTS = {
  implicit: {},
  usiSiSertar: { usi: 2, sertare: 1, polite: 2 },
  treiUsi: { latime: 1500, usi: 3, sertare: 0, polite: 3 },
  glisante: { latime: 1800, usi: 2, sertare: 0, polite: 2, optiuni: { deschidere: 'glisante' } },
  sertare: { usi: 0, sertare: 4, polite: 0 },
  inalt: { inaltime: 2400, latime: 1000, usi: 2, sertare: 2, polite: 4, bara: true },
};
const round = (v) => (typeof v === 'number' ? Math.round(v * 100) / 100 : v);
export const oldLookPrint = (layout) => JSON.stringify(layout, (_key, v) => round(v));
