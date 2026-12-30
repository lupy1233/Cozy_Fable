import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import {
  RULES_SCHEMA_VERSION,
  catalogView,
  effectiveSelectionCurrency,
  overridesNeedCurrency,
  resolveRecipes,
  stampAttributeCurrencies,
  attributesNeedCurrency,
  stampOverrideCurrencies,
  type CatalogItemAttributes,
  type RecipeRow,
  type RuleSections,
  type VariantPriceOverride,
} from '@marketplace/pricing';
import {
  ERROR_CODES,
  QUOTING_RULE_SECTION_KEYS,
  QUOTING_RECIPES_MAX,
  QUOTING_TEMPLATES_MAX,
  catalogSelectionInputSchema,
  companyCatalogItemInputSchema,
  quotingRuleAnswersSchema,
  quotingRuleSectionsSchema,
  quotingTemplateInputSchema,
  quotingTemplateUpdateSchema,
  roleDefaultInputSchema,
} from '@marketplace/shared';
import { Prisma, type CatalogItemGroup } from '@prisma/client';
import { companyCan, type CompanyContext } from '../../common/company-context/company-context';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { runTx } from '../../infra/prisma/tx';
import { EntitlementsService } from '../entitlements/entitlements.service';
import { assertCatalogItemShape, roleDefaultProblem, roleGroups } from '../supplier-catalog/catalog-item-shape';
import { CatalogResolverService, sectionsFromRow } from './catalog-resolver.service';
import { parseRulesIfMatch, recipeInputOrBadRequest, zodOrBadRequest } from './quoting.helpers';
import { cleanTemplateInput } from './quoting-templates.clean';
import { applyAnswers, keepAnswerGroups } from './rule-answers';

const json = (x: unknown) => x as Prisma.InputJsonValue;

// idor-1: textura unui articol vine dintr-un fisier al firmei (attachments cu tipul CATALOG_ITEM, docs/19 §3.3), care nu exista
// inca in OR-3 (incarcarea vine cu OR-4 / OR-7). Pana atunci nu se primeste niciun id: altfel firma ar putea pune id-ul
// fisierului altei firme. null (stergerea) e permis.
function rejectTexture(id: string | null | undefined) {
  if (id) {
    throw new BadRequestException({
      code: ERROR_CODES.VALIDATION_ERROR,
      message: 'Catalog item textures cannot be set yet (no catalog upload exists)',
      details: { field: 'textureAttachmentId' },
    });
  }
}

