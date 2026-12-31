'use client';

import { ArrowRight } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { useEffect, useRef, type ReactNode } from 'react';
import type { AdminAiPackage } from '@/hooks/use-admin';
import { useMoney } from '@/hooks/use-money';
import { Badge, Btn, Card, DataTable, LoadFailed, Loading, Notice } from '../../_ui';
import { DraftNumber } from './catalog-rows';
import { checkInt } from './setting-catalog';
import { SettingField, ValueNote } from './setting-controls';
import { FIELD, boolValue, textValue, useSettingText, useSettingsDraft, type Drafts } from './settings-drafts';

// Pachetele de mesaje AI (D-OR-41), in tema „Abonamente si credite”: cardul cu marimea, pretul si starea fiecaruia,
// campurile lor din dialog si avertizarea cand un pachet mare iese mai scump pe mesaj decat unul mai mic.

interface PackNow {
  id: string;
  messages: string;
  priceRon: string;
  onSale: boolean;
  /** lei pe mesaj; null cat timp unul dintre numere e scris gresit */
  perMessage: number | null;
}

// un pachet cu valorile de lucru
function packNow(p: AdminAiPackage, drafts: Drafts): PackNow {
  const messages = textValue(drafts, FIELD.aiPkg(p.id, 'messages'), String(p.messages)).trim();
  const priceRon = textValue(drafts, FIELD.aiPkg(p.id, 'priceRon'), String(p.priceRon)).trim();
  const valid = !checkInt(messages, 1, null) && !checkInt(priceRon, 1, null);
  return {
    id: p.id,
    messages,
    priceRon,
    onSale: boolValue(drafts, FIELD.aiPkg(p.id, 'isActive'), p.isActive),
    perMessage: valid ? Number(priceRon) / Number(messages) : null,
  };
}

export const packsOnSale = (packs: AdminAiPackage[], drafts: Drafts = {}) => packs.filter((p) => packNow(p, drafts).onSale).length;

// preturile pe mesaj se compara asa cum se vad, in bani intregi
const bani = (lei: number) => Math.round(lei * 100);

// Pachetele care ies mai scumpe pe mesaj decat unul mai mic sau la fel de mare. Se compara ce vede firma, adica pachetele in vanzare;
// cat timp niciunul nu e in vanzare, toate.
function dearerPacks(packs: PackNow[]) {
  const onSale = packs.filter((p) => p.onSale);
  const compared = (onSale.length > 0 ? onSale : packs).flatMap((p) =>
    p.perMessage === null ? [] : [{ id: p.id, messages: Number(p.messages), perMessage: p.perMessage }],
  );
  return compared.flatMap((big) => {
    const cheaper = compared.filter((p) => p.messages <= big.messages && bani(p.perMessage) < bani(big.perMessage));
    const small = cheaper.sort((a, b) => a.perMessage - b.perMessage)[0];
    return small ? [{ big, small }] : [];
  });
}

// Avertizare, nu greseala: preturile se pot salva si asa.
function DearerPacks({ packs }: { packs: AdminAiPackage[] }) {
  const t = useTranslations('Admin.settings');
  const money = useMoney();
  const { drafts } = useSettingsDraft();
  const dearer = dearerPacks(packs.map((p) => packNow(p, drafts)));
  if (dearer.length === 0) return null;
  return (
    <Notice tone="orange" role="status">
      {dearer.map(({ big, small }) => (
        <div key={big.id}>
          {t('aiPacks.worse', { big: big.messages, bigPrice: money(big.perMessage), small: small.messages, smallPrice: money(small.perMessage) })}
        </div>
      ))}
    </Notice>
  );
}

