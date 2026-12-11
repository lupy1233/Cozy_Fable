import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import {
  attributesNeedCurrency,
  bucharestDay,
  effectiveSelectionCurrency,
  overridesNeedCurrency,
  stampAttributeCurrencies,
  stampOverrideCurrencies,
  type CatalogItemAttributes,
  type VariantPriceOverride,
} from '@marketplace/pricing';
import { CATALOG_IMPORT_MAX_ROWS, ERROR_CODES, catalogImportRowSchema, type CatalogImportRow } from '@marketplace/shared';
import { Prisma, type CatalogPriceSource, type CompanyCatalogItem, type CompanyCatalogSelection, type SupplierCatalogItem } from '@prisma/client';
import { createHash } from 'node:crypto';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { runTx } from '../../infra/prisma/tx';
import { roleGroups, shapeProblem, type RoleGroups } from './catalog-item-shape';
import { stampSelectionsBeforeCurrencyChange } from './selection-currency';
import { parseCsv, parseDecimalDetailed, toCsv, unguardCell } from './csv';

type Db = PrismaService | Prisma.TransactionClient;

// D-OR-10: orice schimbare de pret trece prin acelasi drum — previzualizare (diff) → aplicare.
//  - PLATFORM = catalogul comun (Admin); COMPANY = catalogul unei firme (pretul ei + articolele proprii).
//  - Aplicarea pe un catalog schimbat dupa previzualizare → 409 CATALOG_IMPORT_STALE (amprenta randurilor atinse).
//  - Articolele noi din catalogul comun intra „de verificat” (ESTIMATED) pana le confirma adminul.
//  - Aplicarea e serializata pe catalog (blocare consultativa PLATFORM / firma) si blocheaza randurile atinse;
//    scrierea se face in bloc (un numar constant de comenzi pe bucata de randuri), ca si 5.000 de randuri sa
//    incapa in tranzactia 'write'.
export type ImportScope = { kind: 'PLATFORM' } | { kind: 'COMPANY'; companyId: string };

export const CATALOG_CSV_COLUMNS = [
  'supplierName', 'supplierCode', 'nameRo', 'nameEn', 'roleCode', 'group', 'unit', 'listPrice', 'currency', 'sourceUrl', 'priceCheckedAt', 'isActive',
] as const;

type Target =
  | { kind: 'SUPPLIER_ITEM'; row: SupplierCatalogItem }
  | { kind: 'COMPANY_ITEM'; row: CompanyCatalogItem }
  | { kind: 'SELECTION'; row: CompanyCatalogSelection | null; supplier: SupplierCatalogItem }
  // own-own-shared-key-export-roundtrip (runda 3): mai multe articole proprii nearhivate cu aceeasi cheie
  | { kind: 'AMBIGUOUS'; rows: CompanyCatalogItem[] };

// data verificarii in fisier = ziua de la Bucuresti (exportul si comparatia din diff folosesc aceeasi functie)
const csvDay = (d: Date | null | undefined): string => bucharestDay(d ?? null) ?? '';

export interface ImportDiffEntry {
  rowNo: number;
  action: 'CREATE' | 'UPDATE' | 'UNCHANGED' | 'ERROR';
  target: 'SUPPLIER_ITEM' | 'COMPANY_ITEM' | 'SELECTION' | null;
  targetId: string | null;
  supplierItemId?: string | null;
  key: { supplierName: string; supplierCode: string };
  changes: string[];
  before: { price: number | null; currency: string | null } | null;
  after: CatalogImportRow | null;
  errors: string[];
}

const keyOf = (k: { supplierName: string; supplierCode: string | null }) => `${k.supplierName}\u0000${k.supplierCode ?? ''}`;
const bool = (raw: string): boolean | undefined => {
  const s = raw.trim().toLowerCase();
  if (!s) return undefined;
  if (['true', '1', 'da', 'yes'].includes(s)) return true;
  if (['false', '0', 'nu', 'no'].includes(s)) return false;
  return undefined;
};

// amprenta unui rand atins. La selectie intra si pretul de lista al articolului comun: decizia „fara pret propriu”
// (acelasi pret ca lista) se ia pe pretul de lista din momentul previzualizarii.
function stateOf(t: Target | undefined): string {
  if (!t) return 'absent';
  if (t.kind === 'AMBIGUOUS') return `ambiguous:${t.rows.map((r) => `${r.id}@${r.updatedAt.toISOString()}`).sort().join(',')}`;
  if (t.kind === 'SELECTION') {
    const sup = `${t.supplier.id}:${t.supplier.listPrice}:${t.supplier.currency}:${t.supplier.updatedAt.toISOString()}`;
    return t.row ? `sel:${t.row.id}:${t.row.priceOverride ?? ''}:${t.row.currencyOverride ?? ''}:${t.row.updatedAt.toISOString()}:${sup}` : `sel-new:${sup}`;
  }
  return `${t.kind}:${t.row.id}:${t.row.listPrice ?? ''}:${t.row.currency}:${t.row.updatedAt.toISOString()}`;
}

