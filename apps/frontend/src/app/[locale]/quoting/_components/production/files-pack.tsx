'use client';

import { production, type SceneVisuals } from '@marketplace/pricing';
import { Download, PackageCheck } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useMemo } from 'react';
import { CNC_FORMATS, cutFormatOf, PACK_PARTS, packName, packSkip, type PackChoice, type PackPart } from '@/lib/quoting/production-files';
import type { ProductionIndex } from '@/lib/quoting/production-model';
import type { ProductionStation } from '@/stores/quoting-workspace-store';
import { Btn, CheckField } from '../../../admin/_ui';
import { useFormatText, useSizeText, type FileJobs } from './files-bits';
import { StationPicture } from './flow-pictures';

// docs/23 — „Pachetul de producție”: o arhiva cu fisierele de pe pagina, neschimbate, in dosare pe statii. O parte care nu se
// poate face acum spune de ce si lipseste din arhiva; restul se descarca. PDF-urile raman separate (le face serverul).

const PICTURES: Record<PackPart, ProductionStation> = { cut: 'cut', drill: 'drill', step: 'assemble' };
// atatea coduri cu erori se scriu in fraza
const CODES_SHOWN = 8;

export function PackCard({ index, choice, visuals, current, main, blocked, jobs, onParts, onDownload }: { index: ProductionIndex; choice: PackChoice; visuals: SceneVisuals; /** calculul de pe ecran e cel de acum */ current: boolean; /** nimic de facut inainte: e butonul principal al paginii */ main: boolean; /** bucati cu erori */ blocked: number; jobs: FileJobs; onParts: (parts: PackPart[]) => void; onDownload: () => void }) {
  const t = useTranslations('Quoting.production.files');
  const { label } = useFormatText();
  const sizeText = useSizeText(index);
  const why = useMemo(() => Object.fromEntries(PACK_PARTS.map((p) => [p, packSkip(index, p, { ...choice, parts: PACK_PARTS })])), [index, choice]);
  const inside = PACK_PARTS.filter((p) => choice.parts.includes(p) && !why[p]);
  const cut = cutFormatOf(index, choice.cut);
  const cnc = CNC_FORMATS.find((f) => f.id === choice.cnc);
  const about: Record<PackPart, { title: string; detail: string }> = {
    cut: { title: t('cut.title'), detail: [label('cutLabels', cut.id, cut.label), sizeText(choice.size)].join(' · ') },
    drill: { title: t('cnc.title'), detail: label('cncLabels', choice.cnc, cnc?.label ?? '') },
    step: { title: t('step.title'), detail: t('pack.step') },
  };
  const stopped = index.dto.model.parts.filter((p) => index.blockers(p.id).length > 0).map((p) => p.id);
  const list = stopped.length > CODES_SHOWN ? `${stopped.slice(0, CODES_SHOWN).join(', ')}, ${t('moreLeft', { n: stopped.length - CODES_SHOWN })}` : stopped.join(', ');
  return (
    <section className="adm-pr-ff-pack" aria-labelledby="files-pack-title" data-testid="files-pack">
      <header>
        <span className="adm-pr-ff-icon" aria-hidden>
          <PackageCheck size={22} />
        </span>
        <div>
          <h3 id="files-pack-title">{t('pack.title')}</h3>
          <p className="adm-pr-ff-file" data-testid="files-pack-name">
            {packName(index)}
          </p>
        </div>
      </header>
      <p className="adm-pr-ff-hint">{t('pack.hint')}</p>
      <ul aria-label={t('pack.choose')}>
        {PACK_PARTS.map((p) => (
          <li key={p} data-off={!choice.parts.includes(p) || undefined}>
            <CheckField
              checked={choice.parts.includes(p)}
              onChange={(e) => onParts(PACK_PARTS.filter((x) => (x === p ? e.target.checked : choice.parts.includes(x))))}
              data-testid={`files-pack-${p}`}
              label={
                <>
                  <span className="adm-pr-ff-packtext">
                    <b>{about[p].title}</b>
                    <small>{about[p].detail}</small>
                    {why[p] && choice.parts.includes(p) && <small data-why="">{t(`pack.skip.${why[p] as 'NO_PLAN'}`)}</small>}
                  </span>
                  <span className="adm-pr-ff-packpic" aria-hidden>
                    <StationPicture station={PICTURES[p]} index={index} visuals={visuals} />
                  </span>
                </>
              }
            />
          </li>
        ))}
      </ul>
      {blocked > 0 && inside.includes('cut') && (
        <p className="adm-pr-ff-packnote" data-testid="files-pack-blocked">
          {t(production.isSheet14(cut.id) ? 'pack.blockedSheet' : 'pack.blocked', { n: blocked, list })}
        </p>
      )}
      {jobs.progress('pack') || (
        <Btn variant={main ? 'primary' : 'plain'} className="adm-pr-ff-packgo" disabled={!current || jobs.busy || !inside.length} onClick={onDownload} data-testid="files-pack-download">
          <Download size={18} aria-hidden />
          {t('pack.action')}
        </Btn>
      )}
      <p className="adm-pr-ff-packnote">{!choice.parts.length ? t('pack.none') : t('pack.code', { code: index.dto.fingerprint })}</p>
    </section>
  );
}
