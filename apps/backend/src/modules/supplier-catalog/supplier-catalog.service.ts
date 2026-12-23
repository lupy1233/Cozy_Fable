import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import {
  MAX_RECIPE_LINES, RECIPES_FURNITURE, RECIPES_V1, RECIPES_V2_ADDITIONS, attributesNeedCurrency, resolveRecipes, stampAttributeCurrencies,
  type CatalogItemAttributes, type RecipeRow,
} from '@marketplace/pricing';
import { ERROR_CODES, QUOTING_RECIPES_MAX, QUOTING_RECIPE_LINES_MAX, catalogItemInputSchema } from '@marketplace/shared';
import { Prisma, type SupplierCatalogItem } from '@prisma/client';
import { createHash } from 'node:crypto';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { runTx } from '../../infra/prisma/tx';
import { recipeInputOrBadRequest, zodOrBadRequest } from '../quoting/quoting.helpers';
import { assertCatalogItemShape } from './catalog-item-shape';
import { stampSelectionsBeforeCurrencyChange } from './selection-currency';

const json = (x: unknown) => x as Prisma.InputJsonValue;

export function supplierItemDto(r: SupplierCatalogItem) {
  return {
    id: r.id,
    roleCode: r.roleCode,
    group: r.group,
    supplierName: r.supplierName,
    supplierCode: r.supplierCode,
    nameRo: r.nameRo,
    nameEn: r.nameEn,
    unit: r.unit,
    price: Number(r.listPrice),
    currency: r.currency,
    attributes: r.attributes,
    colorHex: r.colorHex,
    textureAttachmentId: r.textureAttachmentId,
    gloss: r.gloss,
    grain: r.grain,
    status: r.priceStatus,
    priceSource: r.priceSource,
    sourceUrl: r.sourceUrl,
    priceUpdatedAt: r.priceUpdatedAt.toISOString(),
    priceCheckedAt: r.priceCheckedAt?.toISOString() ?? null,
    isActive: r.isActive,
    updatedAt: r.updatedAt.toISOString(),
  };
}

// OR-3: catalogul comun, scris doar de admin (docs/19 §3.2). Orice schimbare de pret — si cea manuala —
// lasa un lot in catalog_import_batches (D-OR-10), ca sa existe un singur istoric al preturilor.
@Injectable()
export class SupplierCatalogService {
  constructor(private readonly prisma: PrismaService) {}

  async list(q: { search?: string; group?: string; status?: string; page?: number; pageSize?: number; staleDays?: number }) {
    const pageSize = Math.min(Math.max(Number(q.pageSize) || 50, 1), 200);
    const page = Math.max(Number(q.page) || 1, 1);
    const where: Prisma.SupplierCatalogItemWhereInput = {};
    if (q.group) where.group = q.group as SupplierCatalogItem['group'];
    if (q.status === 'LIST' || q.status === 'ESTIMATED' || q.status === 'CONFIRMED') where.priceStatus = q.status;
    if (q.staleDays) {
      const since = new Date(Date.now() - Number(q.staleDays) * 86_400_000);
      where.AND = [{ OR: [{ priceCheckedAt: { lt: since } }, { priceCheckedAt: null, priceUpdatedAt: { lt: since } }] }];
    }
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
    return { items: rows.map(supplierItemDto), total, page, pageSize };
  }

  private async manualBatch(tx: Prisma.TransactionClient, userId: string, before: SupplierCatalogItem | null, after: Record<string, unknown>) {
    const now = new Date();
    const diff = [{
      rowNo: 0, action: before ? 'UPDATE' : 'CREATE', target: 'SUPPLIER_ITEM', targetId: before?.id ?? null,
      key: { supplierName: after.supplierName, supplierCode: after.supplierCode ?? '' },
      changes: ['price'], before: before ? { price: Number(before.listPrice), currency: before.currency } : null, after, errors: [],
    }];
    return tx.catalogImportBatch.create({
      data: {
        companyId: null, source: 'MANUAL', status: 'APPLIED', rows: json([after]), diff: json(diff),
        summary: json({ rows: 1, create: before ? 0 : 1, update: before ? 1 : 0, unchanged: 0, error: 0, priceChanges: 1 }),
        baseFingerprint: createHash('sha256').update(`${before?.id ?? 'new'}:${before?.updatedAt.toISOString() ?? ''}`).digest('hex'),
        createdByUserId: userId, appliedByUserId: userId, appliedAt: now,
      },
    });
  }