@Injectable()
export class QuotingCatalogService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly resolver: CatalogResolverService,
    private readonly entitlements: EntitlementsService,
  ) {}

  private viewCosts(ctx: CompanyContext) {
    return companyCan(ctx, 'QUOTING_COSTS_VIEW');
  }

  /* ------------------------------ catalogul rezolvat al firmei ------------------------------ */
  // fara QUOTING_COSTS_VIEW: lista de campuri permise, fara niciun pret (catalogView)
  async resolvedCatalog(ctx: CompanyContext, recipeSet: 'v1' | 'v2' = 'v2') {
    const eng = await this.resolver.resolve(ctx.companyId, recipeSet);
    return {
      items: catalogView(eng, { viewCosts: this.viewCosts(ctx) }),
      roleDefaults: eng.resolved.roleDefaults,
      stalePriceDays: eng.resolved.rules.stalePriceDays,
    };
  }

  // OR-4 2c — pagina catalogului firmei. Articolele = catalogView (aceleasi preturi efective, statusuri si „pret vechi” ca
  // motorul), fara articolele proprii arhivate. Cine vede costurile primeste in plus, pe articolele din catalogul comun,
  // pretul de lista si pretul firmei (cu monedele lor), ca sa le poata compara; ceilalti nu primesc niciun pret.
  async catalogOverview(ctx: CompanyContext) {
    const viewCosts = this.viewCosts(ctx);
    const [eng, roles, defaults, selections] = await Promise.all([
      this.resolver.resolve(ctx.companyId, 'v2'),
      this.prisma.catalogRole.findMany({
        where: { isActive: true, OR: [{ companyId: null }, { companyId: ctx.companyId }] },
        orderBy: [{ group: 'asc' }, { code: 'asc' }],
        select: { code: true, group: true, nameRo: true, nameEn: true, defaultUnit: true, companyId: true },
      }),
      this.prisma.companyRoleDefault.findMany({ where: { companyId: ctx.companyId }, select: { roleCode: true, supplierItemId: true, companyItemId: true } }),
      viewCosts
        ? this.prisma.companyCatalogSelection.findMany({
            where: { companyId: ctx.companyId },
            select: { supplierItemId: true, priceOverride: true, currencyOverride: true, supplierItem: { select: { listPrice: true, currency: true } } },
          })
        : Promise.resolve([]),
    ]);
    const archived = new Set(eng.items.filter((it) => it.source === 'COMPANY' && (it.row as { archivedAt?: unknown }).archivedAt).map((it) => it.rowId));
    const bySupplier = new Map(selections.map((s) => [s.supplierItemId, s]));
    const items = catalogView(eng, { viewCosts })
      .filter((v) => !(v.source === 'COMPANY' && archived.has(v.rowId)))
      .map((v) => {
        if (!viewCosts || v.source !== 'SUPPLIER') return v;
        const s = bySupplier.get(v.rowId);
        return {
          ...v,
          listPrice: s ? Number(s.supplierItem.listPrice) : null,
          listCurrency: s?.supplierItem.currency ?? null,
          ownPrice: s?.priceOverride != null ? Number(s.priceOverride) : null,
          ownCurrency: s?.priceOverride != null ? (s.currencyOverride ?? s.supplierItem.currency) : null,
        };
      });
    return {
      viewCosts,
      stalePriceDays: eng.resolved.rules.stalePriceDays,
      items,
      roles: roles.map((r) => ({ code: r.code, group: r.group, nameRo: r.nameRo, nameEn: r.nameEn, unit: r.defaultUnit, own: r.companyId !== null })),
      roleDefaults: defaults,
    };
  }

  // catalogul comun, pentru bifat (doar cine administreaza catalogul firmei: QUOTING_CATALOG_MANAGE). OR-4 2c: fiecare
  // articol spune daca firma l-a bifat deja (si daca e pornit la ea)
  async searchSupplier(q: { search?: string; group?: string; page?: number; pageSize?: number }, ctx?: CompanyContext) {
    const pageSize = Math.min(Math.max(Number(q.pageSize) || 50, 1), 200);
    const page = Math.max(Number(q.page) || 1, 1);
    const where: Prisma.SupplierCatalogItemWhereInput = { isActive: true };
    if (q.group) where.group = q.group as Prisma.EnumCatalogItemGroupFilter['equals'];
    const s = q.search?.trim();
    if (s) {
      where.OR = [
        { nameRo: { contains: s, mode: 'insensitive' } },
        { supplierCode: { contains: s, mode: 'insensitive' } },
        { supplierName: { contains: s, mode: 'insensitive' } },
      ];
    }
    const [rows, total] = await Promise.all([
      this.prisma.supplierCatalogItem.findMany({ where, orderBy: [{ group: 'asc' }, { nameRo: 'asc' }], skip: (page - 1) * pageSize, take: pageSize }),
      this.prisma.supplierCatalogItem.count({ where }),
    ]);
    const mine = ctx
      ? new Map(
          (
            await this.prisma.companyCatalogSelection.findMany({
              where: { companyId: ctx.companyId, supplierItemId: { in: rows.map((r) => r.id) } },
              select: { supplierItemId: true, isActive: true },
            })
          ).map((s) => [s.supplierItemId, s.isActive]),
        )
      : new Map<string, boolean>();
    return {
      items: rows.map((r) => ({
        selected: mine.has(r.id),
        selectedActive: mine.get(r.id) ?? false,
        id: r.id,
        roleCode: r.roleCode,
        group: r.group,
        supplierName: r.supplierName,
        supplierCode: r.supplierCode,
        nameRo: r.nameRo,
        nameEn: r.nameEn,
        unit: r.unit,
        listPrice: Number(r.listPrice),
        currency: r.currency,
        attributes: r.attributes,
        priceStatus: r.priceStatus,
        priceUpdatedAt: r.priceUpdatedAt.toISOString(),
        priceCheckedAt: r.priceCheckedAt?.toISOString() ?? null,
      })),
      total,
      page,
      pageSize,
    };
  }

  // bifa + pretul firmei (bate pretul de lista). Fara pret propriu, pretul ramane „de verificat”
  // pana confirma firma (D-OR-10); un pret propriu scris de firma e confirmat. Runda 2:
  //  - clearing-own-price-confirms-estimated-list-price: doar confirmPrice sau un pret propriu ramas dupa scriere
  //    confirma; stergerea pretului propriu readuce „de verificat” (ESTIMATED, fara data / sursa ale firmei): motorul
  //    arata statusul listei pana confirma firma (D-OR-10, §9.10); moneda sau variantele singure nu confirma nimic;
  //  - preturile firmei pe variante poarta moneda lor (variant-override-currency-redenominated): cele trimise acum
  //    sunt in moneda efectiva de dupa scriere; cele pastrate si scrise fara moneda primesc moneda de dinainte.
  async upsertSelection(ctx: CompanyContext, supplierItemId: string, raw: unknown) {
    const input = zodOrBadRequest(catalogSelectionInputSchema, raw, 'selection');
    // upsert-selection-lost-update-null-currency (runda 4): citirea si scrierea intr-o tranzactie, cu randul articolului comun
    // blocat intai (FOR NO KEY UPDATE: aceeasi ordine ca importul CSV si Adminul — articol, apoi selectii). O alta salvare a
    // firmei, o schimbare de moneda din Admin pe acelasi articol si aplicarea CSV-ului ORICAREI firme care are codul
    // articolului in fisier (lockTargets: FOR SHARE dupa cod, pana la sfarsitul aplicarii; runda 5,
    // upsert-selection-waits-on-other-firms-csv-import, docs/19) asteapta; altfel o salvare calculata pe randul vechi ar putea
    // lasa un pret propriu fara moneda. Inserarile cu cheie straina (FOR KEY SHARE) nu asteapta.
    return runTx(this.prisma, 'write', async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "supplier_catalog_items" WHERE "id" = ${supplierItemId} FOR NO KEY UPDATE`;
      const item = await tx.supplierCatalogItem.findUnique({ where: { id: supplierItemId } });
      if (!item) throw new NotFoundException({ code: ERROR_CODES.CATALOG_ITEM_NOT_FOUND, message: 'Catalog item not found' });
      const priceTouched = input.priceOverride !== undefined || input.variantPriceOverrides !== undefined || input.currencyOverride !== undefined;
      // import-3: moneda firmei se aplica doar langa pretul ei (asa o citeste rezolvatorul); fara pret propriu nu ramane
      // o moneda care ar face exportul / diff-ul sa arate pretul de lista in alta moneda
      const existing = await tx.companyCatalogSelection.findUnique({ where: { companyId_supplierItemId: { companyId: ctx.companyId, supplierItemId } } });
      const resultingOverride = input.priceOverride !== undefined ? input.priceOverride : (existing?.priceOverride ?? null);
      const resultingCurrency = resultingOverride === null ? null : input.currencyOverride !== undefined ? input.currencyOverride : (existing?.currencyOverride ?? null);
      const oldEff = effectiveSelectionCurrency(existing, item.currency);
      const newEff = effectiveSelectionCurrency({ priceOverride: resultingOverride, currencyOverride: resultingCurrency }, item.currency);
      const storedOverrides = (existing?.variantPriceOverrides ?? null) as VariantPriceOverride[] | null;
      const data: Prisma.CompanyCatalogSelectionUncheckedUpdateInput = {};
      if (input.isActive !== undefined) data.isActive = input.isActive;
      if (input.priceOverride !== undefined) data.priceOverride = input.priceOverride;
      if (input.currencyOverride !== undefined) data.currencyOverride = input.currencyOverride;
      if (resultingOverride === null) data.currencyOverride = null;
      // selection-own-price-null-currency-redenominated (runda 3): un pret propriu fara moneda primeste moneda efectiva de
      // acum (a listei), altfel o schimbare de moneda a articolului comun l-ar reciti in moneda noua
      else if (resultingCurrency === null) data.currencyOverride = newEff;
      if (input.variantPriceOverrides !== undefined) {
        data.variantPriceOverrides = input.variantPriceOverrides === null ? Prisma.JsonNull : json(stampOverrideCurrencies(input.variantPriceOverrides, newEff));
      } else if (oldEff !== newEff && overridesNeedCurrency(storedOverrides)) {
        data.variantPriceOverrides = json(stampOverrideCurrencies(storedOverrides, oldEff));
      }
      const ownPrice = resultingOverride !== null;
      if (input.confirmPrice || (priceTouched && ownPrice)) {
        data.priceStatus = 'CONFIRMED';
        data.priceUpdatedAt = new Date();
        data.priceSource = 'MANUAL';
      } else if (priceTouched && existing?.priceOverride != null) {
        data.priceStatus = 'ESTIMATED';
        data.priceUpdatedAt = null;
        data.priceSource = null;
      }
      const row = await tx.companyCatalogSelection.upsert({
        where: { companyId_supplierItemId: { companyId: ctx.companyId, supplierItemId } },
        create: {
          companyId: ctx.companyId,
          supplierItemId,
          isActive: input.isActive ?? true,
          priceOverride: input.priceOverride ?? null,
          currencyOverride: input.priceOverride != null ? (input.currencyOverride ?? item.currency) : null,
          variantPriceOverrides: input.variantPriceOverrides ? json(stampOverrideCurrencies(input.variantPriceOverrides, newEff)) : Prisma.JsonNull,
          priceStatus: ownPrice || input.confirmPrice ? 'CONFIRMED' : 'ESTIMATED',
          priceUpdatedAt: ownPrice || input.confirmPrice ? new Date() : null,
          priceSource: ownPrice || input.confirmPrice ? 'MANUAL' : null,
        },
        update: data,
      });
      return { id: row.id, supplierItemId, isActive: row.isActive, priceStatus: row.priceStatus };
    });
  }

  async createItem(ctx: CompanyContext, raw: unknown) {
    const input = zodOrBadRequest(companyCatalogItemInputSchema, raw, 'catalog item');
    rejectTexture(input.textureAttachmentId);
    await assertCatalogItemShape(this.prisma, input, ctx.companyId);
    const row = await this.prisma.companyCatalogItem.create({
      data: {
        companyId: ctx.companyId,
        roleCode: input.roleCode,
        group: input.group,
        supplierName: input.supplierName ?? null,
        supplierCode: input.supplierCode ?? null,
        nameRo: input.nameRo,
        nameEn: input.nameEn ?? null,
        unit: input.unit,
        listPrice: input.listPrice,
        currency: input.currency,
        attributes: json(stampAttributeCurrencies(input.attributes ?? {}, input.currency)),
        colorHex: input.colorHex ?? null,
        textureAttachmentId: input.textureAttachmentId ?? null,
        gloss: input.gloss ?? null,
        grain: input.grain ?? null,
        priceStatus: input.priceStatus ?? 'CONFIRMED',
        priceUpdatedAt: new Date(),
        priceSource: 'MANUAL',
        sourceUrl: input.sourceUrl ?? null,
        isActive: input.isActive ?? true,
      },
    });
    return { id: row.id };
  }

  async updateItem(ctx: CompanyContext, id: string, raw: unknown) {
    const input = zodOrBadRequest(companyCatalogItemInputSchema.partial(), raw, 'catalog item');
    const cur = await this.prisma.companyCatalogItem.findFirst({ where: { id, companyId: ctx.companyId } });
    if (!cur) throw new NotFoundException({ code: ERROR_CODES.CATALOG_ITEM_NOT_FOUND, message: 'Catalog item not found' });
    rejectTexture(input.textureAttachmentId);
    if (input.roleCode !== undefined || input.group !== undefined || input.unit !== undefined) {
      await assertCatalogItemShape(this.prisma, { roleCode: input.roleCode ?? cur.roleCode, group: input.group ?? cur.group, unit: input.unit ?? cur.unit }, ctx.companyId);
    }
    const { attributes, ...rest } = input;
    const priceChanged = input.listPrice !== undefined || input.currency !== undefined;
    const now = new Date();
    // variantele si contrablatul poarta moneda lor: cele trimise acum sunt in moneda de dupa scriere; cele pastrate,
    // scrise fara moneda, primesc moneda de dinainte (csv-currency-switch-leaves-variants)
    const newCurrency = input.currency ?? cur.currency;
    const storedAttrs = cur.attributes as CatalogItemAttributes | null;
    const attrs =
      attributes !== undefined ? stampAttributeCurrencies(attributes, newCurrency)
      : newCurrency !== cur.currency && attributesNeedCurrency(storedAttrs) ? stampAttributeCurrencies(storedAttrs, cur.currency)
      : undefined;
    await this.prisma.companyCatalogItem.update({
      where: { id },
      data: {
        ...rest,
        ...(attrs !== undefined ? { attributes: json(attrs) } : {}),
        // catalog-stale-1: un pret scris de mana e si verificat azi (altfel data verificarii din importul CSV ramane si
        // articolul apare „pret neactualizat” la nesfarsit)
        ...(priceChanged ? { priceUpdatedAt: now, priceCheckedAt: now, priceSource: 'MANUAL', priceStatus: input.priceStatus ?? 'CONFIRMED' } : {}),
      },
    });
    return { id };
  }

  // articolele proprii nu se sterg fizic: ciornele le pot referi, versiunile au fotografia lor
  async archiveItem(ctx: CompanyContext, id: string) {
    const res = await this.prisma.companyCatalogItem.updateMany({ where: { id, companyId: ctx.companyId, archivedAt: null }, data: { archivedAt: new Date() } });
    if (res.count === 0) throw new NotFoundException({ code: ERROR_CODES.CATALOG_ITEM_NOT_FOUND, message: 'Catalog item not found' });
    return { id, archived: true };
  }

  async setRoleDefault(ctx: CompanyContext, roleCode: string, raw: unknown) {
    const input = zodOrBadRequest(roleDefaultInputSchema, raw, 'role default');
    let target: { roleCode: string; group: CatalogItemGroup };
    if (input.companyItemId) {
      const it = await this.prisma.companyCatalogItem.findFirst({ where: { id: input.companyItemId, companyId: ctx.companyId, archivedAt: null } });
      if (!it) throw new NotFoundException({ code: ERROR_CODES.CATALOG_ITEM_NOT_FOUND, message: 'Catalog item not found' });
      target = it;
    } else {
      const sel = await this.prisma.companyCatalogSelection.findUnique({
        where: { companyId_supplierItemId: { companyId: ctx.companyId, supplierItemId: input.supplierItemId as string } },
        include: { supplierItem: { select: { roleCode: true, group: true } } },
      });
      if (!sel) {
        throw new BadRequestException({ code: ERROR_CODES.VALIDATION_ERROR, message: 'Select the catalog item before making it the default' });
      }
      target = sel.supplierItem;
    }
    // role-default-no-role-check: rol cunoscut, iar articolul e unul pe care motorul il cauta pentru rol
    const problem = roleDefaultProblem(roleCode, target, await roleGroups(this.prisma, ctx.companyId));
    if (problem) {
      throw new BadRequestException({ code: ERROR_CODES.VALIDATION_ERROR, message: problem.message, details: { field: problem.field, reason: problem.reason, allowed: problem.allowed ?? null } });
    }
    const data = { supplierItemId: input.supplierItemId ?? null, companyItemId: input.companyItemId ?? null };
    await this.prisma.companyRoleDefault.upsert({
      where: { companyId_roleCode: { companyId: ctx.companyId, roleCode } },
      create: { companyId: ctx.companyId, roleCode, ...data },
      update: data,
    });
    return { roleCode, ...data };
  }

  async clearRoleDefault(ctx: CompanyContext, roleCode: string) {
    await this.prisma.companyRoleDefault.deleteMany({ where: { companyId: ctx.companyId, roleCode } });
    return { roleCode, cleared: true };
  }

  /* ------------------------------ retetele ------------------------------ */
  async recipes(ctx: CompanyContext, recipeSet: 'v1' | 'v2' = 'v2') {
    const rows = await this.prisma.quantityRecipe.findMany({ where: { OR: [{ companyId: null }, { companyId: ctx.companyId }] } });
    const recipeRows: RecipeRow[] = rows.map((r) => ({
      companyId: r.companyId,
      code: r.code,
      appliesTo: r.appliesTo,
      recipeSet: r.recipeSet as 'v1' | 'v2',
      lines: r.lines as unknown as RecipeRow['lines'],
      isActive: r.isActive,
    }));
    const overridden = new Set(rows.filter((r) => r.companyId).map((r) => `${r.recipeSet}:${r.code}`));
    return {
      recipes: resolveRecipes(recipeRows, recipeSet).map((r) => ({ ...r, overridden: overridden.has(`${r.recipeSet}:${r.code}`) })),
      companyOverrides: rows.filter((r) => r.companyId).map((r) => ({ code: r.code, recipeSet: r.recipeSet, isActive: r.isActive })),
    };
  }

  // suprascrierea firmei pe acelasi cod + set (o reteta inactiva scoate reteta platformei)
  async upsertRecipe(ctx: CompanyContext, raw: unknown) {
    const input = recipeInputOrBadRequest(raw);
    // company-recipe-count-unbounded-per-cabinet (runda 4): cel mult QUOTING_RECIPES_MAX coduri pe firma (fiecare cod
    // adauga liniile lui la fiecare corp calculat); un cod existent se poate rescrie oricand. Blocare consultativa pe firma,
    // nu randul firmei: numararea si scrierea nu se intrepatrund, fara sa astepte dupa proba migrarii.
    // recipe-cap-per-set-v2-loads-both-sets (runda 5): un proiect v2 incarca retetele firmei din ambele seturi (acelasi cod
    // o singura data), deci se numara codurile distincte din v1 + v2; un cod salvat deja in celalalt set nu e nou.
    return runTx(this.prisma, 'write', async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`quoting_recipes:${ctx.companyId}`}, 0))::text`;
      const where = { companyId_code_recipeSet: { companyId: ctx.companyId, code: input.code, recipeSet: input.recipeSet } };
      if (!(await tx.quantityRecipe.findFirst({ where: { companyId: ctx.companyId, code: input.code }, select: { id: true } }))) {
        const n = (await tx.quantityRecipe.findMany({ where: { companyId: ctx.companyId }, distinct: ['code'], select: { code: true } })).length;
        if (n >= QUOTING_RECIPES_MAX) {
          throw new ConflictException({ code: ERROR_CODES.PLAN_LIMIT_REACHED, message: 'Recipe limit reached', details: { limit: QUOTING_RECIPES_MAX } });
        }
      }
      const row = await tx.quantityRecipe.upsert({
        where,
        create: { companyId: ctx.companyId, code: input.code, appliesTo: input.appliesTo, recipeSet: input.recipeSet, lines: json(input.lines), isActive: input.isActive },
        update: { appliesTo: input.appliesTo, lines: json(input.lines), isActive: input.isActive },
      });
      return { id: row.id, code: row.code, recipeSet: row.recipeSet };
    });
  }

  async removeRecipeOverride(ctx: CompanyContext, code: string, recipeSet: string) {
    await this.prisma.quantityRecipe.deleteMany({ where: { companyId: ctx.companyId, code, recipeSet } });
    return { code, recipeSet, removed: true };
  }

  /* ------------------------------ regulile firmei ------------------------------ */
  async rules(ctx: CompanyContext) {
    const row = await this.resolver.rulesRow(ctx.companyId);
    return {
      sections: sectionsFromRow(row),
      schemaVersion: row?.schemaVersion ?? RULES_SCHEMA_VERSION,
      updatedAt: row?.updatedAt.toISOString() ?? null,
      isDefault: !row,
      rates: await this.resolver.platformRates(),
    };
  }

  // PUT pe o sectiune sau pe toate; fiecare sectiune e validata cu schema zod din shared
  async updateRules(ctx: CompanyContext, userId: string, raw: unknown, ifMatch?: string) {
    const body = (raw ?? {}) as Record<string, unknown>;
    const keys = Object.keys(body);
    if (!keys.length || keys.some((k) => !(QUOTING_RULE_SECTION_KEYS as readonly string[]).includes(k))) {
      throw new BadRequestException({ code: ERROR_CODES.QUOTING_RULES_INVALID, message: 'Unknown rule section', details: { allowed: QUOTING_RULE_SECTION_KEYS } });
    }
    // `production` tine raspunsurile firmei, iar aici se inlocuieste intreaga: doar cine arata ce versiune a citit are voie. O fila
    // deschisa dinaintea ecranului de intrebari nu trimite antetul si nu cunoaste raspunsurile noi din grupele vechi
    const replacesAnswers = keys.includes('production');
    return this.saveRules(
      ctx,
      userId,
      ifMatch,
      (current) => ({ ...current, ...body, ...(replacesAnswers ? { production: keepAnswerGroups(body.production, current.production) } : {}) }),
      replacesAnswers,
    );
  }

  // docs/23 §11: ecranul intrebarilor trimite doar raspunsurile schimbate; restul regulilor raman cele din baza
  async answerRules(ctx: CompanyContext, userId: string, raw: unknown, ifMatch?: string) {
    const answers = zodOrBadRequest(quotingRuleAnswersSchema, raw, 'rule answers', ERROR_CODES.QUOTING_RULES_INVALID);
    return this.saveRules(ctx, userId, ifMatch, (current) => ({ ...current, production: applyAnswers(current.production, answers) }));
  }

  // `ifMatchRequired`: fara antet se salveaza doar la o firma fara reguli (prima salvare)
  private async saveRules(
    ctx: CompanyContext,
    userId: string,
    ifMatch: string | undefined,
    change: (current: RuleSections) => Record<string, unknown>,
    ifMatchRequired = false,
  ) {
    const expected = parseRulesIfMatch(ifMatch);
    // rules-lost-update: citire + imbinare + scriere sub blocarea randului firmei, ca doua salvari pe sectiuni diferite
    // sa nu-si piarda una alteia schimbarea (ca la sabloane)
    await runTx(this.prisma, 'write', async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "companies" WHERE "id" = ${ctx.companyId} FOR UPDATE`;
      const row = await this.resolver.rulesRow(ctx.companyId, tx);
      const updatedAt = row?.updatedAt.toISOString() ?? null;
      if (expected === undefined ? ifMatchRequired && row : expected !== updatedAt) {
        const message = expected === undefined ? 'If-Match (updatedAt of the rules) is required to replace the saved production rules' : 'The rules changed since they were read';
        throw new ConflictException({ code: ERROR_CODES.CONCURRENT_MODIFICATION, message, details: { updatedAt } });
      }
      const sections = zodOrBadRequest(quotingRuleSectionsSchema, change(sectionsFromRow(row)), 'rules', ERROR_CODES.QUOTING_RULES_INVALID);
      const data = {
        simple: json(sections.simple),
        advanced: json(sections.advanced),
        labour: json(sections.labour),
        installationTransport: json(sections.installationTransport),
        document: json(sections.document),
        production: json(sections.production),
        schemaVersion: RULES_SCHEMA_VERSION,
        updatedByUserId: userId,
      };
      await tx.companyPricingRules.upsert({ where: { companyId: ctx.companyId }, create: { companyId: ctx.companyId, ...data }, update: data });
    });
    return this.rules(ctx);
  }

  /* ------------------------------ sabloanele ------------------------------ */
  async templates(ctx: CompanyContext) {
    const rows = await this.prisma.quotingTemplate.findMany({ where: { companyId: ctx.companyId, archivedAt: null }, orderBy: { createdAt: 'desc' } });
    return rows.map((t) => ({ id: t.id, name: t.name, roomType: t.roomType, roomOptions: t.roomOptions, cabinets: t.cabinets, createdAt: t.createdAt.toISOString() }));
  }

  async createTemplate(ctx: CompanyContext, userId: string, raw: unknown) {
    const input = zodOrBadRequest(quotingTemplateInputSchema, raw, 'template');
    // OR-4 2c: fara materiale, fara camera corpului, fara semnul de origine: aceleasi campuri pe care le citeste aplicarea
    const cleaned = cleanTemplateInput(input);
    const cabinets = cleaned.cabinets ?? [];
    const roomOptions = cleaned.roomOptions ?? {};
    return runTx(this.prisma, 'write', async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "companies" WHERE "id" = ${ctx.companyId} FOR UPDATE`;
      const n = await tx.quotingTemplate.count({ where: { companyId: ctx.companyId, archivedAt: null } });
      if (n >= QUOTING_TEMPLATES_MAX) {
        throw new ConflictException({ code: ERROR_CODES.PLAN_LIMIT_REACHED, message: 'Template limit reached', details: { limit: QUOTING_TEMPLATES_MAX } });
      }
      const t = await tx.quotingTemplate.create({
        data: { companyId: ctx.companyId, name: input.name, roomType: input.roomType, roomOptions: json(roomOptions), cabinets: json(cabinets), createdByUserId: userId },
      });
      return { id: t.id };
    });
  }

  // OR-4 2c: editarea din pagina sabloanelor. Corpurile schimbate fara optiuni in cerere: listele cornisei / LED-ului
  // pastrate se taie la corpurile ramase (altfel ar tine id-uri care nu mai sunt in sablon)
  async updateTemplate(ctx: CompanyContext, id: string, raw: unknown) {
    const input = zodOrBadRequest(quotingTemplateUpdateSchema, raw, 'template');
    return runTx(this.prisma, 'write', async (tx) => {
      const cur = await tx.quotingTemplate.findFirst({ where: { id, companyId: ctx.companyId, archivedAt: null } });
      if (!cur) throw new NotFoundException({ code: ERROR_CODES.NOT_FOUND, message: 'Template not found' });
      const cleaned = cleanTemplateInput(
        { cabinets: input.cabinets, roomOptions: input.roomOptions ?? (input.cabinets ? (cur.roomOptions as Record<string, unknown>) : undefined) },
        cur.cabinets,
      );
      await tx.quotingTemplate.update({
        where: { id },
        data: {
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.roomType !== undefined ? { roomType: input.roomType } : {}),
          ...(cleaned.cabinets ? { cabinets: json(cleaned.cabinets) } : {}),
          ...(cleaned.roomOptions ? { roomOptions: json(cleaned.roomOptions) } : {}),
        },
      });
      return { id };
    });
  }

  async archiveTemplate(ctx: CompanyContext, id: string) {
    const res = await this.prisma.quotingTemplate.updateMany({ where: { id, companyId: ctx.companyId, archivedAt: null }, data: { archivedAt: new Date() } });
    if (res.count === 0) throw new NotFoundException({ code: ERROR_CODES.NOT_FOUND, message: 'Template not found' });
    return { id, archived: true };
  }

  /* ------------------------------ consumul ------------------------------ */
  async usage(ctx: CompanyContext) {
    return { aiSketchReads: await this.entitlements.usage(ctx.companyId, 'AI_SKETCH_READS') };
  }
}
