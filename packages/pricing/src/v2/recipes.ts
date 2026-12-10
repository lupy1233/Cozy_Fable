/* Motorul de retete (docs/19 §9.2–9.4): geometria emite evenimente de driver (o balama, un sertar, un picior,
   un perimetru de spate), retetele le transforma in cantitati pe rol, iar rolul se rezolva la un articol din catalog.
   Ordinea liniilor dintr-o reteta e ordinea in care apar in lista de materiale (paritatea cu motorul vechi o cere). */
import type { CatalogItem, Condition, DriverContext, MissingPolicy, Recipe, RecipeLine, ResolvedCatalog, RoleDef } from './types';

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
  warn(text: string): void;
}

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
  const byDriver = new Map<string, { recipe: Recipe; line: RecipeLine }[]>();
  for (const recipe of R.recipes) {
    for (const line of recipe.lines) {
      const l = byDriver.get(line.driver) ?? [];
      l.push({ recipe, line });
      byDriver.set(line.driver, l);
    }
  }
  const list = (role: RoleDef): CatalogItem[] => ((R.catalog as Record<string, unknown>)[role.list] as CatalogItem[]) || [];
  const activeItem = (role: RoleDef, id: string | null | undefined) =>
    id ? list(role).find(f => f && f.id === id && f.activ !== false) ?? null : null;

  /* articolul unui rol: componenta → corp → camera → proiect → implicitul firmei */
  function itemFor(roleName: string, ctx: EventContext = {}): string | null {
    const o = { ...base, ...(ctx.overrides || {}) };
    return o.component?.[roleName] ?? o.cabinet?.[roleName] ?? o.room?.[roleName] ?? o.project?.[roleName] ?? R.roleDefaults[roleName] ?? null;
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

  function place(line: RecipeLine, n: number, ctx: EventContext) {
    const role = R.roles[line.componentRole];
    const policy: MissingPolicy = line.missingPolicy;
    if (!role) { if (policy !== 'SKIP') sinks.warn(`Rolul „${line.componentRole}" nu e definit — ${n} NU au fost incluse în preț.`); return; }
    let id = itemFor(line.componentRole, ctx);
    /* varianta pe inaltimea plintei pentru articolele numite pe inaltime (ex. plinta de 120 mm) */
    if (role.variantIdPattern && line.variantBy === 'PLINTH_HEIGHT' && ctx.plinthHeightMm !== undefined) {
      const v = role.variantIdPattern.replace('{h}', String(ctx.plinthHeightMm));
      if (activeItem(role, v)) id = v;
    }
    if (!id) { if (policy !== 'SKIP') sinks.warn(`Rolul „${line.componentRole}" nu are articol ales — ${n} NU au fost incluse în preț.`); return; }
    const activ = !!activeItem(role, id);
    if (policy === 'SKIP' && !activ) return;
    /* FALLBACK_FIRST_ACTIVE: primul articol activ din catalog marcat cu acelasi rol */
    if (policy === 'FALLBACK_FIRST_ACTIVE' && !activ) {
      const rezerva = list(role).find(f => f && f.activ !== false && f.role === role.role);
      if (!rezerva) { sinks.warn(`Rolul „${role.role}": articolul „${id}" lipsește sau e inactiv și nu există altul activ cu același rol — ${n} NU au fost incluse în preț.`); return; }
      sinks.warn(`Rolul „${role.role}": articolul „${id}" lipsește sau e inactiv — s-a folosit „${rezerva.nume ?? rezerva.id}".`);
      id = rezerva.id;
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
    for (const { line } of byDriver.get(driver) ?? []) {
      if (!matchesCondition(line.condition, ctx)) continue;
      let baza = count;
      if (line.measure) {
        const m = measures[line.measure];
        if (!(m > 0)) continue;
        baza = m;
      }
      const n = (ROUND[line.rounding ?? 'NONE'] ?? ROUND.NONE)(line.qty * baza / (line.step || 1));
      if (n > 0) place(line, n, ctx);
    }
  }

  return { emit, itemFor, roleAvailable, groupAvailable };
}