  async create(userId: string, raw: unknown) {
    const input = zodOrBadRequest(catalogItemInputSchema, raw, 'catalog item');
    return runTx(this.prisma, 'write', async (tx) => {
      await assertCatalogItemShape(tx, input, null);
      const batch = await this.manualBatch(tx, userId, null, input as unknown as Record<string, unknown>);
      const row = await tx.supplierCatalogItem.create({
        data: {
          roleCode: input.roleCode, group: input.group, supplierName: input.supplierName, supplierCode: input.supplierCode ?? null,
          nameRo: input.nameRo, nameEn: input.nameEn ?? null, unit: input.unit, listPrice: input.listPrice, currency: input.currency,
          // variantele si contrablatul poarta moneda in care sunt scrise (OR-3 runda 2)
          attributes: json(stampAttributeCurrencies(input.attributes ?? {}, input.currency)), colorHex: input.colorHex ?? null, textureAttachmentId: input.textureAttachmentId ?? null,
          gloss: input.gloss ?? null, grain: input.grain ?? null,
          // D-OR-10: un articol nou e „de verificat” pana il confirma adminul
          priceStatus: input.priceStatus ?? 'ESTIMATED',
          priceSource: 'MANUAL', sourceUrl: input.sourceUrl ?? null, priceCheckedAt: new Date(), lastImportBatchId: batch.id,
          isActive: input.isActive ?? true,
        },
      });
      return supplierItemDto(row);
    });
  }

  async update(userId: string, id: string, raw: unknown) {
    const input = zodOrBadRequest(catalogItemInputSchema.partial(), raw, 'catalog item');
    return runTx(this.prisma, 'write', async (tx) => {
      // admin-edit-stamp-lock-order-deadlock (runda 4): intai randul articolului comun, apoi selectiile firmelor (la
      // insemnarea monedei), in aceeasi ordine ca importul CSV (lockTargets) — altfel cele doua se pot bloca reciproc.
      // FOR NO KEY UPDATE: asteapta importurile CSV (FOR SHARE / FOR UPDATE) si salvarile firmelor pe articol, dar nu
      // opreste inserarile cu cheie straina spre articol (selectii noi ale altor firme, proba migrarii). O redenumire
      // (furnizor / cod = cheia unica) ia oricum FOR UPDATE la scriere: o luam de la inceput, ca selectiile sa nu stea
      // blocate cat asteptam blocarile de cheie straina
      if (input.supplierName !== undefined || input.supplierCode !== undefined) {
        await tx.$queryRaw`SELECT "id" FROM "supplier_catalog_items" WHERE "id" = ${id} FOR UPDATE`;
      } else {
        await tx.$queryRaw`SELECT "id" FROM "supplier_catalog_items" WHERE "id" = ${id} FOR NO KEY UPDATE`;
      }
      const cur = await tx.supplierCatalogItem.findUnique({ where: { id } });
      if (!cur) throw new NotFoundException({ code: ERROR_CODES.CATALOG_ITEM_NOT_FOUND, message: 'Catalog item not found' });
      if (input.roleCode !== undefined || input.group !== undefined || input.unit !== undefined) {
        await assertCatalogItemShape(tx, { roleCode: input.roleCode ?? cur.roleCode, group: input.group ?? cur.group, unit: input.unit ?? cur.unit }, null);
      }
      const priceChanged =
        (input.listPrice !== undefined && Math.abs(Number(cur.listPrice) - input.listPrice) > 1e-9) ||
        (input.currency !== undefined && input.currency !== cur.currency);
      const batch = priceChanged
        ? await this.manualBatch(tx, userId, cur, { ...input, supplierName: input.supplierName ?? cur.supplierName, supplierCode: input.supplierCode ?? cur.supplierCode })
        : null;
      const { attributes, ...rest } = input;
      // csv-currency-switch-leaves-variants: variantele trimise acum sunt in moneda de dupa scriere; cele pastrate,
      // scrise fara moneda, primesc moneda de dinainte (preturile firmelor pe variante isi au moneda lor)
      const newCurrency = input.currency ?? cur.currency;
      // selection-own-price-null-currency-redenominated: preturile firmelor fara moneda o primesc pe cea de dinainte
      if (newCurrency !== cur.currency) await stampSelectionsBeforeCurrencyChange(tx, [{ id, oldCurrency: cur.currency }]);
      const storedAttrs = cur.attributes as CatalogItemAttributes | null;
      const attrs =
        attributes !== undefined ? stampAttributeCurrencies(attributes, newCurrency)
        : newCurrency !== cur.currency && attributesNeedCurrency(storedAttrs) ? stampAttributeCurrencies(storedAttrs, cur.currency)
        : undefined;
      const row = await tx.supplierCatalogItem.update({
        where: { id },
        data: {
          ...rest,
          ...(attrs !== undefined ? { attributes: json(attrs) } : {}),
          ...(batch
            ? { priceUpdatedAt: new Date(), priceCheckedAt: new Date(), priceSource: 'MANUAL' as const, lastImportBatchId: batch.id, priceStatus: input.priceStatus ?? 'CONFIRMED' }
            : {}),
        },
      });
      return supplierItemDto(row);
    });
  }

