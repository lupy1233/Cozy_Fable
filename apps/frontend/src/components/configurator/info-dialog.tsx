'use client';

import type { InfoContentRef } from '@marketplace/shared';
import { Check, Minus, Wallet } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';

// Panou Info pentru un card de raspuns: descriere + avantaje + dezavantaje + pret mediu.
// Cheile din InfoContentRef sunt relative la namespace-ul 'Configurator'.
export function InfoDialog({
  info,
  open,
  onOpenChange,
}: {
  info: InfoContentRef | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useTranslations('Configurator');
  const ct = useTranslations();

  if (!info) return null;

  const has = (key: string) => ct.has(`Configurator.${key}`);
  const pros = (info.prosKeys ?? []).filter(has);
  const cons = (info.consKeys ?? []).filter(has);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md overflow-y-auto">
        <div>
          <DialogHeader className="pr-8">
            <DialogTitle>{has(info.titleKey) ? t(info.titleKey) : ''}</DialogTitle>
          </DialogHeader>

          {has(info.bodyKey) && (
            <p className="text-lead text-muted-foreground">{t(info.bodyKey)}</p>
          )}

          {pros.length > 0 && (
            <div className="mt-4">
              <h4 className="mb-2 text-sm font-semibold">
                {t('info.pros')}
              </h4>
              <ul className="flex flex-col gap-1.5">
                {pros.map((k) => (
                  <li key={k} className="flex items-start gap-2 text-sm">
                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-sage" />
                    <span>{t(k)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {cons.length > 0 && (
            <div className="mt-4">
              <h4 className="mb-2 text-sm font-semibold">
                {t('info.cons')}
              </h4>
              <ul className="flex flex-col gap-1.5">
                {cons.map((k) => (
                  <li key={k} className="flex items-start gap-2 text-sm">
                    <Minus className="mt-0.5 h-4 w-4 shrink-0 text-crimson" />
                    <span>{t(k)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {info.priceHintKey && has(info.priceHintKey) && (
            <div className="mt-5 flex flex-wrap items-center gap-x-2 rounded-lg bg-surface-2 px-3.5 py-3 text-sm shadow-well">
              <Wallet aria-hidden className="h-4 w-4 text-walnut" />
              <span className="text-muted-foreground">{t('info.avgPrice')}:</span>
              <span className="font-medium">{t(info.priceHintKey)}</span>
            </div>
          )}
          {/* c12-1 (etapa 12): pretul pe metru liniar e explicat o data, unde apare */}
          {info.priceHintKey && has(info.priceHintKey) && /m liniar|linear metre/.test(t(info.priceHintKey)) && (
            <p className="mt-2 text-ui text-muted-foreground" data-linear-metre-note>
              {t('info.linearMetreNote')}
            </p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
