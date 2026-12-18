'use client';

import { useTranslations } from 'next-intl';
import { useId, useMemo, useState } from 'react';
import type { SizingWeightDto } from '@marketplace/shared';
import { toast } from '@/components/ui/toaster';
import { usePreviewSizing, useSizingWeights, useUpdateSizingWeights } from '@/hooks/use-admin';
import { ApiError } from '@/lib/api';
import { ActionBar, Btn, ConfirmDialog, Empty, LoadFailed, Loading, PageHead, SearchInput, TextInput } from '../_ui';
import { SettingsSection, ValueNote, ValueRow } from '../settings/_components/setting-controls';
import { EstimateReport } from './_components/estimate-report';
import { PreviewPanel, type PreviewState } from './_components/preview-panel';

// E-admin-platform-25: punctele optiunilor din chestionar (project_sizing_config). Scorul
// decide marimea S/M/L (termenul firmei) si costul in credite al cererilor publicate de acum
// inainte; preluarile existente isi pastreaza costul (snapshot). Salvarea cere o previzualizare
// reusita a exact acelorasi modificari.

const isBad = (value: string) => !/^\d{1,3}$/.test(value) || Number(value) > 100;

// cautare fara diacritice si fara majuscule
const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

function useErrorMessage() {
  const t = useTranslations('Admin.sizing');
  return (err: unknown) => {
    const code = err instanceof ApiError ? err.code : 'INTERNAL_ERROR';
    return t.has(`apiErrors.${code}`) ? t(`apiErrors.${code}`) : t('apiErrors.INTERNAL_ERROR');
  };
}

// Numele omenesti ale intrebarilor si optiunilor: cele din formular unde exista deja
// (camere, materiale, sisteme, buget), altfel textele paginii; null = ramane doar codul tehnic.
function useSizingLabels() {
  const t = useTranslations('Admin.sizing');
  const tc = useTranslations('Configurator');
  const tr = useTranslations('Requests');
  return {
    group: (key: string): string | null => (t.has(`groups.${key}.title`) ? t(`groups.${key}.title`) : null),
    groupHelp: (key: string): string | null => (t.has(`groups.${key}.help`) ? t(`groups.${key}.help`) : null),
    option: (key: string, option: string): string | null => {
      if (key === 'ROOM_TYPE' && tc.has(`rooms.type.${option}`)) return tc(`rooms.type.${option}`);
      if (key === 'MATERIAL' && tc.has(`common.materials.${option}.label`)) return tc(`common.materials.${option}.label`);
      if (key === 'SYSTEM' && tc.has(`common.systems.${option}.label`)) return tc(`common.systems.${option}.label`);
      if (key === 'BUDGET' && tr.has(`budget.${option}`)) return tr(`budget.${option}`);
      if (t.has(`options.${key}.${option}`)) return t(`options.${key}.${option}`);
      if (option === 'YES') return tc('common.boolean.yes');
      return null;
    },
  };
}