  // „am verificat pretul azi”: data verificarii (D-OR-10), fara schimbare de pret
  async markChecked(id: string) {
    const row = await this.prisma.supplierCatalogItem.update({ where: { id }, data: { priceCheckedAt: new Date(), priceStatus: 'CONFIRMED' } }).catch(() => null);
    if (!row) throw new NotFoundException({ code: ERROR_CODES.CATALOG_ITEM_NOT_FOUND, message: 'Catalog item not found' });
    return supplierItemDto(row);
  }

  /* ------------------------------ rolurile platformei ------------------------------ */
  async roles() {
    const [rows, counts] = await Promise.all([
      this.prisma.catalogRole.findMany({ where: { companyId: null }, orderBy: [{ group: 'asc' }, { code: 'asc' }] }),
      // cate articole folosibile are fiecare rol: pagina din Admin arata ce mai lipseste
      this.prisma.supplierCatalogItem.groupBy({ by: ['roleCode'], where: { isActive: true, listPrice: { gt: 0 } }, _count: { _all: true } }),
    ]);
    const active = new Map(counts.map((c) => [c.roleCode, c._count._all]));
    return rows.map((r) => ({ id: r.id, code: r.code, group: r.group, nameRo: r.nameRo, nameEn: r.nameEn, defaultUnit: r.defaultUnit, isActive: r.isActive, activeItems: active.get(r.code) ?? 0 }));
  }

  async renameRole(id: string, raw: unknown) {
    const body = (raw ?? {}) as { nameRo?: unknown; nameEn?: unknown };
    const data: Prisma.CatalogRoleUpdateInput = {};
    if (typeof body.nameRo === 'string' && body.nameRo.trim()) data.nameRo = body.nameRo.trim().slice(0, 120);
    if (typeof body.nameEn === 'string' && body.nameEn.trim()) data.nameEn = body.nameEn.trim().slice(0, 120);
    const row = await this.prisma.catalogRole.updateMany({ where: { id, companyId: null }, data });
    if (!row.count) throw new NotFoundException({ code: ERROR_CODES.NOT_FOUND, message: 'Role not found' });
    return { id };
  }

