'use client';

import { ChevronDown, CircleCheck, CircleX, ExternalLink, Info, TriangleAlert } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useId, useMemo, useState, type ReactNode } from 'react';
import { decisionsOf, fixOf, ISSUE_GROUPS, issueGroupOf, partsOfIssue, rulesHref, WARN_GROUPS, type Decision, type IssueRow } from '@/lib/quoting/production-flow';
import { asksRules, isAssumed, issueGroups, rulesAreStuck, type Issue, type ProductionIndex } from '@/lib/quoting/production-model';
import { cn } from '@/lib/utils';
import { Btn, BtnLink, Empty } from '../../../admin/_ui';
import { FrozenRules, useProductionText } from './bits';
import { IsoPicture } from './flow-pictures';
import type { PageSize } from './flow-tab';
import { LeftCorners, type RoomFrom } from './room-view';

// docs/23 — fila „Verificări”: ce are de hotarat firma, apoi restul, pe scurt. Fiecare mesaj apare o singura data: erorile si
// avertizarile a caror cota buna nu se stie inca stau in carduri, pe subiecte (ușile glisante, sertarele), fiecare cu butonul
// spre locul in care se rezolva; celelalte avertizari stau dupa cand conteaza (la taiere, la gaurire, la montaj). Locurile sunt
// butoane: apasarea duce la piesa, in 3D.

const LOOK = {
  ERROR: { icon: CircleX, color: 'adm-pr-sh-bad' },
  WARN: { icon: TriangleAlert, color: 'adm-pr-sh-warn' },
  INFO: { icon: Info, color: 'adm-pr-ck-info' },
} as const;
// locurile aratate din prima; restul la cerere
const FIRST_PLACES = 12;
type Show = (cabinetId: string | undefined, partId: string | undefined) => void;

export interface ChecksProps {
  index: ProductionIndex;
  size: PageSize;
  onShow: Show;
  onDraft: () => void;
  /** omul poate schimba regulile firmei (altfel se spune cine poate) */
  canEditRules: boolean;
  readOnly: boolean;
  /** ce s-a rezolvat de la calculul dinainte, spus o data */
  solved: string | null;
  /** regulile se deschid in fila noua; la intoarcere pagina intreaba daca s-au schimbat */
  onRules: () => void;
  onHinges: (cabinetId: string) => void;
  onProject: (cabinetId: string) => void;
  /** de unde se afla ce colt sta la stanga in camera */
  room?: RoomFrom;
}

