'use client';

import { getFlow, type InfoContentRef, type QuestionStep, type RoomType } from '@marketplace/shared';
import { motion, useReducedMotion } from 'framer-motion';
import { ArrowLeft, ArrowRight, Check, Copy } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import type { AttachmentTarget } from '@/hooks/use-requests';
import { readDimensionUnit, rememberDimensionUnit } from '@/lib/dimension-unit';
import { cn } from '@/lib/utils';
import { useConfiguratorStore } from '@/stores/configurator-store';
import { ApproxLengthField, needsApproxLength } from './approx-length-field';
import { screenTotalKnown } from './dimension-check';
import { InfoDialog } from './info-dialog';
import { screenSections } from './kitchen-front-zones';
import { isStudioNightstand, roomScreens, validateStepIssue, type StepIssue } from './room-screens';
import { RoomThumb } from './room-thumb';
import { StepRenderer } from './step-renderer';
import { StickyActionBar } from './sticky-action-bar';
import { summaryLabel } from './summary-rows';

export function RoomFlowRunner({
  uploadTarget,
  onExitToCart,
  onAllDone,
}: {
  uploadTarget: AttachmentTarget;
  onExitToCart: () => void;
  onAllDone: () => void;
}) {
  const t = useTranslations('Configurator');
  const reduce = useReducedMotion();
  const rooms = useConfiguratorStore((s) => s.roomInstances);
  const activeRoomIndex = useConfiguratorStore((s) => s.activeRoomIndex);
  const activeStepIndex = useConfiguratorStore((s) => s.activeStepIndex);
  const hasOwnProject = useConfiguratorStore((s) => s.details.hasOwnProject === true);
  const setAnswer = useConfiguratorStore((s) => s.setAnswer);
  const setSnapshot3d = useConfiguratorStore((s) => s.setSnapshot3d);
  const copyRoomAnswers = useConfiguratorStore((s) => s.copyRoomAnswers);
  const setStepIndex = useConfiguratorStore((s) => s.setStepIndex);
  const setActiveRoom = useConfiguratorStore((s) => s.setActiveRoom);
  const markRoomCompleted = useConfiguratorStore((s) => s.markRoomCompleted);
  const dimensionUnit = useConfiguratorStore((s) => s.dimensionUnit);

  // m2 (revizuire): unitatea in care lucreaza omul in formular (si cea tinuta in ciorna)
  // e si preferinta lui → pagina cererii arata la fel ca Fisa si Sumarul. Scrie doar cand difera.
  useEffect(() => {
    if (readDimensionUnit() !== dimensionUnit) rememberDimensionUnit(dimensionUnit);
  }, [dimensionUnit]);

  // erori per step (un ecran poate avea mai multe step-uri)
  const [errors, setErrors] = useState<Record<string, StepIssue>>({});
  // creste la fiecare "Continua" respins → focus pe primul camp gresit (39)
  const [rejected, setRejected] = useState(0);
  const [info, setInfo] = useState<InfoContentRef | null>(null);
  const [infoOpen, setInfoOpen] = useState(false);
  const dir = useRef(1);
  const topRef = useRef<HTMLDivElement>(null);
  const screenRef = useRef<HTMLDivElement>(null);
  const roomsRow = useRef<HTMLDivElement>(null);

  // b8 (PO g0-8): camerele bifate "am nevoie de ajutor" nu au intrebari — runner-ul
  // trece doar prin celelalte (indexurile raman cele din cos)
  const askable = rooms.map((r, i) => ({ r, i })).filter(({ r }) => !r.needsDesignHelp);
  const current = rooms[activeRoomIndex];
  const room = current && !current.needsDesignHelp ? current : undefined;
  const roomKey = room?.localId ?? '';
  const firstAskable = askable[0]?.i ?? -1;

  // La schimbarea intrebarii/camerei, readu utilizatorul la titlul intrebarii —
  // pe mobil scroll-ul ramanea jos, unde au fost optiunile (feedback PO item 7).
  // scroll-mt pe container tine cont de headerul sticky.
  useEffect(() => {
    if (!roomKey) return;
    topRef.current?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
  }, [roomKey, activeStepIndex, reduce]);

  // Mai multe camere pe telefon: randul lor se deruleaza lateral, iar camera de acum ramane in vedere
  // (doar scrollLeft: scrollIntoView ar misca si pagina)
  useEffect(() => {
    const row = roomsRow.current;
    const pill = row?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!row || !pill) return;
    row.scrollLeft = pill.offsetLeft - (row.clientWidth - pill.offsetWidth) / 2;
  }, [roomKey]);

  // Dupa un "Continua" respins: focus pe primul camp gresit al ecranului (dupa randare),
  // adus in mijlocul ecranului ca bara lipita de jos sa nu-l acopere; fara camp (cartonase),
  // focusul merge pe primul mesaj de eroare: cititorul de ecran il spune, iar Tab continua de la el.
  useEffect(() => {
    if (rejected === 0) return;
    const root = screenRef.current;
    if (!root) return;
    const field = root.querySelector<HTMLElement>('[aria-invalid="true"]');
    const target = field ?? root.querySelector<HTMLElement>('[data-step-error]');
    if (!target) return;
    target.scrollIntoView?.({ behavior: reduce ? 'auto' : 'smooth', block: 'center' });
    target.focus({ preventScroll: true });
  }, [rejected, reduce]);

  // camera activa lipsa sau bifata: prima camera cu intrebari, altfel inapoi la cos
  useEffect(() => {
    if (room) return;
    if (firstAskable >= 0) setActiveRoom(firstAskable);
    else onExitToCart();
  }, [room, firstAskable, setActiveRoom, onExitToCart]);

  // m11 (etapa 12): Forward din browser oprit pe un ecran incomplet → acelasi „Continua”
  // (apar mesajele ecranului); contorul e doar in memorie
  const continueRequest = useConfiguratorStore((s) => s.continueRequest);
  const seenContinueRequest = useRef(continueRequest);
  const goNextRef = useRef<() => void>(() => {});
  useEffect(() => {
    if (continueRequest === seenContinueRequest.current) return;
    seenContinueRequest.current = continueRequest;
    goNextRef.current();
  }, [continueRequest]);

  if (!room) return null;

  // step-urile hidden nu primesc ecran; cu proiect propriu sar dimensiunile +
  // schitele (ownProject in engine); la noptiera din Studio sare "cate bucati"
  const screens = roomScreens(room, hasOwnProject);
  const screenIndex = Math.min(activeStepIndex, screens.length - 1);
  const screen = screens[screenIndex];
  const totalKnown = screenTotalKnown(screens, getFlow(room.roomType, room.flowVersion).steps, room.answers);

  const openInfo = (ref: InfoContentRef) => {
    setInfo(ref);
    setInfoOpen(true);
  };

  const goNext = () => {
    const nextErrors: Record<string, StepIssue> = {};
    for (const s of screen) {
      const err = validateStepIssue(s, room.answers);
      if (err) nextErrors[s.id] = err;
    }
    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      setRejected((n) => n + 1);
      return;
    }
    setErrors({});
    if (screenIndex < screens.length - 1) {
      dir.current = 1;
      setStepIndex(screenIndex + 1);
      return;
    }
    // ultimul ecran al camerei: marcheaza completa, treci la urmatoarea camera incompleta
    markRoomCompleted(room.localId, true);
    const nextIncomplete = rooms.findIndex((r, i) => i !== activeRoomIndex && !r.completed && !r.needsDesignHelp);
    if (nextIncomplete >= 0) {
      setActiveRoom(nextIncomplete);
    } else {
      onAllDone();
    }
  };
  goNextRef.current = goNext;

  const goBack = () => {
    setErrors({});
    if (screenIndex > 0) {
      dir.current = -1;
      setStepIndex(screenIndex - 1);
    } else {
      onExitToCart();
    }
  };

  const offset = reduce ? 0 : 16;

  // Ce urmeaza dupa "Continua" (doar eticheta, pe scurt, ca in rezumat): ecranul urmator al camerei,
  // urmatoarea camera necompletata sau pasul Fisiere — aceeasi ordine ca goNext.
  const nextScreen = screens[screenIndex + 1];
  const nextRoom = rooms.find((r, i) => i !== activeRoomIndex && !r.completed && !r.needsDesignHelp);
  const nextLabel = nextScreen?.[0]
    ? summaryLabel(t, nextScreen[0])
    : nextRoom
      ? t(`rooms.type.${nextRoom.roomType}`)
      : t('phases.uploads');

  // Pur vizual: bifa compacta si textul conditionat ("Altul" → descrie) tin de
  // intrebarea de dinaintea lor — nu primesc numar si nici linie despartitoare.
  // Etapa 6 (N12): campul "Altul" (`<material>Other`) e completarea materialului, nu o
  // intrebare in plus — fara numar in contorul "1/3", chiar si fara visibleIf.
  const isFollowUp = (s: QuestionStep) =>
    (s.type === 'boolean' && s.toggleStyle === 'checkbox') ||
    (s.type === 'text' && (Boolean(s.visibleIf) || s.id.endsWith('Other')));
  // c14: la bucatarie, ecranul "Fronturi" se aseaza pe zone (doar vizual); in rest o singura sectiune
  const sections = screenSections(room.roomType, screen, room.answers);
  const rendered = sections.flatMap((sec) => sec.steps);
  const numbered = rendered.filter((s) => !isFollowUp(s));
  const counterOf = (s: QuestionStep) =>
    numbered.length > 1 && numbered.includes(s) ? `${numbered.indexOf(s) + 1}/${numbered.length}` : undefined;

  // sursa pentru "copiaza raspunsurile": o camera terminata de acelasi tip si
  // aceeasi versiune de flow; oferit doar cand camera curenta e inca goala
  const copySource =
    Object.keys(room.answers).length === 0
      ? rooms.find(
          (r) =>
            r.localId !== room.localId &&
            r.roomType === room.roomType &&
            r.flowVersion === room.flowVersion &&
            r.completed &&
            !r.needsDesignHelp,
        )
      : undefined;

  // 38: o singura numaratoare, cu eticheta; totalul (si bara) doar cand nu mai poate
  // creste (de ex. dupa alegerea pieselor)
  const counterText = totalKnown
    ? t('nav.screenOf', { current: screenIndex + 1, total: screens.length })
    : t('nav.screenOnly', { current: screenIndex + 1 });
  const counter = (
    <span data-screen-counter className="shrink-0 text-xs tabular-nums text-muted-foreground">
      {counterText}
    </span>
  );
  const progress = totalKnown && (
    <div
      role="progressbar"
      aria-label={counterText}
      aria-valuemin={1}
      aria-valuemax={screens.length}
      aria-valuenow={screenIndex + 1}
      className="relative h-1 grow overflow-hidden rounded-full bg-border"
    >
      <motion.div
        className="absolute inset-y-0 left-0 rounded-full bg-walnut"
        initial={false}
        animate={{ width: `${((screenIndex + 1) / screens.length) * 100}%` }}
        transition={{ duration: reduce ? 0 : 0.3, ease: 'easeOut' }}
      />
    </div>
  );

  return (
    <div ref={topRef} className="flex scroll-mt-20 flex-col gap-4 sm:gap-6">
      {/* antetul pasului: in ce camera esti + cat mai e din ea. O singura camera = un rand de 44px */}
      {askable.length > 1 ? (
        <div className="flex flex-col gap-3">
          <div
            ref={roomsRow}
            role="group"
            aria-label={t('nav.roomsLabel')}
            className="relative -mx-5 flex gap-2 overflow-x-auto px-5 py-0.5 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 [&::-webkit-scrollbar]:hidden"
          >
            {askable.map(({ r, i }) => {
              const active = i === activeRoomIndex;
              // doua camere de acelasi fel: numarul se vede, dar nu intra in numele butonului (ca in Sumar)
              const same = rooms.filter((x) => x.roomType === r.roomType);
              return (
                <button
                  key={r.localId}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setActiveRoom(i)}
                  className={cn(
                    'inline-flex h-11 shrink-0 items-center gap-2 whitespace-nowrap rounded-full pl-1.5 pr-4 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut',
                    active
                      ? 'bg-walnut-soft text-walnut-deep shadow-[inset_0_0_0_1.5px_hsl(var(--walnut))]'
                      : 'bg-surface-2 text-ink-2 hover:bg-surface-3',
                  )}
                >
                  <RoomThumb roomType={r.roomType} className="size-8 rounded-full" />
                  {t(`rooms.type.${r.roomType}`)}
                  {same.length > 1 && <span aria-hidden className="-ml-1 tabular-nums">{same.indexOf(r) + 1}</span>}
                  {r.completed && <Check aria-hidden className="h-4 w-4 text-sage" strokeWidth={2.5} />}
                </button>
              );
            })}
          </div>
          <div className="flex items-center gap-3.5">
            {counter}
            {progress}
          </div>
        </div>
      ) : (
        // o singura camera: eticheta, nu buton (un click ar reseta pasul la primul ecran)
        <div className="flex items-center gap-3">
          <RoomThumb roomType={room.roomType} className="size-11" />
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <div className="flex items-baseline justify-between gap-3">
              <span role="group" aria-label={t('nav.roomsLabel')} className="truncate text-sm font-semibold">
                {t(`rooms.type.${room.roomType}`)}
              </span>
              {counter}
            </div>
            {progress}
          </div>
        </div>
      )}

      {isStudioNightstand(room) && <Alert tone="info">{t('studioNightstandNote')}</Alert>}

      {copySource && (
        <button
          type="button"
          onClick={() => copyRoomAnswers(copySource.localId, room.localId)}
          className="flex min-h-11 items-center gap-2.5 self-start rounded-lg bg-walnut-soft px-4 py-2 text-left text-sm font-medium text-walnut-deep transition-shadow hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut"
        >
          <Copy aria-hidden className="h-4 w-4 shrink-0" />
          {t('copyFromPrevious', { room: t(`rooms.type.${room.roomType}`) })}
        </button>
      )}

      {/* Ecranul curent (1+ step-uri), animat DOAR la intrare. Fara exit +
          AnimatePresence(wait): exit-ul depinde de rAF, iar intr-un tab ascuns
          (mobil, schimbare de aplicatie) rAF e pauzat si ecranul urmator nu se
          mai monta deloc — wizard blocat. */}
      <div ref={screenRef} className="min-h-[16rem]">
        <motion.div
          key={`${room.localId}:${screen[0]?.id}`}
          // doar miscare, fara estompare: raspunsurile se vad din prima clipa
          initial={{ x: dir.current * offset }}
          animate={{ x: 0 }}
          transition={{ duration: reduce ? 0 : 0.22, ease: 'easeOut' }}
          className="flex flex-col"
        >
          {sections.map((sec, xi) => (
            <section
              key={sec.zone ?? 'shared'}
              aria-labelledby={sec.zone ? `zone-${room.localId}-${sec.zone}` : undefined}
              className={cn('flex flex-col', xi > 0 && 'mt-9 border-t border-border-2 pt-7')}
            >
              {sec.zone && (
                <h3
                  id={`zone-${room.localId}-${sec.zone}`}
                  // pe telefon prima zona o spune deja banda cu corpuri de sub intrebare: locul e al primului raspuns
                  className={cn('heading-section mb-4 text-walnut-deep', xi === 0 && 'max-sm:sr-only')}
                >
                  {t(`flows.KITCHEN.v3.zones.${sec.zone}`)}
                </h3>
              )}
              {sec.steps.map((s, zi) => (
                // intrebarile ecranului sunt despartite de o linie fina; bifa si
                // textul conditionat raman lipite de intrebarea lor (in fiecare zona)
                <div
                  key={s.id}
                  className={cn(zi > 0 && (isFollowUp(s) ? 'mt-4' : 'mt-7 border-t border-border pt-6'))}
                >
                  <StepRenderer
                    step={s}
                    answers={room.answers}
                    roomType={room.roomType}
                    flowVersion={room.flowVersion}
                    inline={rendered.indexOf(s) > 0}
                    counter={counterOf(s)}
                    uploadContext={{ target: uploadTarget, hasOwnProject, roomCount: rooms.length }}
                    config3dContext={{ onSnapshot: (dataUrl) => setSnapshot3d(room.localId, dataUrl) }}
                    onChange={(value) => {
                      setErrors((prev) => {
                        if (!prev[s.id]) return prev;
                        const next = { ...prev };
                        // dimensiuni: marcajele celorlalte campuri goale raman pana se completeaza
                        const still =
                          s.type === 'dimension-group'
                            ? validateStepIssue(s, { ...room.answers, [s.id]: value })
                            : undefined;
                        if (still) next[s.id] = still;
                        else delete next[s.id];
                        return next;
                      });
                      setAnswer(room.localId, s.id, value);
                    }}
                    onInfo={openInfo}
                    error={errors[s.id]}
                  />
                </div>
              ))}
            </section>
          ))}
        </motion.div>
      </div>

      {/* d3 (PO d3-2): cu proiect propriu dimensiunile se sar — lungimea aproximativa, optionala,
          pe ultimul ecran al camerei; gol = "sub 2 m" la cost, ca inainte */}
      {screenIndex === screens.length - 1 && needsApproxLength(room, hasOwnProject) && (
        <ApproxLengthField key={room.localId} room={room} />
      )}

      <InfoDialog info={info} open={infoOpen} onOpenChange={setInfoOpen} />

      {/* un singur buton principal; "Inapoi" ramane discret, in stanga. j1: pe telefon bara
          se lipeste jos (ultimul copil al ecranului, ca sticky sa tina) */}
      <StickyActionBar>
        <Button type="button" variant="outline" size="xl" className="px-4 text-sm" onClick={goBack}>
          <ArrowLeft aria-hidden />
          {t('nav.back')}
        </Button>
        <div className="flex min-w-0 flex-wrap items-center justify-end gap-x-4 gap-y-2">
          <span className="hidden max-w-[16rem] truncate text-ui text-muted-foreground sm:inline">
            {t('nav.nextUp', { label: nextLabel })}
          </span>
          <Button type="button" variant="walnut" size="xl" onClick={goNext}>
            {t('nav.next')}
            <ArrowRight aria-hidden />
          </Button>
        </div>
      </StickyActionBar>
    </div>
  );
}
