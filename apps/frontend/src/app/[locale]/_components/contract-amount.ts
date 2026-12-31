import type { QuoteVersionDto } from '@marketplace/shared';

/**
 * Suma care conteaza pentru client: cu TVA cand firma il adauga peste pret, altfel totalul ofertei (pret + proiectare).
 * TVA-ul il calculeaza numai serverul (totalWithVat). `alt` = echivalentul in cealalta moneda, la cursul cu care serverul
 * l-a facut pe cel al totalului.
 */
export function contractAmount(v: QuoteVersionDto): { value: number; alt: number; withVat: boolean } {
  const ron = v.currency === 'RON';
  const design = v.designFee != null;
  const value = design ? v.total : v.price;
  const alt = design ? (ron ? v.totalEur : v.totalRon) : ron ? v.priceEur : v.priceRon;
  if (v.vatMode !== 'VAT_EXCLUDED' || v.totalWithVat == null) return { value, alt, withVat: false };
  return { value: v.totalWithVat, alt: value > 0 ? (v.totalWithVat * alt) / value : 0, withVat: true };
}
