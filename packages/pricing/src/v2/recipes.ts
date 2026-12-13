/* Motorul de retete (docs/19 §9.2–9.4): geometria emite evenimente de driver (o balama, un sertar, un picior,
   un perimetru de spate), retetele le transforma in cantitati pe rol, iar rolul se rezolva la un articol din catalog.
   Ordinea liniilor dintr-o reteta e ordinea in care apar in lista de materiale (paritatea cu motorul vechi o cere). */
import type { CatalogItem, Condition, DriverContext, MissingPolicy, Recipe, RecipeLine, ResolvedCatalog, RoleDef } from './types';
import { PricingInputError } from '../errors';

/* recipe-cap-warning-amplification-oom (OR-3 runda 5): fiecare corp (si fiecare camera) parcurge TOATE liniile retetelor
   rezolvate, la fiecare eveniment de driver. Limita de linii: setul platformei (65 de linii in v2) + QUOTING_RECIPES_MAX
   (100) coduri ale firmei × 50 de linii = 5.065, cu loc pentru cateva retete ale platformei adaugate din Admin.
   Peste ea → PricingInputError (un test din backend leaga limita de cele doua constante din @marketplace/shared). */
export const MAX_RECIPE_LINES = 6_000;
/* avertizarile retetelor, pe un corp (sau o camera): una pe (cod, rol, motiv), cel mult atatea, apoi un singur rand
   „… și încă N”. Fara limita, o linie cu un rol fara articol avertiza o data pe linie si pe eveniment (milioane de texte).
   recipe-warning-dedupe-drops-quantity (runda 6): cantitatea din textul pastrat e suma tuturor evenimentelor cheii. */
export const MAX_RECIPE_WARNINGS = 20;

/* suprascrierile de articol pe rol, de la cel mai specific la cel mai general (§9.3) */
export interface RoleOverrides {
  component?: Record<string, string>;
  cabinet?: Record<string, string>;
  room?: Record<string, string>;
  project?: Record<string, string>;
}

export interface EventContext extends DriverContext {
  site?: string;
  overrides?: RoleOverrides;
}

export interface LineSinks {
  hardware(id: string, n: number, lungime: number | null, role: string, zeroPrice?: boolean): void;
  consumable(id: string, n: number, role: string, zeroPrice?: boolean): void;
  /* intoarce pozitia textului in lista, daca lista o poate rescrie (rewriteWarning); altfel nimic */
  warn(text: string): number | void;
  /* rescrie textul de la pozitia data (la sfarsitul corpului / camerei, cu cantitatea totala a cheii) */
  rewriteWarning?(index: number, text: string): void;
  /* linia cu pret 0 (ZERO_PRICE) pentru un articol care nu e activ in lista rolului lui (ex. cant), fara sa treaca prin
     lista altui fel de articole; fara ea, linia nu intra in pret si se avertizeaza */
  zeroPriceLine?(id: string, n: number, role: string, list: string): void;
}

/* listele pe care le citesc sink-urile: feroneria (hardware) si consumabilele (consumable); cantul se pune in pret pe ml,
   nu prin retete */
const SINK_LISTS: ReadonlySet<string> = new Set(['feronerie', 'consumabile']);

const round2 = (v: number) => Math.round(v * 100) / 100;

const ROUND: Record<string, (v: number) => number> = {
  NONE: v => v, CEIL: Math.ceil, FLOOR: Math.floor, ROUND: Math.round, ROUND2: round2,
};

export function matchesCondition(c: Condition | undefined, ctx: EventContext): boolean {
  if (!c) return true;
  if (c.shape && !c.shape.includes(ctx.shape ?? '')) return false;
  if (c.notShape && c.notShape.includes(ctx.shape ?? '')) return false;
  if (c.opening && !c.opening.includes(ctx.opening ?? '')) return false;
  if (c.notOpening && c.notOpening.includes(ctx.opening ?? '')) return false;
  if (c.drawerSystem && c.drawerSystem !== ctx.drawerSystem) return false;
  if (c.socle && !c.socle.includes(ctx.socle ?? '')) return false;
  if (c.joinery && c.joinery !== ctx.joinery) return false;
  if (c.corner !== undefined && c.corner !== !!ctx.corner) return false;
  if (c.site && !c.site.includes(ctx.site ?? '')) return false;
  if (c.withHandle !== undefined && c.withHandle !== !!ctx.withHandle) return false;
  if (c.frontsEnabled !== undefined && c.frontsEnabled !== !!ctx.frontsEnabled) return false;
  return true;
}

