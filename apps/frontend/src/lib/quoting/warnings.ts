// OR-4 c1 runda 2 (R9) — avertizarile unui corp in rezumatul fix al panoului: cele care schimba pretul primele (ceva NU a
// intrat in pret, s-a calculat cu 0 sau cu alt articol / alt pret decat cel ales), apoi celelalte, in ordinea motorului.
// Textele sunt ale motorului (packages/pricing, engine.js / recipes.ts); testul le ia din motorul real.
const PRICE_PATTERNS: RegExp[] = [
  // „NU a fost inclus”, „NU au fost incluse în preț”, „NU a fost inclusă în preț”
  /\bNU\s+a(u)?\s+fost\s+inclus/i,
  /nu au fost adunate la preț/i,
  // „s-a calculat cu 0”, „s-au calculat cu 0 lei”
  /s-a(u)?\s+calculat\s+cu\s+0\b/i,
  // pret lipsa: articolul intra cu pretul gol
  /nu are preț valid/i,
  // alt articol / alt material / alt pret decat cel ales
  /s-a(u)?\s+calculat\s+cu\s+(„|"|materialul|balamale)/i,
  /s-a(u)?\s+folosit/i,
  // articol inactiv / lipsa din reteta, pus cu pret 0 („inclus cu preț 0 (de verificat)”)
  /cu\s+preț\s+0\b/i,
  // optiunile alese care nu se aplica tipului nu intra in calcul
  /—\s+ignorate:/i,
  // runda 3 (R3-6): ce lipseste din catalog e inlocuit in pret (profilul ÄDOOR lipsa → usile canturite pe 4 laturi)
  /s-a(u)?\s+canturit/i,
  // OR-P: produsul cumparat fara pret intra cu 0; tapiteria / mecanismul de extensie nu sunt calculate
  /preț de completat/i,
  /\bNU\s+(e|sunt)\s+(calculat|inclus)/i,
];

// runda 1 2a (G): materialul neales apare in textul motorului ca „(nesetat)” („Materialul fronturilor „(nesetat)” nu
// există în catalog”), ca si cum ar fi un articol lipsa. In interfata se spune simplu ca nu e ales; textul motorului (si
// paritatea cu aplicatia veche) ramane neschimbat. Un id ales care lipseste din catalog ramane cu textul motorului
const UNSET = /^(Materialul corpului|Materialul fronturilor|Blatul) „\(nesetat\)["”] nu există în catalog — (s-a calculat cu .+)$/;

export function plainWarning(warning: string): string {
  const m = UNSET.exec(warning);
  return m ? `${m[1]} nu e ales — ${m[2]}` : warning;
}

export function affectsPrice(warning: string): boolean {
  return PRICE_PATTERNS.some((re) => re.test(warning));
}

// ordinea din rezumat: cele care schimba pretul primele; in rest, ordinea motorului (sortare stabila)
export function sortWarnings(warnings: readonly string[]): string[] {
  return warnings.map(plainWarning).map((w, i) => ({ w, i, p: affectsPrice(w) })).sort((a, b) => Number(b.p) - Number(a.p) || a.i - b.i).map((x) => x.w);
}