  /* ------------------------------ retetele platformei ------------------------------ */
  // cele din cod sunt baza; un rand al platformei in baza le inlocuieste pe cod + set
  async recipes() {
    const rows = await this.prisma.quantityRecipe.findMany({ where: { companyId: null } });
    const db = new Map(rows.map((r) => [`${r.recipeSet}:${r.code}`, r]));
    // OR-P: retetele mobilierului (set v1, folosite de ambele seturi) sunt tot ale platformei
    const code = [...RECIPES_V1, ...RECIPES_V2_ADDITIONS, ...RECIPES_FURNITURE];
    return [
      ...code.map((r) => {
        const o = db.get(`${r.recipeSet}:${r.code}`);
        return o
          ? { code: o.code, appliesTo: o.appliesTo, recipeSet: o.recipeSet, lines: o.lines, isActive: o.isActive, source: 'DATABASE' as const }
          : { ...r, isActive: true, source: 'CODE' as const };
      }),
      ...rows.filter((r) => !code.some((c) => c.code === r.code && c.recipeSet === r.recipeSet))
        .map((o) => ({ code: o.code, appliesTo: o.appliesTo, recipeSet: o.recipeSet, lines: o.lines, isActive: o.isActive, source: 'DATABASE' as const })),
    ];
  }

  async upsertRecipe(raw: unknown) {
    const input = recipeInputOrBadRequest(raw);
    // unicitatea randurilor platformei e un index partial (company_id NULL): fara upsert Prisma
    return runTx(this.prisma, 'write', async (tx) => {
      // admin-platform-recipes-push-firms-over-max-recipe-lines (runda 6): fiecare firma poate adauga pana la
      // QUOTING_RECIPES_MAX coduri × QUOTING_RECIPE_LINES_MAX linii peste retetele platformei; daca platforma, dupa scriere,
      // nu mai lasa loc pentru ele, firmele la limita lor ar primi TOO_MANY_RECIPE_LINES la fiecare calcul. Scrierile Admin
      // se serializeaza (doua scrieri simultane ar trece fiecare de numaratoare fara cealalta).
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'quoting_recipes:platform'}, 0))::text`;
      const platforma = (await tx.quantityRecipe.findMany({
        where: { companyId: null },
        select: { code: true, appliesTo: true, recipeSet: true, lines: true, isActive: true },
      })).map((r) => ({ ...r, companyId: null, lines: r.lines as unknown as RecipeRow['lines'] }) as RecipeRow);
      const dupa: RecipeRow[] = [
        ...platforma.filter((r) => !(r.code === input.code && r.recipeSet === input.recipeSet)),
        { companyId: null, code: input.code, appliesTo: input.appliesTo, recipeSet: input.recipeSet, lines: input.lines as RecipeRow['lines'], isActive: input.isActive },
      ];
      const linii = (rows: RecipeRow[], set: 'v1' | 'v2') => resolveRecipes(rows, set).reduce((s, r) => s + r.lines.length, 0);
      const rezerva = QUOTING_RECIPES_MAX * QUOTING_RECIPE_LINES_MAX;
      // fiecare set separat (OR-3 runda 7): o comparatie pe maximul dintre seturi lasa setul mai mic sa creasca peste limita
      // cand celalalt e deja peste. Refuzat: un set care, dupa scriere, e peste limita SI a crescut. O scriere care nu creste
      // niciun set (dezactivare, mai putine linii) trece mereu: altfel o stare deja peste limita nu s-ar mai putea repara.
      const peste = (['v1', 'v2'] as const)
        .map((set) => ({ set, dupa: linii(dupa, set), inainte: linii(platforma, set) }))
        .find((x) => x.dupa + rezerva > MAX_RECIPE_LINES && x.dupa > x.inainte);
      if (peste) {
        throw new ConflictException({
          code: ERROR_CODES.PLAN_LIMIT_REACHED,
          message: 'Platform recipe lines limit reached',
          details: { reason: 'PLATFORM_RECIPE_LINES', recipeSet: peste.set, platformLines: peste.dupa, reserved: rezerva, limit: MAX_RECIPE_LINES },
        });
      }
      const cur = await tx.quantityRecipe.findFirst({ where: { companyId: null, code: input.code, recipeSet: input.recipeSet } });
      const data = { appliesTo: input.appliesTo, lines: json(input.lines), isActive: input.isActive };
      const row = cur
        ? await tx.quantityRecipe.update({ where: { id: cur.id }, data })
        : await tx.quantityRecipe.create({ data: { companyId: null, code: input.code, recipeSet: input.recipeSet, ...data } });
      return { id: row.id, code: row.code, status: row.isActive ? 'ACTIVE' : 'INACTIVE' };
    });
  }
}
