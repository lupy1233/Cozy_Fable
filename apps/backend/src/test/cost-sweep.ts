/* docs/23 — DOAR pentru teste: cautarea cheilor de cost intr-un raspuns catre cine nu vede costurile (D-OR-7, D-OR-26), cu
   lista stransa din testele uneltei (quoting.integration.spec.ts, quoting-workspace.*.spec.ts).
   `mat` e in lista pentru ca in rezultatul motorului inseamna costul materialelor. In contractul productiei
   (ProductionPart.mat) inseamna felul placii, deci trece doar cu una dintre cele patru valori ale lui; orice altceva sub `mat`
   (un numar, un obiect) e semnalat ca inainte. */
const COST_KEY =
  /^(cost.*|costuri|listPrice|priceOverride|variantPriceOverrides|price(?!Status$|Date$).*|pret.*|snapshot|labour.*|tarif.*|val|valoare|vanzare.*|moneda|currency|mat|fer|man|materiale|feronerie|manopera|adaos.*|markup.*|sections|rates|ore|ore.*|hours|minute.*|rezultate|totaluri)$/;
const BOARD_MATS: ReadonlySet<unknown> = new Set(['corp', 'front', 'pfl', 'sticla']);

/** drumurile cheilor de cost din `x` (gol = niciuna) */
export function costKeys(x: unknown, at = '$', out: string[] = []): string[] {
  if (Array.isArray(x)) x.forEach((v, i) => costKeys(v, `${at}[${i}]`, out));
  else if (x && typeof x === 'object')
    for (const [k, v] of Object.entries(x)) {
      if (COST_KEY.test(k) && !(k === 'mat' && BOARD_MATS.has(v))) out.push(`${at}.${k}`);
      costKeys(v, `${at}.${k}`, out);
    }
  return out;
}
