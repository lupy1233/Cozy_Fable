import type { RequestDto, RoomType } from '@marketplace/shared';
import { markDraftContinue } from '@/components/configurator/draft-continue';
import { api, ApiError } from '@/lib/api';
import { DRAFT_TOKEN_KEY, hasUnpublishedLocalDraft, safeGet, safeRemove } from '@/lib/session-cleanup';

// Camerele alese pe prima pagina intra in cererea noua exact cum le-ar pune pasul „camere”: `addRoom` din memoria
// formularului, apoi semnul „continua”, ca formularul sa nu intrebe „Ai o cerere inceputa” despre ele.
//
// O cerere inceputa nu se atinge: daca browserul are deja una cu continut (aici sau pe server), intoarcem `false`,
// camerele raman in memoria paginii (stores/chosen-rooms.ts), iar formularul intreaba de cererea veche, ca de obicei.
// Memoria formularului trage dupa ea pachetul comun (~120 kB), deci se cere abia dupa prima camera aleasa.

const loadStore = () => import('@/stores/configurator-store');

// Formularul creeaza o ciorna goala la simpla deschidere: cine l-a deschis o data are deja un token.
// Doar serverul stie daca acea ciorna are ceva in ea.
async function draftIsEmpty(token: string): Promise<boolean> {
  try {
    const draft = await api<RequestDto>(`/requests/drafts/${token}`);
    const state = draft.configuratorState as { roomInstances?: unknown[]; details?: object } | null;
    return (
      draft.status === 'DRAFT' &&
      // ciorna din formularul unei firme merge doar la ea: camerele alese pe prima pagina nu au ce cauta acolo
      !draft.directCompany &&
      draft.attachments.length === 0 &&
      !state?.roomInstances?.length &&
      Object.keys(state?.details ?? {}).length === 0
    );
  } catch (e) {
    // ciorna nu mai exista: formularul ar arunca si el tokenul mort
    if (e instanceof ApiError && e.status === 404) {
      safeRemove(DRAFT_TOKEN_KEY);
      return true;
    }
    return false;
  }
}

const giveUpAfter = (ms: number) => new Promise<false>((resolve) => setTimeout(() => resolve(false), ms));

// raspunsul serverului despre ciorna din browser, cerut la prima camera aleasa si folosit o data, la apasare
let prepared: { token: string; empty: Promise<boolean> } | null = null;

/** La prima camera aleasa: aduce din timp ce trebuie la apasare si spune daca exista deja o cerere inceputa. */
export async function prepareHandOver(): Promise<boolean> {
  void loadStore().catch(() => undefined);
  const token = safeGet(DRAFT_TOKEN_KEY);
  prepared = token ? { token, empty: draftIsEmpty(token) } : null;
  return hasUnpublishedLocalDraft() || !(await (prepared?.empty ?? true));
}

// Ciorna locala se citeste din nou la apasare (putea fi inceputa intre timp in alta fila). Serverul care tace 2,5 secunde
// inseamna „da, exista”: mai bine fara camerele alese decat cu cererea veche scrisa peste.
async function requestStarted(): Promise<boolean> {
  const known = prepared;
  prepared = null;
  if (hasUnpublishedLocalDraft()) return true;
  const token = safeGet(DRAFT_TOKEN_KEY);
  if (!token) return false;
  return !(await Promise.race([known?.token === token ? known.empty : draftIsEmpty(token), giveUpAfter(2500)]));
}

/** Pune camerele in cererea noua. `false` = exista deja o cerere inceputa (sau nu stim), deci nu am atins nimic. */
export async function handOverRooms(rooms: readonly RoomType[]): Promise<boolean> {
  if (rooms.length === 0 || (await requestStarted())) return false;
  const { useConfiguratorStore } = await loadStore();
  const { addRoom } = useConfiguratorStore.getState();
  rooms.forEach((room) => addRoom(room));
  markDraftContinue();
  return true;
}
