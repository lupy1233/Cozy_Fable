'use client';

import {
  companyMemberInviteSchema,
  type CompanyDto,
  type CompanyMemberDto,
  type CompanyMemberInviteInput,
} from '@marketplace/shared';
import { Check, ChevronDown, Plus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useId, useState, type FormEvent } from 'react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useAddMember, useChangeMemberRole, useRemoveMember } from '@/hooks/use-company';
import { apiErrorKey } from '@/lib/error-messages';
import { FirmConfirm } from '../../_firm/firm-confirm';
import { FirmSection } from '../../_firm/section';
import { Badge, Btn, FormField, Notice, SelectInput, TextInput } from '../../admin/_ui';

// rolurile pe care le poate primi un membru (proprietarul nu se schimba de aici)
const ASSIGNABLE_ROLES: CompanyMemberInviteInput['role'][] = ['EMPLOYEE_MANAGED', 'EMPLOYEE_TRUSTED', 'MANAGER'];

const EMPTY_INVITE: CompanyMemberInviteInput = { email: '', role: 'EMPLOYEE_MANAGED' };

export function TeamSection({ company, canManage }: { company: CompanyDto; canManage: boolean }) {
  const t = useTranslations('Company');
  const add = useAddMember();
  const remove = useRemoveMember();
  const changeRole = useChangeMemberRole();
  const emailId = useId();
  const emailErrorId = useId();
  const helpId = useId();
  const [form, setForm] = useState<CompanyMemberInviteInput>(EMPTY_INVITE);
  const [emailInvalid, setEmailInvalid] = useState(false);
  // eliminarea cere confirmare; tinta ramane in stare si dupa inchidere
  const [target, setTarget] = useState<CompanyMemberDto | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const errorText = (err: unknown) => {
    const { key } = apiErrorKey(err);
    return t.has(key) ? t(key) : t('apiErrors.INTERNAL_ERROR');
  };
  // h1-1: e-mailul fara cont de firma → mesajul sta pe campul de e-mail (nu in alerta generala)
  const noCompanyAccount =
    !!add.error && apiErrorKey(add.error).key === 'apiErrors.MEMBER_NO_COMPANY_ACCOUNT';
  const emailHasError = emailInvalid || noCompanyAccount;

  const askRemove = (m: CompanyMemberDto) => {
    remove.reset();
    setTarget(m);
    setConfirmOpen(true);
  };

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (add.isPending) return;
    const parsed = companyMemberInviteSchema.safeParse({ ...form, email: form.email.trim() });
    if (!parsed.success) {
      setEmailInvalid(true);
      return;
    }
    setEmailInvalid(false);
    add.mutate(parsed.data, { onSuccess: () => setForm(EMPTY_INVITE) });
  };

  return (
    <FirmSection id="team" title={t('team')}>
      {changeRole.error && (
        <div className="adm-padded">
          <Notice tone="red" role="alert">
            {errorText(changeRole.error)}
          </Notice>
        </div>
      )}
      <ul className="adm-rows">
        {company.members.map((m) => (
          <li key={m.id} className="adm-row adm-wraprow">
            <div className="adm-grow">
              <b>{m.name}</b>
              <small>{m.email}</small>
            </div>
            <div className="adm-actions adm-end">
              {/* rolul nu e o stare: eticheta ramane neutra, doar proprietarul se distinge */}
              <Badge tone={m.role === 'OWNER' ? 'purple' : ''}>{t(`roleValue.${m.role}`)}</Badge>
              {canManage && m.role !== 'OWNER' && (
                <>
                  {/* schimbare rol: promovare/retrogradare fara stergere (PO overhaul) */}
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Btn disabled={changeRole.isPending} aria-label={t('changeRoleAria', { name: m.name })}>
                        {t('changeRole')} <ChevronDown size={16} />
                      </Btn>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent>
                      {ASSIGNABLE_ROLES.map((role) => (
                        <DropdownMenuItem key={role} disabled={role === m.role} onSelect={() => changeRole.mutate({ id: m.id, role })}>
                          <span className="flex-1">{t(`roleValue.${role}`)}</span>
                          {role === m.role && <Check aria-hidden />}
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuContent>
                  </DropdownMenu>
                  <Btn variant="dangerLink" aria-label={t('removeMemberAria', { name: m.name })} onClick={() => askRemove(m)}>
                    {t('removeMemberAction')}
                  </Btn>
                </>
              )}
            </div>
          </li>
        ))}
      </ul>

      {canManage && (
        <form noValidate onSubmit={submit} className="adm-formrow adm-stack">
          {/* h1-1: pasii, inainte de orice eroare — colegul isi face singur cont de firma */}
          <div id={helpId}>
            <p>{t('addMemberHelp.step1')}</p>
            <p>{t('addMemberHelp.step2')}</p>
          </div>
          <div className="adm-inlineform">
            <div className="adm-formfield">
              <label htmlFor={emailId}>{t('memberEmail')}</label>
              <TextInput
                id={emailId}
                type="email"
                inputMode="email"
                autoComplete="off"
                maxLength={254}
                value={form.email}
                invalid={emailHasError}
                aria-describedby={emailHasError ? `${emailErrorId} ${helpId}` : helpId}
                onChange={(e) => {
                  setForm({ ...form, email: e.target.value });
                  setEmailInvalid(false);
                  // mesajul „nu are cont de firma” tine de e-mailul vechi
                  if (noCompanyAccount) add.reset();
                }}
              />
            </div>
            <FormField label={t('memberRole')}>
              <SelectInput value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as CompanyMemberInviteInput['role'] })}>
                {ASSIGNABLE_ROLES.map((role) => (
                  <option key={role} value={role}>
                    {t(`roleValue.${role}`)}
                  </option>
                ))}
              </SelectInput>
            </FormField>
            <Btn type="submit" variant="primary" disabled={add.isPending}>
              <Plus size={16} /> {t('addMember')}
            </Btn>
          </div>
          {/* erorile stau pe rand propriu, ca butonul sa ramana aliniat cu campurile */}
          {emailHasError && (
            <small id={emailErrorId} role="alert" className="adm-error">
              {emailInvalid ? t('validation.invalidEmail') : t('apiErrors.MEMBER_NO_COMPANY_ACCOUNT')}
            </small>
          )}
          {add.error && !noCompanyAccount && (
            <Notice tone="red" role="alert">
              {errorText(add.error)}
            </Notice>
          )}
        </form>
      )}

      <FirmConfirm
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={t('removeMemberConfirm.title')}
        confirmLabel={t('removeMemberConfirm.confirm')}
        cancelLabel={t('cancel')}
        pendingLabel={t('removing')}
        pending={remove.isPending}
        error={remove.error ? errorText(remove.error) : null}
        tone="danger"
        onConfirm={() => {
          if (target) remove.mutate(target.id, { onSuccess: () => setConfirmOpen(false) });
        }}
      >
        {target && <p>{t('removeMemberConfirm.body', { name: target.name, email: target.email })}</p>}
      </FirmConfirm>
    </FirmSection>
  );
}
