import { samePlacements, sameRoomPlan, sameRoomWalls, type QuotingDraft, type QuotingScenePlacement, type StudioRoomPlan } from '@marketplace/shared';

/* docs/23 §8.1 — camera desenata de client, dupa import. Ce a dat importul (camera, locurile piesei) se tine pe randul piesei
   (quoting_import_sources.previous_state, cheia `given`; fara migrare, randurile vechi nu o au), ca la „Actualizeaza din cerere”
   sa se stie cine a schimbat camera: clientul in cerere sau firma in proiect. Functii pure. */

type AnyRec = Record<string, unknown>;
type DraftCabinet = QuotingDraft['corpuri'][number];
type DraftRoom = QuotingDraft['camere'][number];
export type PiecePose = Pick<QuotingScenePlacement, 'x' | 'z' | 'rot'>;

export interface GivenRoom {
  /** camera din proiect in care intra piesa */
  id: string;
  /** camera clientului, asa cum a intrat in proiect; lipsa = piesa fara camera desenata sau camera aranjata de firma */
  plan?: StudioRoomPlan;
  /** mijlocul piesei, desenat de client */
  pose?: PiecePose;
  /** unde a pus importul corpurile piesei, dupa parte (la o piesa mutata de firma: locurile desenate de client) */
  places?: Record<string, QuotingScenePlacement[]>;
  /** lotul a facut camera: cum a scris-o (la anulare pleaca doar daca a ramas asa) */
  created?: DraftRoom;
  /** camera dinaintea actualizarii care i-a pus peretii noi ai clientului (la anulare revine) */
  before?: StudioRoomPlan;
}

export function readGiven(previousState: unknown): GivenRoom | null {
  const g = (previousState as { given?: GivenRoom } | null | undefined)?.given;
  return g && typeof g === 'object' && typeof g.id === 'string' ? g : null;
}

/** Peretii, golurile si culorile unei camere din proiect. */
export function roomPlanOf(room: DraftRoom): StudioRoomPlan {
  const { pereti = [], goluri, culori } = room;
  return { pereti, ...(goluri ? { goluri } : {}), ...(culori ? { culori } : {}) } as StudioRoomPlan;
}
/** Camera fara planul ei (nume, tip si optiuni raman). */
export function withoutPlan(room: DraftRoom): DraftRoom {
  const { pereti: _p, goluri: _g, culori: _c, ...rest } = room as AnyRec;
  void [_p, _g, _c];
  return rest as DraftRoom;
}
export const withPlan = (room: DraftRoom, plan: StudioRoomPlan): DraftRoom => ({ ...withoutPlan(room), ...plan }) as DraftRoom;

/** Corpul sta cu totul intre peretii dati (la 5 cm). Camerele clientului sunt dreptunghiulare, deci ajunge cuprinderea lor. */
export function fitsWalls(walls: StudioRoomPlan['pereti'], cabinet: DraftCabinet, places: readonly QuotingScenePlacement[]): boolean {
  if (!walls.length) return true;
  const xs = walls.flatMap((w) => [w.x0, w.x1]), zs = walls.flatMap((w) => [w.z0, w.z1]);
  const width = Number(cabinet.latime) || 0, depth = Number(cabinet.adancime) || 0;
  return places.every((p) => {
    const [w, d] = p.rot % 180 ? [depth, width] : [width, depth];
    return p.x - w / 2 >= Math.min(...xs) - 50 && p.x + w / 2 <= Math.max(...xs) + 50 && p.z - d / 2 >= Math.min(...zs) - 50 && p.z + d / 2 <= Math.max(...zs) + 50;
  });
}

/* SAME = camera proiectului e cea din cerere; REFRESH = clientul a schimbat-o, firma nu (actualizarea o aduce); KEPT = au
   schimbat-o amandoi (ramane a firmei si i se spune); FIRM = a firmei, iar clientul nu a schimbat-o (sau nu se poate sti) */
export type ClientRoomState = 'SAME' | 'REFRESH' | 'KEPT' | 'FIRM';

/** `given` = camerele date de importuri acestei camere, in ordinea lor; `today` = camera din cerere, acum. */
export function clientRoomState(room: DraftRoom, given: readonly StudioRoomPlan[], today: StudioRoomPlan): ClientRoomState {
  if (sameRoomPlan(room, today)) return 'SAME';
  if (given.some((g) => sameRoomPlan(room, g))) return 'REFRESH';
  const last = given.at(-1);
  return last && !sameRoomPlan(last, today) ? 'KEPT' : 'FIRM';
}
/** Corpurile noi stau unde le-a pus clientul: peretii proiectului sunt cei din cerere, sau vor fi dupa actualizare. */
export const takesClientPlaces = (room: DraftRoom, state: ClientRoomState | undefined, today: StudioRoomPlan): boolean =>
  state === 'SAME' || state === 'REFRESH' || sameRoomWalls(room.pereti, today.pereti);

/** Piesa sta neatinsa unde a pus-o importul: toate partile ei ramase in proiect sunt in camera, la locul desenat atunci. */
export function standsWherePut(cabinets: readonly DraftCabinet[], given: GivenRoom | null, placesOf: (c: DraftCabinet) => QuotingScenePlacement[] | null): boolean {
  const put = cabinets.flatMap((c) => {
    const at = given?.places?.[String(((c as AnyRec).sursa as AnyRec | undefined)?.parte)];
    return at?.length ? [{ c, at }] : [];
  });
  return put.length > 0 && put.every(({ c, at }) => c.cameraId === given!.id && samePlacements(placesOf(c), at));
}
export const samePose = (a: PiecePose, b: PiecePose): boolean => a.rot === b.rot && Math.abs(a.x - b.x) <= 1 && Math.abs(a.z - b.z) <= 1;

/** forma canonica: baza de date nu pastreaza ordinea cheilor */
const canon = (v: unknown): unknown =>
  Array.isArray(v) ? v.map(canon) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [k, canon(x)])) : v;

/** Camera facuta de import nu are nimic pus de firma: acelasi nume, aceleasi optiuni si setari, aceiasi pereti. Ce scrie singur
 *  planificatorul 3D la o mutare (perechile vecine, peretii automati ai unei camere fara plan) nu e o schimbare a firmei. */
export function sameAsCreated(room: DraftRoom, created: DraftRoom): boolean {
  const own = (r: DraftRoom) => {
    const { optiuni, ...rest } = withoutPlan(r) as AnyRec;
    const { perechiVecine: _p, ...options } = (optiuni ?? {}) as AnyRec;
    void _p;
    return JSON.stringify(canon({ ...rest, ...(Object.keys(options).length ? { optiuni: options } : {}) }));
  };
  return own(room) === own(created) && (!created.pereti?.length || sameRoomPlan(room, created));
}
