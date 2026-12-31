'use client';

import type { AnswerMap, RequestDto } from '@marketplace/shared';
import { motion } from 'framer-motion';
import { ArrowLeft, FilePlus2, History } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { useMe } from '@/hooks/use-auth';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { StepRail } from '@/components/ui/step-rail';
import { RequestCover } from '@/app/[locale]/_components/request-cover';
import {
  useCreateDraft,
  useDiscardDraft,
  useDraft,
  useAttachmentsStateFor,
  usePatchDraft,
  useRequest,
  type AttachmentTarget,
} from '@/hooks/use-requests';
import { track } from '@/lib/analytics';
import { ApiError } from '@/lib/api';
import { takeDraftContinue } from './draft-continue';
import { DRAFT_TOKEN_KEY, safeGet, safeRemove, safeSet } from '@/lib/session-cleanup';
import { cn } from '@/lib/utils';
import { Link, useRouter } from '@/i18n/routing';
import { CONFIGURATOR_STORAGE_KEY, isAbandonedEditSnapshot } from '@/stores/configurator-keys';
import { SNAPSHOT3D_FILE, snapshot3dIds } from '@/stores/snapshot3d';
import { forgetConfiguratorHistory, positionOf, startConfiguratorHistory } from '@/stores/configurator-history';
import { takeChosenRooms } from '@/stores/chosen-rooms';
import {
  discardPendingEditSession,
  draftGenerationId,
  EDIT_RESUME_WINDOW_MS,
  enterEditSession,
  excludedFileIds,
  finishEditSession,
  holdEditSession,
  isStudioRoom,
  leaveEditSession,
  roomHasAnswers,
  useConfiguratorStore,
  type ConfiguratorPhase,
  type ConfiguratorSnapshot,
  type DetailsValues,
  type InspirationMeta,
  type RoomInstance,
  type StartMode,
} from '@/stores/configurator-store';
import { ClientOnlyNote, isNonClientRole } from './client-only-note';
import { DesignHelpConfirmDialog } from './design-help-dialog';
import { DirectRequestBanner } from './direct-request-banner';
import { useAttachBrandedForm } from '@/hooks/use-branded-form';
import { detailsPassValidation, DetailsStep } from './details-step';
import { leavePublishNotice } from './publish-notice';
import { roomInstanceLabels } from './room-payload';
import { RequestSheet } from './review-rail';
import { ReviewStep } from './review-step';
import { CartBasket } from './cart-basket';
import { RoomCartStep } from './room-cart-step';
import { RoomFlowRunner } from './room-flow-runner';
import { roomScreens, screenIndexForStep, validateStepIssue } from './room-screens';
import { anyRoomNeedsDesignHelp } from './room-payload';
import { StartModeStep } from './start-mode-step';
import { UploadsStep } from './uploads-step';
import { DraftStatus, EditNotice, SHEET_CLASS, WizardSkeleton, DirectCompanyProvider } from './wizard-frame';

// 'start' (PO r9) = alegerea modului pe cartonase, ca pas de sine statator;
// fisierele (planuri/poze) vin INAINTE de detaliile generale (decizie PO, overhaul 2026-07)
const PHASE_ORDER: ConfiguratorPhase[] = ['start', 'cart', 'rooms', 'uploads', 'details', 'review'];
// "am nevoie de ajutor" (PO 2026-07-31): fara chestionar per camera — alegi
// camerele, atasezi eventual poze, completezi detaliile si publici cu
// Proiectare platita; proiectarea o face atelierul care preia cererea.
const DESIGN_HELP_PHASE_ORDER: ConfiguratorPhase[] = ['start', 'cart', 'uploads', 'details', 'review'];
// f6 / revizie m7: dupa 429 la crearea ciornei, reincercarea se deblocheaza dupa fereastra limitei
export const DRAFT_RATE_LIMIT_COOLDOWN_MS = 60_000;

// Modul unei cereri publicate (contract b8, punctul 5): nu exista coloana de mod —
// hasOwnProject → "Am deja un proiect"; toate camerele cu needsDesignHelp →
// "Am nevoie de ajutor"; altfel "Stiu ce vreau".
export function startModeFromRequest(dto: Pick<RequestDto, 'hasOwnProject' | 'rooms'>): StartMode {
  if (dto.hasOwnProject) return 'OWN_PROJECT';
  if (dto.rooms.length > 0 && dto.rooms.every((r) => r.needsDesignHelp === true)) return 'DESIGN_HELP';
  return 'STANDARD';
}

