'use client';

import { acceptedGroups, roleDefaultMismatch, type CatalogItemGroup } from '@marketplace/pricing';
import { CATALOG_ITEM_GROUPS } from '@marketplace/shared';
import { Download, FileUp, Search } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useMemo, useState, type ChangeEvent } from 'react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { QueryState } from '@/components/ui/query-state';
import { Select } from '@/components/ui/select';
import { SkeletonList } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { Tabs } from '@/components/ui/tabs';
import {
  fetchCatalogExport,
  useApplyImport,
  useCatalogOverview,
  useDiscardImport,
  usePreviewImport,
  useSetRoleDefault,
  useSupplierSearch,
  useUpdateOwnItem,
  useUpsertSelection,
} from '@/hooks/use-quoting-settings';
import { ApiError } from '@/lib/api';
import type { CatalogImportBatch, CatalogOverviewDto, CatalogOverviewItem, CatalogRole, QuotingCurrency } from '@/lib/quoting/types';
import { catalogCsvToRows, catalogRowsToCsv, rowsToXlsx, XlsxError, xlsxToRows } from '@/lib/quoting/xlsx';
import { cn } from '@/lib/utils';
import { useQuotingErrorText } from './error-text';
import { useQuotingFormat } from './format';
import { loadErrorFallback } from './notices';
import { numberText, parseNumberText } from './settings-fields';
import type { SettingsContext } from './settings-shell';

// OR-4 2c — pagina de catalog a firmei: articolele folosite (bifate din catalogul comun si proprii), pretul firmei peste
// cel comun, articolul implicit pe fiecare rol, preturile vechi (peste `stalePriceDays`), cautarea in catalogul comun si
// importul / exportul preturilor (CSV sau Excel, cu previzualizarea diferentelor inainte de aplicare — D-OR-10).
// Cine nu vede costurile (D-OR-26) vede articolele fara niciun pret; cine nu are QUOTING_CATALOG_MANAGE nu schimba nimic.
type CatalogTab = 'items' | 'roles' | 'search' | 'transfer';
const IMPORT_MAX_BYTES = 5 * 1024 * 1024;
const codeOf = (e: unknown): string | null => (e instanceof ApiError ? e.code : null);

function initialTab(manage: boolean): CatalogTab {
  if (typeof window === 'undefined') return 'items';
  const v = new URLSearchParams(window.location.search).get('tab');
  if (v === 'roles') return v;
  return manage && (v === 'search' || v === 'transfer') ? v : 'items';
}

export function CatalogSettings({ access, canEdit }: SettingsContext) {
  const t = useTranslations('Quoting.catalogPage');
  const overview = useCatalogOverview();
  const manage = access.permissions.manageCatalog;
  // OR-4 2d: asistentul trimite la import cu ?tab=transfer (citit o data, fara useSearchParams)
  const [tab, setTab] = useState<CatalogTab>(() => initialTab(manage));
  const tabs: { value: CatalogTab; label: string }[] = [
    { value: 'items', label: t('tabs.items') },
    { value: 'roles', label: t('tabs.roles') },
    // catalogul comun si fisierele: doar cine administreaza catalogul (rutele cer QUOTING_CATALOG_MANAGE)
    ...(manage ? ([{ value: 'search', label: t('tabs.search') }, { value: 'transfer', label: t('tabs.transfer') }] as const) : []),
  ];
  return (
    <QueryState
      pending={overview.isPending}
      error={overview.data ? null : overview.error}
      onRetry={() => void overview.refetch()}
      errorFallback={loadErrorFallback(overview.error, () => void overview.refetch())}
      skeleton={<SkeletonList rows={6} />}
    >
      {overview.data && (
        <div data-testid="catalog-page">
          <Tabs tabs={tabs} current={tab} onChange={(v) => setTab(v as CatalogTab)} panelId="catalog-tab" label={t('tabs.label')} />
          <div id="catalog-tab" role="tabpanel">
            {tab === 'items' && <ItemsTab data={overview.data} canEdit={canEdit} />}
            {tab === 'roles' && <RolesTab data={overview.data} canEdit={canEdit} />}
            {tab === 'search' && manage && <SearchTab canEdit={canEdit} />}
            {tab === 'transfer' && manage && <TransferTab canEdit={canEdit} />}
          </div>
        </div>
      )}
    </QueryState>
  );
}