// pretul efectiv al firmei pe un articol comun: pretul ei (in moneda ei) sau pretul de lista. Moneda firmei conteaza
// doar langa pretul ei (import-3, ca in rezolvator).
export function effectiveSelectionPrice(sel: Pick<CompanyCatalogSelection, 'priceOverride' | 'currencyOverride'> | null, sup: Pick<SupplierCatalogItem, 'listPrice' | 'currency'>) {
  if (sel?.priceOverride != null) return { price: sel.priceOverride, currency: sel.currencyOverride ?? sup.currency };
  return { price: sup.listPrice, currency: sup.currency };
}

const CHUNK = 500;
const chunks = <T>(xs: T[]): T[][] => Array.from({ length: Math.ceil(xs.length / CHUNK) }, (_, i) => xs.slice(i * CHUNK, (i + 1) * CHUNK));

@Injectable()
export class CatalogImportService {
  constructor(private readonly prisma: PrismaService) {}

  // CSV → randuri validate (fiecare rand cu erorile lui; nimic nu se scrie aici)
  parseRows(text: string): { rows: (CatalogImportRow | null)[]; errors: string[][] } {
    let table;
    try {
      table = parseCsv(text, CATALOG_IMPORT_MAX_ROWS);
    } catch (e) {
      throw new BadRequestException({ code: ERROR_CODES.CATALOG_IMPORT_INVALID, message: (e as Error).message });
    }
    const unknown = table.header.filter((h) => !(CATALOG_CSV_COLUMNS as readonly string[]).includes(h));
    const missing = ['supplierName', 'supplierCode', 'listPrice', 'currency'].filter((h) => !table.header.includes(h));
    if (unknown.length || missing.length) {
      throw new BadRequestException({
        code: ERROR_CODES.CATALOG_IMPORT_INVALID,
        message: 'CSV header does not match the catalog columns',
        details: { unknown, missing, expected: CATALOG_CSV_COLUMNS },
      });
    }
    if (!table.rows.length) throw new BadRequestException({ code: ERROR_CODES.CATALOG_IMPORT_INVALID, message: 'CSV has no rows' });
    if (table.rows.length > CATALOG_IMPORT_MAX_ROWS) {
      throw new BadRequestException({ code: ERROR_CODES.CATALOG_IMPORT_INVALID, message: `CSV has more than ${CATALOG_IMPORT_MAX_ROWS} rows` });
    }
    const rows: (CatalogImportRow | null)[] = [];
    const errors: string[][] = [];
    for (const cells of table.rows) {
      const obj: Record<string, unknown> = {};
      const cellErrors: string[] = [];
      table.header.forEach((h, i) => {
        const v = unguardCell((cells[i] ?? '').trim());
        if (v === '') return;
        if (h === 'listPrice') {
          // separatorul zecimal vine din separatorul fisierului (csv-1); „1.234” intr-un fisier ';' e ambiguu
          const n = parseDecimalDetailed(v, table.delimiter);
          if (n.ambiguous) cellErrors.push(`listPrice: ambiguous number "${v}" (thousands or decimals?) — write it without the thousands separator`);
          obj[h] = n.value ?? v;
        } else if (h === 'isActive') obj[h] = bool(v) ?? v;
        else obj[h] = v;
      });
      const parsed = cellErrors.length ? null : catalogImportRowSchema.safeParse(obj);
      rows.push(parsed?.success ? parsed.data : null);
      errors.push(cellErrors.length ? cellErrors : parsed!.success ? [] : parsed!.error.issues.slice(0, 5).map((i) => `${i.path.join('.') || 'row'}: ${i.message}`));
    }
    return { rows, errors };
  }