export function createRecipeRunner(R: ResolvedCatalog, sinks: LineSinks, base: RoleOverrides = {}) {
  const totalLinii = R.recipes.reduce((s, r) => s + (r.lines?.length ?? 0), 0);
  if (totalLinii > MAX_RECIPE_LINES) {
    throw new PricingInputError('TOO_MANY_RECIPE_LINES', `Retetele rezolvate au ${totalLinii} de linii; limita este ${MAX_RECIPE_LINES}.`);
  }
  const byDriver = new Map<string, { recipe: Recipe; line: RecipeLine }[]>();
  for (const recipe of R.recipes) {
    for (const line of recipe.lines) {
      const l = byDriver.get(line.driver) ?? [];
      l.push({ recipe, line });
      byDriver.set(line.driver, l);
    }
  }
  /* avertizarile retetelor: prima pe (cod, rol, motiv) intra in lista pe locul ei, cu cantitatea evenimentului; la
     repetari cantitatea se aduna si, la flushWarnings, textul se rescrie pe acelasi loc cu totalul (o cheie cu un singur
     eveniment ramane exact cum era). Cheile peste primele MAX_RECIPE_WARNINGS doar se numara. */
  const vazute = new Map<string, { n: number; first: number; at: number | void; text: (n: number) => string }>();
  const ascunse = new Set<string>();
  // cantitatea din text e rotunjita la 4 zecimale (runda 7: 0,2 + 0,1 → „0.3”, nu „0.30000000000000004”); suma pastrata
  // si cantitatile trimise mai departe raman nerotunjite
  const warn = (recipe: Recipe, line: RecipeLine, motiv: string, n: number, raw: (n: number) => string) => {
    const cheie = `${recipe.code}\u0000${line.componentRole}\u0000${motiv}`;
    const v = vazute.get(cheie);
    if (v) { v.n += n; return; }
    if (vazute.size >= MAX_RECIPE_WARNINGS) { ascunse.add(cheie); return; }
    const text = (x: number) => raw(Math.round(x * 1e4) / 1e4);
    vazute.set(cheie, { n, first: n, at: sinks.warn(text(n)), text });
  };
  /* la sfarsitul corpului / camerei: textele cu cantitatea totala, apoi un rand pentru cheile neafisate */
  function flushWarnings() {
    for (const v of vazute.values()) {
      if (v.n === v.first || typeof v.at !== 'number' || !sinks.rewriteWarning) continue;
      const nou = v.text(v.n);
      if (nou !== v.text(v.first)) sinks.rewriteWarning(v.at, nou);
    }
    const k = ascunse.size;
    if (k > 0) sinks.warn(`… și încă ${k} ${k === 1 ? 'avertizare' : 'avertizări'} de la rețete (peste primele ${MAX_RECIPE_WARNINGS}) nu ${k === 1 ? 'este afișată' : 'sunt afișate'}.`);
    vazute.clear();
    ascunse.clear();
  }
  const list = (role: RoleDef): CatalogItem[] => ((R.catalog as Record<string, unknown>)[role.list] as CatalogItem[]) || [];
  const activeItem = (role: RoleDef, id: string | null | undefined) =>
    id ? list(role).find(f => f && f.id === id && f.activ !== false) ?? null : null;

  /* articolul unui rol: componenta → corp → camera → proiect → implicitul firmei */
  function itemFor(roleName: string, ctx: EventContext = {}): string | null {
    const o = { ...base, ...(ctx.overrides || {}) };
    const ales = o.component?.[roleName] ?? o.cabinet?.[roleName] ?? o.room?.[roleName] ?? o.project?.[roleName] ?? R.roleDefaults[roleName] ?? null;
    if (ales !== null) return ales;
    /* OR-P: rolurile noi fara articol implicit ales iau primul articol activ al rolului (doar ele: autoDefault) */
    const rol = R.roles[roleName];
    if (rol?.autoDefault) return list(rol).find(f => f && f.activ !== false && f.role === roleName)?.id ?? null;
    return null;
  }

  /* rolul are un articol existent si activ in catalog */
  function roleAvailable(roleName: string, ctx: EventContext = {}): boolean {
    const role = R.roles[roleName];
    return !!role && !!activeItem(role, itemFor(roleName, ctx));
  }

  /* un grup (ex. ÄDOOR) e complet cand fiecare linie a lui are articol activ; altfel se foloseste reteta de rezerva */
  function groupAvailable(group: string, ctx: EventContext = {}): boolean {
    const linii = R.recipes.flatMap(r => r.lines.filter(l => l.group === group));
    return linii.length > 0 && linii.every(l => roleAvailable(l.componentRole, ctx));
  }

  function place(recipe: Recipe, line: RecipeLine, n: number, ctx: EventContext) {
    const role = R.roles[line.componentRole];
    const policy: MissingPolicy = line.missingPolicy;
    if (!role) { if (policy !== 'SKIP') warn(recipe, line, 'rol', n, t => `Rolul „${line.componentRole}" nu e definit — ${t} NU au fost incluse în preț.`); return; }
    let id = itemFor(line.componentRole, ctx);
    /* varianta pe inaltimea plintei pentru articolele numite pe inaltime (ex. plinta de 120 mm) */
    if (role.variantIdPattern && line.variantBy === 'PLINTH_HEIGHT' && ctx.plinthHeightMm !== undefined) {
      const v = role.variantIdPattern.replace('{h}', String(ctx.plinthHeightMm));
      if (activeItem(role, v)) id = v;
    }
    if (!id) { if (policy !== 'SKIP') warn(recipe, line, 'articol', n, t => `Rolul „${line.componentRole}" nu are articol ales — ${t} NU au fost incluse în preț.`); return; }
    const activ = !!activeItem(role, id);
    if (policy === 'SKIP' && !activ) return;
    /* FALLBACK_FIRST_ACTIVE: primul articol activ din catalog marcat cu acelasi rol */
    if (policy === 'FALLBACK_FIRST_ACTIVE' && !activ) {
      const rezerva = list(role).find(f => f && f.activ !== false && f.role === role.role);
      if (!rezerva) { warn(recipe, line, 'rezerva-lipsa', n, t => `Rolul „${role.role}": articolul „${id}" lipsește sau e inactiv și nu există altul activ cu același rol — ${t} NU au fost incluse în preț.`); return; }
      warn(recipe, line, 'rezerva', n, () => `Rolul „${role.role}": articolul „${id}" lipsește sau e inactiv — s-a folosit „${rezerva.nume ?? rezerva.id}".`);
      id = rezerva.id;
    }
    /* cant-role-override-recipe-line-billed-as-consumable (runda 6): un articol care nu e activ in lista rolului lui nu
       ajunge la un sink care citeste alta lista (rolurile de cant merg la consumabile si acolo s-ar fi gasit, activ,
       un consumabil cu acelasi id, pus in pret desi politica spunea „exclus” / „pret 0”) */
    if (!activ && policy !== 'FALLBACK_FIRST_ACTIVE' && !SINK_LISTS.has(role.list)) {
      if (policy === 'ZERO_PRICE' && sinks.zeroPriceLine) { sinks.zeroPriceLine(id, n, role.role, role.list); return; }
      warn(recipe, line, 'lista', n, t => `Rolul „${role.role}": articolul „${id}" nu e activ în lista rolului (${role.list}) — ${t} NU au fost incluse în preț.`);
      return;
    }
    /* ZERO_PRICE: linia intra in lista cu pret 0 cand articolul lipseste sau e inactiv */
    const zero = policy === 'ZERO_PRICE' && !activ;
    if (role.list === 'feronerie') {
      const lungime = line.variantBy === 'SLIDE_LENGTH_FROM_DEPTH' ? ctx.slideLengthMm ?? null
        : line.variantBy === 'PLINTH_HEIGHT' ? ctx.plinthHeightMm ?? null : null;
      sinks.hardware(id, n, lungime || null, role.role, zero);
    } else sinks.consumable(id, n, role.role, zero);
  }

  /* un eveniment: `count` unitati de driver; `measures` da valorile liniilor cu masura (mm sau m, dupa masura) */
  function emit(driver: string, count: number, ctx: EventContext = {}, measures: Record<string, number> = {}) {
    if (!(count > 0)) return;
    for (const { recipe, line } of byDriver.get(driver) ?? []) {
      if (!matchesCondition(line.condition, ctx)) continue;
      let baza = count;
      if (line.measure) {
        const m = measures[line.measure];
        if (!(m > 0)) continue;
        baza = m;
      }
      const n = (ROUND[line.rounding ?? 'NONE'] ?? ROUND.NONE)(line.qty * baza / (line.step || 1));
      if (n > 0) place(recipe, line, n, ctx);
    }
  }

  return { emit, itemFor, roleAvailable, groupAvailable, flushWarnings };
}
