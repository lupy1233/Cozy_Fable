import { CABINET_TYPES, type EngineCatalog } from '@marketplace/pricing';
import type { AiZoneHints } from '@marketplace/shared';
import { aiCabinetTypeIds, aiMaterialMenu, ownStartSizes } from '../quoting-ai.mapping';

/* OR-5 — instructiunile pentru Claude. Adaptate din aplicatia veche (public/schema-analiza.js: regulile de impartire pe
   camere / pereti, bucataria, coloanele, laturile vazute, increderea), la motorul v2: materialele pe zone si pe front,
   zonele corpurilor (OR-Z), piesele fara corp (OR-P), produsele. Fara nume de furnizori sau marci (depozit public, D-OR-5):
   materialele vin din catalogul firmei (doar id + nume, fara preturi). */

type TypeDef = { nume?: string; camera?: string | null; forma?: string; dims: { latime: number; inaltime: number; adancime: number } };

function typeList(): string {
  const types = CABINET_TYPES as unknown as Record<string, TypeDef>;
  return aiCabinetTypeIds()
    .map((id) => {
      const d = types[id];
      return `- ${id}: ${d.nume ?? id} [${d.camera ?? 'oricare'}; ${d.forma ?? 'standard'}; implicit ${d.dims.latime}×${d.dims.inaltime}×${d.dims.adancime} mm]`;
    })
    .join('\n');
}

const RULES = `REGULI
1. Imparte pe camere, iar in fiecare camera pe pereti, in ordinea din schita; corpurile de pe un perete de la stanga la dreapta. Un singur front = un perete „perete unic”. „legatDreapta” = indicele peretelui care continua din coltul din dreapta (bucataria in L / U), altfel -1.
2. Suma latimilor de pe un perete ≤ lungimea peretelui, cand se poate citi. Verifica adunarea; spatiul ramas il scrii in „ipoteze”.
3. Bucataria: corpurile de sub blat au optiuni.subBlat = true, soclu = "plinta", contrablat = true daca blatul merge pe perete. Chiuveta: decupaje ≥ 1. Plita / cuptorul sub blat: buc_corp_cuptor cu nisaMm = 600. Suspendatele: buc_suspendat (sau buc_suspendat_clapeta, buc_hota peste hota), soclu = "fara".
4. Coloanele: buc_coloana (cuptor, nisaMm ≈ 600, usiStivuite = true), buc_coloana_frigider (nisaMm ≈ 1780). Fronturile pe electrocasnice sunt tipuri separate (buc_front_masina_vase, buc_front_frigider).
5. Laturile libere (capat de baterie, langa usa, langa un frigider liber) → lateralaVazutaSt / lateralaVazutaDr = true pe corpul de la capat. Panourile de umplere spre perete → umplereSt / umplereDr in mm.
6. Dimensiunile in mm, numere intregi. Latimi uzuale 150 … 1000 mm. Nu inventa cote: unde schita nu spune, pui 0 (se ia implicitul tipului) si scrii presupunerea in „ipoteze”.
7. „extra” = chiuveta, bateria, plita, hota, cuptorul, masina de vase, accesoriile care nu sunt corpuri.
8. „incredere” = mare (cota scrisa), medie (dedusa din proportii), mica (presupusa). Raspunde in romana, fara diacritice in id-uri.

MATERIALE (important: firma nu mai trebuie sa le corecteze de mana)
9. Pe camera: materialCorp (carcasele), frontJos (corpurile de jos), frontSus (suspendatele), frontColoane (coloanele si dulapurile inalte), blat. Daca mentiunile firmei sau schita spun „fronturi PAL sus, MDF jos”, pui frontSus.categorie = "PAL", frontJos.categorie = "MDF", cu sursa = "MENTIUNE" (sau "SCHITA"). „Fronturi MDF” fara zona = toate cele trei zone de front.
10. Categoria: PAL, MDF, MDF_VOPSIT, MDF_INFOLIAT, MDF_FURNIR, LEMN_MASIV, STICLA, ALTUL; "" = nu se stie (ramane implicitul firmei, NU presupune).
11. materialId: DOAR un id EXACT din lista de materiale a firmei de mai jos si doar cand schita / mentiunea numesc decorul (ex. „stejar”, „alb mat”). Altfel "" si scrii decorul in „decor”.
12. Pe corp (materialCorp / materialFront) DOAR cand corpul difera de zona lui din camera. Pe un singur front (o usa de sticla, sertarul de sus altfel) → „fronturi” cu fel si index (0 = primul de sus / din stanga).

CORPURI COMPLEXE
13. Zone (doar la dulapuri, biblioteci, comode, module cu coloane diferite): „zone” = coloanele de la stanga la dreapta, fiecare cu compartimentele de sus in jos (fel OPEN / DOOR / DRAWERS / FLAP; umplere SHELVES / HANGING / SHOE_RACK; numar = cate polite / sertare / bare; foi = 1 sau 2 la usi). Cand pui zone, usi / sertare / polite / bara de pe corp NU mai conteaza. Un corp simplu → zone = [].
14. Piesele fara corp (mob_pat, mob_masa, mob_banca, mob_taburet, mob_oglinda): completezi „piesa” (pat: depozitare, baza, tablie, tapitat; masa: forma, picioare; banca: stil). La restul tipurilor „piesa” ramane cu valori goale.
15. Produsele cumparate (canapea, fotoliu, taburet tapitat, lavoar): tipurile prod_*, cu „produs” = ce e. Firma alege apoi produsul din catalog.
16. Manerul: MANER, GOLA (profil), FARA_MANER (push) — doar daca schita sau mentiunea il spun.`;

