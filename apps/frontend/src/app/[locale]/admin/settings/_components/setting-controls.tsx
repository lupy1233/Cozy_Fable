'use client';

import { useId, type ReactNode } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import type { PenaltyRuleDto } from '@marketplace/shared';
import { useAdminPlans } from '@/hooks/use-admin';
import { planDisplayName } from '@/lib/plan-label';
import { cn } from '@/lib/utils';
import { Card, Head, SelectInput, SwitchInput, TextInput } from '../../_ui';
import { settingDef } from './setting-catalog';
import { useSettingValue } from './setting-value';
import { settingAnchor } from './settings-themes';
import { FIELD, boolValue, normalizeSetting, textValue, useSettingText, useSettingsDraft } from './settings-drafts';

// Sectiunea unei teme: un card cu titlu si explicatie scurta, apoi randurile setarilor.
export function SettingsSection({ id, title, description, children }: { id: string; title: ReactNode; description?: ReactNode; children: ReactNode }) {
  const titleId = `${id}-title`;
  return (
    <Card id={id} aria-labelledby={titleId} className="adm-anchor">
      <Head id={titleId} title={title} />
      {description && <p className="adm-cardnote">{description}</p>}
      {children}
    </Card>
  );
}

// Randul unei valori: nume si explicatie in stanga, controlul in dreapta, nota dedesubt. Aceeasi
// asezare pentru setari, reguli, pachete si praguri. Chihlimbar = modificat si nesalvat.
export function ValueRow({
  id,
  htmlFor,
  code,
  mono,
  label,
  help,
  changed,
  wide,
  children,
}: {
  id?: string;
  htmlFor?: string;
  /** cheia tehnica: in tooltip si in data-code, nu sub nume */
  code?: string;
  mono?: boolean;
  label: ReactNode;
  help?: ReactNode;
  changed?: boolean;
  /** control lat (lista, text, doua campuri pe acelasi rand) */
  wide?: boolean;
  children: ReactNode;
}) {
  const text = { title: mono ? undefined : code, 'data-code': code, className: mono ? 'adm-mono' : undefined };
  return (
    <div id={id} className={cn('adm-between adm-setting', id && 'adm-anchor', changed && 'adm-changed')}>
      <div>
        {htmlFor ? (
          <label htmlFor={htmlFor} {...text}>
            {label}
          </label>
        ) : (
          <b {...text}>{label}</b>
        )}
        {help && <small>{help}</small>}
      </div>
      <div className={cn('adm-control', wide && 'adm-wide')}>{children}</div>
    </div>
  );
}

// Nota de sub un control: greseala (rosu) sau valoarea dinainte (chihlimbar).
export function ValueNote({ id, error, was }: { id?: string; error?: string; was?: string }) {
  const t = useTranslations('Admin.settings');
  return (
    <span id={id} className="adm-note" aria-live="polite">
      {error ? <span className="adm-error">{error}</span> : was !== undefined ? t('was', { value: was }) : null}
    </span>
  );
}

interface ChoiceOption {
  value: string;
  label: string;
}

// Optiunile unei setari cu lista inchisa; valoarea salvata ramane in lista chiar daca nu mai e permisa.
function withSaved(options: ChoiceOption[], server: string, shown: string): ChoiceOption[] {
  return options.some((o) => o.value === server) ? options : [{ value: server, label: shown }, ...options];
}