export default function AdminSizingPage() {
  const t = useTranslations('Admin');
  const labels = useSizingLabels();
  const weights = useSizingWeights();
  const preview = usePreviewSizing();
  const save = useUpdateSizingWeights();
  const errorMessage = useErrorMessage();
  // draft: id -> valoarea din input (text, ca sa permita campul gol in timpul editarii)
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [previewedKey, setPreviewedKey] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [query, setQuery] = useState('');

  const rows = useMemo(() => weights.data ?? [], [weights.data]);
  const groups = useMemo(() => {
    const map = new Map<string, SizingWeightDto[]>();
    for (const r of rows) map.set(r.key, [...(map.get(r.key) ?? []), r]);
    // serverul le da alfabetic; camera sau piesa e punctajul de baza, deci sta prima
    return [...map.entries()].sort(([a], [b]) => Number(b === 'ROOM_TYPE') - Number(a === 'ROOM_TYPE'));
  }, [rows]);

  const invalid = Object.values(draft).some(isBad);
  const changes = useMemo(
    () =>
      rows
        .filter((r) => draft[r.id] !== undefined && /^\d{1,3}$/.test(draft[r.id]) && Number(draft[r.id]) !== r.weight)
        .map((r) => ({ id: r.id, weight: Number(draft[r.id]) })),
    [rows, draft],
  );
  const changesKey = JSON.stringify(changes);
  const previewed = previewedKey === changesKey && preview.isSuccess;
  const canSave = changes.length > 0 && !invalid && previewed && !save.isPending;
  const dirty = Object.keys(draft).length > 0;

  const setWeight = (r: SizingWeightDto, next: string) =>
    setDraft((d) => {
      const copy = { ...d };
      if (next === String(r.weight)) delete copy[r.id];
      else copy[r.id] = next;
      return copy;
    });

  const runPreview = () => {
    const key = changesKey;
    preview.mutate(
      { changes },
      {
        onSuccess: () => setPreviewedKey(key),
        onError: (err) => {
          setPreviewedKey(null);
          toast.error(errorMessage(err));
        },
      },
    );
  };

  const runSave = () => {
    save.mutate(
      { changes },
      {
        onSuccess: () => {
          toast.success(t('sizing.saved'));
          setConfirm(false);
          setDraft({});
          setPreviewedKey(null);
          preview.reset();
        },
        onError: (err) => toast.error(errorMessage(err)),
      },
    );
  };

  const discardAll = () => {
    setDraft({});
    setPreviewedKey(null);
    preview.reset();
  };

  // filtrare pe client: dupa numele intrebarii / codul ei sau dupa numele / codul optiunii
  const q = norm(query.trim());
  const visibleGroups = groups
    .map(([key, items]) => {
      const title = labels.group(key);
      if (!q || norm(`${title ?? ''} ${key}`).includes(q)) return { key, title, items };
      return { key, title, items: items.filter((r) => norm(`${labels.option(key, r.option) ?? ''} ${r.option}`).includes(q)) };
    })
    .filter((g) => g.items.length > 0);

  const previewState: PreviewState = preview.isPending ? 'loading' : changes.length === 0 ? 'idle' : previewed ? 'ready' : 'stale';

  return (
    <>
      <PageHead title={t('sizing.title')} note={t('sizing.hint')} />
      <div className="adm-withside">
        <div className="adm-col">
          <SearchInput label={t('sizing.search')} value={query} onChange={(e) => setQuery(e.target.value)} />
          {weights.isLoading && <Loading rows={10} />}
          {weights.isError && <LoadFailed onRetry={() => void weights.refetch()}>{errorMessage(weights.error)}</LoadFailed>}

          {visibleGroups.map((g) => (
            <WeightGroup
              key={g.key}
              groupKey={g.key}
              title={g.title}
              help={labels.groupHelp(g.key)}
              items={g.items}
              draft={draft}
              disabled={save.isPending}
              optionLabel={(option) => labels.option(g.key, option)}
              onChange={setWeight}
            />
          ))}

          {weights.data && visibleGroups.length === 0 && (
            <Empty title={t('sizing.noMatch')}>{q && <Btn onClick={() => setQuery('')}>{t('sizing.clearSearch')}</Btn>}</Empty>
          )}
          {weights.data && <small>{t('sizing.rangeNote')}</small>}
        </div>

        <PreviewPanel state={previewState} data={preview.data} />
      </div>

      {/* OR-8a: volumul propus din raspunsuri langa scorul de azi (pentru pragurile din sprintul 16) */}
      <EstimateReport />

      {dirty && (
        <ActionBar
          title={changes.length === 0 ? t('sizing.noChanges') : t('sizing.dirty', { count: changes.length })}
          note={
            invalid
              ? t('sizing.invalidValues')
              : changes.length > 0
                ? previewed
                  ? t('sizing.previewMatches')
                  : t('sizing.previewRequired')
                : undefined
          }
        >
          <Btn variant="link" onClick={discardAll}>
            {t('sizing.discardAll')}
          </Btn>
          {/* salvarea cere o previzualizare reusita a exact acestor modificari */}
          <Btn variant={previewed ? 'link' : 'plain'} disabled={changes.length === 0 || invalid || preview.isPending} onClick={runPreview}>
            {preview.isPending ? t('sizing.previewing') : previewed ? t('sizing.previewAgain') : t('sizing.preview')}
          </Btn>
          <Btn disabled={!canSave} onClick={() => setConfirm(true)}>
            {t('sizing.savePoints')}
          </Btn>
        </ActionBar>
      )}

      <ConfirmDialog
        open={confirm}
        onClose={() => setConfirm(false)}
        title={t('sizing.confirmTitle')}
        description={t('sizing.confirmBody', { count: changes.length })}
        confirmLabel={t('sizing.save')}
        onConfirm={runSave}
        busy={save.isPending}
        disabled={!canSave}
      />
    </>
  );
}

// O intrebare din chestionar cu optiunile ei: numele din formular; codurile tehnice stau in
// tooltip (title) si in data-code. Ce nu are nume omenesc isi arata codul. Cautarea le gaseste
// in continuare si dupa cod.
function WeightGroup({
  groupKey,
  title,
  help,
  items,
  draft,
  disabled,
  optionLabel,
  onChange,
}: {
  groupKey: string;
  title: string | null;
  help: string | null;
  items: SizingWeightDto[];
  draft: Record<string, string>;
  disabled: boolean;
  optionLabel: (option: string) => string | null;
  onChange: (row: SizingWeightDto, next: string) => void;
}) {
  const t = useTranslations('Admin.sizing');
  const id = useId();
  return (
    <SettingsSection
      id={id}
      title={
        <span title={title ? groupKey : undefined} data-code={groupKey} className={title ? undefined : 'adm-mono'}>
          {title ?? groupKey}
        </span>
      }
      description={help}
    >
      <div className="adm-tight">
        {items.map((r) => {
          const value = draft[r.id] ?? String(r.weight);
          const changed = draft[r.id] !== undefined && draft[r.id] !== String(r.weight);
          const label = optionLabel(r.option);
          const inputId = `sz-${r.id}`;
          return (
            <ValueRow key={r.id} htmlFor={inputId} code={r.option} mono={!label} label={label ?? r.option} changed={changed}>
              <TextInput
                id={inputId}
                type="text"
                inputMode="numeric"
                autoComplete="off"
                maxLength={3}
                value={value}
                unit={t('pointsUnit')}
                invalid={isBad(value)}
                disabled={disabled}
                aria-describedby={`${inputId}-note`}
                onChange={(e) => onChange(r, e.target.value)}
              />
              <ValueNote id={`${inputId}-note`} was={changed ? `${r.weight} ${t('pointsUnit')}` : undefined} />
            </ValueRow>
          );
        })}
      </div>
    </SettingsSection>
  );
}