// Reconstruieste snapshot-ul wizard-ului dintr-o cerere publicata (edit mode).
// configuratorState e null dupa publish → sursa de adevar sunt answers per camera.
export function buildSnapshotFromRequest(dto: RequestDto): ConfiguratorSnapshot {
  // camerele legacy (answers null, fara bifa) nu intra in editare, deci nici in mod
  const editableRooms = dto.rooms.filter((r) => r.answers || r.needsDesignHelp);
  const startMode = startModeFromRequest({ hasOwnProject: dto.hasOwnProject, rooms: editableRooms });
  const details: Partial<DetailsValues> = {
    description: dto.description ?? '',
    budgetRange: dto.budgetRange,
    budgetEstimateRon: dto.budgetEstimateRon,
    // b11: suma aleasa de client ramane aleasa; o cerere veche (budgetDeclared false, suma
    // posibil pusa de formular) pierde bugetul la normalizare si cere alegerea din nou
    budgetChosen: dto.budgetDeclared === true,
    deadlineBucket: dto.deadlineBucket ?? '',
    hasOwnProject: startMode === 'OWN_PROJECT',
    addressText: dto.addressText ?? '',
    addressDetails: dto.addressDetails ?? '',
    county: dto.county ?? '',
    city: dto.city ?? '',
    country: dto.country ?? 'RO',
    contactPreferences: dto.contactPreferences.map((c) => ({
      channel: c.channel,
      value: c.value,
    })),
  };
  // camerele legacy (answers null) raman pe dinafara; o camera bifata "am nevoie de
  // ajutor" vine fara raspunsuri (doar, eventual, fisierele ei) si se pastreaza
  const roomInstances: RoomInstance[] = editableRooms
    .map((r) => {
      const sourceStudio = dto.studioScenes?.flatMap((entry) => Object.entries(entry.data.requestEntryIds ?? {}).filter(([, roomId]) => roomId === r.id).map(([placementId]) => ({ sceneId: entry.data.scene.id, placementId })))[0];
      return {
        localId: r.id,
        sourceStudio,
        roomType: r.roomType,
        flowVersion: r.flowVersion ?? 1,
        answers: (r.answers ?? {}) as AnswerMap,
        completed: true,
        // piesele din Studio 3D nu au bifa de ajutor (deja configurate)
        needsDesignHelp: startMode !== 'OWN_PROJECT' && !sourceStudio && r.needsDesignHelp === true,
        // d3: lungimea aproximativa revine la editare (doar cu proiect propriu)
        ...(startMode === 'OWN_PROJECT' && typeof r.approxLengthM === 'number' ? { approxLengthM: r.approxLengthM } : {}),
      };
    });
  // E-client-34: notita + camera per poza; la editare localId = id-ul camerei persistate
  // (camerele legacy fara answers lipsesc din roomInstances → poza trece pe "toata locuinta")
  const inspirationPhotos = dto.inspirationPhotos ?? [];
  const inspirationMeta: Record<string, InspirationMeta> = {};
  for (const p of inspirationPhotos) {
    const entry: InspirationMeta = {};
    if (p.note) entry.note = p.note;
    if (p.requestRoomId && roomInstances.some((r) => r.localId === p.requestRoomId)) {
      entry.roomLocalId = p.requestRoomId;
    }
    if (entry.note !== undefined || entry.roomLocalId !== undefined) inspirationMeta[p.photoId] = entry;
  }
  return {
    phase: 'cart',
    startMode,
    roomInstances,
    activeRoomIndex: 0,
    activeStepIndex: 0,
    details,
    inspirationPhotoIds: dto.inspirationPhotos?.map((p) => p.photoId) ?? dto.inspirationPhotoIds ?? [],
    inspirationMeta,
    studioScenes: dto.studioScenes?.map((entry) => entry.data),
    updatedAt: Date.now(),
  };
}

// m11 (revizuire etapa 12): Forward din browser pleaca de pe ecranul curent doar daca „Continua”
// ar trece: cosul cu macar o camera, ecranul de intrebari valid, Date generale valide. Fisierele
// („Am deja un proiect” fara fisier verificat) le opreste Sumarul si serverul la publicare.
type WizardState = ReturnType<typeof useConfiguratorStore.getState>;
export function canLeaveScreenForward(s: WizardState): boolean {
  if (s.phase === 'cart') return s.roomInstances.length > 0;
  if (s.phase === 'rooms') {
    const room = s.roomInstances[s.activeRoomIndex];
    if (!room || room.needsDesignHelp) return true;
    const screens = roomScreens(room, s.details.hasOwnProject === true);
    const screen = screens[Math.min(s.activeStepIndex, screens.length - 1)] ?? [];
    return screen.every((step) => !validateStepIssue(step, room.answers));
  }
  if (s.phase === 'details') return detailsPassValidation(s.details, anyRoomNeedsDesignHelp(s.roomInstances));
  return true;
}

// m16: Back / Forward din browser inchide dialogul deschis (detalii, „Ai o cerere inceputa”…),
// ca la Escape — nu ramane peste ecranul nou
function closeOpenDialogs(): void {
  if (!document.querySelector('[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]')) return;
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
}

// exista progres de reluat? (camere adaugate, detalii completate sau pas inceput)
// 'start' si 'cart' sunt fazele de inceput — singure nu inseamna progres
function snapshotHasProgress(state: ConfiguratorSnapshot): boolean {
  return (
    state.roomInstances.length > 0 ||
    Object.keys(state.details).length > 0 ||
    (state.phase !== 'cart' && state.phase !== 'start')
  );
}