  private async loadTargets(scope: ImportScope, keys: { supplierName: string; supplierCode: string }[], db: Db): Promise<Map<string, Target>> {
    const codes = [...new Set(keys.map((k) => k.supplierCode))];
    const out = new Map<string, Target>();
    const supplier = await db.supplierCatalogItem.findMany({ where: { supplierCode: { in: codes } } });
    if (scope.kind === 'PLATFORM') {
      for (const s of supplier) out.set(keyOf(s), { kind: 'SUPPLIER_ITEM', row: s });
      return out;
    }
    const [own, selections] = await Promise.all([
      db.companyCatalogItem.findMany({ where: { companyId: scope.companyId, supplierCode: { in: codes }, archivedAt: null } }),
      db.companyCatalogSelection.findMany({ where: { companyId: scope.companyId, supplierItemId: { in: supplier.map((s) => s.id) } } }),
    ]);
    const selBy = new Map(selections.map((s) => [s.supplierItemId, s]));
    for (const s of supplier) out.set(keyOf(s), { kind: 'SELECTION', row: selBy.get(s.id) ?? null, supplier: s });
    // articolul propriu bate catalogul comun cand firma il are cu aceeasi cheie (si exportul arata doar randul lui).
    // Doua sau mai multe articole proprii cu aceeasi cheie: randul nu are o tinta sigura (ordinea randurilor din baza ar
    // decide care e suprascris) → AMBIGUOUS, iar fiecare rand al fisierului cu aceasta cheie e o eroare
    const ownBy = new Map<string, CompanyCatalogItem[]>();
    for (const o of own) {
      if (!o.supplierName) continue;
      const k = keyOf({ supplierName: o.supplierName, supplierCode: o.supplierCode });
      ownBy.set(k, [...(ownBy.get(k) ?? []), o]);
    }
    for (const [k, rows] of ownBy) out.set(k, rows.length === 1 ? { kind: 'COMPANY_ITEM', row: rows[0] } : { kind: 'AMBIGUOUS', rows });
    return out;
  }

  private fingerprint(keys: { supplierName: string; supplierCode: string }[], targets: Map<string, Target>): string {
    const parts = [...new Set(keys.map(keyOf))].sort().map((k) => `${k}=${stateOf(targets.get(k))}`);
    return createHash('sha256').update(parts.join('\n')).digest('hex');
  }

  private roles(scope: ImportScope, db: Db): Promise<RoleGroups> {
    return roleGroups(db, scope.kind === 'COMPANY' ? scope.companyId : null);
  }

  // in aplicare: randurile atinse se blocheaza inainte de citire (FOR UPDATE pe ce scrie importul, FOR SHARE pe
  // articolele comune pe care se bazeaza pretul firmei), in ordinea id-urilor
  private async lockTargets(scope: ImportScope, keys: { supplierName: string; supplierCode: string }[], tx: Prisma.TransactionClient) {
    const codes = [...new Set(keys.map((k) => k.supplierCode))];
    if (!codes.length) return;
    if (scope.kind === 'PLATFORM') {
      await tx.$queryRaw`SELECT "id" FROM "supplier_catalog_items" WHERE "supplier_code" = ANY(${codes}) ORDER BY "id" FOR UPDATE`;
      return;
    }
    await tx.$queryRaw`SELECT "id" FROM "supplier_catalog_items" WHERE "supplier_code" = ANY(${codes}) ORDER BY "id" FOR SHARE`;
    await tx.$queryRaw`SELECT "id" FROM "company_catalog_items" WHERE "company_id" = ${scope.companyId} AND "supplier_code" = ANY(${codes}) ORDER BY "id" FOR UPDATE`;
    await tx.$queryRaw`
      SELECT s."id" FROM "company_catalog_selections" s JOIN "supplier_catalog_items" i ON i."id" = s."supplier_item_id"
      WHERE s."company_id" = ${scope.companyId} AND i."supplier_code" = ANY(${codes}) ORDER BY s."id" FOR UPDATE OF s`;
  }

