'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useState, type FormEvent } from 'react';
import { toast } from '@/components/ui/toaster';
import { useSaveSupplierItem, type SupplierCatalogItemDto, type SupplierCatalogRoleDto } from '@/hooks/use-admin-supplier-catalog';
import { AdminDialog, Btn, CheckField, DialogActions, FormField, Notice, SelectInput, TextInput } from '../../_ui';
import { COLOR_GROUPS, SIZE_FIELDS, buildItem, formOf, groupsOf, newForm, unitsOf, withGroup, withRole, type Group, type ItemField, type ItemForm, type ItemProblem } from './item-form';
import { roleName, useCatalogError, useGroupLabel } from './shared';

// Adaugarea si modificarea unui articol. Rolul se alege intai: el hotaraste grupa, unitatea si masurile cerute.
export function ItemDialog({
  item,
  startRole,
  roles,
  onClose,
}: {
  /** null = articol nou */
  item: SupplierCatalogItemDto | null;
  startRole?: string;
  roles: SupplierCatalogRoleDto[];
  onClose: () => void;
}) {
  const t = useTranslations('AdminSupplierCatalog.form');
  const tu = useTranslations('AdminSupplierCatalog.units');
  const locale = useLocale();
  const groupLabel = useGroupLabel();
  const errorText = useCatalogError();
  const save = useSaveSupplierItem();
  const [form, setForm] = useState<ItemForm>(() => (item ? formOf(item, locale) : newForm(roles.find((r) => r.code === startRole))));
  const [problems, setProblems] = useState<Partial<Record<ItemField, ItemProblem>>>({});
  const [failure, setFailure] = useState<string | null>(null);

  const role = roles.find((r) => r.code === form.roleCode);
  // grupa unui articol vechi ramane in lista chiar daca rolul nu o mai primeste
  const groups = [...new Set<Group>([...groupsOf(role), ...(form.group ? [form.group] : [])])];
  const byGroup = [...new Set(roles.map((r) => r.group))].map((g) => ({ g, roles: roles.filter((r) => r.group === g && (r.isActive || r.code === form.roleCode)) }));

  const change = (next: ItemForm) => {
    setForm(next);
    setProblems({});
    setFailure(null);
  };
  const set = <K extends ItemField>(key: K, value: ItemForm[K]) => change({ ...form, [key]: value });
  const error = (key: ItemField) => (problems[key] ? t(`problems.${problems[key]}`) : undefined);
  const text = (key: 'nameRo' | 'nameEn' | 'supplierName' | 'supplierCode' | 'sourceUrl' | 'colorHex', max: number) => ({
    value: form[key],
    maxLength: max,
    onChange: (e: { target: { value: string } }) => set(key, e.target.value),
  });

  const submit = (another: boolean) => {
    const built = buildItem(form, item, locale);
    if ('problems' in built) return setProblems(built.problems);
    save.mutate(
      { id: item?.id ?? null, input: built.input },
      {
        onSuccess: (saved) => {
          toast.success(t(item ? 'saved' : 'added', { name: saved.nameRo }));
          if (another) change(newForm(role, form));
          else onClose();
        },
        onError: (err) => setFailure(errorText(err)),
      },
    );
  };
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    submit(false);
  };
  const variants = item?.attributes?.variants?.length ?? 0;

  return (
    <AdminDialog open onClose={onClose} title={item ? t('editTitle') : t('addTitle')} busy={save.isPending} wide>
      <form className="adm-stack" onSubmit={onSubmit} noValidate>
        <div className="adm-formgrid">
          <FormField label={t('role')} hint={t('roleHint')} error={error('roleCode')}>
            <SelectInput value={form.roleCode} onChange={(e) => change(withRole(form, roles.find((r) => r.code === e.target.value)))}>
              <option value="">{t('choose')}</option>
              {byGroup.map(({ g, roles: list }) => (
                <optgroup key={g} label={groupLabel(g)}>
                  {list.map((r) => (
                    <option key={r.code} value={r.code}>
                      {roleName(r, locale)}
                    </option>
                  ))}
                </optgroup>
              ))}
            </SelectInput>
          </FormField>
          {groups.length > 1 ? (
            <FormField label={t('group')} hint={t('groupHint')}>
              <SelectInput value={form.group} onChange={(e) => change(withGroup(form, e.target.value as Group))}>
                {groups.map((g) => (
                  <option key={g} value={g}>
                    {groupLabel(g)}
                  </option>
                ))}
              </SelectInput>
            </FormField>
          ) : (
            <span />
          )}
          <FormField label={t('nameRo')} error={error('nameRo')}>
            <TextInput {...text('nameRo', 300)} />
          </FormField>
          <FormField label={t('nameEn')}>
            <TextInput {...text('nameEn', 300)} />
          </FormField>
          <FormField label={t('supplier')} error={error('supplierName')}>
            <TextInput {...text('supplierName', 120)} />
          </FormField>
          <FormField label={t('code')} hint={t('codeHint')}>
            <TextInput {...text('supplierCode', 80)} />
          </FormField>
          <FormField label={t('price')} hint={t('priceHint')} error={error('price')}>
            <TextInput inputMode="decimal" value={form.price} onChange={(e) => set('price', e.target.value)} />
          </FormField>
          <div className="adm-twofields">
            <FormField label={t('currency')}>
              <SelectInput value={form.currency} onChange={(e) => set('currency', e.target.value as ItemForm['currency'])}>
                <option value="RON">RON</option>
                <option value="EUR">EUR</option>
              </SelectInput>
            </FormField>
            <FormField label={t('unit')}>
              <SelectInput value={form.unit} disabled={!form.group} onChange={(e) => set('unit', e.target.value as ItemForm['unit'])}>
                {unitsOf(form.group).map((u) => (
                  <option key={u} value={u}>
                    {tu(u)}
                  </option>
                ))}
              </SelectInput>
            </FormField>
          </div>
          {form.group &&
            SIZE_FIELDS[form.group]?.map((key) => (
              <FormField key={key} label={t(`sizes.${key}`)} hint={t.has(`sizeHints.${key}`) ? t(`sizeHints.${key}`) : undefined} error={error(key)}>
                <TextInput inputMode="decimal" unit="mm" value={form[key]} onChange={(e) => set(key, e.target.value)} />
              </FormField>
            ))}
          {form.group === 'SHEET' && (
            <FormField label={t('grain')} hint={t('grainHint')}>
              <SelectInput value={form.grain} onChange={(e) => set('grain', e.target.value as ItemForm['grain'])}>
                <option value="">{t('grains.unset')}</option>
                <option value="NONE">{t('grains.NONE')}</option>
                <option value="LENGTH">{t('grains.LENGTH')}</option>
                <option value="WIDTH">{t('grains.WIDTH')}</option>
              </SelectInput>
            </FormField>
          )}
          {form.group === 'WORKTOP' && (
            <FormField label={t('backsplash')} error={error('backsplash')}>
              <TextInput
                inputMode="decimal"
                unit={(form.backsplash === (item ? formOf(item, locale).backsplash : null) && item?.attributes?.backsplashCurrency) || form.currency}
                value={form.backsplash}
                onChange={(e) => set('backsplash', e.target.value)}
              />
            </FormField>
          )}
          {form.group && COLOR_GROUPS.includes(form.group) && (
            <FormField label={t('color')} hint={t('colorHint')} error={error('colorHex')}>
              <TextInput placeholder="#d8c3a5" {...text('colorHex', 7)} />
            </FormField>
          )}
          <FormField label={t('source')} hint={t('sourceHint')} error={error('sourceUrl')}>
            <TextInput type="url" placeholder="https://" {...text('sourceUrl', 2000)} />
          </FormField>
        </div>
        {variants > 0 && <Notice tone="blue">{t('variants', { count: variants })}</Notice>}
        <CheckField label={t('active')} checked={form.isActive} onChange={(e) => set('isActive', e.target.checked)} />
        {!item && <CheckField label={t('confirmed')} checked={form.confirmed} onChange={(e) => set('confirmed', e.target.checked)} />}
        {failure && (
          <Notice tone="red" role="alert">
            {failure}
          </Notice>
        )}
        <DialogActions onCancel={onClose} cancelLabel={t('cancel')} busy={save.isPending}>
          <div className="adm-flex adm-wrap">
            {!item && (
              <Btn onClick={() => submit(true)} disabled={save.isPending}>
                {t('saveAnother')}
              </Btn>
            )}
            <Btn type="submit" variant="primary" disabled={save.isPending}>
              {t('save')}
            </Btn>
          </div>
        </DialogActions>
      </form>
    </AdminDialog>
  );
}
