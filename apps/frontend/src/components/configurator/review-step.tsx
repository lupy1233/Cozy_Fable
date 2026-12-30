'use client';

import {
  ROOM_KIND,
  getFlow,
  mergeAccountEmail,
  type ConfiguratorContentInput,
  type ContactPreferenceInput,
  type QuestionStep,
} from '@marketplace/shared';
import { ArrowLeft, Check, Loader2, Lock, LogIn, PencilRuler, Send, Wrench } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useMemo, useRef, useState } from 'react';
import { RequestCover } from '@/app/[locale]/_components/request-cover';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { ApiError } from '@/lib/api';
import { cn } from '@/lib/utils';
import { useMe } from '@/hooks/use-auth';
import {
  useAttachmentsStateFor,
  useDraftCoverage,
  useEditRequestById,
  usePublishDraft,
  useRemoveAttachmentFor,
  type AttachmentTarget,
} from '@/hooks/use-requests';
import { useRouter } from '@/i18n/routing';
import { excludedFileIds, useConfiguratorStore, type RoomInstance } from '@/stores/configurator-store';
import { synchronizeStudioSnapshots, invalidStudioRequestEntries } from '@/stores/studio-transfer';
import { ApproxLengthNote, needsApproxLength } from './approx-length-field';
import { InspirationPicker } from './inspiration-picker';
import { ReviewFactsCard } from './review-facts-card';
import { budgetPayload, isBudgetChosen } from './budget-choice';
import { RailNode } from './review-rail';
import { ReviewRoomCard, type ReviewRoomIssue } from './review-room-card';
import { anyRoomNeedsDesignHelp, roomInstanceLabels, toServerRoom } from './room-payload';
import { toast } from '@/components/ui/toaster';
import { roomIssue } from './room-screens';
import { AttachmentThumb } from './attachment-item';
import { ClientOnlyNote, isNonClientRole } from './client-only-note';
import { useReviewSnapshots } from './snapshot3d-sync';
import { SNAPSHOT3D_STEP_ID, snapshot3dIds } from '@/stores/snapshot3d';
import { editSnapshotIdsToRemove, resetEditSnapshotFiles } from '@/stores/edit-snapshot-files';
import { BELOW_LG, useMediaQuery } from '@/components/ui/use-media-query';
import { loginTarget } from '@/lib/session-lost';
import { StickyActionBar } from './sticky-action-bar';
import { summaryLabel } from './summary-rows';
import { PostClaimEditConfirm } from './post-claim-edit-confirm';
import { useRepostWithChangesById } from './use-repost-with-changes';
import { useDirectCompany } from './wizard-frame';

// c11: numaratoarea din Sumar, ca in cos — „2 camere · 3 piese” (o piesa nu e o camera)
export function cartCountLabel(rooms: Pick<RoomInstance, 'roomType'>[], t: (key: string, values?: { count: number }) => string): string {
  const roomCount = rooms.filter((r) => ROOM_KIND[r.roomType] === 'room').length;
  const pieceCount = rooms.length - roomCount;
  const parts = [
    roomCount > 0 ? t('cart.countRooms', { count: roomCount }) : null,
    pieceCount > 0 ? t('cart.countPieces', { count: pieceCount }) : null,
  ].filter((p): p is string => p !== null);
  if (parts.length === 0) return t('cart.totalRooms', { count: 0 });
  const label = parts.join(' · ');
  return label.charAt(0).toUpperCase() + label.slice(1);
}

// O problema de camera intoarsa de server: details[] de la CONFIGURATOR_ANSWERS_INVALID /
// FILE_SCAN_BLOCKED sau obiectul {roomIndex} de la CONFIGURATOR_FLOW_VERSION_UNSUPPORTED.
interface ServerRoomIssue {
  roomIndex: number;
  stepId: string | null;
  messageKey: string;
}

function serverRoomIssues(code: string | null, details: unknown): ServerRoomIssue[] {
  const read = (d: unknown): ServerRoomIssue | null => {
    if (!d || typeof d !== 'object') return null;
    const o = d as { roomIndex?: unknown; stepId?: unknown; messageKey?: unknown };
    if (typeof o.roomIndex !== 'number') return null;
    return {
      roomIndex: o.roomIndex,
      stepId: typeof o.stepId === 'string' ? o.stepId : null,
      messageKey: typeof o.messageKey === 'string'
        ? o.messageKey
        : code === 'CONFIGURATOR_FLOW_VERSION_UNSUPPORTED' ? 'validation.flowVersionUnsupported' : 'validation.answerInvalid',
    };
  };
  const list = Array.isArray(details) ? details.map(read) : [read(details)];
  return list.filter((issue): issue is ServerRoomIssue => issue !== null);
}

// E-admin-platform-45: REQUEST_CONTACT_INFO_IN_TEXT cu { field: 'description' } = mesajul
// pentru firme din Detalii contine date de contact (politica BLOCK).
function hasDescriptionContact(code: string | null, details: unknown): boolean {
  return code === 'REQUEST_CONTACT_INFO_IN_TEXT' && Array.isArray(details) &&
    details.some((d) => d && typeof d === 'object' && (d as { field?: unknown }).field === 'description');
}

