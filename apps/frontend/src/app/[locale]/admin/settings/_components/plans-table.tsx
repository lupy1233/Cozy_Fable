'use client';

import { Check, Gem, Minus, Pencil } from 'lucide-react';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { useId, useState, type ReactNode } from 'react';
import type { AdminPlan } from '@/hooks/use-admin';
import { planDisplayName } from '@/lib/plan-label';
import { cn } from '@/lib/utils';
import { Badge, CheckField, TextInput, Tile, type Tone } from '../../_ui';
import { DraftDialog } from './draft-dialog';
import { ValueNote } from './setting-controls';
import { FIELD, boolValue, textValue, useSettingText, useSettingsDraft, type PlanProp } from './settings-drafts';
import type { SettingsData } from './use-pending-ops';

// Planurile unul langa altul: un rand pe ce primeste firma, o coloana pe plan. Orice valoare e un
// buton: Da / Nu se schimba pe loc, numerele si numele intr-un dialog mic. Aceleasi campuri de lucru
// (FIELD.plan) ca inainte, deci verificarea, salvarea si bara de jos nu se schimba.
type TextProp = 'nameRo' | 'nameEn' | 'priceRon' | 'includedCredits' | 'aiLimit' | 'chat3dLimit';
type ToggleProp = 'access' | 'isActive' | 'quoting' | 'aiReads' | 'chat3d' | 'portfolio' | 'brandedForm';

function serverText(plan: AdminPlan, prop: TextProp): string {
  switch (prop) {
    case 'nameRo':
      return plan.nameRo ?? '';
    case 'nameEn':
      return plan.nameEn ?? '';
    case 'priceRon':
      return String(plan.priceRon);
    case 'includedCredits':
      return String(plan.includedCredits);
    case 'aiLimit':
      return String(plan.features.AI_SKETCH_READS.limit ?? 0);
    case 'chat3dLimit':
      return String(plan.features.AI_3D_CHAT.limit ?? 0);
  }
}

function serverToggle(plan: AdminPlan, prop: ToggleProp): boolean {
  switch (prop) {
    case 'access':
      return plan.features.MARKETPLACE_ACCESS.enabled;
    case 'isActive':
      return plan.isActive;
    case 'quoting':
      return plan.features.QUOTING_TOOL.enabled;
    case 'aiReads':
      return plan.features.AI_SKETCH_READS.enabled;
    case 'chat3d':
      return plan.features.AI_3D_CHAT.enabled;
    case 'portfolio':
      return plan.features.PORTFOLIO_INSPIRATION.enabled;
    case 'brandedForm':
      return plan.features.BRANDED_REQUEST_FORM.enabled;
  }
}

type Row =
  | { id: 'priceRon' | 'includedCredits'; kind: 'number'; note: true }
  | { id: ToggleProp; kind: 'toggle' }
  | { id: 'aiReads' | 'chat3d'; kind: 'metered'; limit: 'aiLimit' | 'chat3dLimit' };

const ROWS: readonly Row[] = [
  { id: 'priceRon', kind: 'number', note: true },
  { id: 'includedCredits', kind: 'number', note: true },
  { id: 'access', kind: 'toggle' },
  { id: 'quoting', kind: 'toggle' },
  { id: 'aiReads', kind: 'metered', limit: 'aiLimit' },
  { id: 'chat3d', kind: 'metered', limit: 'chat3dLimit' },
  { id: 'portfolio', kind: 'toggle' },
  { id: 'brandedForm', kind: 'toggle' },
  { id: 'isActive', kind: 'toggle' },
];

// culoarea pictogramei dupa codul planului; un plan nou primeste albastru
const GEM: Record<string, Tone> = { SILVER: 'silver', GOLD: 'orange', PLATINUM: 'green' };

type Editing = { plan: AdminPlan; row: 'names' | 'priceRon' | 'includedCredits' | 'aiReads' | 'chat3d' };

