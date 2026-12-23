'use client';

import { CATALOG_ITEM_GROUPS } from '@marketplace/shared';
import { ChevronDown } from 'lucide-react';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { useDeferredValue, useState } from 'react';
import { toast } from '@/components/ui/toaster';
import {
  SUPPLIER_PAGE_SIZE,
  useConfirmSupplierPrice,
  useSupplierCatalogItems,
  useSupplierCatalogRoles,
  type SupplierCatalogItemDto,
  type SupplierPriceStatus,
} from '@/hooks/use-admin-supplier-catalog';
import { APP_TIME_ZONE } from '@/lib/sla-deadline';
import { Badge, Btn, DataTable, FormField, LoadFailed, Loading, Notice, PageHead, Pager, SearchInput, SelectInput, Tags } from '../_ui';
import { ImportDialog } from './_components/import-dialog';
import { ItemDialog } from './_components/item-dialog';
import { STARTER_ROLES } from './_components/item-form';
import { roleName, useCatalogError, useCatalogMoney, useGroupLabel } from './_components/shared';

// Catalogul comun de materiale (docs/19 §2.3): articolele din care firmele isi aleg catalogul propriu. Preturile de lista
// de aici sunt punctul de plecare; fiecare firma le poate inlocui cu ale ei. Un articol nu se sterge, se opreste.
const STATUS_TONE = { ESTIMATED: 'orange', LIST: 'blue', CONFIRMED: 'green' } as const;
const STATUSES = ['ESTIMATED', 'LIST', 'CONFIRMED'] as const;
const NO_FILTER = { search: '', group: '', status: '' as '' | SupplierPriceStatus, page: 1 };