function useGroupLabel() {
  const t = useTranslations('Quoting.catalogPage.groups');
  return (g: string) => ((CATALOG_ITEM_GROUPS as readonly string[]).includes(g) ? t(g as (typeof CATALOG_ITEM_GROUPS)[number]) : g);
}

function itemName(it: { name: string; nameEn: string | null }, locale: string) {
  return locale === 'en' && it.nameEn ? it.nameEn : it.name;
}

/* ------------------------------ articolele firmei ------------------------------ */
function ItemsTab({ data, canEdit }: { data: CatalogOverviewDto; canEdit: boolean }) {
  const t = useTranslations('Quoting.catalogPage.items');
  const locale = useLocale();
  const groupLabel = useGroupLabel();
  const [q, setQ] = useState('');
  const [group, setGroup] = useState('');
  const [staleOnly, setStaleOnly] = useState(false);
  const staleCount = data.items.filter((i) => i.stale && i.active).length;
  const rows = useMemo(() => {
    const needle = q.trim().toLocaleLowerCase(locale);
    return data.items
      .filter((i) => (!group || i.group === group) && (!staleOnly || i.stale))
      .filter((i) => !needle || [i.name, i.nameEn, i.supplierName, i.supplierCode].some((s) => s?.toLocaleLowerCase(locale).includes(needle)))
      .sort((a, b) => a.group.localeCompare(b.group) || itemName(a, locale).localeCompare(itemName(b, locale), locale));
  }, [data.items, q, group, staleOnly, locale]);
  return (
    <div className="space-y-3">
      {!data.viewCosts && (
        <Alert tone="info" className="py-2" data-testid="catalog-no-costs">
          {t('noCosts')}
        </Alert>
      )}
      {staleCount > 0 && (
        <Alert tone="amber" className="py-2" data-testid="catalog-stale-alert">
          {t('staleAlert', { count: staleCount, days: data.stalePriceDays })}
        </Alert>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('searchPlaceholder')} aria-label={t('searchPlaceholder')} className="h-8 w-64" data-testid="catalog-filter-q" />
        <Select value={group} onChange={(e) => setGroup(e.target.value)} aria-label={t('group')} className="h-8 w-48 py-1 text-ui" data-testid="catalog-filter-group">
          <option value="">{t('allGroups')}</option>
          {CATALOG_ITEM_GROUPS.map((g) => (
            <option key={g} value={g}>
              {groupLabel(g)}
            </option>
          ))}
        </Select>
        <label className="flex items-center gap-2 text-ui">
          <input type="checkbox" className="size-4 accent-walnut" checked={staleOnly} onChange={(e) => setStaleOnly(e.target.checked)} data-testid="catalog-filter-stale" />
          {t('staleOnly')}
        </label>
        <span className="ml-auto text-meta text-muted-foreground">{t('count', { shown: rows.length, total: data.items.length })}</span>
      </div>
      {rows.length === 0 ? (
        <p className="py-6 text-center text-ui text-muted-foreground" data-testid="catalog-items-empty">
          {data.items.length === 0 ? t('emptyCatalog') : t('emptyFilter')}
        </p>
      ) : (
        <Table data-testid="catalog-items">
          <THead>
            <TR>
              <TH>{t('name')}</TH>
              <TH>{t('group')}</TH>
              {data.viewCosts && <TH className="text-right">{t('listPrice')}</TH>}
              {data.viewCosts && <TH>{t('ownPrice')}</TH>}
              <TH>{t('status')}</TH>
              <TH>{t('active')}</TH>
            </TR>
          </THead>
          <TBody>
            {rows.map((it) => (
              <ItemRow key={it.id} item={it} viewCosts={data.viewCosts} canEdit={canEdit} groupLabel={groupLabel} />
            ))}
          </TBody>
        </Table>
      )}
    </div>
  );
}

function ItemRow({ item, viewCosts, canEdit, groupLabel }: { item: CatalogOverviewItem; viewCosts: boolean; canEdit: boolean; groupLabel: (g: string) => string }) {
  const t = useTranslations('Quoting.catalogPage.items');
  const locale = useLocale();
  const f = useQuotingFormat();
  const errText = useQuotingErrorText();
  const selection = useUpsertSelection();
  const own = useUpdateOwnItem();
  const [error, setError] = useState<string | null>(null);
  const supplier = item.source === 'SUPPLIER';
  const busy = selection.isPending || own.isPending;
  const fail = (e: unknown) => setError(errText(e));
  const ok = () => setError(null);

  const setActive = (v: boolean) =>
    supplier
      ? selection.mutate({ supplierItemId: item.rowId, input: { isActive: v } }, { onError: fail, onSuccess: ok })
      : own.mutate({ id: item.rowId, input: { isActive: v } }, { onError: fail, onSuccess: ok });
  const confirmPrice = () =>
    supplier
      ? selection.mutate({ supplierItemId: item.rowId, input: { confirmPrice: true } }, { onError: fail, onSuccess: ok })
      : item.price != null && own.mutate({ id: item.rowId, input: { listPrice: item.price, currency: (item.currency as QuotingCurrency) ?? 'RON' } }, { onError: fail, onSuccess: ok });
  const savePrice = (price: number | null, currency: QuotingCurrency) =>
    supplier
      ? selection.mutate({ supplierItemId: item.rowId, input: { priceOverride: price, currencyOverride: price == null ? null : currency } }, { onError: fail, onSuccess: ok })
      : price != null && own.mutate({ id: item.rowId, input: { listPrice: price, currency } }, { onError: fail, onSuccess: ok });

  // pretul de lista: al catalogului comun (articol bifat) sau al articolului propriu; pretul firmei: cel pus de firma
  const listPrice = supplier ? item.listPrice : item.price;
  const listCurrency = supplier ? item.listCurrency : item.currency;
  return (
    <TR data-testid={`catalog-item-${item.rowId}`} className={cn(!item.active && 'opacity-70')}>
      <TD>
        <div className="font-medium">{itemName(item, locale)}</div>
        <div className="text-meta text-muted-foreground">
          {[item.supplierName, item.supplierCode].filter(Boolean).join(' · ') || t('ownItem')} · {item.unit}
        </div>
        {error && (
          <div role="alert" className="text-meta text-crimson">
            {error}
          </div>
        )}
      </TD>
      <TD className="text-meta">{groupLabel(item.group)}</TD>
      {viewCosts && (
        <TD className="text-right tabular-nums">
          {listPrice != null ? `${new Intl.NumberFormat(locale === 'en' ? 'en-GB' : 'ro-RO', { minimumFractionDigits: 2, maximumFractionDigits: 4 }).format(listPrice)} ${listCurrency ?? ''}` : '—'}
        </TD>
      )}
      {viewCosts && (
        <TD>
          {supplier ? (
            <PriceEditor
              key={`${item.ownPrice ?? ''}|${item.ownCurrency ?? ''}`}
              price={item.ownPrice ?? null}
              currency={(item.ownCurrency ?? item.listCurrency ?? 'RON') as QuotingCurrency}
              clearable
              disabled={!canEdit || busy}
              onSave={savePrice}
              testId={`catalog-own-price-${item.rowId}`}
            />
          ) : (
            <PriceEditor
              key={`${item.price ?? ''}|${item.currency ?? ''}`}
              price={item.price ?? null}
              currency={(item.currency ?? 'RON') as QuotingCurrency}
              disabled={!canEdit || busy}
              onSave={savePrice}
              testId={`catalog-own-price-${item.rowId}`}
            />
          )}
        </TD>
      )}
      <TD>
        <div className="flex flex-wrap items-center gap-1">
          {!supplier && <Badge tone="walnut">{t('ownBadge')}</Badge>}
          {item.priceStatus === 'CONFIRMED' ? <Badge tone="sage">{t('confirmed')}</Badge> : <Badge tone="amber">{t('estimated')}</Badge>}
          {item.stale && (
            <Badge tone="crimson" data-testid={`catalog-stale-${item.rowId}`}>
              {item.priceDate ? t('staleSince', { date: f.date(item.priceDate) }) : t('stale')}
            </Badge>
          )}
          {canEdit && (item.stale || item.priceStatus !== 'CONFIRMED') && (supplier || (viewCosts && item.price != null)) && (
            <Button type="button" size="sm" variant="outline" className="h-6 px-2 text-meta" disabled={busy} onClick={confirmPrice} data-testid={`catalog-confirm-${item.rowId}`}>
              {t('confirmPrice')}
            </Button>
          )}
        </div>
      </TD>
      <TD>
        <Switch checked={item.active} onCheckedChange={setActive} disabled={!canEdit || busy} aria-label={t('activeFor', { name: itemName(item, locale) })} />
      </TD>
    </TR>
  );
}

// pretul scris ca text; se salveaza la Enter sau cu butonul; gol = fara pret propriu (doar la articolele comune)
function PriceEditor({
  price,
  currency,
  clearable = false,
  disabled,
  onSave,
  testId,
}: {
  price: number | null;
  currency: QuotingCurrency;
  clearable?: boolean;
  disabled: boolean;
  onSave: (price: number | null, currency: QuotingCurrency) => void;
  testId: string;
}) {
  const t = useTranslations('Quoting.catalogPage.items');
  const locale = useLocale();
  const [text, setText] = useState(numberText(price, locale));
  const [cur, setCur] = useState<QuotingCurrency>(currency);
  const parsed = text.trim() === '' ? null : parseNumberText(text);
  const valid = text.trim() === '' ? clearable : parsed !== null && parsed >= 0 && parsed <= 10_000_000;
  const dirty = (text.trim() === '' ? null : parsed) !== price || (parsed !== null && cur !== currency);
  const save = () => {
    if (!dirty || !valid || disabled) return;
    onSave(text.trim() === '' ? null : parsed, cur);
  };
  return (
    <div className="flex items-center gap-1">
      <Input
        value={text}
        inputMode="decimal"
        disabled={disabled}
        placeholder={clearable ? t('ownPriceNone') : undefined}
        aria-label={t('ownPrice')}
        aria-invalid={!valid || undefined}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && save()}
        className={cn('h-7 w-24 text-right', !valid && 'border-crimson')}
        data-testid={testId}
      />
      <Select value={cur} disabled={disabled} onChange={(e) => setCur(e.target.value as QuotingCurrency)} aria-label={t('currency')} className="h-7 w-20 py-0 text-meta">
        <option value="RON">RON</option>
        <option value="EUR">EUR</option>
      </Select>
      {dirty && valid && !disabled && (
        <Button type="button" size="sm" variant="walnut" className="h-7 px-2" onClick={save} data-testid={`${testId}-save`}>
          {t('save')}
        </Button>
      )}
    </div>
  );
}