export function ChecksTab(props: ChecksProps) {
  const { index, size, onDraft, solved } = props;
  const t = useTranslations('Quoting.production');
  const title = useId();
  const groups = useMemo(() => issueGroups([...index.dto.model.issues, ...index.provisional]), [index]);
  const open = decisionsOf(index);
  const [infoOpen, setInfoOpen] = useState(false);
  const infoId = useId();
  // o versiune inghetata nu se repara: singurul drum e ciorna. Cea veche, fara reguli in ea, asculta inca de regulile de azi
  const frozen = index.dto.versionNo !== null;
  const stuck = rulesAreStuck(index);
  const rows = (severity: Issue['severity']) => groups.filter((g) => g.severity === severity).flatMap((g) => g.rows.map((row) => ({ code: g.code, row })));
  const rest = rows('WARN').filter(({ code }) => issueGroupOf(code) !== 'decide');
  const info = rows('INFO');
  const solvedLine = solved && (
    <p className="adm-pr-ck-solved" data-testid="checks-solved">
      <CircleCheck size={18} className="adm-oktext" aria-hidden />
      {t('checks.solved', { list: solved })}
    </p>
  );
  const corners = props.room && <LeftCorners index={index} from={props.room} onShow={(id) => props.onShow(id, undefined)} />;
  if (!groups.length && !open.list.length) {
    return (
      <div className="adm-pr-ck-page">
        <div className="adm-pr-ck-inner">
          {solvedLine}
          {corners}
          <Empty title={t('checks.none')}>
            <p>{t('checks.noneHint')}</p>
          </Empty>
        </div>
      </div>
    );
  }
  // un singur buton principal: al primei hotarari (erorile sunt primele)
  let first = true;
  return (
    <div className="adm-pr-ck-page" data-testid="production-checks">
      <div className="adm-pr-ck-inner">
        <section aria-labelledby={title} data-testid="checks-decisions">
          <header className="adm-pr-ck-head">
            <h2 id={title}>{open.list.length ? t('checks.decide') : t('flow.clear')}</h2>
            {open.boards > 0 && <p>{t('flow.holds', { d: open.list.length, b: open.boards, t: index.totals.boards ?? open.boards })}</p>}
          </header>
          {solvedLine}
          {open.list.length > 0 && (
            <div className="adm-pr-ck-cards" data-testid={index.totals.errors ? 'checks-ERROR' : undefined}>
              {index.totals.errors > 0 && (
                <p className="adm-pr-ck-legend">
                  <CircleX size={16} className="adm-pr-sh-bad" aria-hidden />
                  {t('checks.ERROR')}
                </p>
              )}
              {open.list.map((d) => (
                <DecisionCard key={d.topic} index={index} decision={d} size={size}>
                  {d.lines.map((line, i) => {
                    const action = (!frozen || !stuck) && <FixAction {...props} issue={line.row.issue} frozen={frozen} primary={first} />;
                    if (action) first = false;
                    return <CheckRow key={`${line.code}-${i}`} index={index} code={line.code} rows={[line.row]} onShow={props.onShow} action={() => action} />;
                  })}
                </DecisionCard>
              ))}
            </div>
          )}
          {/* sub erori; fara erori, deasupra avertizarilor */}
          <FrozenRules index={index} onDraft={onDraft} primary className="adm-pr-ck-frozen" />
          {corners}
        </section>

        {rest.length > 0 && (
          <section className="adm-pr-ck-rest" aria-label={t('checks.WARN')} data-testid="checks-WARN">
            {WARN_GROUPS.map((group) => {
              const own = rest.filter(({ code }) => issueGroupOf(code) === group);
              // in ordinea scrisa in tabel: usa fara placa la balamale inaintea amanuntelor
              const rank = (code: string) => ISSUE_GROUPS[group].indexOf(code) >>> 0;
              if (!own.length) return null;
              // acelasi fel de mesaj, cu alte cote la alte corpuri: titlul o data, dedesubt cotele fiecaruia
              const codes = [...new Set(own.map((r) => r.code))].sort((a, b) => rank(a) - rank(b));
              return (
                <div key={group} data-group={group}>
                  <h3>{t(`checks.group.${group}`)}</h3>
                  {group === 'done' && <p className="adm-pr-ck-quiet">{t('checks.doneHint')}</p>}
                  <ul>
                    {codes.map((code) => (
                      <CheckRow
                        key={code}
                        index={index}
                        code={code}
                        rows={own.filter((r) => r.code === code).map((r) => r.row)}
                        onShow={props.onShow}
                        calm={group === 'done' || group === 'fit'}
                        action={(row) => (group === 'cut' || group === 'drill') && !frozen && <FixAction {...props} issue={row.issue} frozen={false} link />}
                      />
                    ))}
                  </ul>
                </div>
              );
            })}
          </section>
        )}

        {info.length > 0 && (
          <section className="adm-pr-ck-rest" aria-label={t('checks.INFO')} data-testid="checks-INFO">
            <h3>
              <button type="button" className="adm-pr-ck-fold" aria-expanded={infoOpen} aria-controls={infoId} onClick={() => setInfoOpen((v) => !v)} data-testid="checks-info-toggle">
                <ChevronDown size={18} aria-hidden />
                {t('checks.INFO')}
                <span className="adm-pr-ck-count">{info.length}</span>
              </button>
            </h3>
            <ul id={infoId} hidden={!infoOpen}>
              {info.map(({ code, row }, i) => (
                <CheckRow key={`${code}-${i}`} index={index} code={code} rows={[row]} onShow={props.onShow} calm action={() => !frozen && asksRules(row.issue) && <FixAction {...props} issue={row.issue} frozen={false} link />} />
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}

/* ------------------------------ o hotarare ------------------------------ */
function DecisionCard({ index, decision: d, size, children }: { index: ProductionIndex; decision: Decision; size: PageSize; children: ReactNode }) {
  const t = useTranslations('Quoting.production.checks');
  const title = useId();
  const held = useMemo(() => new Set(d.parts.map((p) => p.id)), [d]);
  // corpurile in cauza, cu piesele care asteapta colorate; mai mult de trei nu ar mai spune nimic
  const pictures = d.cabinets.slice(0, size === 'S' ? 1 : 3);
  return (
    <article className="adm-pr-ck-card" aria-labelledby={title} data-testid="check-decision" data-topic={d.topic}>
      <header>
        <div>
          <h3 id={title}>{d.cabinets.length ? t('topicAt', { topic: t(`topic.${d.topic}`), list: d.cabinets.map((c) => c.no).join(', ') }) : t(`topic.${d.topic}`)}</h3>
          {d.pieces > 0 && <p className="adm-pr-ck-waits">{t('waits', { b: d.boards, p: d.pieces })}</p>}
        </div>
        {pictures.length > 0 && (
          <div className="adm-pr-ck-pics" aria-hidden>
            {pictures.map((c) => (
              <span key={c.id}>
                <IsoPicture index={index} cabinetId={c.id} held={held} width={260} height={200} />
                {pictures.length > 1 && <b>{c.no}</b>}
              </span>
            ))}
          </div>
        )}
      </header>
      <ul>{children}</ul>
    </article>
  );
}

/* ------------------------------ un mesaj ------------------------------ */
/** titlul scurt, fraza intreaga cu cotele ei, locurile si butonul; mai multe randuri = acelasi mesaj cu alte cote */
function CheckRow({ index, code, rows, onShow, action, calm = false }: { index: ProductionIndex; code: string; rows: IssueRow[]; onShow: Show; action?: (row: IssueRow) => ReactNode; calm?: boolean }) {
  const t = useTranslations('Quoting.production');
  const x = useProductionText();
  const { severity } = rows[0].issue;
  const { icon: Icon, color } = LOOK[severity];
  // limita pusa de noi nu e o greseala a piesei: titlul trimite la masina, nu spune ca piesa nu incape
  const title = rows.every((r) => isAssumed(r.issue)) ? <b>{t('checks.yourMachine')}</b> : t.has(`issueTitles.${code}`) ? <b>{t(`issueTitles.${code}`)}</b> : null;
  const line = (row: IssueRow, own: ReactNode) => {
    const todo = action?.(row);
    return (
      <>
        <div className="adm-pr-ck-text">
          {own}
          <p>{x.issue(row.issue, index)}</p>
        </div>
        <Places index={index} row={row} onShow={onShow} />
        {todo && <div className="adm-pr-ck-do">{todo}</div>}
      </>
    );
  };
  return (
    <li className={cn('adm-pr-ck-row', !title && 'adm-pr-ck-plain', rows.length > 1 && 'adm-pr-ck-many')} data-testid="check-row" data-code={code} data-severity={severity}>
      <Icon size={18} className={calm ? 'adm-pr-ck-info' : color} aria-hidden />
      {rows.length === 1 ? line(rows[0], title) : (
        <>
          <div className="adm-pr-ck-text">{title}</div>
          {rows.map((row, k) => (
            <div key={k} className="adm-pr-ck-sub">
              {line(row, null)}
            </div>
          ))}
        </>
      )}
    </li>
  );
}

function Places({ index, row, onShow }: { index: ProductionIndex; row: IssueRow; onShow: Show }) {
  const t = useTranslations('Quoting.production.checks');
  const x = useProductionText();
  const [all, setAll] = useState(false);
  const places = useMemo(
    () =>
      row.places
        .filter((p) => p.cabinetId || p.partId)
        .map((p) => {
          const own = p.partId ? index.parts.get(p.partId) : undefined;
          // mesajul vorbeste de o singura piesa a corpului: legatura duce chiar la ea, nu doar la corp
          const issue = own ? undefined : index.dto.model.issues.find((i) => i.code === row.issue.code && i.message === row.message && i.cabinetId === p.cabinetId && i.partId === p.partId);
          const parts = issue ? partsOfIssue(index, issue) : [];
          const part = own ?? (parts.length === 1 ? parts[0] : undefined);
          const cabinet = p.cabinetId ? index.cabinets.get(p.cabinetId) : undefined;
          const code = part?.id ?? cabinet?.no ?? p.partId ?? p.cabinetNo ?? '';
          return { cabinetId: p.cabinetId, partId: part?.id ?? p.partId, code, name: part ? `${part.id} ${x.partName(part)}` : cabinet ? `${cabinet.no} ${x.cabinetName(cabinet)}` : code };
        }),
    [index, row, x],
  );
  const shown = all ? places : places.slice(0, FIRST_PLACES);
  return (
    <div className="adm-pr-ck-places">
      {!places.length && <span className="adm-pr-ck-quiet">{t('project')}</span>}
      {shown.map((p, i) => (
        <button key={`${p.cabinetId}-${p.partId}-${i}`} type="button" className="adm-pr-ck-place" onClick={() => onShow(p.cabinetId, p.partId)} title={t('showPlace', { place: p.name })} aria-label={t('showPlace', { place: p.name })} data-testid="check-show">
          {p.code}
        </button>
      ))}
      {places.length > FIRST_PLACES && (
        <button type="button" className="adm-link" onClick={() => setAll((v) => !v)} aria-expanded={all}>
          {all ? t('less') : t('more', { n: places.length - FIRST_PLACES })}
        </button>
      )}
    </div>
  );
}

/* ------------------------------ butonul: unde se rezolva ------------------------------ */
function FixAction({ index, issue, frozen, primary = false, link = false, canEditRules, readOnly, onRules, onHinges, onProject, onDraft }: Omit<ChecksProps, 'size' | 'solved' | 'onShow'> & { issue: Issue; frozen: boolean; primary?: boolean; link?: boolean }) {
  const t = useTranslations('Quoting.production');
  const fix = fixOf(index, issue);
  const variant = primary ? 'primary' : link ? 'link' : 'plain';
  const cabinetId = issue.cabinetId;
  if (fix.at === 'rules') {
    const priceRule = fix.tab === 'advanced' && <p className="adm-pr-ck-quiet">{t('checks.do.priceRule')}</p>;
    if (!canEditRules) return <p className="adm-pr-ck-quiet">{t('checks.do.askRules')}</p>;
    // abonament expirat: acum nu o poate schimba nimeni din firma, iar pagina spune sus de ce
    if (readOnly) return null;
    return (
      <>
        <BtnLink href={rulesHref(fix)} target="_blank" variant={variant} onClick={onRules} data-testid="check-fix">
          {t(`checks.do.${fix.word}`)}{' '}
          <ExternalLink size={15} aria-hidden />
          <span className="sr-only">({t('checks.do.newTab')})</span>
        </BtnLink>
        {priceRule}
      </>
    );
  }
  // balamalele si corpul se schimba in ciorna: dintr-o versiune se trece intai la ea
  if (frozen) {
    return (
      <Btn variant={variant} onClick={onDraft} data-testid="check-fix">
        {t('frozenRules.action')}
      </Btn>
    );
  }
  if (!cabinetId || (fix.at === 'hinges' && readOnly)) return null;
  return (
    <Btn variant={variant} onClick={() => (fix.at === 'hinges' ? onHinges(cabinetId) : onProject(cabinetId))} data-testid="check-fix">
      {t(fix.at === 'hinges' ? 'checks.do.hinge' : 'checks.do.project')}
    </Btn>
  );
}