// Cardul din pagina, cu valorile de lucru; sub ce s-a schimbat si nu e salvat sta valoarea dinainte.
export function AiPacksCard({
  packs,
  aiOff,
  sketchRead,
  failures,
  onEdit,
}: {
  packs: { data?: AdminAiPackage[]; isPending: boolean; isError: boolean; refetch: () => unknown };
  /** AI-ul platformei e oprit pe server */
  aiOff: boolean;
  /** setarea „cate mesaje ia citirea unei schite”, daca exista in baza */
  sketchRead?: { key: string; value: string };
  /** esecurile ultimei salvari */
  failures: ReactNode;
  onEdit: () => void;
}) {
  const t = useTranslations('Admin.settings');
  const format = useFormatter();
  const money = useMoney();
  const text = useSettingText();
  const { drafts } = useSettingsDraft();
  const title = t('sections.aiPackages.title');

  const count = (n: string | number) => t('messageCount', { count: Number(n) });
  const price = (n: string | number) => `${format.number(Number(n))} ${text.unit('ron')}`;
  const state = (on: boolean) => (on ? t('aiPacks.onSale') : t('aiPacks.off'));
  const cell = (now: ReactNode, was: string | false) => (
    <>
      {now}
      {was && <ValueNote was={was} />}
    </>
  );
  const readServer = sketchRead?.value ?? '';
  const readNow = sketchRead && textValue(drafts, FIELD.setting(sketchRead.key), readServer).trim();

  return (
    <Card id="aiPackages" aria-labelledby="aiPackages-title" className="adm-padded adm-stack adm-anchor adm-gapabove">
      <h2 id="aiPackages-title">{title}</h2>
      <p>{t('sections.aiPackages.description')}</p>
      {packs.isPending && <Loading rows={3} className="adm-inner" />}
      {packs.isError && <LoadFailed onRetry={() => void packs.refetch()} />}
      {aiOff && <Notice tone="orange">{t('aiPacks.aiOff')}</Notice>}
      {packs.data && packsOnSale(packs.data, drafts) === 0 && <Notice>{t('aiPacks.allOff')}</Notice>}
      {packs.data && packs.data.length > 0 && (
        <DataTable
          compact
          label={title}
          columns={[{ label: t('aiPacks.pack') }, { label: t('fields.packagePrice') }, { label: t('aiPacks.perMessage') }, { label: t('aiPacks.state') }]}
          rows={packs.data.map((p) => {
            const now = packNow(p, drafts);
            return {
              id: p.id,
              cells: [
                cell(<b>{count(now.messages)}</b>, now.messages !== String(p.messages) && count(p.messages)),
                cell(price(now.priceRon), now.priceRon !== String(p.priceRon) && price(p.priceRon)),
                now.perMessage !== null && money(now.perMessage),
                cell(
                  <Badge tone={now.onSale ? 'green' : ''} dot={now.onSale}>
                    {state(now.onSale)}
                  </Badge>,
                  now.onSale !== p.isActive && state(p.isActive),
                ),
              ],
            };
          })}
        />
      )}
      {packs.data && <DearerPacks packs={packs.data} />}
      {readNow && (
        <div>
          <p>{t('aiPacks.uses', { count: Number(readNow) })}</p>
          {readNow !== readServer && <ValueNote was={count(readServer)} />}
        </div>
      )}
      {failures}
      <Btn variant="link" onClick={onEdit}>
        {t('aiPacks.edit')} <ArrowRight size={16} />
      </Btn>
    </Card>
  );
}

// „Cate mesaje ia citirea unei schite”, sub pachete; ceruta din cautare, fereastra se deruleaza pana la ea.
export function SketchReadField({ setting, reveal }: { setting: { key: string; value: string }; reveal: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (reveal) box.current?.scrollIntoView({ block: 'center' });
  }, [reveal]);
  return (
    <div ref={box}>
      <SettingField settingKey={setting.key} server={setting.value} />
    </div>
  );
}

// Campurile din dialog: cate un grup pe pachet, cu pretul pe mesaj socotit pe loc.
export function AiPackFields({ packs }: { packs: AdminAiPackage[] }) {
  const t = useTranslations('Admin.settings');
  const money = useMoney();
  const text = useSettingText();
  const { drafts, setField, failures, busy } = useSettingsDraft();
  return (
    <>
      {packs.map((p) => {
        const now = packNow(p, drafts);
        const failure = failures[`aiPackage.${p.id}`];
        const perMessageId = `aiPackage-${p.id}-perMessage`;
        return (
          <fieldset key={p.id} className="adm-fieldset">
            <legend>{t('aiPacks.title', { messages: p.messages })}</legend>
            <div className="adm-formgrid">
              <DraftNumber
                field={FIELD.aiPkg(p.id, 'messages')}
                server={String(p.messages)}
                label={t('aiPacks.messages')}
                unit={text.unit('messages')}
                saved={t('messageCount', { count: p.messages })}
              />
              <DraftNumber field={FIELD.aiPkg(p.id, 'priceRon')} server={String(p.priceRon)} label={t('fields.packagePrice')} unit={text.unit('ron')} />
            </div>
            {/* tot randul se apasa, si cu degetul */}
            <label className="adm-choice">
              <input
                type="checkbox"
                aria-label={t('packs.active')}
                aria-describedby={now.perMessage === null ? undefined : perMessageId}
                disabled={busy}
                checked={now.onSale}
                onChange={(e) => setField(FIELD.aiPkg(p.id, 'isActive'), e.target.checked, p.isActive)}
              />
              <span className="adm-grow">{t('packs.active')}</span>
              {now.perMessage !== null && <small id={perMessageId}>{t('aiPacks.perMessageValue', { price: money(now.perMessage) })}</small>}
            </label>
            {failure && (
              <small role="alert" className="adm-error">
                {failure}
              </small>
            )}
          </fieldset>
        );
      })}
      <DearerPacks packs={packs} />
    </>
  );
}