/* ------------------------------ articolul implicit pe rol ------------------------------ */
export function roleCandidates(role: Pick<CatalogRole, 'code' | 'group'>, items: readonly CatalogOverviewItem[]): CatalogOverviewItem[] {
  const accepts = acceptedGroups(role.code, role.group as CatalogItemGroup) as readonly string[];
  return items
    .filter((it) => it.active && accepts.includes(it.group))
    .filter((it) => !roleDefaultMismatch(role.code, role.group as CatalogItemGroup, { roleCode: it.roleCode, group: it.group as CatalogItemGroup }))
    .sort((a, b) => Number(b.roleCode === role.code) - Number(a.roleCode === role.code));
}

function RolesTab({ data, canEdit }: { data: CatalogOverviewDto; canEdit: boolean }) {
  const t = useTranslations('Quoting.catalogPage.roles');
  const groupLabel = useGroupLabel();
  const groups = [...new Set(data.roles.map((r) => r.group))];
  return (
    <div className="space-y-4">
      <p className="text-ui text-muted-foreground">{t('intro')}</p>
      {groups.map((g) => (
        <section key={g} className="rounded-xl border border-border bg-surface p-3">
          <h2 className="mb-1 text-sm font-semibold">{groupLabel(g)}</h2>
          <div className="divide-y divide-border">
            {data.roles
              .filter((r) => r.group === g)
              .map((r) => (
                <RoleRow key={r.code} role={r} data={data} canEdit={canEdit} />
              ))}
          </div>
        </section>
      ))}
    </div>
  );
}