// E-client-34: photoId-urile ale caror notita contine date de contact (politica BLOCK)
function inspirationNoteContactIds(code: string | null, details: unknown): string[] {
  if (code !== 'REQUEST_CONTACT_INFO_IN_TEXT' || !Array.isArray(details)) return [];
  return details.flatMap((d) => {
    if (!d || typeof d !== 'object') return [];
    const o = d as { field?: unknown; photoId?: unknown };
    return o.field === 'inspirationNote' && typeof o.photoId === 'string' ? [o.photoId] : [];
  });
}

// E-client-34: VALIDATION_ERROR cu field 'inspirationPhotos' = camera aleasa nu mai exista in cerere
function inspirationRoomUnknownIds(code: string | null, details: unknown): string[] {
  if (code !== 'VALIDATION_ERROR' || !Array.isArray(details)) return [];
  return details.flatMap((d) => {
    if (!d || typeof d !== 'object') return [];
    const o = d as { field?: unknown; photoId?: unknown };
    return o.field === 'inspirationPhotos' && typeof o.photoId === 'string' ? [o.photoId] : [];
  });
}

// VALIDATION_ERROR cu `path` in details = campuri din Detalii (ex. contactele).
function hasDetailPaths(details: unknown): boolean {
  return Array.isArray(details) && details.some((d) => d && typeof d === 'object' && 'path' in d);
}

// m7: cat asteptam stergerea fisierelor camerelor scoase inainte sa renuntam
export const FILE_REMOVAL_TIMEOUT_MS = 10_000;

// mesajul serverului dupa „Publica”: primeste focusul, iar locul de deasupra il scoate de sub antetul lipit de sus
const SERVER_MESSAGE = 'scroll-mt-20 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-crimson';

