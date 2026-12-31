'use client';

import { useId } from 'react';
import { useTranslations } from 'next-intl';
import type { AdminCreditPackage, AdminThreshold } from '@/hooks/use-admin';
import { CheckField, TextInput } from '../../_ui';
import { ValueNote, ValueRow } from './setting-controls';
import { FIELD, boolValue, textValue, useSettingText, useSettingsDraft } from './settings-drafts';

// Un camp numeric cu eticheta lui, legat de valorile de lucru ale paginii.
export function DraftNumber({
  field,
  server,
  label,
  unit,
  placeholder,
  saved = `${server} ${unit}`,
}: {
  field: string;
  server: string;
  label: string;
  unit: string;
  placeholder?: string;
  /** valoarea de pe server, in cuvinte (sub camp, cat timp modificarea nu e salvata) */
  saved?: string;
}) {
  const id = useId();
  const { drafts, setField, problems, busy } = useSettingsDraft();
  const raw = textValue(drafts, field, server);
  const changed = raw.trim() !== server;
  return (
    <div>
      <label htmlFor={id}>{label}</label>
      <TextInput
        id={id}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        placeholder={placeholder}
        value={raw}
        unit={unit}
        changed={changed}
        invalid={!!problems[field]}
        disabled={busy}
        aria-describedby={`${id}-note`}
        onChange={(e) => setField(field, e.target.value, server)}
      />
      <ValueNote id={`${id}-note`} error={problems[field]} was={changed ? (server === '' ? (placeholder ?? '') : saved) : undefined} />
    </div>
  );
}

// Pachet de credite: cate credite, la ce pret (fara TVA) si daca se mai vinde.
export function PackageFields({ pkg }: { pkg: AdminCreditPackage }) {
  const t = useTranslations('Admin.settings');
  const text = useSettingText();
  const { drafts, setField, failures, busy } = useSettingsDraft();
  const activeField = FIELD.pkg(pkg.id, 'isActive');
  return (
    <fieldset className="adm-fieldset">
      <legend>{t('packageTitle', { credits: pkg.credits })}</legend>
      <div className="adm-formgrid">
        <DraftNumber field={FIELD.pkg(pkg.id, 'credits')} server={String(pkg.credits)} label={t('fields.packageCredits')} unit={text.unit('credits')} />
        <DraftNumber field={FIELD.pkg(pkg.id, 'priceRon')} server={String(pkg.priceRon)} label={t('fields.packagePrice')} unit={text.unit('ron')} />
      </div>
      <CheckField
        label={t('packs.active')}
        disabled={busy}
        checked={boolValue(drafts, activeField, pkg.isActive)}
        onChange={(e) => setField(activeField, e.target.checked, pkg.isActive)}
      />
      {failures[`package.${pkg.id}`] && (
        <small role="alert" className="adm-error">
          {failures[`package.${pkg.id}`]}
        </small>
      )}
    </fieldset>
  );
}

// Prag de marime: intervalul de scor care da marimea S / M / L (deci termenul firmei).
export function ThresholdRow({ threshold }: { threshold: AdminThreshold }) {
  const t = useTranslations('Admin.settings');
  const tr = useTranslations('Requests');
  const text = useSettingText();
  const { failures } = useSettingsDraft();
  const known = tr.has(`sizeValue.${threshold.size}`);
  return (
    <ValueRow
      wide
      code={threshold.size}
      mono={!known}
      label={known ? tr(`sizeValue.${threshold.size}`) : threshold.size}
      help={
        failures[`threshold.${threshold.id}`] && (
          <span role="alert" className="adm-error">
            {failures[`threshold.${threshold.id}`]}
          </span>
        )
      }
    >
      <div className="adm-twofields">
        <DraftNumber
          field={FIELD.threshold(threshold.id, 'minScore')}
          server={String(threshold.minScore)}
          label={t('fields.thresholdMin')}
          unit={text.unit('points')}
        />
        {/* gol = fara limita superioara (pragul LARGE are maxScore null) */}
        <DraftNumber
          field={FIELD.threshold(threshold.id, 'maxScore')}
          server={threshold.maxScore === null ? '' : String(threshold.maxScore)}
          label={t('fields.thresholdMax')}
          unit={text.unit('points')}
          placeholder={t('noMax')}
        />
      </div>
    </ValueRow>
  );
}