function RoleRow({ role, data, canEdit }: { role: CatalogRole; data: CatalogOverviewDto; canEdit: boolean }) {
  const t = useTranslations('Quoting.catalogPage.roles');
  const locale = useLocale();
  const errText = useQuotingErrorText();
  const setDefault = useSetRoleDefault();
  const [error, setError] = useState<string | null>(null);
  const candidates = useMemo(() => roleCandidates(role, data.items), [role, data.items]);
  const current = data.roleDefaults.find((d) => d.roleCode === role.code);
  const currentRowId = current?.supplierItemId ?? current?.companyItemId ?? '';
  const currentItem = data.items.find((i) => i.rowId === currentRowId);
  // implicitul stocat poate fi un articol oprit sau scos: ramane afisat, marcat, pana se alege altul
  const missing = currentRowId && !candidates.some((c) => c.rowId === currentRowId);
  const same = candidates.filter((c) => c.roleCode === role.code);
  const other = candidates.filter((c) => c.roleCode !== role.code);
  const onChange = (rowId: string) => {
    const it = data.items.find((i) => i.rowId === rowId);
    const target = !rowId || !it ? null : it.source === 'SUPPLIER' ? { supplierItemId: rowId } : { companyItemId: rowId };
    setDefault.mutate({ roleCode: role.code, target }, { onError: (e) => setError(errText(e)), onSuccess: () => setError(null) });
  };
  const opt = (it: CatalogOverviewItem) => (
    <option key={it.rowId} value={it.rowId}>
      {itemName(it, locale)}
      {it.supplierCode ? ` (${it.supplierCode})` : ''}
    </option>
  );
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,22rem)] items-center gap-3 py-1.5" data-testid={`role-${role.code}`}>
      <div>
        <div className="text-ui">{locale === 'en' ? role.nameEn : role.nameRo}</div>
        <div className="text-meta text-muted-foreground">{role.code}</div>
        {missing && <div className="text-meta text-amber">{t('missing', { name: currentItem ? itemName(currentItem, locale) : role.code })}</div>}
        {error && (
          <div role="alert" className="text-meta text-crimson">
            {error}
          </div>
        )}
      </div>
      <Select
        value={missing ? '' : currentRowId}
        disabled={!canEdit || setDefault.isPending}
        onChange={(e) => onChange(e.target.value)}
        aria-label={t('selectFor', { role: locale === 'en' ? role.nameEn : role.nameRo })}
        className="h-8 py-1 text-ui"
        data-testid={`role-select-${role.code}`}
      >
        <option value="">{candidates.length ? t('automatic') : t('noCandidates')}</option>
        {other.length > 0 && same.length > 0 ? (
          <>
            <optgroup label={t('sameRole')}>{same.map(opt)}</optgroup>
            <optgroup label={t('otherRole')}>{other.map(opt)}</optgroup>
          </>
        ) : (
          candidates.map(opt)
        )}
      </Select>
    </div>
  );
}

