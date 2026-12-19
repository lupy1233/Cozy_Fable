// Locurile unei cereri ca liniute (design 2026-11): pline = ocupate. Decorativ — numarul
// ("Sloturi 1/3") sta mereu in text langa ele, deci grupul e ascuns pentru cititoarele de ecran.
export function SlotBars({ filled, total }: { filled: number; total: number }) {
  return (
    <span aria-hidden className="adm-slots">
      {Array.from({ length: total }, (_, i) => (
        <span key={i} className={i < filled ? 'adm-taken' : undefined} />
      ))}
    </span>
  );
}
