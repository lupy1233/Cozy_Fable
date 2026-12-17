import { effectiveSelectionCurrency, overridesNeedCurrency, stampOverrideCurrencies, type CatalogCurrency, type VariantPriceOverride } from '@marketplace/pricing';
import { Prisma } from '@prisma/client';

const CHUNK = 500;

// selection-own-price-null-currency-redenominated (OR-3 runda 3): o selectie cu pret propriu si fara moneda (scrisa
// inainte de runda 3) isi citeste pretul in moneda listei; cand adminul schimba moneda articolului comun, pretul firmei
// ar fi recitit in moneda noua (45 de lei devin 45 EUR). Inainte de schimbare, in aceeasi tranzactie: pretul propriu
// primeste moneda de dinainte, iar preturile firmei pe variante scrise fara moneda primesc moneda lor efectiva de dinainte.
// O comanda de citire si cate o comanda de scriere pe CHUNK randuri. Se citesc doar randurile care pot avea nevoie de
// insemnare (pret propriu fara moneda, sau preturi pe variante), blocate pana la final: o salvare a firmei intre citire
// si scriere nu e suprascrisa cu valorile calculate aici (asteapta tranzactia).
export async function stampSelectionsBeforeCurrencyChange(tx: Prisma.TransactionClient, items: ReadonlyArray<{ id: string; oldCurrency: CatalogCurrency }>): Promise<number> {
  const old = new Map(items.map((i) => [i.id, i.oldCurrency]));
  if (!old.size) return 0;
  const rows = (
    await tx.$queryRaw<{ id: string; supplier_item_id: string; price_override: Prisma.Decimal | null; currency_override: CatalogCurrency | null; variant_price_overrides: unknown }[]>`
      SELECT "id", "supplier_item_id", "price_override", "currency_override"::text AS "currency_override", "variant_price_overrides"
      FROM "company_catalog_selections"
      WHERE "supplier_item_id" = ANY(${[...old.keys()]})
        AND (("price_override" IS NOT NULL AND "currency_override" IS NULL) OR jsonb_typeof("variant_price_overrides") = 'array')
      ORDER BY "id" FOR UPDATE`
  ).map((r) => ({ id: r.id, supplierItemId: r.supplier_item_id, priceOverride: r.price_override, currencyOverride: r.currency_override, variantPriceOverrides: r.variant_price_overrides }));
  const recs = rows.flatMap((s) => {
    const was = old.get(s.supplierItemId) as CatalogCurrency;
    const currency = s.priceOverride != null && s.currencyOverride == null ? was : null;
    const stored = s.variantPriceOverrides as VariantPriceOverride[] | null;
    const overrides = overridesNeedCurrency(stored) ? stampOverrideCurrencies(stored, effectiveSelectionCurrency(s, was)) : null;
    return currency || overrides ? [{ id: s.id, currency, overrides }] : [];
  });
  for (let i = 0; i < recs.length; i += CHUNK) {
    await tx.$executeRaw`
      UPDATE "company_catalog_selections" AS t SET
        "currency_override" = COALESCE(v.currency::"quote_currency", t."currency_override"),
        "variant_price_overrides" = COALESCE(v.overrides, t."variant_price_overrides"),
        "updated_at" = now()
      FROM jsonb_to_recordset(${JSON.stringify(recs.slice(i, i + CHUNK))}::jsonb) AS v(id text, currency text, overrides jsonb)
      WHERE t."id" = v.id`;
  }
  return recs.length;
}
