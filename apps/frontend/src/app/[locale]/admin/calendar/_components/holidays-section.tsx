'use client';

import type { CalendarHolidayDto } from '@marketplace/shared';
import { useTranslations } from 'next-intl';
import { useState, type FormEvent } from 'react';
import { toast } from '@/components/ui/toaster';
import { useCreateHoliday, useDeleteHoliday, useUpdateHoliday } from '@/hooks/use-admin';
import { Btn, Card, ConfirmDialog, DataTable, FormField, Head, SelectInput, TextInput } from '../../_ui';
import { useCalendarError, useCalendarFormat } from './calendar-utils';

// Sarbatorile mobile si puntile anului ales: tabel (tip schimbat pe loc, stergere cu confirmare)
// si formularul de adaugare. Sarbatorile fixe vin automat si nu apar aici.
export function HolidaysSection({ holidays, today }: { holidays: CalendarHolidayDto[]; today: string }) {
  const t = useTranslations('Admin.calendar');
  const fmt = useCalendarFormat();
  const errorMessage = useCalendarError();
  const update = useUpdateHoliday();
  const remove = useDeleteHoliday();
  // ramane setat in animatia de inchidere, ca textul sa nu dispara
  const [removing, setRemoving] = useState<CalendarHolidayDto | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  return (
    <>
      <section aria-labelledby="calendar-overrides-title">
        <h2 id="calendar-overrides-title" className="adm-tabletitle">
          {t('overridesTitle')}
        </h2>
        <DataTable
          compact
          label={t('overridesTitle')}
          columns={[{ label: t('date') }, { label: t('name') }, { label: t('type') }, { label: t('actions') }]}
          rows={holidays.map((h) => ({
            id: h.id,
            cells: [
              fmt.full(h.date),
              <b key="name">{h.name}</b>,
              <SelectInput
                key="type"
                aria-label={t('typeFor', { name: h.name })}
                value={h.isWorkingDay ? 'working' : 'holiday'}
                disabled={update.isPending && update.variables?.id === h.id}
                onChange={(e) =>
                  update.mutate(
                    { id: h.id, isWorkingDay: e.target.value === 'working' },
                    { onSuccess: () => toast.success(t('saved')), onError: (err) => toast.error(errorMessage(err)) },
                  )
                }
              >
                <option value="holiday">{t('typeHoliday')}</option>
                <option value="working">{t('typeWorking')}</option>
              </SelectInput>,
              <Btn
                key="remove"
                variant="dangerLink"
                aria-label={`${t('remove')} — ${h.name}`}
                disabled={remove.isPending}
                onClick={() => {
                  setRemoving(h);
                  setConfirmOpen(true);
                }}
              >
                {t('removeAction')}
              </Btn>,
            ],
          }))}
          empty={<p>{t('empty')}</p>}
        />
      </section>
      <AddHolidayForm today={today} />
      <ConfirmDialog
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        title={t('remove')}
        description={removing && t('confirmRemove', { date: fmt.full(removing.date), name: removing.name })}
        confirmLabel={t('remove')}
        danger
        busy={remove.isPending}
        onConfirm={() =>
          removing &&
          remove.mutate(removing.id, {
            onSuccess: () => {
              setConfirmOpen(false);
              toast.success(t('removed'));
            },
            onError: (err) => toast.error(errorMessage(err)),
          })
        }
      />
    </>
  );
}

function AddHolidayForm({ today }: { today: string }) {
  const t = useTranslations('Admin.calendar');
  const errorMessage = useCalendarError();
  const create = useCreateHoliday();
  const [date, setDate] = useState('');
  const [name, setName] = useState('');
  const [type, setType] = useState<'holiday' | 'working'>('holiday');
  const maxDate = `${Number(today.slice(0, 4)) + 5}-12-31`;
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(date) && name.trim().length >= 2;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    create.mutate(
      { date, name: name.trim(), isWorkingDay: type === 'working' },
      {
        onSuccess: () => {
          toast.success(t('saved'));
          setDate('');
          setName('');
          setType('holiday');
        },
        onError: (err) => toast.error(errorMessage(err)),
      },
    );
  };

  return (
    <Card aria-labelledby="calendar-add-title">
      <Head id="calendar-add-title" title={t('addTitle')} />
      <form onSubmit={submit} className="adm-padded adm-stack">
        <div className="adm-formgrid">
          <FormField label={t('date')}>
            <TextInput type="date" required min={today} max={maxDate} value={date} onChange={(e) => setDate(e.target.value)} />
          </FormField>
          <FormField label={t('type')}>
            <SelectInput value={type} onChange={(e) => setType(e.target.value as 'holiday' | 'working')}>
              <option value="holiday">{t('typeHoliday')}</option>
              <option value="working">{t('typeWorking')}</option>
            </SelectInput>
          </FormField>
        </div>
        <FormField label={t('name')}>
          <TextInput required minLength={2} maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
        </FormField>
        <div className="adm-actions adm-end">
          <Btn type="submit" variant="primary" disabled={!valid || create.isPending}>
            {t('add')}
          </Btn>
        </div>
      </form>
    </Card>
  );
}