// Tot ce tine de o setare de sistem: valoarea de lucru, problema, eticheta, nota si controlul
// potrivit (numar, comutator, lista, plan, text). Folosit si pe randul din pagina, si in dialoguri.
function useSettingControl(settingKey: string, server: string) {
  const { drafts, setField, problems, failures, busy } = useSettingsDraft();
  const plans = useAdminPlans();
  const locale = useLocale();
  const { text, shown } = useSettingValue(plans.data);
  const def = settingDef(settingKey);
  const spec = def?.spec;
  const controlId = useId();
  const noteId = `${controlId}-note`;

  const field = FIELD.setting(settingKey);
  const raw = textValue(drafts, field, server);
  const changed = normalizeSetting(def, raw) !== server;
  const error = problems[field] ?? failures[field];
  const label = text.label(settingKey);
  const set = (value: string) => setField(field, value, server);
  const shared = { disabled: busy, 'aria-describedby': noteId };

  const choice = (options: ChoiceOption[]) => (
    <SelectInput id={controlId} value={raw} invalid={!!error} onChange={(e) => set(e.target.value)} {...shared}>
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </SelectInput>
  );
  const typed = (props: { unit?: string; inputMode: 'numeric' | 'decimal' | 'text' | 'email' }, value = raw) => (
    <TextInput
      id={controlId}
      type="text"
      autoComplete="off"
      spellCheck={false}
      invalid={!!error}
      value={value}
      onChange={(e) => set(e.target.value)}
      {...shared}
      {...props}
    />
  );

  const render = (): ReactNode => {
    switch (spec?.kind) {
      case 'int':
        return typed({ unit: text.unit(spec.unit), inputMode: 'numeric' });
      case 'decimal':
        // in romana zecimalele se scriu cu virgula; la salvare pleaca tot cu punct
        return typed({ unit: text.unit(spec.unit), inputMode: 'decimal' }, locale === 'ro' ? raw.replace('.', ',') : raw);
      case 'bool': {
        const on = raw === 'true';
        return (
          <div className="adm-switchline">
            <span>{text.onOff(on)}</span>
            <SwitchInput checked={on} onChange={(v) => set(v ? 'true' : 'false')} aria-label={label} {...shared} />
          </div>
        );
      }
      case 'enum':
        return choice(
          withSaved(
            spec.options.map((o) => ({ value: o, label: text.option(settingKey, o) })),
            server,
            shown(settingKey, server),
          ),
        );
      case 'plan': {
        // „Planul din perioada de proba”: se alege dintre planurile active (serverul accepta doar codul
        // unui plan activ). Fara lista planurilor, codul se scrie de mana.
        if (!plans.data) return typed({ inputMode: 'text' });
        const active = plans.data
          .filter((p) => p.isActive)
          .map((p) => {
            const name = planDisplayName(p, locale);
            return { value: p.code, label: name === p.code ? p.code : `${name} (${p.code})` };
          });
        return choice(withSaved(withSaved(active, server, text.shown(server)), raw, text.shown(raw)));
      }
      default:
        return typed({ inputMode: spec?.kind === 'email' ? 'email' : 'text' });
    }
  };

  return {
    control: render(),
    controlId,
    label,
    help: text.help(settingKey),
    named: text.hasLabel(settingKey),
    isSwitch: spec?.kind === 'bool',
    // lista, adresa de e-mail si cheia necunoscuta au nevoie de mai mult loc decat un numar
    isWide: spec?.kind === 'enum' || spec?.kind === 'plan' || spec?.kind === 'email' || spec === undefined,
    changed,
    note: <ValueNote id={noteId} error={error} was={changed ? shown(settingKey, server) : undefined} />,
  };
}

// Randul unei setari de sistem; ancora #s-<cheie> vine din cautare si din tabloul de bord.
export function SettingRow({ settingKey, server }: { settingKey: string; server: string }) {
  const s = useSettingControl(settingKey, server);
  return (
    <ValueRow
      id={settingAnchor(settingKey)}
      htmlFor={s.isSwitch ? undefined : s.controlId}
      code={settingKey}
      mono={!s.named}
      label={s.label}
      help={s.help}
      changed={s.changed}
      wide={s.isWide}
    >
      {s.control}
      {s.note}
    </ValueRow>
  );
}

// Aceeasi setare intr-un dialog: eticheta deasupra, controlul pe toata latimea.
export function SettingField({ settingKey, server }: { settingKey: string; server: string }) {
  const s = useSettingControl(settingKey, server);
  return (
    <div className={s.changed ? 'adm-changed' : undefined}>
      {s.isSwitch ? <b>{s.label}</b> : <label htmlFor={s.controlId}>{s.label}</label>}
      {s.control}
      {s.note}
      {s.help && <small>{s.help}</small>}
    </div>
  );
}

// Randul unei reguli de penalizare: punctele + daca regula e activa.
export function PenaltyRuleRow({ rule }: { rule: PenaltyRuleDto }) {
  const t = useTranslations('Admin.settings');
  const tp = useTranslations('Penalties');
  const { drafts, setField, problems, failures, busy } = useSettingsDraft();
  const text = useSettingText();
  const controlId = useId();
  const noteId = `${controlId}-note`;

  const pointsField = FIELD.rule(rule.id, 'points');
  const activeField = FIELD.rule(rule.id, 'isActive');
  const points = textValue(drafts, pointsField, String(rule.points));
  const active = boolValue(drafts, activeField, rule.isActive);
  const pointsChanged = points.trim() !== String(rule.points);
  const known = tp.has(`rule.${rule.ruleKey}`);
  const label = known ? tp(`rule.${rule.ruleKey}`) : rule.ruleKey;

  return (
    <ValueRow
      htmlFor={controlId}
      code={rule.ruleKey}
      mono={!known}
      label={label}
      help={t.has(`rules.${rule.ruleKey}`) ? t(`rules.${rule.ruleKey}`) : undefined}
    >
      <TextInput
        id={controlId}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        value={points}
        unit={text.unit('points')}
        changed={pointsChanged}
        invalid={!!problems[pointsField]}
        disabled={busy}
        aria-describedby={noteId}
        onChange={(e) => setField(pointsField, e.target.value, String(rule.points))}
      />
      <ValueNote
        id={noteId}
        error={problems[pointsField] ?? failures[`rule.${rule.id}`]}
        was={pointsChanged ? `${rule.points} ${text.unit('points')}` : undefined}
      />
      <div className={cn('adm-switchline', active !== rule.isActive && 'adm-warntext')}>
        <span>{active ? t('ruleActive') : t('ruleInactive')}</span>
        <SwitchInput checked={active} onChange={(v) => setField(activeField, v, rule.isActive)} aria-label={`${t('ruleActive')}: ${label}`} disabled={busy} />
      </div>
    </ValueRow>
  );
}