export function ReviewStep({
  token,
  editId,
  repost = false,
  uploadTarget,
  onBack,
  onEditRoom,
  onEditDetails,
  onEditFiles,
  onPublished,
  onPublishingChange,
}: {
  // mod creare: tokenul draftului; mod editare: id-ul cererii publicate
  token: string | null;
  editId?: string;
  // f6-2: cererea expirata — salvarea aplica modificarile SI o republica (o singura data)
  repost?: boolean;
  // sursa atasamentelor pentru preview-urile din sumar (item 10)
  uploadTarget: AttachmentTarget;
  onBack: () => void;
  // stepId (optional): pasul la care se redeschide camera ("Completeaza")
  onEditRoom: (index: number, stepId?: string) => void;
  onEditDetails: () => void;
  onEditFiles?: () => void;
  onPublished: (requestId: string) => void;
  // b3: true de la clic pana la reusita (wizard-ul opreste salvarea ciornei), false la esec
  onPublishingChange?: (busy: boolean) => void;
}) {
  const t = useTranslations('Configurator');
  const tr = useTranslations('Requests');
  const router = useRouter();
  const directCompany = useDirectCompany();
  const me = useMe();
  const authed = !!me.data;
  // f2: firma / adminul nu publica; vede nota in locul butonului
  const nonClient = isNonClientRole(me.data?.role);
  const isEdit = Boolean(editId);
  const removeAttachment = useRemoveAttachmentFor(uploadTarget);
  const rooms = useConfiguratorStore((s) => s.roomInstances);
  // b6 + M1: fisierele camerelor scoase si cele ascunse (poza 3D) ale camerelor bifate nu
  // pleaca la firme si nu sunt fisiere ale proiectului; pe ciorna se sterg inainte de publicare
  const discardedFiles = useConfiguratorStore((s) => s.discardedFiles);
  const discarded = useMemo(() => excludedFileIds(rooms, discardedFiles), [rooms, discardedFiles]);
  // m7: publicarea nu pleaca daca fisierele de mai sus n-au putut fi scoase de pe ciorna
  const [cleanupFailed, setCleanupFailed] = useState(false);
  const studioScenes = useConfiguratorStore((s) => s.studioScenes);
  const synchronizedScenes = useMemo(() => synchronizeStudioSnapshots(studioScenes ?? [], rooms), [studioScenes, rooms]);
  const invalidStudioEntries = useMemo(() => invalidStudioRequestEntries(synchronizedScenes), [synchronizedScenes]);
  const details = useConfiguratorStore((s) => s.details);
  const startMode = useConfiguratorStore((s) => s.startMode);
  const designHelp = startMode === 'DESIGN_HELP';
  const inspirationPhotoIds = useConfiguratorStore((s) => s.inspirationPhotoIds);
  const inspirationMeta = useConfiguratorStore((s) => s.inspirationMeta);
  const setInspirationRoom = useConfiguratorStore((s) => s.setInspirationRoom);
  const setDetails = useConfiguratorStore((s) => s.setDetails);
  const setInspirationPhotos = useConfiguratorStore((s) => s.setInspirationPhotos);
  const syncCompletion = useConfiguratorStore((s) => s.syncCompletion);
  const ownProject = details.hasOwnProject === true;
  const labels = roomInstanceLabels(rooms, (rt) => t(`rooms.type.${rt}`));
  const roomLabel = (localId: string) => labels.get(localId) ?? '';
  const attachmentState = useAttachmentsStateFor(uploadTarget);
  const attachments = attachmentState.attachments;
  // d4: imaginile 3D ale pieselor (miniatura in card, desenare ascunsa, urcare)
  const snapshots = useReviewSnapshots({ rooms, attachments, target: uploadTarget, isEdit });
  const publishDraft = usePublishDraft(token ?? '');
  const editRequest = useEditRequestById(editId ?? '');
  const repostWithChanges = useRepostWithChangesById(editId ?? '');
  const isRepost = isEdit && repost;
  const publish = isRepost ? repostWithChanges : isEdit ? editRequest : publishDraft;
  // urcarea snapshot-urilor 3D dinaintea publish-ului (R4)
  const [preparing, setPreparing] = useState(false);
  // a6: cu adresa completata intrebam serverul daca exista vreo firma in zona; la NONE aratam
  // avertismentul inaintea butonului (publicarea ramane posibila). UNKNOWN / eroare → nimic.
  // Trimisa unei singure firme, cererea ajunge la ea oriunde ar fi, iar echipa nu cauta alta.
  const coverage = useDraftCoverage(isEdit || directCompany ? null : token, {
    addressText: details.addressText,
    city: details.city,
    county: details.county,
    country: details.country ?? 'RO',
  });
  const noCoverage = !isEdit && !directCompany && coverage.data?.coverage === 'NONE';

  // titlul nu mai e cerut: e generat automat pe server din camere + oras
  // b11: bugetul ales de client (o suma sau "Prefer sa nu spun") face parte din Date generale
  const detailsComplete = Boolean(
    isBudgetChosen(details) &&
      details.addressText &&
      details.county &&
      details.city &&
      (details.contactPreferences?.length ?? 0) > 0,
  );
  // Completitudinea vine din validarea stricta de publicare (aceeasi functie ca
  // serverul), nu din flag-ul `completed` al runner-ului — drafturi vechi sau
  // camere editate partial nu mai ajung la un 400 opac (E-client-2).
  // camerele bifate "am nevoie de ajutor" nu au chestionar (roomIssue = null) — e suficient sa existe
  const localIssues = useMemo(
    () => rooms.map((r) => !r.needsDesignHelp && invalidStudioEntries.has(r.localId) ? { stepId: 'config3d', messageKey: 'validation.studioPieceDoesNotFit' } : roomIssue(r, { ownProject })),
    [rooms, ownProject, invalidStudioEntries],
  );
  const allRoomsComplete =
    rooms.length > 0 && localIssues.every((issue) => issue === null);

  // flag-ul `completed` (bifele din runner) urmeaza validarea
  useEffect(() => {
    syncCompletion(ownProject);
  }, [ownProject, syncCompletion]);

  // Emailul contului pe primul loc + plafoanele (max 2 per canal, max 4), cu
  // acelasi helper ca serverul; clientul vede ce s-a scos INAINTE de publicare.
  const accountEmail = me.data?.email ?? null;
  const [droppedContacts, setDroppedContacts] = useState<ContactPreferenceInput[]>([]);
  useEffect(() => {
    if (!accountEmail) return;
    const current = (details.contactPreferences ?? []) as ContactPreferenceInput[];
    const merged = mergeAccountEmail(current, accountEmail);
    if (JSON.stringify(merged.contacts) === JSON.stringify(current)) return;
    setDetails({ contactPreferences: merged.contacts });
    if (merged.dropped.length > 0) setDroppedContacts(merged.dropped);
  }, [accountEmail, details.contactPreferences, setDetails]);

  // m7: sterge fisierele, cu limita de timp; un fisier deja disparut (404) e considerat sters
  const removeFiles = async (ids: string[]): Promise<boolean> => {
    if (ids.length === 0) return true;
    const all = Promise.all(ids.map((id) => removeAttachment.mutateAsync(id).then(
      () => true,
      (err: unknown) => err instanceof ApiError && err.status === 404,
    ))).then((results) => results.every(Boolean));
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<boolean>((resolve) => { timer = setTimeout(() => resolve(false), FILE_REMOVAL_TIMEOUT_MS); });
    try {
      return await Promise.race([all, timeout]);
    } finally {
      clearTimeout(timer);
    }
  };

  const doPublish = async () => {
    if (!detailsComplete || !allRoomsComplete || preparing || nonClient) return;
    setCleanupFailed(false);
    onPublishingChange?.(true);

    // D-3D-4 + d4: imaginea PNG a pieselor configurate 3D (answers.snapshot3d). Imaginile
    // asteptate urca acum (ciorna: de obicei deja urcate; editare: abia la salvare). O piesa
    // fara imaginea configuratiei de acum pleaca fara imagine — niciodata cu una veche.
    // Best-effort: un esec de urcare nu blocheaza publicarea (pas optional).
    let stripSnapshotRooms = new Set<string>();
    let staleSnapshotIds = new Set<string>();
    setPreparing(true);
    try {
      const plan = await snapshots.prepareForPublish();
      stripSnapshotRooms = plan.stripRooms;
      staleSnapshotIds = new Set(plan.removeIds);
      // b6 + M1: schitele camerelor scoase (nesterse la scoatere) si poza 3D a camerelor
      // bifate se sterg acum de pe ciorna, altfel ar pleca la firme drept fisiere ale
      // proiectului. d4: la fel imaginile 3D vechi. m7: lista neincarcata sau o stergere
      // esuata opresc publicarea.
      const latest = useConfiguratorStore.getState();
      const removeBefore = new Set([...excludedFileIds(latest.roomInstances, latest.discardedFiles), ...staleSnapshotIds]);
      if (!isEdit && removeBefore.size > 0) {
        const ok = attachmentState.isSuccess && await removeFiles(attachments.filter((a) => removeBefore.has(a.id)).map((a) => a.id));
        if (!ok) {
          setCleanupFailed(true);
          onPublishingChange?.(false);
          return;
        }
      }
    } finally {
      setPreparing(false);
    }

    // b11: treapta derivata din suma (aceeasi regula ca serverul) + suma aleasa de client;
    // fara cadere pe o treapta pusa din oficiu
    const budget = budgetPayload(details);
    const payload: ConfiguratorContentInput = {
      description: details.description ?? '',
      budgetRange: budget.budgetRange,
      budgetEstimateRon: budget.budgetEstimateRon,
      budgetDeclared: budget.budgetDeclared,
      deadlineBucket:
        (details.deadlineBucket as ConfiguratorContentInput['deadlineBucket']) || undefined,
      // b8: derivat din camere (serverul il recalculeaza oricum); modul = singura sursa pentru proiect
      includesPaidDesign: anyRoomNeedsDesignHelp(rooms),
      hasOwnProject: startMode === 'OWN_PROJECT',
      addressText: details.addressText!,
      // b12: gol = nimic (la editare serverul il goleste)
      addressDetails: details.addressDetails?.trim() || undefined,
      county: details.county!,
      city: details.city!,
      country: details.country ?? 'RO',
      // camerele bifate pleaca doar cu tipul, fisierele lor si bifa (PO b8-3)
      // d4: camerele citite acum din store (imaginile urcate mai sus sunt deja in raspunsuri)
      rooms: useConfiguratorStore.getState().roomInstances.map((r) => {
        const room = toServerRoom(r);
        if (!stripSnapshotRooms.has(r.localId)) return { sourceLocalId: r.localId, ...room };
        const answers = { ...room.answers };
        delete answers[SNAPSHOT3D_STEP_ID];
        return { sourceLocalId: r.localId, ...room, answers };
      }),
      contactPreferences: (details.contactPreferences ?? []) as ContactPreferenceInput[],
      // E-client-34: notita + camera per poza (camera doar daca inca exista in cos)
      inspirationPhotos: inspirationPhotoIds.map((photoId) => {
        const m = inspirationMeta?.[photoId];
        return {
          photoId,
          note: m?.note?.trim() || undefined,
          roomLocalId: m?.roomLocalId && rooms.some((r) => r.localId === m.roomLocalId) ? m.roomLocalId : undefined,
        };
      }),
      studioScenes: synchronizedScenes,
    };
    // mutateAsync (nu callback-uri pe mutate): continuarea ruleaza si daca pagina se demonteaza
    let req: Awaited<ReturnType<typeof publish.mutateAsync>>;
    try {
      req = await publish.mutateAsync(payload);
    } catch {
      // eroarea o arata publish.error
      onPublishingChange?.(false);
      return;
    }
    // b6 + M1: la editare fisierele de mai sus sunt ale cererii; se sterg abia acum, dupa ce
    // salvarea a reusit. m7: o stergere care nu raspunde nu tine ecranul la nesfarsit.
    if (isEdit && editId) {
      // d4 + M2: plus toate imaginile 3D atinse de editare (si la incercarile esuate dinainte)
      // pe care cererea salvata nu le foloseste — pe piesa ramane doar imaginea salvata
      // camerele cu "am nevoie de ajutor" pleaca fara raspunsuri → fara imagine 3D
      const saved = new Set(
        payload.rooms.flatMap((r) =>
          snapshot3dIds({
            answers: (('answers' in r && r.answers) || {}) as Parameters<typeof snapshot3dIds>[0]['answers'],
          }),
        ),
      );
      const unusedSnapshots = editSnapshotIdsToRemove(editId, saved);
      resetEditSnapshotFiles(editId);
      const stale = [...new Set([
        ...(req.attachments ?? []).filter((a) => discarded.has(a.id) || staleSnapshotIds.has(a.id)).map((a) => a.id),
        ...unusedSnapshots,
      ])];
      if (!(await removeFiles(stale))) {
        // ce n-a putut fi sters se sterge la iesirea din editare (finishEditSession)
        resetEditSnapshotFiles(editId, unusedSnapshots);
        toast.warning(t('review.filesLeftWarning'));
      }
    }
    onPublished(req.id);
  };

  const apiErr = publish.error ? publish.error instanceof ApiError ? publish.error.code : 'GENERIC' : null;
  const apiDetails = publish.error instanceof ApiError ? publish.error.details : undefined;
  // b9 (etapa 8): sesiunea a expirat / a fost inchisa de o alta autentificare — mesaj clar si
  // drumul inapoi aici dupa login (faza "review" e deja salvata in ciorna / in editare)
  const sessionExpired =
    apiErr === 'UNAUTHORIZED' ||
    apiErr === 'SESSION_SUPERSEDED' ||
    (publish.error instanceof ApiError && publish.error.status === 401);
  const sessionLoginHref = loginTarget(isEdit && editId ? `/requests/${editId}/edit` : '/requests/new', '', { expired: true });
  // j1: pe telefon (sub lg) "Inapoi" si actiunea principala stau in bara lipita jos; pe desktop
  // in coloana de publicare. Un singur buton in pagina la orice latime (nu doua ascunse cu CSS).
  const isPhone = useMediaQuery(BELOW_LG);
  const errorRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (apiErr) errorRef.current?.focus();
  }, [apiErr, publish.failureCount]);
  // si aici: pe telefon mesajul sta sus, mult deasupra butonului apasat
  const cleanupRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (cleanupFailed) cleanupRef.current?.focus();
  }, [cleanupFailed]);

  // pozele retrase din galerie intre timp: scoase din selectie, clientul
  // apasa din nou pe Publica (INSPIRATION_UNAVAILABLE, details.photoIds)
  useEffect(() => {
    if (apiErr !== 'INSPIRATION_UNAVAILABLE') return;
    const ids = (apiDetails as { photoIds?: unknown } | undefined)?.photoIds;
    if (!Array.isArray(ids) || ids.length === 0) return;
    const gone = new Set(ids.filter((id): id is string => typeof id === 'string'));
    const selected = useConfiguratorStore.getState().inspirationPhotoIds;
    if (selected.some((id) => gone.has(id))) setInspirationPhotos(selected.filter((id) => !gone.has(id)));
  }, [apiErr, apiDetails, setInspirationPhotos]);

  // E-client-34: camera unei poze dispare din cerere intre timp: legatura se scoate, clientul alege din nou
  const unknownRoomPhotoIds = inspirationRoomUnknownIds(apiErr, apiDetails);
  useEffect(() => {
    for (const photoId of inspirationRoomUnknownIds(apiErr, apiDetails)) setInspirationRoom(photoId, null);
  }, [apiErr, apiDetails, setInspirationRoom]);
  const blockedNoteIds = inspirationNoteContactIds(apiErr, apiDetails);

  // problemele de camera de la server (indexul = ordinea din store, aceeasi ca in payload)
  const serverIssues = apiErr ? serverRoomIssues(apiErr, apiDetails) : [];
  const describeIssue = (room: RoomInstance, stepId: string | null, messageKey: string): ReviewRoomIssue => {
    const roomLabel = t(`rooms.type.${room.roomType}`);
    const problem = t.has(messageKey) ? t(messageKey) : t('validation.answerInvalid');
    let step: QuestionStep | undefined;
    try {
      step = stepId ? getFlow(room.roomType, room.flowVersion).steps.find((s) => s.id === stepId) : undefined;
    } catch {
      step = undefined;
    }
    // b10: eticheta scurta de rezumat (rezerva = titlul intrebarii)
    if (step && t.has(step.titleKey)) return { stepLabel: summaryLabel(t, step), problem };
    // fara pas cunoscut: versiunea de flow are mesajul ei, restul — mesajul generic de camera
    return { problem: stepId === null && t.has(messageKey) ? problem : t('review.issueRoom', { room: roomLabel }) };
  };
  const issueLine = (room: RoomInstance, issue: ReviewRoomIssue) =>
    issue.stepLabel
      ? t('review.issueRoomStep', { room: t(`rooms.type.${room.roomType}`), step: issue.stepLabel, problem: issue.problem })
      : issue.problem;
  const firstServerIssueByRoom = new Map<number, ServerRoomIssue>();
  for (const issue of serverIssues) {
    if (!firstServerIssueByRoom.has(issue.roomIndex)) firstServerIssueByRoom.set(issue.roomIndex, issue);
  }
  const roomIssues = rooms.map((room, i) => {
    const local = localIssues[i];
    if (local) return { issue: describeIssue(room, local.stepId, local.messageKey), stepId: local.stepId };
    const server = firstServerIssueByRoom.get(i);
    if (server) return { issue: describeIssue(room, server.stepId, server.messageKey), stepId: server.stepId };
    return null;
  });
  const referencedIds = new Set(rooms.flatMap((room) => Object.values(room.answers).flatMap((value) =>
    Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : [],
  )));
  const liveAttachments = attachments.filter((attachment) => !discarded.has(attachment.id));
  const projectFiles = liveAttachments.filter((attachment) => !referencedIds.has(attachment.id));
  // imaginea 3D facuta de formular nu e un fisier pus de client (la fel in „Fișa cererii”)
  const made3d = new Set(rooms.flatMap((room) => snapshot3dIds(room)));
  const ownFiles = liveAttachments.filter((attachment) => !made3d.has(attachment.id)).length;

  // Overlay-ul ramane vizibil si dupa succes (isSuccess), pana la redirect:
  // publish-ul face geocoding pe server si poate dura cateva secunde.
  const publishing = preparing || publish.isPending || publish.isSuccess;

  const readyToPublish = detailsComplete && allRoomsComplete;
  // serverul a refuzat ceva anume: pana la reparatie cardul nu mai spune „Gata de publicare” si nu mai bifeaza ce a picat
  const descriptionRefused = hasDescriptionContact(apiErr, apiDetails);
  const detailsRefused = descriptionRefused || (apiErr === 'VALIDATION_ERROR' && hasDetailPaths(apiDetails));
  const fileRequired = apiErr === 'REQUEST_PROJECT_FILE_REQUIRED' && !!onEditFiles;
  const refused = serverIssues.length > 0 || detailsRefused || fileRequired || blockedNoteIds.length > 0;

  // actiunea principala: "Publica cererea" / "Salveaza modificarile" sau, ca vizitator,
  // autentificarea. Randata intr-un singur loc (cardul de publicare sau bara de pe telefon).
  const roomTypes = rooms.map((r) => r.roomType);
  const primaryAction = (className: string) =>
    authed ? (
      // e3: salvarea unei cereri deja preluate cere confirmare (dialogul din aplicatie)
      <PostClaimEditConfirm editId={editId} onConfirm={() => void doPublish()}>
        {(onClick) => (
          <Button
            type="button"
            variant="walnut"
            size="xl"
            className={cn('px-5', className)}
            disabled={!detailsComplete || !allRoomsComplete || publish.isPending || preparing}
            onClick={onClick}
          >
            <Send aria-hidden />
            {isRepost ? t('review.saveRepost') : isEdit ? t('review.saveEdit') : tr('publish')}
          </Button>
        )}
      </PostClaimEditConfirm>
    ) : (
      <Button
        type="button"
        variant="walnut"
        size="xl"
        // pe telefon fara iconita: textul lung incape pe un rand langa „Înapoi”
        className={cn('h-auto min-h-12 whitespace-normal px-4 py-2 text-sm max-sm:[&_svg]:hidden', className)}
        disabled={!detailsComplete || !allRoomsComplete || me.isPending}
        onClick={() => router.push('/login?redirect=/requests/new')}
      >
        <LogIn aria-hidden />
        {t('review.loginToPublish')}
      </Button>
    );

  return (
    <div className="flex flex-col gap-6">
      {publishing && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-background/85 p-4 backdrop-blur-sm">
          <div role="status" aria-live="polite" className="flex w-full max-w-sm flex-col overflow-hidden rounded-xl bg-surface text-center shadow-lg">
            <RequestCover roomTypes={roomTypes} size="card" ratio="16/9" chip className="rounded-none" />
            <div className="flex flex-col items-center gap-2 px-6 pb-7 pt-5">
              <p className="flex items-center gap-2.5 font-serif text-xl">
                <Loader2 aria-hidden className="h-5 w-5 shrink-0 animate-spin text-walnut motion-reduce:animate-none" />
                {isRepost ? t('review.publishingRepost') : isEdit ? t('review.publishingEdit') : t('review.publishing')}
              </p>
              {/* m2: publicarea asteapta imaginea 3D care inca se pregateste */}
              <p className="text-sm text-muted-foreground">{snapshots.waiting ? t('review.snapshot3d.working') : t('review.publishingHint')}</p>
            </div>
          </div>
        </div>
      )}

      {/* titlul pasului ("Verifica si publica") sta in antetul paginii (wizard) */}
      <div className="grid items-start gap-5 sm:gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        {/* coloana de publicare: eroarea serverului, starea cererii, actiunea principala. Pe telefon sta sus (intai poza si
            „Gata de publicare”, apoi detaliile de verificat); de la lg e coloana din dreapta. Marginile negative lasa loc
            umbrei, pe care derularea ar taia-o */}
        <div className="flex min-w-0 flex-col gap-5 lg:sticky lg:top-[68px] lg:col-start-2 lg:row-start-1 lg:-m-4 lg:max-h-[calc(100dvh-76px)] lg:overflow-y-auto lg:p-4 [&>*]:shrink-0">
          {apiErr && sessionExpired && (
            <div ref={errorRef} tabIndex={-1} role="alert" data-session-expired className={SERVER_MESSAGE}>
              <Alert tone="crimson">
                <p>{t('review.sessionExpired')}</p>
                <Button
                  type="button"
                  variant="outline"
                  size="lg"
                  className="mt-3"
                  onClick={() => router.push(sessionLoginHref)}
                >
                  <LogIn aria-hidden />
                  {t('review.sessionExpiredLogin')}
                </Button>
              </Alert>
            </div>
          )}
          {apiErr && !sessionExpired && (
            <div ref={errorRef} tabIndex={-1} role="alert" className={SERVER_MESSAGE}>
              <Alert tone="crimson">
                <p className="font-medium">
                  {t.has(`apiErrors.${apiErr}`)
                    ? t(`apiErrors.${apiErr}`)
                    : tr.has(`apiErrors.${apiErr}`)
                      ? tr(`apiErrors.${apiErr}`)
                      : t('apiErrors.GENERIC')}
                </p>
                {/* ce anume blocheaza: camera + pasul, cu salt direct la el */}
                {(refused || unknownRoomPhotoIds.length > 0) && (
                  <ul className="mt-3 flex flex-col gap-3 text-ink-2">
                    {blockedNoteIds.length > 0 && <li>{t('inspirationPicker.noteContactBlocked')}</li>}
                    {unknownRoomPhotoIds.length > 0 && <li>{t('validation.inspirationRoomUnknown')}</li>}
                    {descriptionRefused && <li className="flex flex-wrap items-center justify-between gap-2">
                      <span>{t('contactInText.descriptionIssue')}</span>
                      <Button type="button" variant="outline" size="lg" onClick={onEditDetails}>
                        <Wrench aria-hidden />{t('review.fix')}
                      </Button>
                    </li>}
                    {serverIssues.map((issue, k) => {
                      const room = rooms[issue.roomIndex];
                      if (!room) return null;
                      return <li key={`${issue.roomIndex}-${issue.stepId ?? ''}-${k}`} className="flex flex-wrap items-center justify-between gap-2">
                        <span>{issueLine(room, describeIssue(room, issue.stepId, issue.messageKey))}</span>
                        <Button type="button" variant="outline" size="lg" onClick={() => onEditRoom(issue.roomIndex, issue.stepId ?? undefined)} aria-label={t('review.fixRoom', { room: t(`rooms.type.${room.roomType}`) })}>
                          <Wrench aria-hidden />{t('review.fix')}
                        </Button>
                      </li>;
                    })}
                    {detailsRefused && !descriptionRefused && <li>
                      <Button type="button" variant="outline" size="lg" onClick={onEditDetails}>
                        <Wrench aria-hidden />{t('review.fix')}
                      </Button>
                    </li>}
                    {fileRequired && <li>
                      <Button type="button" variant="outline" size="lg" onClick={onEditFiles}>
                        <Wrench aria-hidden />{t('review.fix')}
                      </Button>
                    </li>}
                  </ul>
                )}
              </Alert>
            </div>
          )}

          {cleanupFailed && (
            <div ref={cleanupRef} tabIndex={-1} role="alert" data-cleanup-failed className={SERVER_MESSAGE}>
              <Alert tone="crimson">
                <p>{t('review.cleanupFailed')}</p>
                <Button type="button" variant="outline" size="lg" className="mt-3" onClick={() => void doPublish()}>
                  {t('review.cleanupRetry')}
                </Button>
              </Alert>
            </div>
          )}

          <section aria-labelledby="review-publish-title" className="overflow-hidden rounded-xl bg-surface shadow-md">
            <RequestCover roomTypes={roomTypes} size="hero" className="aspect-[2/1] rounded-none" sizes="(min-width: 1024px) 340px, 100vw" />
            <div className="flex flex-col gap-4 p-5 sm:p-6">
              <h2 id="review-publish-title" className="section-title">
                {readyToPublish && !refused
                  ? t(isEdit && !isRepost ? 'review.readyTitleEdit' : 'review.readyTitle')
                  : t('review.notReadyTitle')}
              </h2>

              {/* starea cererii — doar din datele deja existente */}
              <ul className="flex flex-col gap-2.5 text-sm">
                <li className="flex items-start gap-2.5">
                  <ReadyMark ok={allRoomsComplete && serverIssues.length === 0} />
                  <span className="min-w-0 break-words">
                    {cartCountLabel(rooms, t)}
                    {rooms.length > 0 && `: ${rooms.map((r) => roomLabel(r.localId)).join(', ')}`}
                  </span>
                </li>
                {/* ce camera mai are de completat */}
                {rooms.filter((_, i) => localIssues[i] !== null).map((r) => (
                  <li key={r.localId} className="pl-[30px] text-brass-ink">
                    {roomLabel(r.localId)}: {t('review.roomIncomplete')}
                  </li>
                ))}
                <li className="flex items-start gap-2.5">
                  <ReadyMark ok={detailsComplete && !detailsRefused} />
                  <span className={detailsComplete && !detailsRefused ? undefined : 'text-brass-ink'}>
                    {descriptionRefused
                      ? t('contactInText.descriptionIssue')
                      : detailsComplete && !detailsRefused
                        ? t('review.checkDetails')
                        : t('review.detailsIncomplete')}
                  </span>
                </li>
                {ownFiles > 0 && (
                  <li className="flex items-start gap-2.5">
                    <ReadyMark ok />
                    <span className="inline-block first-letter:uppercase">{t('summaryFiles.count', { n: ownFiles })}</span>
                  </li>
                )}
              </ul>

              {/* a6 (PO a6-1 / a6-2): nicio firma in zona — avertisment cinstit, fara numar de firme */}
              {noCoverage && (
                <div
                  role="status"
                  data-testid="no-coverage-warning"
                  className="rounded-lg bg-amber-soft px-4 py-3 text-sm text-ink-2"
                >
                  <p className="font-semibold">{tr('visibility.noCoverage.title')}</p>
                  <p className="mt-1">{tr('visibility.noCoverage.reviewBody')}</p>
                </div>
              )}

              {/* singura actiune principala a ecranului (pe telefon sta in bara de jos) */}
              {nonClient ? <ClientOnlyNote /> : !isPhone && primaryAction('w-full')}

              {/* Poti completa cererea ca vizitator, dar publicarea necesita cont */}
              {!authed && !me.isPending && readyToPublish && <p className="text-ui text-muted-foreground">{t('review.loginToPublishHint')}</p>}
              {!isEdit && !nonClient && (
                <div className="flex flex-col gap-1.5 text-ui text-muted-foreground">
                  <p className="font-medium text-ink-2">{t('review.freeNote')}</p>
                  {authed && <p>{t('review.publishNote')}</p>}
                </div>
              )}
            </div>
          </section>

          {/* cine vede cererea: aceleasi doua propozitii ca pana acum, mutate din cardul de detalii; la o cerere trimisa
              unei singure firme sunt despre ea */}
          <section aria-labelledby="review-visibility-title" className="flex flex-col gap-3.5 rounded-xl bg-surface-2 p-5 shadow-well sm:p-6">
            <h2 id="review-visibility-title" className="heading-card flex items-center gap-2.5">
              <Lock aria-hidden className="h-[18px] w-[18px] shrink-0 text-walnut" />
              {tr('visibility.title')}
            </h2>
            <div>
              <h3 className="text-sm font-semibold">{tr('visibility.projectLabel')}</h3>
              <p className="mt-0.5 text-ui text-ink-2">
                {directCompany ? t('review.facts.projectVisibilityDirect', { company: directCompany }) : t('review.facts.projectVisibility')}
              </p>
            </div>
            <div>
              <h3 className="text-sm font-semibold">{tr('visibility.contactsLabel')}</h3>
              <p className="mt-0.5 text-ui text-ink-2">
                {directCompany ? t('review.facts.contactVisibilityDirect', { company: directCompany }) : t('review.facts.contactVisibility')}
              </p>
            </div>
          </section>
        </div>

        <div className="flex min-w-0 flex-col gap-5 lg:col-start-1 lg:row-start-1">
          {/* Detalii generale */}
          <ReviewFactsCard
            details={details}
            complete={detailsComplete}
            mode={startMode}
            helpRooms={rooms.filter((r) => r.needsDesignHelp).map((r) => roomLabel(r.localId))}
            onEdit={onEditDetails}
          />

          {/* brief de proiectare: banner cu ce urmeaza dupa publicare */}
          {designHelp && (
            <p className="flex items-start gap-2.5 rounded-lg bg-amber-soft px-4 py-3 text-sm text-ink-2">
              <PencilRuler aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-brass-ink" />
              {t(directCompany ? 'review.designHelpBannerDirect' : 'review.designHelpBanner')}
            </p>
          )}

          {/* Camere */}
          {rooms.map((room, i) => {
            const sameType = rooms.filter((r) => r.roomType === room.roomType);
            const card = <ReviewRoomCard
              key={room.localId}
              room={room}
              index={sameType.length > 1 ? sameType.indexOf(room) + 1 : undefined}
              attachments={attachments}
              designHelp={room.needsDesignHelp === true}
              onEdit={() => onEditRoom(i)}
              issue={roomIssues[i]?.issue ?? null}
              onFix={() => onEditRoom(i, roomIssues[i]?.stepId ?? undefined)}
              snapshot3d={snapshots.byRoom.get(room.localId) ?? null}
            />;
            // d3: lungimea aproximativa data cu "Am deja un proiect", sub camera ei
            if (startMode !== 'OWN_PROJECT' || typeof room.approxLengthM !== 'number' || !needsApproxLength(room, true)) return card;
            return <div key={room.localId} className="flex flex-col gap-2">{card}<ApproxLengthNote value={room.approxLengthM} /></div>;
          })}

          {projectFiles.length > 0 && <section aria-labelledby="review-files-title" className="flex flex-col gap-3.5 rounded-xl border border-border bg-surface p-5 shadow-sm sm:p-6">
            <h2 id="review-files-title" className="heading-section">{t('review.filesTitle')}</h2>
            <div className="flex flex-wrap gap-2">{projectFiles.map((attachment) => <AttachmentThumb key={attachment.id} attachment={attachment} named />)}</div>
          </section>}

          <InspirationPicker blockedNoteIds={blockedNoteIds} />

          {/* d4: scena piesei fara imagine, desenata ascuns (in afara ecranului) */}
          {snapshots.renderer}

          {droppedContacts.length > 0 && (
            <Alert tone="info">
              {t('review.contactsAdjusted', { removed: droppedContacts.map((c) => c.value).join(', ') })}
            </Alert>
          )}

          {!isPhone && (
            <Button type="button" variant="outline" size="lg" className="self-start" onClick={onBack}>
              <ArrowLeft aria-hidden />
              {t('nav.back')}
            </Button>
          )}
        </div>
      </div>

      {/* j1: bara lipita jos pe telefon — ultimul copil al ecranului. Sumarul nu sta intr-un card: marginile
          negative sunt ale paginii (px-4 / sm:px-6), ca bara sa ajunga la marginile ecranului */}
      {isPhone && (
        <StickyActionBar bleed={false} className="-mx-4 flex-nowrap px-4 sm:-mx-6 sm:px-6">
          <Button type="button" variant="outline" size="xl" className="shrink-0 px-4 text-sm" onClick={onBack}>
            <ArrowLeft aria-hidden />
            {t('nav.back')}
          </Button>
          {!nonClient && primaryAction('min-w-0 flex-1')}
        </StickyActionBar>
      )}
    </div>
  );
}

// Bifa salvie = in regula; nod chihlimbar = mai e ceva de completat.
function ReadyMark({ ok }: { ok: boolean }) {
  return ok ? (
    <span aria-hidden className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-sage-soft text-sage-ink">
      <Check className="h-3 w-3" strokeWidth={3} />
    </span>
  ) : (
    <span aria-hidden className="grid h-5 w-5 shrink-0 place-items-center">
      <RailNode state="issue" />
    </span>
  );
}