  private diffEntries(scope: ImportScope, rows: (CatalogImportRow | null)[], errors: string[][], targets: Map<string, Target>, roles: RoleGroups): ImportDiffEntry[] {
    const seen = new Set<string>();
    return rows.map((row, i): ImportDiffEntry => {
      const rowNo = i + 2; // randul din fisier (1 = antetul)
      if (!row) return { rowNo, action: 'ERROR', target: null, targetId: null, key: { supplierName: '', supplierCode: '' }, changes: [], before: null, after: null, errors: errors[i] };
      const key = { supplierName: row.supplierName, supplierCode: row.supplierCode };
      const k = keyOf(key);
      const errs: string[] = [];
      if (seen.has(k)) errs.push('duplicate supplierName + supplierCode in the file');
      seen.add(k);
      const t = targets.get(k);
      if (errs.length) return { rowNo, action: 'ERROR', target: null, targetId: null, key, changes: [], before: null, after: row, errors: errs };
      const needNew = () => {
        const e: string[] = [];
        if (!row.nameRo) e.push('nameRo is required for a new item');
        if (!row.roleCode) e.push('roleCode is required for a new item');
        if (!row.group) e.push('group is required for a new item');
        if (!row.unit) e.push('unit is required for a new item');
        if (row.roleCode && row.group && row.unit) {
          const p = shapeProblem({ roleCode: row.roleCode, group: row.group, unit: row.unit }, roles);
          if (p) e.push(p.message);
        }
        return e;
      };
      const error = (e: string[], target: ImportDiffEntry['target'] = null, targetId: string | null = null): ImportDiffEntry => ({
        rowNo, action: 'ERROR', target, targetId, key, changes: [], before: null, after: row, errors: e,
      });
      if (!t) {
        const e = needNew();
        return e.length
          ? { rowNo, action: 'ERROR', target: null, targetId: null, key, changes: [], before: null, after: row, errors: e }
          : { rowNo, action: 'CREATE', target: scope.kind === 'PLATFORM' ? 'SUPPLIER_ITEM' : 'COMPANY_ITEM', targetId: null, key, changes: ['new'], before: null, after: row, errors: [] };
      }
      if (t.kind === 'AMBIGUOUS') {
        return error([`${t.rows.length} own items have this supplierName + supplierCode; give each a different code in the app, then import again`], 'COMPANY_ITEM', null);
      }
      if (t.kind === 'SELECTION') {
        // rolul / grupa / unitatea unui articol comun le schimba doar platforma: o editare in fisierul firmei e o eroare
        // explicita, nu se pierde in tacere (catalog-unit-1)
        const fixed = (['roleCode', 'group', 'unit'] as const).filter((f) => row[f] !== undefined && row[f] !== t.supplier[f]);
        if (fixed.length) return error([`${fixed.join(', ')} of a common-catalog item can only be changed by the platform`], 'SELECTION', t.row?.id ?? null);
        // pretul efectiv al firmei = pretul ei, altfel pretul de lista; acelasi pret nu creeaza un pret al firmei
        const eff = effectiveSelectionPrice(t.row, t.supplier);
        const price = Number(eff.price);
        const currency = eff.currency;
        const changes: string[] = [];
        if (!t.row) changes.push('select');
        if (Math.abs(price - row.listPrice) > 1e-9) changes.push('price');
        if (currency !== row.currency) changes.push('currency');
        if (row.isActive !== undefined && t.row && row.isActive !== t.row.isActive) changes.push('isActive');
        return { rowNo, action: changes.length ? (t.row ? 'UPDATE' : 'CREATE') : 'UNCHANGED', target: 'SELECTION', targetId: t.row?.id ?? null, supplierItemId: t.supplier.id, key, changes, before: { price, currency }, after: row, errors: [] };
      }
      const cur = t.row;
      const changes: string[] = [];
      // rolul / grupa / unitatea se pot schimba din fisier, dar numai intr-o combinatie pe care o citeste motorul
      const shapeChanges = (['roleCode', 'group', 'unit'] as const).filter((f) => row[f] !== undefined && row[f] !== cur[f]);
      if (shapeChanges.length) {
        const p = shapeProblem({ roleCode: row.roleCode ?? cur.roleCode, group: row.group ?? cur.group, unit: row.unit ?? cur.unit }, roles);
        if (p) return error([p.message], t.kind, cur.id);
        changes.push(...shapeChanges);
      }
      const price = cur.listPrice != null ? Number(cur.listPrice) : null;
      if (price === null || Math.abs(price - row.listPrice) > 1e-9) changes.push('price');
      if (cur.currency !== row.currency) changes.push('currency');
      if (row.nameRo && row.nameRo !== cur.nameRo) changes.push('nameRo');
      if (row.nameEn !== undefined && row.nameEn !== (cur.nameEn ?? undefined)) changes.push('nameEn');
      if (row.sourceUrl !== undefined && row.sourceUrl !== (cur.sourceUrl ?? undefined)) changes.push('sourceUrl');
      if (row.isActive !== undefined && row.isActive !== cur.isActive) changes.push('isActive');
      if (row.priceCheckedAt && row.priceCheckedAt !== csvDay(cur.priceCheckedAt)) changes.push('priceCheckedAt');
      return { rowNo, action: changes.length ? 'UPDATE' : 'UNCHANGED', target: t.kind, targetId: cur.id, key, changes, before: { price, currency: cur.currency }, after: row, errors: [] };
    });
  }

  private summary(diff: ImportDiffEntry[]) {
    const n = (a: ImportDiffEntry['action']) => diff.filter((d) => d.action === a).length;
    return { rows: diff.length, create: n('CREATE'), update: n('UPDATE'), unchanged: n('UNCHANGED'), error: n('ERROR'), priceChanges: diff.filter((d) => d.changes.includes('price')).length };
  }

