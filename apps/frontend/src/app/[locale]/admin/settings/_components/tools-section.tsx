'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import type { AdminMailTestResultDto } from '@marketplace/shared';
import { toast } from '@/components/ui/toaster';
import { useMonitoringTestError, useSendTestEmail } from '@/hooks/use-admin';
import { ApiError } from '@/lib/api';
import { SENTRY_DSN } from '@/lib/monitoring';
import { Btn } from '../../_ui';
import { SettingsSection } from './setting-controls';

// Instrumente de test: nu schimba nicio setare, doar verifica e-mailul si trackerul de erori.
export function ToolsSection() {
  const t = useTranslations('Admin.settings.sections.tools');
  return (
    <SettingsSection id="tools" title={t('title')} description={t('description')}>
      <MailTest />
      <MonitoringTest />
    </SettingsSection>
  );
}

// Email de test (E-admin-platform-1): merge doar catre adresa adminului; arata expeditorul
// si adresa de raspuns ca adminul sa verifice configuratia slotului activ.
function MailTest() {
  const t = useTranslations('Admin.settings');
  const m = useSendTestEmail();
  const [result, setResult] = useState<AdminMailTestResultDto | null>(null);
  const send = () =>
    m.mutate(undefined, {
      onSuccess: (data) => {
        setResult(data);
        if (data.ok) toast.success(t('mailTestSent', { email: data.to }));
        else toast.error(t('mailTestFailed', { error: data.error ?? '' }));
      },
      onError: () => toast.error(t('saveError')),
    });
  return (
    <div className="adm-between adm-setting adm-wrap">
      <div className="adm-grow">
        <h3>{t('mailTitle')}</h3>
        <small>{t('mailHint')}</small>
        {result && (
          <>
            <small>{t('mailFrom', { from: result.from })}</small>
            <small>{result.replyTo ? t('mailReplyTo', { replyTo: result.replyTo }) : t('mailNoReplyTo')}</small>
          </>
        )}
      </div>
      <Btn onClick={send} disabled={m.isPending}>
        {t('mailTestButton')}
      </Btn>
    </div>
  );
}

// Tracker de erori (E-admin-platform-8): eroare de test pe server (500 capturat de filtru)
// si in browser (randare care arunca → ecranul error.tsx + raportare).
function MonitoringTest() {
  const t = useTranslations('Admin.settings');
  const m = useMonitoringTestError();
  const [crash, setCrash] = useState(false);
  const sendServer = () =>
    m.mutate(undefined, {
      // 500 e rezultatul asteptat; 429 (3/min) sau alt status = eroarea nu a pornit
      onError: (error) =>
        error instanceof ApiError && error.status === 500 ? toast.success(t('monitoringServerSent')) : toast.error(t('monitoringServerFailed')),
    });
  return (
    <div className="adm-between adm-setting adm-wrap">
      <div className="adm-grow">
        <h3>{t('monitoringTitle')}</h3>
        <small>{t('monitoringHint')}</small>
        {!SENTRY_DSN && <small>{t('monitoringClientDisabled')}</small>}
      </div>
      <div className="adm-flex adm-wrap">
        <Btn onClick={sendServer} disabled={m.isPending}>
          {t('monitoringServerButton')}
        </Btn>
        <Btn onClick={() => setCrash(true)}>{t('monitoringClientButton')}</Btn>
      </div>
      {crash && <CrashNow />}
    </div>
  );
}

function CrashNow(): never {
  throw new Error('monitoring client test');
}