/* ------------------------------ catalogul comun (cautare + bifa) ------------------------------ */
function SearchTab({ canEdit }: { canEdit: boolean }) {
  const t = useTranslations('Quoting.catalogPage.search');
  const locale = useLocale();
  const groupLabel = useGroupLabel();
  const errText = useQuotingErrorText();
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  const [group, setGroup] = useState('');
  const [page, setPage] = useState(1);
  const search = useSupplierSearch(q, group, page, true);
  const selection = useUpsertSelection();
  const [error, setError] = useState<string | null>(null);
  const pages = search.data ? Math.max(1, Math.ceil(search.data.total / search.data.pageSize)) : 1;
  return (
    <div className="space-y-3">
      <p className="text-ui text-muted-foreground">{t('intro')}</p>
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          setQ(text);
          setPage(1);
        }}
      >
        <Input value={text} onChange={(e) => setText(e.target.value)} placeholder={t('placeholder')} aria-label={t('placeholder')} className="h-8 w-72" data-testid="supplier-search-q" />
        <Select
          value={group}
          onChange={(e) => {
            setGroup(e.target.value);
            setPage(1);
          }}
          aria-label={t('group')}
          className="h-8 w-48 py-1 text-ui"
        >
          <option value="">{t('allGroups')}</option>
          {CATALOG_ITEM_GROUPS.map((g) => (
            <option key={g} value={g}>
              {groupLabel(g)}
            </option>
          ))}
        </Select>
        <Button type="submit" size="sm" variant="outline" data-testid="supplier-search-go">
          <Search /> {t('go')}
        </Button>
      </form>
      {error && (
        <Alert tone="crimson" className="py-2">
          {error}
        </Alert>
      )}
      <QueryState pending={search.isPending} error={search.data ? null : search.error} onRetry={() => void search.refetch()} skeleton={<SkeletonList rows={5} />}>
        {search.data &&
          (search.data.items.length === 0 ? (
            <p className="py-6 text-center text-ui text-muted-foreground">{t('empty')}</p>
          ) : (
            <>
              <Table data-testid="supplier-results">
                <THead>
                  <TR>
                    <TH>{t('use')}</TH>
                    <TH>{t('name')}</TH>
                    <TH>{t('group')}</TH>
                    <TH className="text-right">{t('price')}</TH>
                  </TR>
                </THead>
                <TBody>
                  {search.data.items.map((it) => {
                    const used = it.selected && it.selectedActive;
                    return (
                      <TR key={it.id} data-testid={`supplier-${it.id}`}>
                        <TD>
                          <input
                            type="checkbox"
                            className="size-4 accent-walnut"
                            checked={used}
                            disabled={!canEdit || selection.isPending}
                            aria-label={t('useItem', { name: locale === 'en' && it.nameEn ? it.nameEn : it.nameRo })}
                            onChange={(e) =>
                              selection.mutate(
                                { supplierItemId: it.id, input: { isActive: e.target.checked } },
                                { onError: (err) => setError(errText(err)), onSuccess: () => setError(null) },
                              )
                            }
                            data-testid={`supplier-use-${it.id}`}
                          />
                        </TD>
                        <TD>
                          <div className="font-medium">{locale === 'en' && it.nameEn ? it.nameEn : it.nameRo}</div>
                          <div className="text-meta text-muted-foreground">
                            {[it.supplierName, it.supplierCode].filter(Boolean).join(' · ')} · {it.unit}
                          </div>
                        </TD>
                        <TD className="text-meta">{groupLabel(it.group)}</TD>
                        <TD className="text-right tabular-nums">
                          {it.listPrice} {it.currency}
                        </TD>
                      </TR>
                    );
                  })}
                </TBody>
              </Table>
              <div className="flex items-center justify-end gap-2 text-meta text-muted-foreground">
                <span>{t('page', { page, pages, total: search.data.total })}</span>
                <Button type="button" size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                  {t('prev')}
                </Button>
                <Button type="button" size="sm" variant="outline" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>
                  {t('next')}
                </Button>
              </div>
            </>
          ))}
      </QueryState>
    </div>
  );
}