/** instructiunile de sistem (stabile intre citiri: lista tipurilor si regulile) */
export function aiSystemPrompt(): string {
  return `Esti tehnolog sef intr-o firma romaneasca de mobilier la comanda. Primesti schite (deseori de mana, incomplete) sau raspunsurile unui client dintr-un formular, plus mentiunile scrise de firma. Sarcina ta: descompui mobilierul in corpuri pe care aplicatia de ofertare le poate calcula, grupate pe camere si pe pereti.

TIPURILE DE CORPURI (foloseste EXACT id-ul; [camera; forma; implicit L×H×A]):
${typeList()}

${RULES}`;
}

const HINT_LABEL: Record<string, string> = { carcass: 'carcasele', frontLower: 'fronturile de jos', frontUpper: 'fronturile de sus', frontTall: 'fronturile coloanelor', worktop: 'blatul' };

/** textul cererii: lista de materiale a firmei, mentiunile (mascate) si ce s-a citit deja din ele */
export function aiUserText(opts: { eng: EngineCatalog; note: string; hints: AiZoneHints; context?: string; imageCount: number }): string {
  const menu = aiMaterialMenu(opts.eng);
  const lines = (group: string) => menu.filter((m) => m.group === group).map((m) => `  ${m.id} | ${m.name}`).join('\n') || '  (niciunul)';
  const own = opts.eng.resolved.rules.construction;
  const hints = Object.entries(opts.hints).filter(([, v]) => v);
  return [
    opts.imageCount ? `Ai ${opts.imageCount} ${opts.imageCount === 1 ? 'imagine' : 'imagini'} (schita / poze).` : 'Nu ai imagini: lucrezi doar din datele cererii de mai jos.',
    '',
    'MATERIALELE FIRMEI (id | nume):',
    'PAL:',
    lines('SHEET'),
    'MDF:',
    lines('MDF_FINISHED'),
    'Blaturi:',
    lines('WORKTOP'),
    '',
    // docs/23 §11: altfel modelul ar scrie el cotele din lista tipurilor, iar serverul le-ar lua drept citite din schita
    ...(own ? [
      'COTELE CU CARE PORNESTE FIRMA (bat „implicit” din lista tipurilor; unde schita nu spune, pui tot 0):',
      ...ownStartSizes(opts.eng).map((s) => `  ${s}`),
      // campurile fara „nu se stie” in schema: modelul scrie mereu ceva, deci afla de aici ce ar pune firma
      `Daca schita sau mentiunile nu spun altceva: o usa pana la latimea de ${own.fronts.oneDoorUpToMm} mm, apoi cate una la fiecare latime ca aceea; tipSertar = "${own.drawers.box === 'METAL' ? 'tandembox' : 'bile'}"; dulapurile si modulele de dressing cu soclu = "plinta".`,
      '',
    ] : []),
    `MENTIUNILE FIRMEI: ${opts.note.trim() || '(niciuna)'}`,
    ...(hints.length ? ['Din mentiuni s-a inteles deja (respecta-le pe zone): ' + hints.map(([k, v]) => `${HINT_LABEL[k] ?? k} = ${v}`).join('; ') + '.'] : []),
    ...(opts.context ? ['', 'DATELE CERERII (raspunsurile clientului, fara date de contact):', opts.context] : []),
  ].join('\n');
}