export default function AdminSupplierCatalogPage() {
  const t = useTranslations('AdminSupplierCatalog');
  const tList = useTranslations('Admin.list');
  const locale = useLocale();
  const format = useFormatter();
  const groupLabel = useGroupLabel();
  const money = useCatalogMoney();
  const errorText = useCatalogError();
  const [filter, setFilter] = useState(NO_FILTER);
  const search = useDeferredValue(filter.search.trim());
  const items = useSupplierCatalogItems({ ...filter, search });
  const roles = useSupplierCatalogRoles();
  const confirm = useConfirmSupplierPrice();
  const [editing, setEditing] = useState<{ item: SupplierCatalogItemDto | null; role?: string } | null>(null);
  const [importing, setImporting] = useState(false);

  const narrow = (patch: Partial<typeof NO_FILTER>) => setFilter((f) => ({ ...f, page: 1, ...patch }));
  const filtered = !!(filter.search.trim() || filter.group || filter.status);
  const list = roles.data ?? [];
  const byCode = new Map(list.map((r) => [r.code, r]));
  const missing = list.filter((r) => r.isActive && r.activeItems === 0);
  const starters = STARTER_ROLES.flatMap((code) => missing.filter((r) => r.code === code));
  const others = missing.filter((r) => !starters.includes(r));
  const addButtons = (rows: typeof missing) => (
    <div className="adm-flex adm-wrap">
      {rows.map((r) => (
        <Btn key={r.code} onClick={() => setEditing({ item: null, role: r.code })}>
          {t('addRole', { role: roleName(r, locale) })}
        </Btn>
      ))}
    </div>
  );
  const onConfirm = (it: SupplierCatalogItemDto) =>
    confirm.mutate(it.id, { onSuccess: () => toast.success(t('priceConfirmed', { name: it.nameRo })), onError: (err) => toast.error(errorText(err)) });

  const total = items.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / SUPPLIER_PAGE_SIZE));
  const from = (filter.page - 1) * SUPPLIER_PAGE_SIZE + 1;

  return (
    <>
      <PageHead title={t('title')} note={t('subtitle')}>
        <div className="adm-flex adm-wrap">
          <Btn onClick={() => setImporting(true)} disabled={!roles.data}>
            {t('importExport')}
          </Btn>
          <Btn variant="primary" onClick={() => setEditing({ item: null })} disabled={!roles.data}>
            {t('add')}
          </Btn>
        </div>
      </PageHead>
      <div className="adm-stack">
        {roles.isError && <LoadFailed onRetry={() => void roles.refetch()} />}
        {starters.length > 0 && (
          <Notice tone="orange" title={t('starters.title')} data-testid="starter-roles">
            <p>{t('starters.text')}</p>
            {addButtons(starters)}
          </Notice>
        )}
        {others.length > 0 && (
          <details data-testid="missing-roles">
            <summary className="adm-flex">
              {t('missing', { count: others.length })} <ChevronDown size={16} />
            </summary>
            {addButtons(others)}
          </details>
        )}
        <SearchInput label={t('search')} value={filter.search} onChange={(e) => narrow({ search: e.target.value })} />
        <div className="adm-filters">
          <FormField label={t('group')}>
            <SelectInput value={filter.group} onChange={(e) => narrow({ group: e.target.value })}>
              <option value="">{t('allGroups')}</option>
              {CATALOG_ITEM_GROUPS.map((g) => (
                <option key={g} value={g}>
                  {groupLabel(g)}
                </option>
              ))}
            </SelectInput>
          </FormField>
          <Tags<'' | SupplierPriceStatus>
            label={t('statusLabel')}
            value={filter.status}
            onChange={(status) => narrow({ status })}
            options={[{ value: '', label: t('allStatuses') }, ...STATUSES.map((s) => ({ value: s, label: t(`status.${s}`) }))]}
          />
        </div>
        {items.isPending && <Loading rows={8} />}
        {items.isError && <LoadFailed onRetry={() => void items.refetch()} />}
        {items.isSuccess && (
          <div>
            <DataTable
              label={t('title')}
              columns={[{ label: t('col.item') }, { label: t('col.role') }, { label: t('col.price'), num: true }, { label: t('col.status') }, { label: t('col.actions') }]}
              rows={items.data.items.map((it) => {
                const role = byCode.get(it.roleCode);
                const checked = it.priceCheckedAt ?? it.priceUpdatedAt;
                return {
                  id: it.id,
                  cells: [
                    <>
                      <b>{it.nameRo}</b>
                      <small>{[it.supplierName, it.supplierCode].filter(Boolean).join(' · ')}</small>
                    </>,
                    <>
                      {role ? roleName(role, locale) : it.roleCode}
                      <small>{groupLabel(it.group)}</small>
                    </>,
                    <>
                      {money(it.price, it.currency)}
                      <small>{t('per', { unit: t(`units.${it.unit}`) })}</small>
                    </>,
                    <>
                      <span className="adm-flex adm-wrap">
                        <Badge tone={STATUS_TONE[it.status]}>{t(`status.${it.status}`)}</Badge>
                        {!it.isActive && <Badge tone="red">{t('inactive')}</Badge>}
                      </span>
                      <small>{t('checkedOn', { date: format.dateTime(new Date(checked), { dateStyle: 'medium', timeZone: APP_TIME_ZONE }) })}</small>
                    </>,
                    <span key="actions" className="adm-flex adm-wrap">
                      <Btn variant="link" onClick={() => setEditing({ item: it })} disabled={!roles.data} aria-label={`${t('edit')} — ${it.nameRo}`}>
                        {t('edit')}
                      </Btn>
                      <Btn variant="link" onClick={() => onConfirm(it)} disabled={confirm.isPending} title={t('confirmHint')} aria-label={`${t('confirmPrice')} — ${it.nameRo}`}>
                        {t('confirmPrice')}
                      </Btn>
                    </span>,
                  ],
                };
              })}
              empty={
                <>
                  <p>{filtered ? t('noMatch') : t('empty')}</p>
                  {filtered && <Btn onClick={() => setFilter(NO_FILTER)}>{t('clearFilters')}</Btn>}
                </>
              }
            />
            {total > 0 && (
              <Pager
                page={filter.page}
                pages={pages}
                onPage={(page) => setFilter((f) => ({ ...f, page }))}
                info={tList('range', { from: Math.min(from, total), to: Math.min(from + SUPPLIER_PAGE_SIZE - 1, total), total })}
              />
            )}
          </div>
        )}
      </div>
      {editing && <ItemDialog item={editing.item} startRole={editing.role} roles={list} onClose={() => setEditing(null)} />}
      {importing && <ImportDialog roles={list} onClose={() => setImporting(false)} />}
    </>
  );
}