// repost (f6-2): cererea expirata se editeaza pentru „Republica cu modificari” — decizia o ia
// pagina de editare o singura data, la prima incarcare
export function ConfiguratorWizard({ editId, repost = false }: { editId?: string; repost?: boolean }) {
  const t = useTranslations('Configurator');
  const router = useRouter();
  const locale = useLocale();
  const isEdit = Boolean(editId);
  const createDraft = useCreateDraft();
  const { mutateAsync: createDraftAsync } = createDraft;
  const created = useRef(false);
  const [token, setToken] = useState<string | null>(null);
  // a cata cerere din memoria formularului e pe ciorna de pe server (vezi sendDraft)
  const tokenGeneration = useRef(draftGenerationId());
  const tokenRef = useRef(token);
  tokenRef.current = token;
  const [bootstrapFailed, setBootstrapFailed] = useState(false);
  const [creatingDraft, setCreatingDraft] = useState(false);
  // f6 / revizie m7: 429 la crearea ciornei — mesaj propriu si „Incearca din nou” blocat un minut
  // (fara reincercari imediate care ar prelungi limita)
  const [rateLimited, setRateLimited] = useState(false);
  useEffect(() => {
    if (!rateLimited) return;
    const handle = setTimeout(() => setRateLimited(false), DRAFT_RATE_LIMIT_COOLDOWN_MS);
    return () => clearTimeout(handle);
  }, [rateLimited]);
  const resetOnCreate = useRef(true);

  const store = useConfiguratorStore;
  const phase = useConfiguratorStore((s) => s.phase);
  const setPhase = useConfiguratorStore((s) => s.setPhase);
  const setActiveRoom = useConfiguratorStore((s) => s.setActiveRoom);
  const setTokenInStore = useConfiguratorStore((s) => s.setToken);
  const updatedAt = useConfiguratorStore((s) => s.updatedAt);
  const startMode = useConfiguratorStore((s) => s.startMode);
  const setStartMode = useConfiguratorStore((s) => s.setStartMode);
  const designHelp = startMode === 'DESIGN_HELP';
  // b8-3: camerele cu raspunsuri afectate de trecerea pe "Am nevoie de ajutor"
  const [modeConfirm, setModeConfirm] = useState<string[] | null>(null);

  const createAnonymousDraft = useCallback((resetProgress: boolean) => {
    created.current = true;
    resetOnCreate.current = resetProgress;
    setBootstrapFailed(false);
    setCreatingDraft(true);
    return createDraftAsync({})
      .then((res): string => {
        safeSet(DRAFT_TOKEN_KEY, res.draftToken);
        if (resetProgress) store.getState().reset();
        tokenGeneration.current = draftGenerationId();
        setTokenInStore(res.draftToken);
        setToken(res.draftToken);
        // E-admin-platform-8: doar un draft NOU conteaza (reutilizarea tokenului salvat, nu)
        track('wizard_start', locale);
        return res.draftToken;
      })
      .catch((e: unknown) => {
        // Retry explicit: un serviciu indisponibil nu trebuie sa declanseze POST-uri in bucla.
        setBootstrapFailed(true);
        if (e instanceof ApiError && e.status === 429) setRateLimited(true);
        return null;
      })
      .finally(() => setCreatingDraft(false));
  }, [createDraftAsync, locale, setTokenInStore, store]);

  // --- mod creare: draft anonim cu token ---
  // La montare: refoloseste tokenul din localStorage sau creeaza un draft nou.
  useEffect(() => {
    if (isEdit || created.current) return;
    created.current = true;
    const existing = safeGet(DRAFT_TOKEN_KEY);
    if (existing) {
      setToken(existing);
      setTokenInStore(existing);
      return;
    }
    // mutateAsync (nu mutate+onSuccess): callback-urile per-apel ale unei mutatii
    // React Query sunt ignorate daca observer-ul se demonteaza inainte de rezolvare
    // (cazul remount-ului simulat de React StrictMode in dev) — promisiunea ruleaza mereu.
    void createAnonymousDraft(!snapshotHasProgress(store.getState().snapshot()));
  }, [createAnonymousDraft, isEdit, setTokenInStore, store]);

  const draft = useDraft(isEdit ? null : token);
  const draftLoaded = Boolean(draft.data);
  const patchDraft = usePatchDraft(token ?? '');
  const discardDraft = useDiscardDraft();
  const hydrated = useRef(false);
  // dialogul "continui sau incepi din nou?" cand exista o cerere neterminata
  const [resumePrompt, setResumePrompt] = useState(false);
  const resumeContinue = useRef<HTMLButtonElement>(null);
  const resumeChecked = useRef(false);

  // Resume (creare): daca nu exista stare locala dar serverul are configuratorState.
  useEffect(() => {
    if (isEdit || hydrated.current || !draft.data) return;
    hydrated.current = true;
    const local = store.getState().snapshot();
    const hasLocal =
      local.roomInstances.length > 0 || Object.keys(local.details).length > 0;
    const serverState = draft.data.configuratorState as ConfiguratorSnapshot | null;
    // b8: build-urile vechi puteau trimite pe ciorna o editare abandonata — nu o reluam
    if (!hasLocal && serverState && Array.isArray(serverState.roomInstances) && !isAbandonedEditSnapshot(serverState)) {
      store.getState().loadSnapshot(serverState);
    }
    // poza 3D urcata chiar inainte sa se inchida pagina: nicio camera nu apuca s-o numeasca, deci ar pleca la firme drept
    // fisier al clientului. Se arunca aici, cand se deschide ciorna; mai tarziu ar putea fi una abia urcata
    const named = new Set(store.getState().roomInstances.flatMap((r) => snapshot3dIds(r)));
    store.getState().discardFiles(draft.data.attachments.filter((a) => a.filename.startsWith(SNAPSHOT3D_FILE) && !named.has(a.id)).map((a) => a.id));
    // dupa hidratare stim starea reala: daca exista progres, intreaba utilizatorul
    // daca vrea sa continue de unde a ramas sau sa inceapa o cerere noua (cerinta PO)
    if (!resumeChecked.current) {
      resumeChecked.current = true;
      // d5: venit din "Continua" (fila Ciorne) — omul a ales deja ciorna, fara a doua intrebare
      const continued = takeDraftContinue();
      if (!continued && snapshotHasProgress(store.getState().snapshot())) setResumePrompt(true);
    }
  }, [draft.data, isEdit, store]);

  // Token mort: ciorna a fost aruncata ("Incepe o cerere noua" pe alt tab) sau
  // baza a fost resetata → GET-ul da 404, dar starea locala persistata exista
  // in continuare. Fara tratare, utilizatorul relua TACUT o ciorna-fantoma
  // (patch/publish esuau pe tokenul mort) si dialogul de reluare nu mai aparea.
  // Aruncam tokenul vechi, cerem o ciorna noua (sync-ul debounced ii trimite
  // apoi progresul local) si punem aceeasi intrebare continua/de-la-zero.
  useEffect(() => {
    if (isEdit || hydrated.current) return;
    if (!(draft.error instanceof ApiError) || draft.error.status !== 404) return;
    hydrated.current = true;
    safeRemove(DRAFT_TOKEN_KEY);
    setToken(null);
    void createAnonymousDraft(false);
    if (!resumeChecked.current) {
      resumeChecked.current = true;
      const continued = takeDraftContinue();
      if (!continued && snapshotHasProgress(store.getState().snapshot())) setResumePrompt(true);
    }
  }, [draft.error, isEdit, createAnonymousDraft, store]);

  // "Incepe una noua": arunca draftul curent de pe server (altfel s-ar aduna
  // ciorne goale in cont — PO r5) si creeaza altul.
  const attachBrandedForm = useAttachBrandedForm();
  const startFresh = () => {
    setResumePrompt(false);
    // PL-3: ciorna pornita din formularul unei firme ramane a acelei firme si dupa „Incepe una noua”
    const directSlug = draft.data?.directCompany?.slug ?? null;
    const oldToken = token ?? safeGet(DRAFT_TOKEN_KEY);
    safeRemove(DRAFT_TOKEN_KEY);
    // reset-ul readuce wizard-ul pe pasul "Cum pornim?"
    store.getState().reset();
    // camerele alese pe prima pagina cat exista cererea veche (landing/room-handover.ts) intra in cea noua
    takeChosenRooms().forEach((room) => store.getState().addRoom(room));
    setToken(null);
    // best-effort: un esec de stergere nu blocheaza cererea noua (ciorna ramane
    // doar invizibila — listele de client exclud oricum status DRAFT)
    if (oldToken) discardDraft.mutate(oldToken);
    void createAnonymousDraft(false).then((fresh) => {
      if (fresh && directSlug) attachBrandedForm.mutate({ token: fresh, slug: directSlug });
    });
  };

  // --- mod editare: memorie proprie (b8, pasul 1) ---
  // Editarea lucreaza in sessionStorage, pe cheia cererii editate; ciorna cererii
  // noi (localStorage) nu e atinsa. La reincarcarea paginii editarea se reia din tab;
  // altfel se construieste din cererea publicata. Iesirea (fara salvare) o arunca.
  const editRequest = useRequest(editId ?? '');
  // Nota de editare tine contoarele de la intrarea in editare: dupa salvare cererea reincarcata
  // are deja o editare in plus si nota sarea o clipa pe „editarea 2 din 3” (verificarea in browser).
  const firstLoadedRequest = useRef<RequestDto | undefined>(undefined);
  if (isEdit && editRequest.data && !firstLoadedRequest.current) firstLoadedRequest.current = editRequest.data;
  const [editReady, setEditReady] = useState(false);
  useEffect(() => {
    if (!isEdit || !editId || hydrated.current || !editRequest.data) return;
    hydrated.current = true;
    const resumed = enterEditSession(editId);
    if (!resumed) store.getState().loadSnapshot(buildSnapshotFromRequest(editRequest.data));
    setEditReady(true);
  }, [editId, editRequest.data, isEdit, store]);
  // Demontarea (fara salvare) arunca editarea abia dupa EDIT_RESUME_WINDOW_MS: schimbarea
  // limbii si dubla montare din dev remonteaza aceeasi editare, care continua de unde era.
  // La remontare aruncarea programata se anuleaza imediat (cererea poate veni mai tarziu).
  // m1: iesirea EXPLICITA ("Inapoi la cerere") arunca editarea pe loc; fereastra e doar
  // pentru remontarea aceleiasi pagini (schimbarea limbii). Pagina cererii arunca si ea
  // o editare in asteptare (orice alt drum inapoi la cerere).
  const explicitExit = useRef(false);
  useEffect(() => {
    if (!isEdit || !editId) return;
    holdEditSession(editId);
    explicitExit.current = false;
    return () => {
      hydrated.current = false;
      setEditReady(false);
      leaveEditSession(explicitExit.current ? undefined : { keepForMs: EDIT_RESUME_WINDOW_MS });
    };
  }, [editId, isEdit]);
  // pe /requests/new o editare lasata in asteptare se arunca pe loc
  useEffect(() => {
    if (!isEdit) discardPendingEditSession();
  }, [isEdit]);

  // Referinte la fisiere sterse (schite/snapshot3d scoase de pe draft sau de pe
  // cererea publicata): se curata o data dupa incarcare si la fiecare intrare in
  // review, doar pe o lista incarcata cu succes si nu in timpul unui refetch.
  // Niciodata in faza 'rooms': o schita poate fi in curs de urcare (E-client-2).
  const attachmentState = useAttachmentsStateFor(
    isEdit ? { kind: 'request', id: editId ?? '' } : { kind: 'draft', token: token ?? '' },
  );
  // b10: imaginile 3D (answers.snapshot3d) si fisierele camerelor scoase nu se numara la "Fișiere" in Fisa, ca in Sumar
  const uncountedFileIds = useConfiguratorStore((s) => [...s.roomInstances.flatMap((r) => snapshot3dIds(r)), ...excludedFileIds(s.roomInstances, s.discardedFiles)].join(' '));
  const initialPruneDone = useRef(false);
  const lastPrunedPhase = useRef<ConfiguratorPhase | null>(null);
  useEffect(() => {
    if (!hydrated.current || !attachmentState.isSuccess || attachmentState.isFetching) return;
    if (phase === 'rooms') {
      lastPrunedPhase.current = phase;
      return;
    }
    const enteringReview = phase === 'review' && lastPrunedPhase.current !== 'review';
    lastPrunedPhase.current = phase;
    if (initialPruneDone.current && !enteringReview) return;
    initialPruneDone.current = true;
    store.getState().pruneAttachmentRefs(new Set(attachmentState.attachments.map((a) => a.id)));
  }, [attachmentState.isSuccess, attachmentState.isFetching, attachmentState.attachments, phase, store]);

  // La schimbarea fazei (cos → intrebari → fisiere → detalii → review) pagina
  // se intoarce sus — altfel pe mobil ramai cu scroll-ul fostei faze (item 7).
  useEffect(() => {
    // la intrebari pagina o aseaza RoomFlowRunner, cu primul camp la vedere: un salt sus i-ar opri derularea
    if (phase === 'rooms') return;
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [phase]);

  // stare incoerenta (ex. snapshot vechi): modul "am nevoie de ajutor" nu are
  // faza de intrebari per camera
  useEffect(() => {
    if (designHelp && phase === 'rooms') setPhase('uploads');
  }, [designHelp, phase, setPhase]);

  // fara mod ales nu exista decat pasul de pornire (plasa de siguranta pentru
  // snapshot-uri vechi/incoerente)
  useEffect(() => {
    if (startMode == null && phase !== 'start') setPhase('start');
  }, [startMode, phase, setPhase]);

  // b3: de la "Publica cererea" pana la plecarea de pe pagina ciorna nu se mai trimite
  // (ar ajunge pe o ciorna deja publicata si ar afisa "salvata doar pe acest dispozitiv")
  const publishingRef = useRef(false);
  const [publishing, setPublishing] = useState(false);
  const onPublishingChange = useCallback((busy: boolean) => {
    publishingRef.current = busy;
    setPublishing(busy);
  }, []);
  // b2: o singura salvare pe server in curs; schimbarile venite intre timp pleaca
  // intr-o singura salvare, dupa ce se termina cea curenta
  const patchRef = useRef(patchDraft);
  patchRef.current = patchDraft;
  const patchInFlight = useRef(false);
  const patchQueued = useRef(false);
  // d5 (revizie m3): tokenul ciornei nu mai e valid (404) — ciorna a fost continuata pe alt
  // dispozitiv (token nou) sau stearsa. Salvarea se opreste (fara reincercari la nesfarsit),
  // ce e pe ecran ramane, iar omul afla unde o gaseste.
  const draftGoneRef = useRef(false);
  const [draftGone, setDraftGone] = useState(false);
  const sendDraft = useCallback(function send() {
    if (publishingRef.current || draftGoneRef.current) return;
    if (patchInFlight.current) {
      patchQueued.current = true;
      return;
    }
    patchInFlight.current = true;
    patchRef.current
      .mutateAsync({ configuratorState: store.getState().snapshot() as unknown as Record<string, unknown> })
      .catch((e: unknown) => {
        // starea de eroare o arata DraftStatus (cu "Reincearca"); 404 = ciorna nu mai e aici
        if (!(e instanceof ApiError) || e.status !== 404) return;
        // cererea a fost publicata sau inceputa din nou in alta fila, iar formularul s-a golit si aici: merge pe ciorna de acum a
        // browserului (salvarea porneste singura odata cu ea), nu e „alt dispozitiv”
        const current = safeGet(DRAFT_TOKEN_KEY);
        if (draftGenerationId() !== tokenGeneration.current && current !== tokenRef.current) {
          patchQueued.current = false;
          tokenGeneration.current = draftGenerationId();
          if (!current) { setToken(null); void createAnonymousDraft(false); }
          else { setTokenInStore(current); setToken(current); }
          return;
        }
        draftGoneRef.current = true;
        setDraftGone(true);
      })
      .finally(() => {
        patchInFlight.current = false;
        if (patchQueued.current) {
          patchQueued.current = false;
          send();
        }
      });
  }, [createAnonymousDraft, setTokenInStore, store]);

  // Sync server debounced (doar creare): backup pentru resume de pe alt device.
  useEffect(() => {
    if (isEdit || !token || !draftLoaded || publishing || draftGone) return;
    const handle = setTimeout(sendDraft, 1500);
    return () => clearTimeout(handle);
  }, [updatedAt, token, isEdit, draftLoaded, publishing, draftGone, sendDraft]);

  // b3: memoria ciornei publicate se goleste abia dupa plecarea de pe pagina, ca
  // formularul sa nu mai arate primul pas intre reusita si pagina cererii
  const clearOnLeave = useRef(false);
  useEffect(() => () => {
    if (!clearOnLeave.current) return;
    clearOnLeave.current = false;
    store.getState().reset();
  }, [store]);

  // f2: un cont de firma / admin nu poate publica — afla de la inceput
  const me = useMe();
  const nonClient = isNonClientRole(me.data?.role);

  // la editare: abia dupa trecerea pe memoria editarii (altfel pasii ar randa, si
  // ar putea scrie, peste ciorna cererii noi)
  const ready = isEdit ? Boolean(editRequest.data) && editReady : Boolean(token && draft.data);
  // m1 (etapa 12): fazele si ecranele intra in istoricul browserului (Back / Forward), fara
  // sa schimbe adresa; abia cu ciorna / editarea incarcata, ca locul din store sa fie cel real
  useEffect(() => {
    if (!ready) return;
    return startConfiguratorHistory({
      canLeaveForward: canLeaveScreenForward,
      onForwardBlocked: () => store.getState().requestContinue(),
      screenCount: (roomIndex, s) => {
        const room = s.roomInstances[roomIndex];
        return room ? roomScreens(room, s.details.hasOwnProject === true).length : 0;
      },
      onTraverse: closeOpenDialogs,
    });
  }, [ready, store]);
  // m15 (revizuire etapa 12): la schimbarea ecranului — „Inapoi” / „Continua” din pagina sau
  // Back / Forward din browser — focusul trece pe titlul ecranului nou (cititorul de ecran il
  // anunta), fara derulare; la incarcarea paginii focusul nu se muta
  const navKey = useConfiguratorStore((s) => JSON.stringify(positionOf(s)));
  const screenRef = useRef<HTMLElement | null>(null);
  const navKeySeen = useRef<string | null>(null);
  useEffect(() => {
    if (!ready) return;
    if (navKeySeen.current === null || navKeySeen.current === navKey) {
      navKeySeen.current = navKey;
      return;
    }
    navKeySeen.current = navKey;
    const root = screenRef.current;
    const title =
      root?.querySelector<HTMLElement>('[data-question-id] h2, [data-question-id] h3') ??
      root?.querySelector<HTMLElement>('h2, h3') ??
      document.querySelector<HTMLElement>('h1.page-title');
    if (!title) return;
    if (!title.hasAttribute('tabindex')) title.setAttribute('tabindex', '-1');
    title.classList.add('focus:outline-none');
    title.focus({ preventScroll: true });
  }, [ready, navKey]);
  if (!ready) {
    const failed = isEdit ? editRequest.isError : bootstrapFailed || (draft.isError && !(draft.error instanceof ApiError && draft.error.status === 404));
    const retrying = isEdit ? editRequest.isFetching : creatingDraft || draft.isFetching;
    if (failed) return (
      <div className="mx-auto flex max-w-lg flex-col items-center gap-4 rounded-xl bg-surface px-6 py-12 text-center shadow sm:mt-10 sm:px-10" role="alert">
        <h1 className="section-title">{t('bootstrap.title')}</h1>
        <p className="text-lead text-muted-foreground">{t(rateLimited && !isEdit ? 'bootstrap.rateLimited' : 'bootstrap.description')}</p>
        <Button type="button" variant="walnut" size="xl" className="mt-2 w-full sm:w-auto" disabled={retrying || (rateLimited && !isEdit)} onClick={() => {
          if (isEdit) void editRequest.refetch();
          else if (token) void draft.refetch();
          else void createAnonymousDraft(resetOnCreate.current);
        }}>{t('bootstrap.retry')}</Button>
      </div>
    );
    return <WizardSkeleton label={t('loading')} />;
  }

  const uploadTarget: AttachmentTarget = isEdit
    ? { kind: 'request', id: editId! }
    : { kind: 'draft', token: token! };

  // alegerea de pe pasul de pornire: modul e singura sursa (b8) — setStartMode
  // aduce dupa el hasOwnProject si bifele de ajutor ale camerelor — apoi la cos.
  // Trecerea pe "Am nevoie de ajutor" cu raspunsuri deja date cere confirmare (b8-3).
  const applyStartMode = (mode: StartMode) => {
    setStartMode(mode);
    setPhase('cart');
  };
  const pickStartMode = (mode: StartMode) => {
    if (mode === 'DESIGN_HELP' && startMode !== 'DESIGN_HELP') {
      // piesele din Studio 3D nu se bifeaza, deci nu-si pierd nimic
      const answered = store.getState().roomInstances.filter((r) => !r.needsDesignHelp && !isStudioRoom(r) && roomHasAnswers(r));
      if (answered.length > 0) {
        const labels = roomInstanceLabels(store.getState().roomInstances, (rt) => t(`rooms.type.${rt}`));
        setModeConfirm(answered.map((r) => labels.get(r.localId) ?? ''));
        return;
      }
    }
    applyStartMode(mode);
  };

  const phaseOrder = designHelp ? DESIGN_HELP_PHASE_ORDER : PHASE_ORDER;
  const phaseIndex = Math.max(0, phaseOrder.indexOf(phase));
  // m5 (revizuire etapa 8): la editare ultimul pas salveaza, nu publica; republicarea cu modificari publica din nou
  const savesOnly = isEdit && !repost;
  const phaseLabels = phaseOrder.map((p) =>
    savesOnly && p === 'review' ? t('edit.phaseReview') : t(`phases.${p}`),
  );
  // clic pe o faza trecuta din bara de sus (b8, pasul 6); la "Detalii camere" se
  // deschide prima camera care are intrebari (nu una bifata "am nevoie de ajutor")
  const goToPhase = (index: number) => {
    const target = phaseOrder[index];
    if (!target || index >= phaseIndex) return;
    if (target === 'rooms') {
      const rooms = store.getState().roomInstances;
      const active = rooms[store.getState().activeRoomIndex];
      if (!active || active.needsDesignHelp) {
        const first = rooms.findIndex((r) => !r.needsDesignHelp);
        if (first < 0) return;
        setActiveRoom(first);
      }
    }
    setPhase(target);
  };

  // sumarul isi are propria asezare (carduri + coloana de publicare); "Fisa cererii"
  // insoteste fazele in care exista deja camere de urmarit
  const onStart = phase === 'start';
  const inReview = phase === 'review';
  const showSheet = phase === 'rooms' || phase === 'uploads' || phase === 'details';
  // la pasul de camere, coloana din dreapta tine cosul; "Fisa cererii" ii ia locul
  // cand incep intrebarile, deci asezarea paginii nu sare intre cele doua faze
  const showBasket = phase === 'cart';
  const showSide = showSheet || showBasket;
  const editReview = inReview && savesOnly;
  // PL-3: cererea unei singure firme nu are voie sa vorbeasca despre „firmele din zona”
  const directTarget = (isEdit ? editRequest.data?.directCompany : draft.data?.directCompany) ?? null;
  const headTitle = inReview ? t(editReview ? 'edit.phaseReview' : 'review.title') : t(isEdit ? 'editTitle' : 'title');
  const headSubtitle = inReview
    ? t(editReview ? 'edit.reviewSubtitle' : 'review.subtitle')
    : isEdit
      ? t('editSubtitle')
      : phase === 'start'
        ? directTarget
          ? t('subtitleDirect', { company: directTarget.companyName })
          : t('subtitle')
        : null;
  const editedRequest = isEdit ? (firstLoadedRequest.current ?? editRequest.data) : undefined;
  const resumeRooms = store.getState().roomInstances.map((r) => r.roomType);

  return (
    <DirectCompanyProvider value={directTarget?.companyName}>
      <div className="flex flex-col gap-3 max-sm:-mt-4 sm:gap-6">
        {/* cerere neterminata gasita: continua sau incepe din nou (fara salvare) */}
        <Dialog open={resumePrompt} onOpenChange={setResumePrompt}>
          <DialogContent
            // focusul pe „Continuă”: primul buton din DOM e „Începe o cerere nouă”, iar un Enter din reflex ar arunca raspunsurile
            onOpenAutoFocus={(e) => {
              e.preventDefault();
              resumeContinue.current?.focus();
            }}
            className="max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] overflow-y-auto p-5 sm:p-6 [&>button]:right-6 [&>button]:top-6 [&>button]:rounded-full [&>button]:bg-surface/90 [&>button]:shadow-sm sm:[&>button]:right-7 sm:[&>button]:top-7"
          >
            {/* camerele lasate aici, in poza: omul recunoaste cererea inainte sa citeasca */}
            {resumePrompt && resumeRooms.length > 0 && (
              <RequestCover roomTypes={resumeRooms} size="card" ratio="16/9" chip sizes="(max-width: 639px) 100vw, 512px" className="mb-5" />
            )}
            <DialogHeader>
              <DialogTitle>{t('resume.title')}</DialogTitle>
              <DialogDescription>{t('resume.description')}</DialogDescription>
            </DialogHeader>
            {/* pe telefon actiunea principala sta prima */}
            <DialogFooter className="flex-col-reverse gap-2 sm:flex-row">
              {/* B5: contur vizibil — varianta ghost se pierdea pe fundal */}
              <Button type="button" variant="outline" size="lg" onClick={startFresh}>
                <FilePlus2 aria-hidden />
                {t('resume.startFresh')}
              </Button>
              <Button ref={resumeContinue} type="button" variant="walnut" size="lg" className="max-sm:h-12 max-sm:text-base" onClick={() => setResumePrompt(false)}>
                <History aria-hidden />
                {t('resume.continue')}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* pe telefon antetul e un singur rand: titlul mic si starea ciornei; intrebarea e titlul mare al ecranului */}
        <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 sm:items-end sm:gap-x-8">
          <div className="flex min-w-0 items-center sm:flex-col sm:items-start sm:gap-2">
            {isEdit && editId && (
              <Link
                href={`/requests/${editId}`}
                onClick={() => {
                  explicitExit.current = true;
                }}
                className="inline-flex min-h-11 items-center gap-1.5 self-start text-sm font-medium text-walnut hover:text-walnut-deep max-sm:-ml-3 max-sm:w-11 max-sm:shrink-0 max-sm:justify-center"
              >
                <ArrowLeft aria-hidden className="h-4 w-4 max-sm:h-5 max-sm:w-5" />
                <span className="max-sm:sr-only">{t('edit.backToRequest')}</span>
              </Link>
            )}
            <p className="kicker text-xs max-sm:hidden">{t(isEdit ? 'editKicker' : 'kicker')}</p>
            <h1 className={cn('page-title min-w-0', !onStart && 'max-sm:text-xl max-sm:leading-7')}>{headTitle}</h1>
          </div>
          {/* la editare nu exista ciorna: modificarile se salveaza abia din Sumar */}
          {!isEdit && !draftGone && (
            <DraftStatus
              saving={patchDraft.isPending}
              failed={patchDraft.isError && !publishing}
              savedAt={patchDraft.isSuccess ? draft.dataUpdatedAt : 0}
              onRetry={sendDraft}
              onlyProblems={onStart}
            />
          )}
          {headSubtitle && (
            <p
              className={cn(
                'page-lead basis-full',
                !onStart && 'max-sm:text-sm',
                // pe telefon intra primul raspuns in locul lui: la editare, si cand banda firmei spune deja cui merge cererea
                !inReview && (isEdit || directTarget) && 'max-sm:hidden',
              )}
            >
              {headSubtitle}
            </p>
          )}
        </header>

        {/* d5: ciorna a fost continuata pe alt dispozitiv — fara salvari, continutul ramane */}
        {!isEdit && draftGone && (
          <p role="alert" className="rounded-lg bg-amber-soft px-4 py-3 text-sm text-ink-2">
            {t('draft.continuedElsewhere')}{' '}
            <Link href="/requests" className="font-semibold text-walnut-deep underline underline-offset-4">
              {t('draft.openMyDrafts')}
            </Link>
          </p>
        )}

        {/* f2: doar un cont de client publica cereri */}
        {!isEdit && nonClient && <ClientOnlyNote />}

        {/* sub antet pe ecrane mici si in fazele fara coloana laterala; altfel sta in coloana */}
        {editedRequest && <EditNotice request={editedRequest} repost={repost} folded={showSide} className={cn(showSide && 'lg:hidden')} />}

        <DesignHelpConfirmDialog
          open={modeConfirm !== null}
          rooms={modeConfirm ?? []}
          wholeRequest
          onCancel={() => setModeConfirm(null)}
          onConfirm={() => {
            setModeConfirm(null);
            applyStartMode('DESIGN_HELP');
          }}
        />

        {/* PL-3: cererea din formularul cu brandul unei firme merge doar la ea */}
        {directTarget && <DirectRequestBanner target={directTarget} token={isEdit ? null : token} brief={showSide} />}

        <StepRail
          compact
          label={t('phasesLabel')}
          steps={phaseOrder.map((key, i) => ({ key, label: phaseLabels[i]!, state: i < phaseIndex ? 'done' : i === phaseIndex ? 'now' : 'next' }))}
          onSelect={goToPhase}
          selectLabel={(label) => t('phaseGoTo', { phase: label })}
          position={t('sheet.phaseLabel', { current: phaseIndex + 1, total: phaseOrder.length })}
        />

        {inReview ? (
          <motion.div
            key="review"
            ref={(el: HTMLElement | null) => {
              screenRef.current = el;
            }}
            initial={{ y: 8 }}
            animate={{ y: 0 }}
            transition={{ duration: 0.2, ease: 'easeOut' }}
          >
            <ReviewStep
              token={token}
              editId={editId}
              repost={isEdit && repost}
              uploadTarget={uploadTarget}
              onBack={() => setPhase('details')}
              onEditRoom={(i, stepId) => {
                // "Completeaza" din sumar: camera se redeschide exact la pasul problema
                const state = store.getState();
                const room = state.roomInstances[i];
                if (!room) return;
                state.markRoomCompleted(room.localId, false);
                state.focusRoomStep(i, stepId ? screenIndexForStep(room, stepId, state.details.hasOwnProject === true) : 0);
                setPhase('rooms');
              }}
              onEditDetails={() => setPhase('details')}
              onEditFiles={() => setPhase('uploads')}
              onPublishingChange={onPublishingChange}
              onPublished={(id) => {
                // b3: intai plecarea, apoi golirea memoriei (ecranul "Se publica…" ramane
                // pana apare pagina cererii)
                if (!isEdit) {
                  // tokenul moare la publicare (SEC2-4): nu se mai pastreaza per cerere;
                  // repostul/editarea merg pe rutele autentificate :id. Copia din browser
                  // se sterge acum (o reincarcare / un tab inchis nu mai readuce cererea
                  // publicata ca "Continui?"); memoria din pagina, la demontare.
                  safeRemove(DRAFT_TOKEN_KEY);
                  safeRemove(CONFIGURATOR_STORAGE_KEY);
                  clearOnLeave.current = true;
                }
                // la editare: editarea salvata se sterge acum si nu mai poate fi reluata;
                // store-ul revine pe ciorna cererii noi (neatinsa, b8) la demontare
                // m1: intrarile formularului ramase in istoric nu mai duc in cererea publicata
                forgetConfiguratorHistory();
                if (isEdit) finishEditSession();
                // mesajul de reusita il arata pagina cererii, la montare (semn de o singura folosinta)
                leavePublishNotice(id, isEdit && repost ? 'reposted' : isEdit ? 'editSaved' : 'published');
                router.push(`/requests/${id}`);
              }}
            />
          </motion.div>
        ) : (
          <div className={cn('grid items-start gap-6', showSide && 'lg:grid-cols-[minmax(0,1fr)_320px] lg:has-[[data-piece3d]]:grid-cols-1')}>
            <motion.section
              key={phase}
              ref={(el: HTMLElement | null) => {
                screenRef.current = el;
              }}
              // doar o miscare scurta: raspunsurile se vad din prima clipa
              initial={{ y: 8 }}
              animate={{ y: 0 }}
              transition={{ duration: 0.2, ease: 'easeOut' }}
              className={SHEET_CLASS}
            >
          {phase === 'start' && (
            <StartModeStep value={startMode} onPick={pickStartMode} />
          )}
          {phase === 'cart' && (
            <RoomCartStep
              uploadTarget={uploadTarget}
              onBack={() => setPhase('start')}
              onContinue={() => {
                // "am nevoie de ajutor": fara chestionar per camera — direct la fisiere
                // camerele bifate "am nevoie de ajutor" sar intrebarile (PO g0-8)
                const first = store.getState().roomInstances.findIndex((r) => !r.needsDesignHelp);
                if (designHelp || first < 0) {
                  setPhase('uploads');
                  return;
                }
                setActiveRoom(first);
                setPhase('rooms');
              }}
            />
          )}
          {phase === 'rooms' && !designHelp && (
            <RoomFlowRunner
              uploadTarget={uploadTarget}
              onExitToCart={() => setPhase('cart')}
              onAllDone={() => setPhase('uploads')}
            />
          )}
          {phase === 'uploads' && (
            <UploadsStep
              target={uploadTarget}
              onBack={() => setPhase(designHelp ? 'cart' : 'rooms')}
              onContinue={() => setPhase('details')}
            />
          )}
          {phase === 'details' && (
            <DetailsStep onBack={() => setPhase('uploads')} onContinue={() => setPhase('review')} />
          )}
            </motion.section>

            {showSide && (
              <div
                className={cn(
                  // -m-4 + p-4: loc pentru umbra, pe care derularea ar taia-o
                  'min-w-0 flex-col gap-5 lg:sticky lg:top-[68px] lg:-m-4 lg:max-h-[calc(100dvh-68px)] lg:overflow-y-auto lg:p-4 [&>*]:shrink-0',
                  // cosul are pe ecrane mici banda lui din pas (CartBasketStrip)
                  showBasket ? 'hidden lg:flex' : 'flex',
                )}
              >
                {editedRequest && <EditNotice request={editedRequest} repost={repost} className="hidden lg:flex" />}
                {showBasket ? (
                  <CartBasket uploadTarget={uploadTarget} />
                ) : (
                  <RequestSheet
                    phase={phase}
                    phaseOrder={phaseOrder}
                    designHelp={designHelp}
                    repost={repost}
                    // b10: fisierele cererii, fara imaginile 3D ale pieselor si fara cele scoase
                    filesCount={attachmentState.attachments.filter((a) => !uncountedFileIds.split(' ').includes(a.id)).length}
                    collapsible
                  />
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </DirectCompanyProvider>
  );
}