  async preview(scope: ImportScope, userId: string, csvText: string, fileName: string | null, source: CatalogPriceSource = 'FILE_IMPORT') {
    const { rows, errors } = this.parseRows(csvText);
    const keys = rows.filter((r): r is CatalogImportRow => !!r).map((r) => ({ supplierName: r.supplierName, supplierCode: r.supplierCode }));
    const [targets, roles] = await Promise.all([this.loadTargets(scope, keys, this.prisma), this.roles(scope, this.prisma)]);
    const diff = this.diffEntries(scope, rows, errors, targets, roles);
    const summary = this.summary(diff);
    const batch = await this.prisma.catalogImportBatch.create({
      data: {
        companyId: scope.kind === 'COMPANY' ? scope.companyId : null,
        source,
        fileName: fileName?.slice(0, 200) ?? null,
        rows: rows as unknown as Prisma.InputJsonValue,
        diff: diff as unknown as Prisma.InputJsonValue,
        summary: summary as Prisma.InputJsonValue,
        baseFingerprint: this.fingerprint(keys, targets),
        createdByUserId: userId,
      },
    });
    return { id: batch.id, status: batch.status, summary, diff };
  }

  private async requireBatch(scope: ImportScope, id: string, db: Db) {
    const b = await db.catalogImportBatch.findUnique({ where: { id } });
    const companyId = scope.kind === 'COMPANY' ? scope.companyId : null;
    if (!b || b.companyId !== companyId) throw new NotFoundException({ code: ERROR_CODES.NOT_FOUND, message: 'Import batch not found' });
    return b;
  }