/* ------------------------------ import / export ------------------------------ */
function saveBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

// citirea fisierului ales: Blob.text / arrayBuffer unde exista, altfel FileReader (browsere mai vechi)
function readFile(file: Blob, as: 'text'): Promise<string>;
function readFile(file: Blob, as: 'buffer'): Promise<ArrayBuffer>;
function readFile(file: Blob, as: 'text' | 'buffer'): Promise<string | ArrayBuffer> {
  if (as === 'text' && typeof file.text === 'function') return file.text();
  if (as === 'buffer' && typeof file.arrayBuffer === 'function') return file.arrayBuffer();
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string | ArrayBuffer);
    r.onerror = () => reject(r.error ?? new Error('read failed'));
    if (as === 'text') r.readAsText(file, 'utf-8');
    else r.readAsArrayBuffer(file);
  });
}

export async function importFileToCsv(file: File): Promise<string> {
  if (/\.xlsx$/i.test(file.name)) return catalogRowsToCsv(await xlsxToRows(await readFile(file, 'buffer')));
  return (await readFile(file, 'text')).replace(/^\uFEFF/, '');
}

function TransferTab({ canEdit }: { canEdit: boolean }) {
  const t = useTranslations('Quoting.catalogPage.transfer');
  const errText = useQuotingErrorText();
  const preview = usePreviewImport();
  const apply = useApplyImport();
  const discard = useDiscardImport();
  const locale = useLocale();
  const money = (v: number, cur?: string | null) => `${new Intl.NumberFormat(locale === 'en' ? 'en-GB' : 'ro-RO', { minimumFractionDigits: 2, maximumFractionDigits: 4 }).format(v)} ${cur ?? ''}`.trim();
  const [batch, setBatch] = useState<CatalogImportBatch | null>(null);
  const [exporting, setExporting] = useState<'csv' | 'xlsx' | null>(null);
  const [message, setMessage] = useState<{ tone: 'crimson' | 'sage' | 'amber'; text: string } | null>(null);
  const [changesOnly, setChangesOnly] = useState(true);

  const doExport = async (kind: 'csv' | 'xlsx') => {
    setExporting(kind);
    setMessage(null);
    try {
      const file = await fetchCatalogExport();
      if (kind === 'csv') saveBlob(new Blob([file.content], { type: 'text/csv;charset=utf-8' }), file.fileName);
      else
        saveBlob(
          new Blob([new Uint8Array(rowsToXlsx(catalogCsvToRows(file.content)))], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
          file.fileName.replace(/\.csv$/i, '') + '.xlsx',
        );
    } catch (e) {
      setMessage({ tone: 'crimson', text: errText(e) });
    } finally {
      setExporting(null);
    }
  };

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setMessage(null);
    if (file.size > IMPORT_MAX_BYTES) {
      setMessage({ tone: 'crimson', text: t('tooLarge') });
      return;
    }
    let csv: string;
    try {
      csv = await importFileToCsv(file);
    } catch (err) {
      setMessage({ tone: 'crimson', text: err instanceof XlsxError ? t(`xlsx.${err.reason}`) : t('unreadable') });
      return;
    }
    preview.mutate(
      { csv, fileName: file.name.slice(0, 200) },
      {
        onSuccess: (b) => setBatch(b),
        onError: (err) => setMessage({ tone: 'crimson', text: codeOf(err) === 'CATALOG_IMPORT_INVALID' ? t('invalid') : errText(err) }),
      },
    );
  };

  const doApply = () => {
    if (!batch) return;
    apply.mutate(batch.id, {
      onSuccess: (r) => {
        setBatch(null);
        setMessage({ tone: 'sage', text: t('applied', { count: r.count }) });
      },
      onError: (err) => {
        if (codeOf(err) === 'CATALOG_IMPORT_STALE') {
          setBatch(null);
          setMessage({ tone: 'amber', text: t('stale') });
        } else setMessage({ tone: 'crimson', text: errText(err) });
      },
    });
  };
  const doDiscard = () => {
    if (!batch) return;
    const id = batch.id;
    setBatch(null);
    discard.mutate(id);
  };

  const shown = batch ? batch.diff.filter((d) => !changesOnly || d.action !== 'UNCHANGED') : [];
  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-border bg-surface p-4">
        <h2 className="text-sm font-semibold">{t('exportTitle')}</h2>
        <p className="mb-2 text-ui text-muted-foreground">{t('exportHint')}</p>
        <div className="flex gap-2">
          <Button type="button" size="sm" variant="outline" disabled={exporting !== null} onClick={() => void doExport('xlsx')} data-testid="catalog-export-xlsx">
            <Download /> {t('exportXlsx')}
          </Button>
          <Button type="button" size="sm" variant="outline" disabled={exporting !== null} onClick={() => void doExport('csv')} data-testid="catalog-export-csv">
            <Download /> {t('exportCsv')}
          </Button>
        </div>
      </section>

      <section className="rounded-xl border border-border bg-surface p-4">
        <h2 className="text-sm font-semibold">{t('importTitle')}</h2>
        <p className="mb-2 text-ui text-muted-foreground">{t('importHint')}</p>
        {canEdit ? (
          <label className={cn('inline-flex cursor-pointer items-center gap-2 rounded-md border border-border-2 px-3 py-1.5 text-ui', (preview.isPending || batch) && 'pointer-events-none opacity-50')}>
            <FileUp className="size-4" />
            {preview.isPending ? t('reading') : t('chooseFile')}
            <input type="file" accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="sr-only" onChange={(e) => void onFile(e)} disabled={preview.isPending || !!batch} data-testid="catalog-import-file" />
          </label>
        ) : (
          <p className="text-meta text-muted-foreground">{t('importReadOnly')}</p>
        )}
      </section>

      {message && (
        <Alert tone={message.tone} className="py-2" data-testid="catalog-transfer-message">
          {message.text}
        </Alert>
      )}

      {batch && (
        <section className="space-y-3 rounded-xl border border-walnut/40 bg-surface p-4" data-testid="catalog-import-preview">
          <h2 className="text-sm font-semibold">{t('previewTitle')}</h2>
          <div className="flex flex-wrap gap-2 text-ui">
            <Badge tone="info">{t('sum.rows', { n: batch.summary.rows })}</Badge>
            <Badge tone="sage">{t('sum.create', { n: batch.summary.create })}</Badge>
            <Badge tone="walnut">{t('sum.update', { n: batch.summary.update })}</Badge>
            <Badge tone="muted">{t('sum.unchanged', { n: batch.summary.unchanged })}</Badge>
            <Badge tone={batch.summary.error ? 'crimson' : 'muted'}>{t('sum.error', { n: batch.summary.error })}</Badge>
          </div>
          {batch.summary.error > 0 && (
            <Alert tone="amber" className="py-2">
              {t('errorsSkipped')}
            </Alert>
          )}
          <label className="flex items-center gap-2 text-ui">
            <input type="checkbox" className="size-4 accent-walnut" checked={changesOnly} onChange={(e) => setChangesOnly(e.target.checked)} />
            {t('changesOnly')}
          </label>
          <div className="max-h-80 overflow-y-auto">
            <Table data-testid="catalog-import-diff">
              <THead>
                <TR>
                  <TH>{t('col.row')}</TH>
                  <TH>{t('col.item')}</TH>
                  <TH>{t('col.action')}</TH>
                  <TH className="text-right">{t('col.before')}</TH>
                  <TH className="text-right">{t('col.after')}</TH>
                  <TH>{t('col.details')}</TH>
                </TR>
              </THead>
              <TBody>
                {shown.slice(0, 500).map((d) => (
                  <TR key={d.rowNo}>
                    <TD className="tabular-nums">{d.rowNo}</TD>
                    <TD>
                      <div>{d.after?.nameRo ?? '—'}</div>
                      <div className="text-meta text-muted-foreground">{[d.key.supplierName, d.key.supplierCode].filter(Boolean).join(' · ')}</div>
                    </TD>
                    <TD>
                      <Badge tone={d.action === 'ERROR' ? 'crimson' : d.action === 'CREATE' ? 'sage' : d.action === 'UPDATE' ? 'walnut' : 'muted'}>{t(`action.${d.action}`)}</Badge>
                    </TD>
                    <TD className="text-right tabular-nums">{d.before?.price != null ? money(d.before.price, d.before.currency) : '—'}</TD>
                    <TD className="text-right tabular-nums">{d.after?.listPrice != null ? money(d.after.listPrice, d.after.currency) : '—'}</TD>
                    <TD className="text-meta">
                      {d.action === 'ERROR' ? <span className="text-crimson">{d.errors.join('; ')}</span> : d.changes.map((c) => (['new', 'select', 'price', 'currency'].includes(c) ? t(`change.${c}`) : c)).join(', ')}
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
            {shown.length > 500 && <p className="py-2 text-meta text-muted-foreground">{t('truncated', { n: shown.length - 500 })}</p>}
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" size="sm" onClick={doDiscard} disabled={apply.isPending} data-testid="catalog-import-discard">
              {t('discard')}
            </Button>
            <Button type="button" variant="walnut" size="sm" onClick={doApply} disabled={apply.isPending || batch.summary.create + batch.summary.update === 0} data-testid="catalog-import-apply">
              {apply.isPending ? t('applying') : t('apply', { n: batch.summary.create + batch.summary.update })}
            </Button>
          </div>
        </section>
      )}
    </div>
  );
}
