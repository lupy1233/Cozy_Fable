import type { AiCabinet, AiMaterial, AiMaterialCategory, AiSketchResponse } from '@marketplace/shared';

/* OR-5 — raspunsuri AI INREGISTRATE (inventate de mana, in forma schemei): testele nu apeleaza niciodata Claude. */

export const aiMaterial = (categorie: AiMaterialCategory, sursa: AiMaterial['sursa']): AiMaterial => ({ categorie, materialId: '', decor: '', sursa });

const NO_OPTIONS: AiCabinet['optiuni'] = {
  deschidere: 'balamale',
  tipSertar: 'bile',
  soclu: 'plinta',
  subBlat: false,
  contrablat: false,
  decupaje: 0,
  led: false,
  sticla: false,
  spateVazut: false,
  usiStivuite: false,
  lateralaVazutaSt: false,
  lateralaVazutaDr: false,
  flacon: false,
  politaRotativa: false,
  imbinare: '',
  umplereSt: 0,
  umplereDr: 0,
};

export function aiCabinet(over: Partial<AiCabinet> & { tip: string }): AiCabinet {
  return {
    nume: '',
    latimeMm: 0,
    latime2Mm: 0,
    inaltimeMm: 0,
    adancimeMm: 0,
    cantitate: 1,
    polite: 0,
    usi: 0,
    sertare: 0,
    bara: false,
    nisaMm: 0,
    inaltimeUsiMm: 0,
    maner: '',
    optiuni: { ...NO_OPTIONS },
    materialCorp: aiMaterial('', ''),
    materialFront: aiMaterial('', ''),
    fronturi: [],
    zone: [],
    piesa: { depozitare: '', baza: '', forma: '', stil: '', tablie: false, tapitat: false, rama: false, picioare: 0 },
    produs: '',
    incredere: 'mare',
    observatii: '',
    ...over,
  };
}

/** O bucatarie in L dintr-o schita inventata: baze + suspendate pe peretele lung, o coloana pe peretele scurt.
 *  Modelul a citit mentiunea „fronturi PAL sus, MDF jos”. */
export const AI_KITCHEN_FIXTURE: AiSketchResponse = {
  descriereGenerala: 'Bucatarie in L cu baze, suspendate si o coloana de cuptor.',
  camere: [
    {
      tip: 'bucatarie',
      nume: 'Bucatarie',
      materialCorp: aiMaterial('PAL', 'PRESUPUNERE'),
      frontJos: aiMaterial('MDF', 'MENTIUNE'),
      frontSus: aiMaterial('PAL', 'MENTIUNE'),
      frontColoane: aiMaterial('', ''),
      blat: aiMaterial('', ''),
      pereti: [
        {
          eticheta: 'perete lung',
          lungimeMm: 3000,
          legatDreapta: 1,
          corpuri: [
            aiCabinet({ tip: 'buc_baza', nume: 'Baza chiuveta 800', latimeMm: 800, inaltimeMm: 720, adancimeMm: 560, usi: 2, polite: 1, optiuni: { ...NO_OPTIONS, subBlat: true, decupaje: 1 } }),
            aiCabinet({ tip: 'buc_sertare', nume: 'Baza sertare 600', latimeMm: 600, inaltimeMm: 720, adancimeMm: 560, sertare: 3, optiuni: { ...NO_OPTIONS, subBlat: true } }),
            aiCabinet({ tip: 'buc_suspendat', nume: 'Suspendat 800', latimeMm: 800, inaltimeMm: 720, adancimeMm: 320, usi: 2, polite: 1, optiuni: { ...NO_OPTIONS, soclu: 'fara' } }),
            aiCabinet({ tip: 'buc_suspendat', nume: 'Suspendat 600', latimeMm: 600, inaltimeMm: 720, adancimeMm: 320, usi: 1, polite: 1, optiuni: { ...NO_OPTIONS, soclu: 'fara' } }),
          ],
        },
        {
          eticheta: 'perete scurt',
          lungimeMm: 1800,
          legatDreapta: -1,
          corpuri: [aiCabinet({ tip: 'buc_coloana', nume: 'Coloana cuptor', latimeMm: 600, inaltimeMm: 2100, adancimeMm: 560, usi: 2, polite: 3, nisaMm: 600 })],
        },
      ],
    },
  ],
  extra: [{ nume: 'chiuveta', cantitate: 1, um: 'buc' }],
  ipoteze: ['Inaltimea suspendatelor presupusa 720 mm.'],
  intrebariClient: ['Ce culoare doriti la blat?'],
};