  async apply(scope: ImportScope, userId: string, id: string) {
    return runTx(this.prisma, 'write', async (tx) => {
      // un singur import aplicat odata pe acelasi catalog (comun sau al firmei): verificarea amprentei si scrierea nu se
      // mai intrepatrund cu ale altui lot (import-apply-unserialized / import-5)
      const lockKey = `catalog_import:${scope.kind === 'COMPANY' ? scope.companyId : 'PLATFORM'}`;
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))::text`;
      await tx.$queryRaw`SELECT "id" FROM "catalog_import_batches" WHERE "id" = ${id} FOR UPDATE`;
      const b = await this.requireBatch(scope, id, tx);
      if (b.status !== 'PREVIEW') throw new ConflictException({ code: ERROR_CODES.CATALOG_IMPORT_STALE, message: `Import batch is ${b.status}` });
      const diff = b.diff as unknown as ImportDiffEntry[];
      const keys = diff.filter((d) => d.after).map((d) => d.key);
      await this.lockTargets(scope, keys, tx);
      const targets = await this.loadTargets(scope, keys, tx);
      if (this.fingerprint(keys, targets) !== b.baseFingerprint) {
        throw new ConflictException({ code: ERROR_CODES.CATALOG_IMPORT_STALE, message: 'The catalog changed after the preview; preview the file again' });
      }
      const now = new Date();
      const todo = diff.filter((d) => (d.action === 'CREATE' || d.action === 'UPDATE') && d.after);
      await this.applyBulk(scope, tx, todo, b.id, b.source, now, targets);
      await tx.catalogImportBatch.update({ where: { id }, data: { status: 'APPLIED', appliedAt: now, appliedByUserId: userId } });
      return { id, status: 'APPLIED' as const, count: todo.length };
    });
  }

  // scrierea in bloc: pe fiecare bucata de CHUNK randuri, o comanda pe tip (articole noi, articole schimbate, selectii
  // schimbate, selectii noi) — numarul de comenzi nu creste cu numarul de randuri dintr-o bucata
  private async applyBulk(scope: ImportScope, tx: Prisma.TransactionClient, todo: ImportDiffEntry[], batchId: string, source: CatalogPriceSource, now: Date, targets: Map<string, Target>) {
    const checked = (r: CatalogImportRow) => (r.priceCheckedAt ? new Date(`${r.priceCheckedAt}T00:00:00Z`) : now);
    const priceChanged = (d: ImportDiffEntry) => d.changes.includes('price') || d.changes.includes('currency') || d.changes.includes('new');
    const creates = todo.filter((d) => d.action === 'CREATE' && d.target !== 'SELECTION');
    const updates = todo.filter((d) => d.action === 'UPDATE' && d.target !== 'SELECTION');
    const selections = todo.filter((d) => d.target === 'SELECTION');

    for (const part of chunks(creates)) {
      if (scope.kind === 'PLATFORM') {
        await tx.supplierCatalogItem.createMany({
          data: part.map((d) => {
            const r = d.after as CatalogImportRow;
            return {
              roleCode: r.roleCode as string, group: r.group as SupplierCatalogItem['group'], supplierName: r.supplierName, supplierCode: r.supplierCode,
              nameRo: r.nameRo as string, nameEn: r.nameEn ?? null, unit: r.unit as SupplierCatalogItem['unit'], listPrice: r.listPrice, currency: r.currency,
              priceStatus: 'ESTIMATED' as const, priceUpdatedAt: now, priceSource: source, sourceUrl: r.sourceUrl ?? null, priceCheckedAt: checked(r),
              lastImportBatchId: batchId, isActive: r.isActive ?? true,
            };
          }),
        });
      } else {
        await tx.companyCatalogItem.createMany({
          data: part.map((d) => {
            const r = d.after as CatalogImportRow;
            return {
              companyId: scope.companyId, roleCode: r.roleCode as string, group: r.group as CompanyCatalogItem['group'], supplierName: r.supplierName,
              supplierCode: r.supplierCode, nameRo: r.nameRo as string, nameEn: r.nameEn ?? null, unit: r.unit as CompanyCatalogItem['unit'],
              listPrice: r.listPrice, currency: r.currency, priceStatus: 'CONFIRMED' as const, priceUpdatedAt: now, priceSource: source,
              sourceUrl: r.sourceUrl ?? null, priceCheckedAt: checked(r), lastImportBatchId: batchId, isActive: r.isActive ?? true,
            };
          }),
        });
      }
    }

    // articolele schimbate (catalogul comun sau articolele proprii ale firmei); un camp gol in fisier = neschimbat
    const changedStatus = scope.kind === 'PLATFORM' ? 'LIST' : 'CONFIRMED';
    // csv-currency-switch-leaves-variants: fisierul nu poarta variantele; cand moneda articolului se schimba, variantele
    // si contrablatul scrise fara moneda o primesc pe cea de dinainte (motorul le converteste)
    const stampedAttrs = (d: ImportDiffEntry): CatalogItemAttributes | null => {
      const t = targets.get(keyOf(d.key));
      if (!t || (t.kind !== 'SUPPLIER_ITEM' && t.kind !== 'COMPANY_ITEM') || !d.changes.includes('currency')) return null;
      const a = t.row.attributes as CatalogItemAttributes | null;
      return attributesNeedCurrency(a) ? stampAttributeCurrencies(a, t.row.currency) : null;
    };
    for (const part of chunks(updates)) {
      // selection-own-price-null-currency-redenominated: inainte ca moneda articolului comun sa se schimbe, preturile
      // firmelor scrise fara moneda o primesc pe cea de dinainte (aceeasi tranzactie)
      if (scope.kind === 'PLATFORM') {
        await stampSelectionsBeforeCurrencyChange(tx, part.flatMap((d) => {
          const t = targets.get(keyOf(d.key));
          return t?.kind === 'SUPPLIER_ITEM' && d.changes.includes('currency') ? [{ id: t.row.id, oldCurrency: t.row.currency }] : [];
        }));
      }
      const recs = part.map((d) => {
        const r = d.after as CatalogImportRow;
        return {
          id: d.targetId, list_price: r.listPrice, currency: r.currency, name_ro: r.nameRo ?? null, name_en: r.nameEn ?? null,
          source_url: r.sourceUrl ?? null, is_active: r.isActive ?? null, role_code: r.roleCode ?? null, grp: r.group ?? null, unit: r.unit ?? null,
          price_changed: priceChanged(d), checked: checked(r).toISOString(), attrs: stampedAttrs(d),
        };
      });
      const set = Prisma.sql`
        "list_price" = v.list_price, "currency" = v.currency::"quote_currency",
        "name_ro" = COALESCE(v.name_ro, t."name_ro"), "name_en" = COALESCE(v.name_en, t."name_en"),
        "source_url" = COALESCE(v.source_url, t."source_url"), "is_active" = COALESCE(v.is_active, t."is_active"),
        "role_code" = COALESCE(v.role_code, t."role_code"),
        "group" = COALESCE(v.grp::"catalog_item_group", t."group"), "unit" = COALESCE(v.unit::"catalog_item_unit", t."unit"),
        "price_updated_at" = CASE WHEN v.price_changed THEN ${now} ELSE t."price_updated_at" END,
        "price_source" = CASE WHEN v.price_changed THEN ${source}::"catalog_price_source" ELSE t."price_source" END,
        "price_status" = CASE WHEN v.price_changed THEN ${changedStatus}::"catalog_price_status" ELSE t."price_status" END,
        "attributes" = COALESCE(v.attrs, t."attributes"),
        "price_checked_at" = v.checked, "last_import_batch_id" = ${batchId}, "updated_at" = ${now}`;
      const from = Prisma.sql`jsonb_to_recordset(${JSON.stringify(recs)}::jsonb) AS v(
        id text, list_price numeric, currency text, name_ro text, name_en text, source_url text, is_active boolean,
        role_code text, grp text, unit text, price_changed boolean, checked timestamptz, attrs jsonb)`;
      if (scope.kind === 'PLATFORM') await tx.$executeRaw`UPDATE "supplier_catalog_items" AS t SET ${set} FROM ${from} WHERE t."id" = v.id`;
      else await tx.$executeRaw`UPDATE "company_catalog_items" AS t SET ${set} FROM ${from} WHERE t."id" = v.id AND t."company_id" = ${scope.companyId}`;
    }

    if (scope.kind !== 'COMPANY') return;
    // selectiile: pretul din fisier devine pretul firmei doar cand difera de pretul efectiv (altfel urmeaza lista)
    const selRec = (d: ImportDiffEntry) => {
      const r = d.after as CatalogImportRow;
      // variant-override-currency-redenominated: cand moneda efectiva se schimba, preturile firmei pe variante scrise
      // fara moneda o primesc pe cea de dinainte
      const t = targets.get(keyOf(d.key));
      let overrides: VariantPriceOverride[] | null = null;
      if (t?.kind === 'SELECTION' && t.row && priceChanged(d)) {
        const stored = t.row.variantPriceOverrides as VariantPriceOverride[] | null;
        const oldEff = effectiveSelectionCurrency(t.row, t.supplier.currency);
        if (oldEff !== r.currency && overridesNeedCurrency(stored)) overrides = stampOverrideCurrencies(stored, oldEff);
      }
      return { id: d.targetId, supplier_item_id: d.supplierItemId, price: r.listPrice, currency: r.currency, price_changed: priceChanged(d), is_active: r.isActive ?? null, overrides };
    };
    for (const part of chunks(selections.filter((d) => d.targetId))) {
      await tx.$executeRaw`
        UPDATE "company_catalog_selections" AS t SET
          "price_override" = CASE WHEN v.price_changed THEN v.price ELSE t."price_override" END,
          "currency_override" = CASE WHEN v.price_changed THEN v.currency::"quote_currency" ELSE t."currency_override" END,
          "price_status" = CASE WHEN v.price_changed THEN 'CONFIRMED'::"catalog_price_status" ELSE t."price_status" END,
          "price_updated_at" = CASE WHEN v.price_changed THEN ${now} ELSE t."price_updated_at" END,
          "price_source" = CASE WHEN v.price_changed THEN ${source}::"catalog_price_source" ELSE t."price_source" END,
          "is_active" = COALESCE(v.is_active, t."is_active"),
          "variant_price_overrides" = COALESCE(v.overrides, t."variant_price_overrides"),
          "last_import_batch_id" = ${batchId}, "updated_at" = ${now}
        FROM jsonb_to_recordset(${JSON.stringify(part.map(selRec))}::jsonb) AS v(id text, supplier_item_id text, price numeric, currency text, price_changed boolean, is_active boolean, overrides jsonb)
        WHERE t."id" = v.id AND t."company_id" = ${scope.companyId}`;
    }
    for (const part of chunks(selections.filter((d) => !d.targetId))) {
      // o selectie creata intre timp de mana (nu e blocata: nu exista) primeste valorile din fisierul aprobat
      await tx.$executeRaw`
        INSERT INTO "company_catalog_selections"
          ("id", "company_id", "supplier_item_id", "is_active", "price_override", "currency_override", "price_status", "price_updated_at", "price_source", "last_import_batch_id", "created_at", "updated_at")
        SELECT gen_random_uuid()::text, ${scope.companyId}, v.supplier_item_id, COALESCE(v.is_active, true),
          CASE WHEN v.price_changed THEN v.price END,
          CASE WHEN v.price_changed THEN v.currency::"quote_currency" END,
          CASE WHEN v.price_changed THEN 'CONFIRMED'::"catalog_price_status" END,
          CASE WHEN v.price_changed THEN ${now}::timestamptz END,
          CASE WHEN v.price_changed THEN ${source}::"catalog_price_source" END,
          ${batchId}, ${now}, ${now}
        FROM jsonb_to_recordset(${JSON.stringify(part.map(selRec))}::jsonb) AS v(id text, supplier_item_id text, price numeric, currency text, price_changed boolean, is_active boolean, overrides jsonb)
        ON CONFLICT ("company_id", "supplier_item_id") DO UPDATE SET
          "is_active" = EXCLUDED."is_active",
          "price_override" = COALESCE(EXCLUDED."price_override", "company_catalog_selections"."price_override"),
          "currency_override" = CASE WHEN EXCLUDED."price_status" IS NOT NULL THEN EXCLUDED."currency_override" ELSE "company_catalog_selections"."currency_override" END,
          "price_status" = COALESCE(EXCLUDED."price_status", "company_catalog_selections"."price_status"),
          "price_updated_at" = COALESCE(EXCLUDED."price_updated_at", "company_catalog_selections"."price_updated_at"),
          "price_source" = COALESCE(EXCLUDED."price_source", "company_catalog_selections"."price_source"),
          "last_import_batch_id" = EXCLUDED."last_import_batch_id", "updated_at" = EXCLUDED."updated_at"`;
    }
  }

  // import-discard-race: lotul se marcheaza „renuntat” doar daca e inca in previzualizare (o aplicare terminata intre
  // timp ramane APPLIED)
  async discard(scope: ImportScope, id: string) {
    await this.requireBatch(scope, id, this.prisma);
    const res = await this.prisma.catalogImportBatch.updateMany({ where: { id, status: 'PREVIEW' }, data: { status: 'DISCARDED', discardedAt: new Date() } });
    if (res.count === 0) {
      const b = await this.requireBatch(scope, id, this.prisma);
      throw new ConflictException({ code: ERROR_CODES.CATALOG_IMPORT_STALE, message: `Import batch is ${b.status}` });
    }
    return { id, status: 'DISCARDED' as const };
  }

  async listBatches(scope: ImportScope) {
    const rows = await this.prisma.catalogImportBatch.findMany({
      where: { companyId: scope.kind === 'COMPANY' ? scope.companyId : null },
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: { id: true, source: true, status: true, fileName: true, summary: true, createdAt: true, appliedAt: true, createdByUserId: true, appliedByUserId: true },
    });
    return rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString(), appliedAt: r.appliedAt?.toISOString() ?? null }));
  }

  async getBatch(scope: ImportScope, id: string) {
    const b = await this.requireBatch(scope, id, this.prisma);
    return { id: b.id, source: b.source, status: b.status, fileName: b.fileName, summary: b.summary, diff: b.diff, createdAt: b.createdAt.toISOString(), appliedAt: b.appliedAt?.toISOString() ?? null };
  }

  // exportul are aceleasi coloane ca importul (se poate edita si reimporta)
  async exportCsv(scope: ImportScope): Promise<string> {
    const day = csvDay;
    const price = (v: Prisma.Decimal | null) => (v == null ? '' : v.toString().replace('.', ','));
    if (scope.kind === 'PLATFORM') {
      const rows = await this.prisma.supplierCatalogItem.findMany({ orderBy: [{ group: 'asc' }, { supplierName: 'asc' }, { nameRo: 'asc' }] });
      return toCsv([...CATALOG_CSV_COLUMNS], rows.map((r) => [r.supplierName, r.supplierCode, r.nameRo, r.nameEn, r.roleCode, r.group, r.unit, price(r.listPrice), r.currency, r.sourceUrl, day(r.priceCheckedAt), r.isActive]));
    }
    const [own, sel] = await Promise.all([
      this.prisma.companyCatalogItem.findMany({ where: { companyId: scope.companyId, archivedAt: null }, orderBy: [{ group: 'asc' }, { nameRo: 'asc' }] }),
      this.prisma.companyCatalogSelection.findMany({ where: { companyId: scope.companyId }, include: { supplierItem: true } }),
    ]);
    // company-export-shared-key-roundtrip: o cheie pe un singur rand; cand firma are si articolul propriu, randul
    // importului tinteste articolul propriu, deci exportul il arata doar pe el (selectia se schimba din aplicatie)
    // export-hides-codeless-selections (runda 3): doar cheile cu cod pot fi tinte de import; un articol propriu fara cod
    // nu ascunde selectiile fara cod ale aceluiasi furnizor
    const ownKeys = new Set(own.filter((o) => o.supplierName && o.supplierCode).map((o) => keyOf({ supplierName: o.supplierName as string, supplierCode: o.supplierCode })));
    const lines = [
      ...sel.filter((s) => !ownKeys.has(keyOf(s.supplierItem))).map((s) => {
        const r = s.supplierItem;
        const eff = effectiveSelectionPrice(s, r);
        return [r.supplierName, r.supplierCode, r.nameRo, r.nameEn, r.roleCode, r.group, r.unit, price(eff.price), eff.currency, r.sourceUrl, day(r.priceCheckedAt), s.isActive];
      }),
      // articolele proprii fara furnizor nu se pot reimporta (cheia e furnizor + cod): raman in export pentru citire
      ...own.map((r) => [r.supplierName, r.supplierCode, r.nameRo, r.nameEn, r.roleCode, r.group, r.unit, price(r.listPrice), r.currency, r.sourceUrl, day(r.priceCheckedAt), r.isActive]),
    ];
    return toCsv([...CATALOG_CSV_COLUMNS], lines);
  }
}
