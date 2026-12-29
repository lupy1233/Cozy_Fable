'use client';

import { Send } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { markDraftContinue } from '@/components/configurator/draft-continue';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetFooter, SheetHeader } from '@/components/ui/sheet';
import { toast } from '@/components/ui/toaster';
import { useRouter } from '@/i18n/routing';
import { useConfiguratorStore } from '@/stores/configurator-store';
import { useStudioStore } from '@/stores/studio-store';
import { sendsSampleFurniture } from './sample-room';
import { useStudioView } from './studio-view';

/* Studio → cerere: mobila desenata intra in formular. Mobila model, neatinsa, nu pleaca pe tacute: firmele ar primi un living pe care
   nu l-a dorit nimeni. O fereastra mica intreaba, o singura data; daca s-a schimbat ceva la mobila, camera e a omului si pleaca direct. */

/** `count` = cate piese pleaca; `onOwnRoom` = omul renunta la mobila model si incepe cu camera lui */
export function SendToRequestButton({ count, onOwnRoom }: { count: number; onOwnRoom: () => void }) {
  const t = useTranslations('Studio');
  const router = useRouter();
  const [asking, setAsking] = useState(false);

  const send = () => {
    const cfg = useConfiguratorStore.getState();
    const result = cfg.transferStudio(useStudioStore.getState().snapshot());
    if (!result.ok) { toast.error(t(`house.transferErrors.${result.error}`)); return; }
    if (cfg.startMode == null) cfg.setStartMode('STANDARD');
    useConfiguratorStore.getState().setPhase('cart');
    toast.success(t('toastSent', { count: result.count }));
    // mobila tocmai a plecat in cerere: „continui sau incepi alta?” ar sterge-o dintr-o apasare. In cos se vad toate camerele
    markDraftContinue();
    router.push('/requests/new');
  };
  const press = () => {
    if (!useStudioView.getState().sampleAgreed && sendsSampleFurniture(useStudioStore.getState().snapshot())) setAsking(true);
    else send();
  };

  return (
    <>
      {/* singura actiune principala a studioului */}
      <Button variant="walnut" aria-label={t('sendToRequest')} title={t('sendToRequest')} onClick={press} className="h-11 min-w-11 px-2 max-sm:gap-1.5 sm:h-10 sm:px-4">
        {/* pe telefon un cuvant, nu o iconita; sub 360 px incape doar iconita */}
        <Send aria-hidden className="h-4 w-4 max-sm:min-[360px]:hidden" />
        <span className="hidden max-sm:min-[360px]:inline">{t('sendShort')}</span>
        <span className="hidden md:inline">{t('sendToRequest')}</span>
        {count > 0 && (
          <span className="rounded-full bg-on-walnut px-1.5 text-xs font-semibold leading-5 tabular-nums text-walnut-deep max-[359px]:hidden">
            {count}
          </span>
        )}
      </Button>
      <Sheet open={asking} onOpenChange={setAsking}>
        <SheetContent width="sm" data-testid="studio-sample-question">
          <SheetHeader title={t('sample.ask.title')} description={t('sample.ask.body')} className="pb-5" />
          <SheetFooter>
            <Button variant="walnut" size="lg" onClick={() => { setAsking(false); onOwnRoom(); }}>{t('sample.ask.own')}</Button>
            <Button variant="outline" size="lg" onClick={() => { setAsking(false); useStudioView.setState({ sampleAgreed: true }); send(); }}>{t('sample.ask.send')}</Button>
          </SheetFooter>
        </SheetContent>
      </Sheet>
    </>
  );
}