export function PlansTable({ plans, data }: { plans: AdminPlan[]; data: SettingsData }) {
  const t = useTranslations('Admin.settings');
  const locale = useLocale();
  const format = useFormatter();
  const { drafts, setField, problems, failures, busy } = useSettingsDraft();
  const [shownId, setShownId] = useState<string | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  // pe telefon se vede un singur plan; pe ecrane mari coloana lui e doar usor colorata
  const chosen = plans.find((p) => p.id === shownId) ?? plans[0];

  const text = (plan: AdminPlan, prop: TextProp) => textValue(drafts, FIELD.plan(plan.id, prop), serverText(plan, prop)).trim();
  const on = (plan: AdminPlan, prop: ToggleProp) => boolValue(drafts, FIELD.plan(plan.id, prop), serverToggle(plan, prop));
  const number = (raw: string) => (raw !== '' && Number.isFinite(Number(raw)) ? format.number(Number(raw)) : raw || '—');
  // numele de lucru, ca antetul sa arate schimbarea inainte de salvare
  const nameOf = (plan: AdminPlan) =>
    planDisplayName({ ...plan, nameRo: text(plan, 'nameRo') || null, nameEn: text(plan, 'nameEn') || null }, locale);

  // ce scrie intr-o celula, din valorile de lucru sau din cele salvate
  const cell = (plan: AdminPlan, row: Row, saved: boolean): { words: string; view: ReactNode; tone?: 'yes' | 'muted' } => {
    const str = (p: TextProp) => (saved ? serverText(plan, p) : text(plan, p));
    const flag = (p: ToggleProp) => (saved ? serverToggle(plan, p) : on(plan, p));
    if (row.kind === 'number') {
      const n = number(str(row.id));
      const words = row.id === 'priceRon' ? `${n} ${t('units.ron')}` : n;
      return { words, view: words };
    }
    const enabled = flag(row.id);
    if (row.kind === 'metered') {
      if (!enabled)
        return {
          words: t('plansTable.stopped'),
          view: (
            <>
              <Minus size={16} />
              {t('plansTable.stopped')}
            </>
          ),
        };
      const words = `${number(str(row.limit))} ${t('fields.perMonth')}`;
      return { words, view: words };
    }
    const tone = enabled ? 'yes' : 'muted';
    if (row.id === 'isActive') {
      const words = t(enabled ? 'plansTable.active' : 'plansTable.inactive');
      return {
        words,
        tone,
        view: (
          <Badge tone={enabled ? 'green' : ''} dot={enabled}>
            {words}
          </Badge>
        ),
      };
    }
    const words = t(enabled ? 'plansTable.yes' : 'plansTable.no');
    return {
      words,
      tone,
      view: (
        <>
          {enabled ? <Check size={17} /> : <Minus size={16} />}
          {words}
        </>
      ),
    };
  };

  const fieldsOf = (plan: AdminPlan, row: Row): string[] =>
    (row.kind === 'metered' ? [row.id, row.limit] : [row.id]).map((prop) => FIELD.plan(plan.id, prop as PlanProp));

  return (
    <>
      {plans.length > 0 && (
        <div className="adm-picker" role="group" aria-label={t('plansTable.shown')}>
          {plans.map((p) => (
            <button
              key={p.id}
              type="button"
              aria-pressed={p.id === chosen.id}
              className={cn('adm-tag', p.id === chosen.id && 'adm-selected')}
              onClick={() => setShownId(p.id)}
            >
              {nameOf(p)}
            </button>
          ))}
        </div>
      )}
      {plans.map((p) =>
        failures[`plan.${p.id}`] ? (
          <small key={p.id} role="alert" className="adm-error">
            {nameOf(p)}: {failures[`plan.${p.id}`]}
          </small>
        ) : null,
      )}
      <div className="adm-card adm-tablebox" tabIndex={0} role="region" aria-label={t('plansTable.compare')}>
        <table className="adm-table adm-plans" style={{ minWidth: Math.max(620, plans.length * 156 + 148) }}>
          <thead>
            <tr>
              <th scope="col">{t('plansTable.feature')}</th>
              {plans.map((p) => (
                <th key={p.id} scope="col" className={p.id === chosen.id ? 'adm-chosen' : undefined}>
                  <button
                    type="button"
                    className="adm-flex"
                    title={p.code}
                    disabled={busy}
                    onClick={() => {
                      setShownId(p.id);
                      setEditing({ plan: p, row: 'names' });
                    }}
                  >
                    <Tile icon={Gem} tone={GEM[p.code] ?? 'blue'} />
                    <b>{nameOf(p)}</b>
                    <Pencil size={13} />
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {ROWS.map((row) => (
              <tr key={row.id}>
                <th scope="row">
                  {t(`plansTable.rows.${row.id}`)}
                  {row.kind === 'number' && <small>{t(`plansTable.notes.${row.id}`)}</small>}
                </th>
                {plans.map((p) => {
                  const fields = fieldsOf(p, row);
                  const changed = fields.some((f) => f in drafts);
                  const problem = fields.map((f) => problems[f]).find(Boolean);
                  const now = cell(p, row, false);
                  return (
                    <td key={p.id} className={p.id === chosen.id ? 'adm-chosen' : undefined}>
                      <button
                        type="button"
                        className={cn('adm-cell', changed && 'adm-changed', now.tone && `adm-${now.tone}`)}
                        aria-label={`${nameOf(p)} · ${t(`plansTable.rows.${row.id}`)} · ${now.words}`}
                        aria-pressed={row.kind === 'toggle' ? on(p, row.id) : undefined}
                        disabled={busy}
                        onFocus={() => setShownId(p.id)}
                        onClick={() =>
                          row.kind === 'toggle'
                            ? setField(FIELD.plan(p.id, row.id), !on(p, row.id), serverToggle(p, row.id))
                            : setEditing({ plan: p, row: row.id })
                        }
                      >
                        {now.view}
                        <span className="adm-pen">
                          <Pencil size={14} />
                        </span>
                      </button>
                      {(changed || problem) && <ValueNote error={problem} was={cell(p, row, true).words} />}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <DraftDialog
        open={!!editing}
        onClose={() => setEditing(null)}
        data={data}
        title={editing ? `${t(editing.row === 'names' ? 'plansTable.names' : `plansTable.rows.${editing.row}`)} · ${nameOf(editing.plan)}` : ''}
        hint={editing && t(`plansTable.hints.${editing.row}`)}
      >
        {editing && <PlanFields {...editing} />}
      </DraftDialog>
    </>
  );
}

// Campurile din dialog: numele (RO, EN), un numar, sau comutatorul si limita unei functii contorizate.
function PlanFields({ plan, row }: Editing) {
  const t = useTranslations('Admin.settings');
  const text = useSettingText();
  const { drafts, setField } = useSettingsDraft();
  if (row === 'names')
    return (
      <>
        <PlanInput plan={plan} prop="nameRo" label={t('fields.nameRo')} words />
        <PlanInput plan={plan} prop="nameEn" label={t('fields.nameEn')} words />
      </>
    );
  if (row === 'priceRon') return <PlanInput plan={plan} prop="priceRon" label={t('fields.planPrice')} unit={text.unit('ron')} />;
  if (row === 'includedCredits')
    return <PlanInput plan={plan} prop="includedCredits" label={t('fields.planCredits')} unit={text.unit('credits')} />;
  const saved = serverToggle(plan, row);
  const limit = row === 'aiReads' ? ('aiLimit' as const) : ('chat3dLimit' as const);
  return (
    <>
      <CheckField
        label={t('plansTable.enabled')}
        checked={boolValue(drafts, FIELD.plan(plan.id, row), saved)}
        onChange={(e) => setField(FIELD.plan(plan.id, row), e.target.checked, saved)}
      />
      <PlanInput
        plan={plan}
        prop={limit}
        label={t(row === 'aiReads' ? 'fields.aiSketchReadsLimit' : 'fields.ai3dChatLimit')}
        unit={t('fields.perMonth')}
      />
    </>
  );
}

function PlanInput({ plan, prop, label, unit, words }: { plan: AdminPlan; prop: TextProp; label: string; unit?: string; words?: boolean }) {
  const { drafts, setField, problems, busy } = useSettingsDraft();
  const { shown } = useSettingText();
  const id = useId();
  const field = FIELD.plan(plan.id, prop);
  const server = serverText(plan, prop);
  const raw = textValue(drafts, field, server);
  const changed = (words ? raw : raw.trim()) !== server;
  return (
    <div>
      <label htmlFor={id}>{label}</label>
      <TextInput
        id={id}
        type="text"
        inputMode={words ? 'text' : 'numeric'}
        maxLength={words ? 60 : undefined}
        autoComplete="off"
        value={raw}
        unit={unit}
        changed={changed}
        invalid={!!problems[field]}
        disabled={busy}
        aria-describedby={`${id}-note`}
        onChange={(e) => setField(field, e.target.value, server)}
      />
      <ValueNote id={`${id}-note`} error={problems[field]} was={changed ? shown(server) : undefined} />
    </div>
  );
}
