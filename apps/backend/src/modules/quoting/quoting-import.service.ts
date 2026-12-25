import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { CABINET_TYPES, DEFAULT_CABINET_OPTIONS, DEFAULT_NUMBER_PREFIX, readPlacements, salesOfferView, type EngineCatalog } from '@marketplace/pricing';
import {
  ERROR_CODES,
  MAX_DRAFT_CABINETS,
  MAX_DRAFT_ROOMS,
  MAX_STUDIO_DRAFT_BYTES,
  cutAtCharBoundary,
  partPlacements,
  planForRoom,
  quotingFromStudioSchema,
  quotingImportInputSchema,
  quotingTitleOfScenes,
  readRequestStudioSceneData,
  roomKindForPieces,
  sameRoomWalls,
  sourceFingerprint,
  studioPlanPlacements,
  studioRoomPlan,
  studioSceneToQuoting,
  type ClaimQuoteContextDto,
  type ImportCabinetSpec,
  type ImportFirmDefaults,
  type ImportPiecePlan,
  type ImportPieceStatus,
  type ImportPreviewDto,
  type ImportPreviewPieceDto,
  type QuotingDraft,
  type QuotingFromStudioResultDto,
  type QuotingImportResultDto,
  type QuotingRequestSourcesDto,
  type QuotingScenePlacement,
  type StudioPlacement,
  type StudioRoomPlan,
  type StudioScene,
} from '@marketplace/shared';
import { Prisma, type QuotingImportSource, type QuotingProject } from '@prisma/client';
import type { CompanyContext } from '../../common/company-context/company-context';
import { getIdempotentOperation, lockIdempotentOperation, saveIdempotentResult } from '../../common/idempotency/idempotent-operation';
import { maskFreeText, maskSceneName } from '../../common/privacy/contact-masking';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { runTx } from '../../infra/prisma/tx';
import { QuotesService } from '../quotes/quotes.service';
import { CatalogResolverService, sectionsFromRow } from './catalog-resolver.service';
import { QuotingProjectsService, seedNewProjectAdjustments } from './quoting-projects.service';
import { QuotingEngineService } from './engine/quoting-engine.service';
import { kitchenProposalPlan } from './estimate/request-to-draft';
import { bucharestToday, zodOrBadRequest } from './quoting.helpers';

/* OR-5a (D-OR-19, D-OR-24, D-OR-31…33) — piesele 3D ale clientului in proiectul de ofertare al preluarii, in doi pasi.
   - Cererea se citeste DOAR prin vederea fisei de lucru (QuotesService.getClaimContext): mascarea textelor, preluarile
     limitate (REDACTED / TOMBSTONE) si regulile de vizibilitate ale membrului raman ale ei.
   - Maparea e in @marketplace/shared (planForRoom): pura, determinista; serverul nu primeste niciodata corpuri de la client.
   - Pasul 1 (preview) nu scrie nimic; pasul 2 (import) scrie intr-o singura tranzactie, cu Idempotency-Key; lotul se poate anula.
   - Camera desenata in Studio vine cu piesele ei: peretii, golurile si culorile pe camera, locul fiecarui corp (studio-to-quoting).
     Doar pe o camera noua sau pe una in care nu ramane nimic din afara importului; asezarea facuta de firma nu se rescrie. */

type AnyRec = Record<string, unknown>;
type DraftCabinet = QuotingDraft['corpuri'][number];
type DraftRoom = QuotingDraft['camere'][number];

// locurile de preluare pe care firma lucreaza oferta (ca OCCUPYING_CLAIM_STATUSES, fara COMPLETED: proiectul s-a incheiat)
const IMPORTABLE_SLOT_STATUSES = new Set(['ACTIVE', 'OFFER_SENT']);
const LOOSE_ROOM_ID = 'cerere-piese';
const LOOSE_ROOM_NAME = 'Piese din cerere';
// ce pastreaza „Actualizeaza din cerere” din corpul existent: alegerile firmei (decor, materiale, produsul, montajul)
const KEEP_ON_UPDATE = ['palId', 'palFrontId', 'blatId', 'produsId', 'montaj', 'oreMontaj', 'nume'] as const;

/* usile corpului, pe compartimente: cat timp raman aceleasi, si partea balamalelor aleasa de firma ramane */
const doorsOf = (c: AnyRec): string => {
  const columns = ((c.zones as AnyRec | null | undefined)?.columns ?? []) as { cells?: AnyRec[] }[];
  return JSON.stringify([c.usi ?? 0, columns.map((col) => (col.cells ?? []).map((z) => (z.type === 'DOOR' ? (z.doorLeaves ?? 1) : 0)))]);
};
/** alegerile de productie ale firmei (docs/23) dupa actualizarea piesei: sertarele sus / jos raman; balamalele, doar la aceleasi usi */
export function productionOnUpdate(old: AnyRec, next: AnyRec): AnyRec {
  const p = old.production as AnyRec | null | undefined;
  if (!p || typeof p !== 'object') return {};
  const { hinges, ...rest } = p;
  const kept = { ...rest, ...(hinges !== undefined && doorsOf(old) === doorsOf(next) ? { hinges } : {}) };
  return Object.keys(kept).length ? { production: kept } : {};
}

/* un text pe care PostgreSQL nu il poate tine (caracterul NUL, jumatatea unui emoji taiat la mijloc), scris in JSON */
const UNSTORABLE = /(?<!\\)((?:\\\\)*)\\u(?:0000|d[89a-f][0-9a-f]{2})/gi;

// amprenta propunerii nu depinde de firma (doar de raspunsuri): implicitele de aici nu schimba nimic
const PROPOSAL_FP_FIRM: ImportFirmDefaults = { plinthHeightMm: 0, plinthHeightKitchenMm: null, frontDefaultGroup: null, carcassDefaultGroup: null };

const notClaimed = () =>
  new ForbiddenException({ code: ERROR_CODES.QUOTING_REQUEST_NOT_CLAIMED, message: 'The request is not claimed by your company (active claim slot required)' });

interface PlanInRoom {
  plan: ImportPiecePlan;
  cameraId: string;
  cameraName: string | null;
  /** camera clientului din Studio si locul corpurilor piesei in ea, dupa parte (gol = piesa fara loc in scena) */
  studio?: { room: StudioRoomPlan; amplasari: Record<string, QuotingScenePlacement[]> };
}

/** id-ul determinist al unui corp importat: aceeasi piesa → acelasi id (cel mult 64 de caractere) */
export function importedCabinetId(roomId: string, parte: string): string {
  return cutAtCharBoundary(`imp-${roomId}-${parte}`.replace(/[^A-Za-z0-9_:-]/g, '_'), 64);
}

/** Campurile corpului: implicitele tipului (ca „Corp nou” din spatiul de lucru), peste ele ce a hotarat maparea. */
function cabinetFields(spec: ImportCabinetSpec): AnyRec {
  const def = (CABINET_TYPES as Record<string, { implicite?: AnyRec }>)[spec.tip];
  if (!def) throw new Error(`unknown cabinet type ${spec.tip}`);
  const imp = def.implicite ?? {};
  const optiuni: AnyRec = {};
  for (const k of Object.keys(DEFAULT_CABINET_OPTIONS)) optiuni[k] = k in imp ? imp[k] : (DEFAULT_CABINET_OPTIONS as AnyRec)[k];
  Object.assign(optiuni, spec.optiuni);
  // ce tine doar de import (sursa) sau de asezare (offsets) nu e camp al corpului
  const { parte: _p, semne: _s, pozitie: _z, culoare: _c, offsets: _f, optiuni: _o, ...fields } = spec;
  void [_p, _s, _z, _c, _f, _o];
  return { ...fields, optiuni };
}

/** Corpul din ciorna, cu sursa lui (piesa cererii, lotul) si, cand piesa are loc in camera clientului, `amplasare`. */
export function materializeCabinet(spec: ImportCabinetSpec, plan: ImportPiecePlan, cameraId: string, batchId: string, amplasare?: QuotingScenePlacement[]): DraftCabinet {
  const { parte, semne, pozitie, culoare } = spec;
  return {
    ...cabinetFields(spec),
    id: importedCabinetId(plan.roomId, parte),
    cameraId,
    ...(amplasare?.length ? { amplasare } : {}),
    sursa: {
      cheie: plan.key,
      lot: batchId,
      parte,
      ...(semne.length ? { semne } : {}),
      ...(pozitie ? { pozitie } : {}),
      ...(culoare ? { culoare } : {}),
    },
  } as DraftCabinet;
}

const placesOf = (c: DraftCabinet | undefined): QuotingScenePlacement[] | null => readPlacements((c as AnyRec | undefined)?.amplasare);

/**
 * Locurile corpurilor unei piese actualizate din cerere: piesa ramane unde a lasat-o firma (sau importul), cu spatele pe aceeasi
 * linie cand adancimea s-a schimbat; partile ei se reaseaza dupa piesa noua (casetierele dupa latimea noua a biroului, inaltimea
 * de montaj noua). null = piesa nu avea loc in camera.
 */
export function placesOnUpdate(plan: ImportPiecePlan, old: ReadonlyMap<string, DraftCabinet>): Record<string, QuotingScenePlacement[]> | null {
  const [main] = plan.cabinets;
  const was = main ? old.get(main.parte) : undefined;
  const list = placesOf(was);
  if (!main || !was || !list) {
    // corpul principal a fost sters sau scos din camera de firma: celelalte parti raman unde sunt
    const kept = plan.cabinets.flatMap((spec) => { const p = placesOf(old.get(spec.parte)); return p ? [[spec.parte, p] as const] : []; });
    return kept.length ? Object.fromEntries(kept) : null;
  }
  const grow = (main.adancime - (Number(was.adancime) || main.adancime)) / 2;
  const poses = list.map((p) => partPlacements(p, { offsets: [{ x: 0, y: 0, z: grow }] })[0]);
  return Object.fromEntries(plan.cabinets.map((spec) => [spec.parte, spec === main
    // toate bucatile corpului principal isi pastreaza locul (o pereche de noptiere asezata de firma)
    ? poses.map((pose) => partPlacements(pose, spec)[0])
    : partPlacements(poses[0], spec)]));
}

/** Camera fara planul clientului: la anulare, cand in ea nu mai e niciun corp asezat. */
function withoutClientRoom(room: DraftRoom): DraftRoom {
  const { pereti: _p, goluri: _g, culori: _c, ...rest } = room as AnyRec;
  void [_p, _g, _c];
  return rest as DraftRoom;
}

// starea de dinainte a unei piese actualizate; `previous` = starea de dinaintea ei (stiva, cel mult PREVIOUS_DEPTH niveluri)
// `camera` = camera fara pereti care i-a primit pe ai clientului odata cu actualizarea (la anulare ii pierde)
type PreviousState = {
  batchId: string; fingerprint: string; requestVersion: number | null; cabinetIds: string[]; cabinets: DraftCabinet[]; importedAt?: string;
  camera?: { id: string; pereti: NonNullable<DraftRoom['pereti']> }; previous?: PreviousState | null;
};
const PREVIOUS_DEPTH = 5;
function capPrevious(p: PreviousState | null, depth = PREVIOUS_DEPTH): PreviousState | null {
  if (!p || depth <= 0) return null;
  return { ...p, previous: capPrevious(readPrevious(p.previous), depth - 1) };
}
function readPrevious(v: unknown): PreviousState | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as AnyRec;
  if (typeof o.batchId !== 'string' || typeof o.fingerprint !== 'string' || !Array.isArray(o.cabinets) || !Array.isArray(o.cabinetIds)) return null;
  return o as unknown as PreviousState;
}

function cabinetsOfSource(draft: QuotingDraft, key: string): DraftCabinet[] {
  return draft.corpuri.filter((c) => (c as AnyRec).sursa && ((c as AnyRec).sursa as AnyRec).cheie === key);
}

@Injectable()
export class QuotingImportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly resolver: CatalogResolverService,
    private readonly projects: QuotingProjectsService,
    private readonly quotes: QuotesService,
    // PR-1: pretul piesei de proba se calculeaza in piscina de workeri
    private readonly engine: QuotingEngineService,
  ) {}

  /* ------------------------------------------------------------------ citirea cererii ------------------------------------------------------------------ */

  async loadClaim(ctx: CompanyContext, userId: string, claimSlotId: string) {
    const slot = await this.prisma.claimSlot.findFirst({ where: { id: claimSlotId, companyId: ctx.companyId }, select: { id: true, status: true, requestId: true } });
    if (!slot || !IMPORTABLE_SLOT_STATUSES.has(slot.status)) throw notClaimed();
    // OR-8a: versiunea se citeste inainte si dupa camere; o editare intre ele → se citeste din nou (volumul se scrie o data
    // pe versiune, deci camerele trebuie sa fie chiar ale versiunii intoarse)
    const versionOf = async () => (await this.prisma.requestVersion.aggregate({ where: { requestId: slot.requestId }, _max: { version: true } }))._max.version ?? null;
    let before = await versionOf();
    for (let attempt = 0; ; attempt++) {
      const claim = await this.quotes.getClaimContext(ctx, userId, claimSlotId);
      // preluare limitata (cererea stearsa / locul care nu mai ocupa): nimic nu se citeste si nimic nu se scrie
      if ((claim.visibility ?? 'FULL') !== 'FULL') throw notClaimed();
      const after = await versionOf();
      if (after === before || attempt >= 2) return { slot, claim, requestVersion: after, stable: after === before };
      before = after;
    }
  }

  /** implicitele firmei pentru mapare: soclul din reguli, grupa articolului implicit de front si de carcasa */
  firmDefaults(eng: EngineCatalog): ImportFirmDefaults {
    const rules = eng.resolved.rules as unknown as { plinthHeightMm: number; plinthHeightKitchenMm: number | null };
    const groupOf = (role: string): string | null => {
      const id = (eng.resolved.roleDefaults as Record<string, string | undefined>)[role];
      if (!id) return null;
      return eng.items.find((it) => it.engineId === id)?.row.group ?? null;
    };
    const carcass = groupOf('CARCASS_SHEET');
    return {
      plinthHeightMm: Math.round(Number(rules.plinthHeightMm) || 0),
      plinthHeightKitchenMm: rules.plinthHeightKitchenMm == null ? null : Math.round(Number(rules.plinthHeightKitchenMm)),
      // fara implicit de front motorul foloseste materialul corpului (engine.js): aceeasi grupa
      frontDefaultGroup: groupOf('FRONT_MATERIAL') ?? carcass,
      carcassDefaultGroup: carcass,
    };
  }

  /** planurile camerelor cererii, grupate pe camerele de ofertare (o scena Studio = o camera; restul in „Piese din cerere”) */
  plansOf(claim: ClaimQuoteContextDto, firm: ImportFirmDefaults): PlanInRoom[] {
    const sceneOfRoom = new Map<string, { id: string; name: string; scene: StudioScene; plan: StudioRoomPlan; placement: StudioPlacement | undefined }>();
    for (const s of claim.detail.studioScenes ?? []) {
      let data;
      try {
        data = readRequestStudioSceneData(s.data);
      } catch {
        continue;
      }
      // scenele vechi fara legatura spre camerele cererii nu dau piese (ar dubla camerele cererii)
      if (!data.requestEntryIds) continue;
      const { scene } = data;
      const plan = studioRoomPlan(scene.room, scene.openings);
      for (const [placementId, roomId] of Object.entries(data.requestEntryIds)) {
        if (!sceneOfRoom.has(roomId)) sceneOfRoom.set(roomId, { id: scene.id, name: s.name, scene, plan, placement: scene.placements.find((p) => p.id === placementId) });
      }
    }
    const out: PlanInRoom[] = [];
    for (const r of claim.detail.rooms ?? []) {
      // OR-8a (D-OR-33): bucataria fara plan 3D intra ca propunere din raspunsuri („propunere — de verificat”); planul 3D are intaietate
      const plan =
        planForRoom({ id: r.id, roomType: r.roomType, answers: (r.answers ?? null) as AnyRec | null }, firm) ??
        kitchenProposalPlan({ id: r.id, roomType: r.roomType, answers: (r.answers ?? null) as AnyRec | null, flowVersion: r.flowVersion, needsDesignHelp: r.needsDesignHelp }, firm)?.plan ??
        null;
      if (!plan) continue;
      if (plan.origin === 'kitchen3d' || plan.origin === 'kitchenAnswers') {
        out.push({ plan, cameraId: cutAtCharBoundary(`cerere-${r.id}`, 64), cameraName: 'Bucătărie' });
        continue;
      }
      const scene = sceneOfRoom.get(r.id);
      out.push(scene
        // proiectul il vede toata firma: numele scenei intra mascat (ca pentru membrii care nu vad contactele)
        ? {
            plan,
            cameraId: cutAtCharBoundary(`cerere-${scene.id}`.replace(/[^A-Za-z0-9_:-]/g, '_'), 64),
            cameraName: maskSceneName(scene.name),
            studio: { room: scene.plan, amplasari: scene.placement ? studioPlanPlacements(scene.scene.room, scene.placement, plan) : {} },
          }
        : { plan, cameraId: LOOSE_ROOM_ID, cameraName: null });
    }
    return out;
  }

  private async findProject(ctx: CompanyContext, claimSlotId: string, db: Prisma.TransactionClient | PrismaService = this.prisma): Promise<QuotingProject | null> {
    return db.quotingProject.findFirst({ where: { companyId: ctx.companyId, claimSlotId, deletedAt: null } });
  }

  private statusOf(plan: ImportPiecePlan, row: QuotingImportSource | undefined, draft: QuotingDraft | null): ImportPieceStatus {
    if (plan.problem) return 'BLOCKED';
    if (!row) return 'NEW';
    if (row.status === 'REMOVED') return 'UNDONE';
    if (!draft || !cabinetsOfSource(draft, plan.key).length) return 'REMOVED_BY_FIRM';
    return row.fingerprint === plan.fingerprint ? 'ADDED' : 'CHANGED';
  }

  /** camerele de ofertare de care au nevoie piesele (tipul dedus din piesele camerei); cele existente raman neatinse */
  roomsFor(items: PlanInRoom[], existing: DraftRoom[]): DraftRoom[] {
    const have = new Set(existing.map((c) => c.id));
    const kinds = new Map<string, { name: string | null; kinds: string[]; studio?: StudioRoomPlan }>();
    for (const it of items) {
      const k = kinds.get(it.cameraId) ?? { name: it.cameraName, kinds: [], studio: it.studio?.room };
      k.kinds.push(it.plan.roomKind);
      kinds.set(it.cameraId, k);
    }
    const out: DraftRoom[] = [];
    for (const [id, k] of kinds) {
      if (have.has(id)) continue;
      const nume = cutAtCharBoundary((k.name ?? LOOSE_ROOM_NAME).trim() || LOOSE_ROOM_NAME, 120);
      out.push({ id, tip: roomKindForPieces(k.kinds), nume, ...(k.studio ?? {}) } as DraftRoom);
    }
    return out;
  }

  /**
   * Camerele proiectului in care corpurile scrise acum stau in camera desenata de client: cele noi; cele care o au deja (un import de
   * dinainte); cele fara pereti in care nu ramane niciun alt corp (goale, sau cu toate piesele rescrise acum). Celelalte raman
   * cum le-a asezat firma: corpurile noi intra in ele fara loc, ca pana acum, iar planificatorul le gaseste un loc liber.
   */
  private clientRooms(draft: QuotingDraft, items: PlanInRoom[], writing: ReadonlySet<string>): Set<string> {
    const out = new Set<string>();
    for (const it of items) {
      if (!it.studio || out.has(it.cameraId)) continue;
      const room = draft.camere.find((r) => r.id === it.cameraId);
      const own = room?.pereti;
      const ours = !room
        || (own?.length
          ? sameRoomWalls(own, it.studio.room.pereti)
          : draft.corpuri.every((c) => c.cameraId !== room.id || (writing.has(String(((c as AnyRec).sursa as AnyRec | undefined)?.cheie)) && !placesOf(c))));
      if (ours) out.add(it.cameraId);
    }
    return out;
  }

  /** Proiectul preluarii (creat la primul import), blocat pentru scriere. Apelat in tranzactie, dupa blocarea locului de
   *  preluare (doua importuri simultane: al doilea gaseste proiectul creat de primul). Folosit si de propunerea AI (OR-5). */
  async claimProject(
    tx: Prisma.TransactionClient,
    ctx: CompanyContext,
    userId: string,
    claimSlotId: string,
    claim: ClaimQuoteContextDto,
    requestVersion: number | null,
    existing: QuotingProject | null,
  ): Promise<QuotingProject> {
    if (!existing) {
      const sections = sectionsFromRow(await this.resolver.rulesRow(ctx.companyId, tx));
      const prefix = sections.document.numberPrefix || DEFAULT_NUMBER_PREFIX;
      const number = await this.projects.nextNumber(tx, ctx.companyId, prefix, Number(bucharestToday().slice(0, 4)));
      // titlul cererii poate contine contacte: in proiect (vazut de toata firma) intra mascat
      const title = cutAtCharBoundary(maskFreeText(claim.requestTitle || '').trim() || 'Cerere', 200);
      const draft = seedNewProjectAdjustments({ camere: [], corpuri: [], extra: [], ajustari: {} }, sections);
      return tx.quotingProject.create({
        data: {
          companyId: ctx.companyId,
          number,
          title,
          recipeSet: 'v2',
          requestId: claim.requestId,
          claimSlotId,
          sourceRequestVersion: requestVersion,
          draft: draft as unknown as Prisma.InputJsonValue,
          createdByUserId: userId,
        },
      });
    }
    const still = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "quoting_projects" WHERE "id" = ${existing.id} AND "company_id" = ${ctx.companyId} AND "deleted_at" IS NULL FOR UPDATE`;
    // proiectul sters intre citire si blocare: utilizatorul reincearca (urmatorul import creeaza unul nou)
    if (!still.length) throw new ConflictException({ code: ERROR_CODES.CONCURRENT_MODIFICATION, message: 'The quoting project changed; try again' });
    return tx.quotingProject.findUniqueOrThrow({ where: { id: existing.id } });
  }

  /** locul de preluare blocat (FOR UPDATE), activ si al firmei; altfel 403 */
  async lockClaimSlot(tx: Prisma.TransactionClient, ctx: CompanyContext, claimSlotId: string): Promise<void> {
    const locked = await tx.$queryRaw<{ status: string }[]>`
      SELECT "status"::text AS "status" FROM "claim_slots" WHERE "id" = ${claimSlotId} AND "company_id" = ${ctx.companyId} FOR UPDATE`;
    if (!locked.length || !IMPORTABLE_SLOT_STATUSES.has(locked[0].status)) throw notClaimed();
  }

  async findClaimProject(ctx: CompanyContext, claimSlotId: string, db: Prisma.TransactionClient | PrismaService = this.prisma): Promise<QuotingProject | null> {
    return this.findProject(ctx, claimSlotId, db);
  }

  /* ------------------------------------------------------------------ pasul 1 ------------------------------------------------------------------ */

  async preview(ctx: CompanyContext, userId: string, claimSlotId: string): Promise<ImportPreviewDto> {
    const { claim, requestVersion } = await this.loadClaim(ctx, userId, claimSlotId);
    const project = await this.findProject(ctx, claimSlotId);
    const recipeSet = (project?.recipeSet ?? 'v2') as 'v1' | 'v2';
    const eng = await this.resolver.resolve(ctx.companyId, recipeSet);
    const firm = this.firmDefaults(eng);
    const items = this.plansOf(claim, firm);
    const rows = project ? await this.prisma.quotingImportSource.findMany({ where: { projectId: project.id } }) : [];
    const byKey = new Map(rows.map((r) => [r.sourceKey, r]));
    const stored = project ? this.projects.storedDraft(project) : null;

    // pretul: toate piesele care se pot adauga, intr-o ciorna de proba cu materialele proiectului (pretul pe placi intregi
    // depinde de tot ce se taie impreuna); fara liniile extra, montaj sau discount
    const priced = items.filter((it) => !it.plan.problem);
    const probeBatch = 'preview';
    const probe: QuotingDraft = {
      camere: this.roomsFor(priced, []),
      corpuri: priced.flatMap((it) => it.plan.cabinets.map((c) => materializeCabinet(c, it.plan, it.cameraId, probeBatch, it.studio?.amplasari[c.parte]))),
      extra: [],
      ajustari: {},
      ...(stored?.materiale ? { materiale: stored.materiale } : {}),
    };
    const calc = probe.corpuri.length ? await this.engine.price(probe, eng, bucharestToday(), ctx.companyId) : null;
    const sales = calc ? salesOfferView(calc) : null;
    // corpurile cu zone pe care motorul nu le-a putut aplica (soclul firmei a micsorat carcasa): semnul „zonele nu încap”
    const zonesLost = new Set(
      (Array.isArray(calc?.rezultate) ? (calc!.rezultate as AnyRec[]) : [])
        .filter((row) => (row.corp as AnyRec | undefined)?.zones && (row.r as AnyRec | undefined)?.zoneAplicate === false)
        .map((row) => String((row.corp as AnyRec).id)),
    );
    const toComplete = new Set((sales?.toComplete ?? []).map((t) => t.cabinetId));
    const saleOf = new Map((sales?.cabinets ?? []).map((c) => [c.cabinetId, Math.round(c.sale * c.quantity * 100) / 100]));

    let totalSale = 0;
    const pieces: ImportPreviewPieceDto[] = items.map((it) => {
      const status = this.statusOf(it.plan, byKey.get(it.plan.key), stored);
      const cabinets = it.plan.cabinets.map((c) => {
        const id = importedCabinetId(it.plan.roomId, c.parte);
        const z = c.zones;
        return {
          parte: c.parte,
          tip: c.tip,
          nume: c.nume,
          latime: c.latime,
          inaltime: c.inaltime,
          adancime: c.adancime,
          cantitate: c.cantitate,
          semne: zonesLost.has(id) ? [...c.semne, 'zonesDontFit' as const] : c.semne,
          zonesSummary: z
            ? {
                columns: z.columns.length,
                drawers: z.columns.reduce((s, col) => s + col.cells.filter((x) => x.type === 'DRAWERS').reduce((a, x) => a + (x.count ?? 0), 0), 0),
                shelves: z.columns.reduce((s, col) => s + col.cells.filter((x) => x.fill === 'SHELVES').reduce((a, x) => a + (x.count ?? 0), 0), 0),
                rails: z.columns.reduce((s, col) => s + col.cells.filter((x) => x.fill === 'HANGING').reduce((a, x) => a + (x.count ?? 0), 0), 0),
                doors: z.columns.reduce((s, col) => s + col.cells.filter((x) => x.type === 'DOOR').reduce((a, x) => a + (x.doorLeaves ?? 1), 0), 0),
              }
            : null,
          sale: it.plan.problem || toComplete.has(id) ? null : (saleOf.get(id) ?? null),
        };
      });
      const known = cabinets.filter((c) => c.sale !== null);
      const sale = it.plan.problem ? null : Math.round(known.reduce((s, c) => s + (c.sale ?? 0), 0) * 100) / 100;
      if (sale !== null && (status === 'NEW' || status === 'CHANGED' || status === 'UNDONE' || status === 'REMOVED_BY_FIRM')) totalSale += sale;
      return {
        key: it.plan.key,
        kind: it.plan.kind,
        origin: it.plan.origin,
        title: it.plan.title,
        sceneName: it.cameraId === LOOSE_ROOM_ID ? null : it.cameraName,
        description: it.plan.description,
        status,
        problem: it.plan.problem,
        fingerprint: it.plan.fingerprint,
        cabinets,
        sale,
      };
    });
    return { projectId: project?.id ?? null, requestVersion, pieces, totalSale: Math.round(totalSale * 100) / 100 };
  }

  /* ------------------------------------------------------------------ pasul 2 ------------------------------------------------------------------ */

  async import(ctx: CompanyContext, userId: string, claimSlotId: string, raw: unknown): Promise<QuotingImportResultDto> {
    const input = zodOrBadRequest(quotingImportInputSchema, raw, 'import');
    const { claim, requestVersion } = await this.loadClaim(ctx, userId, claimSlotId);
    return runTx(this.prisma, 'write', async (tx) => {
      await lockIdempotentOperation(tx);
      // doua importuri simultane pe acelasi loc: al doilea asteapta aici, apoi gaseste proiectul creat de primul
      await this.lockClaimSlot(tx, ctx, claimSlotId);

      const existingProject = await this.findProject(ctx, claimSlotId, tx);
      const recipeSet = (existingProject?.recipeSet ?? 'v2') as 'v1' | 'v2';
      const eng = await this.resolver.resolve(ctx.companyId, recipeSet, tx);
      const items = this.plansOf(claim, this.firmDefaults(eng));
      const byKey = new Map(items.map((it) => [it.plan.key, it]));

      const changed = input.keys.filter((k) => !byKey.has(k) || byKey.get(k)!.plan.fingerprint !== input.fingerprints[k]);
      if (changed.length) {
        throw new ConflictException({ code: ERROR_CODES.QUOTING_IMPORT_SOURCE_CHANGED, message: 'The request changed since the list was shown', details: { keys: changed } });
      }
      const blocked = input.keys.filter((k) => byKey.get(k)!.plan.problem);
      if (blocked.length) {
        throw new BadRequestException({ code: ERROR_CODES.VALIDATION_ERROR, message: 'These pieces cannot be added automatically', details: { keys: blocked } });
      }

      const project = await this.claimProject(tx, ctx, userId, claimSlotId, claim, requestVersion, existingProject);
      const draft = this.projects.storedDraft(project);
      const rows = await tx.quotingImportSource.findMany({ where: { projectId: project.id } });
      const rowByKey = new Map(rows.map((r) => [r.sourceKey, r]));
      const batchId = randomUUID();
      let corpuri = [...draft.corpuri];
      const touched: PlanInRoom[] = [];
      const writes: { key: string; fingerprint: string; cabinetIds: string[]; written: number; previous: PreviousState | null }[] = [];
      let added = 0;
      let updated = 0;
      const writing = new Set(input.keys.filter((k) => this.statusOf(byKey.get(k)!.plan, rowByKey.get(k), draft) !== 'ADDED'));
      const inClientRoom = this.clientRooms(draft, [...writing].map((k) => byKey.get(k)!), writing);

      for (const key of input.keys) {
        const it = byKey.get(key)!;
        const status = this.statusOf(it.plan, rowByKey.get(key), { ...draft, corpuri });
        if (status === 'ADDED') continue; // deja in oferta, neschimbata: al doilea import nu dubleaza
        const existing = corpuri.filter((c) => ((c as AnyRec).sursa as AnyRec | undefined)?.cheie === key);
        const byPart = new Map(existing.map((c) => [String(((c as AnyRec).sursa as AnyRec).parte), c]));
        // o parte scrisa de un import anterior si stearsa apoi de firma nu se readuce la actualizare (ramane stearsa)
        const row = rowByKey.get(key);
        const prior = row && row.status === 'ADDED' && existing.length ? row.cabinetIds : null;
        const deletedByFirm = (parte: string): string[] => {
          if (!prior || byPart.has(parte)) return [];
          const id = importedCabinetId(it.plan.roomId, parte);
          return prior.filter((x) => x === id || x.startsWith(`${cutAtCharBoundary(id, 60)}~`));
        };
        const skippedIds = it.plan.cabinets.flatMap((spec) => deletedByFirm(spec.parte));
        const specs = it.plan.cabinets.filter((spec) => !deletedByFirm(spec.parte).length);
        // locul in camera: al firmei la o piesa actualizata, altfel cel desenat de client
        const own = placesOnUpdate(it.plan, byPart);
        const drawn = inClientRoom.has(it.cameraId) ? it.studio!.amplasari : {};
        const fresh = specs.map((spec) => {
          const old = byPart.get(spec.parte);
          // cotele din camera clientului au rost doar in ea: corpul mutat de firma in alta camera ramane acolo, fara loc
          const inIt = !old?.cameraId || old.cameraId === it.cameraId;
          const next = materializeCabinet(spec, it.plan, it.cameraId, batchId, own ? own[spec.parte] : inIt ? drawn[spec.parte] : undefined);
          if (!old) return next;
          // „Actualizeaza din cerere”: acelasi id si aceeasi camera, alegerile firmei raman
          const kept: AnyRec = { id: old.id, ...(old.cameraId ? { cameraId: old.cameraId } : {}) };
          for (const k of KEEP_ON_UPDATE) if ((old as AnyRec)[k] !== undefined) kept[k] = (old as AnyRec)[k];
          return { ...next, ...kept, ...productionOnUpdate(old, next) } as DraftCabinet;
        });
        const freshIds = new Set(fresh.map((c) => c.id));
        // corpurile vechi ale piesei pleaca (si partile care nu mai exista); un id ocupat de alt corp primeste sufix
        corpuri = corpuri.filter((c) => !existing.includes(c));
        const taken = new Set(corpuri.map((c) => c.id));
        const placed = fresh.map((c) => {
          if (!taken.has(c.id)) return c;
          let n = 2;
          let id = c.id;
          while (taken.has(id) || freshIds.has(id)) id = `${cutAtCharBoundary(c.id, 60)}~${n++}`;
          return { ...c, id };
        });
        corpuri.push(...placed);
        if (existing.length) updated++;
        else added++;
        touched.push(it);
        // starea de dinainte, pentru anularea lotului (corpurile cu alegerile firmei; nu iese niciodata din server)
        const wallsFor = it.studio && inClientRoom.has(it.cameraId) && draft.camere.some((r) => r.id === it.cameraId && !r.pereti?.length)
          ? { camera: { id: it.cameraId, pereti: it.studio.room.pereti } }
          : {};
        const previous: PreviousState | null = existing.length && row
          ? capPrevious({ ...wallsFor, batchId: row.batchId, fingerprint: row.fingerprint, requestVersion: row.requestVersion, cabinetIds: row.cabinetIds, cabinets: existing, importedAt: row.updatedAt.toISOString(), previous: readPrevious(row.previousState) })
          : null;
        writes.push({ key, fingerprint: it.plan.fingerprint, cabinetIds: [...placed.map((c) => c.id), ...skippedIds], written: placed.length, previous });
      }

      if (corpuri.length > MAX_DRAFT_CABINETS) throw new BadRequestException({ code: ERROR_CODES.VALIDATION_ERROR, message: 'Too many cabinets in the project' });
      // camera ramasa fara nimic din afara importului primeste camera clientului (cele noi o au din roomsFor)
      // (doar camerele in care chiar sta un corp: piesa mutata de firma in alta camera nu readuce camera clientului, goala)
      const lived = new Set(corpuri.map((c) => c.cameraId));
      const inRooms = touched.filter((it) => lived.has(it.cameraId));
      const clientRoom = new Map(inRooms.filter((it) => it.studio && inClientRoom.has(it.cameraId)).map((it) => [it.cameraId, it.studio!.room]));
      const camere = [
        ...draft.camere.map((r) => (clientRoom.has(r.id) && !r.pereti?.length ? { ...r, ...clientRoom.get(r.id) } : r)),
        ...this.roomsFor(inRooms, draft.camere),
      ];
      if (camere.length > MAX_DRAFT_ROOMS) throw new BadRequestException({ code: ERROR_CODES.VALIDATION_ERROR, message: 'Too many rooms in the project' });
      const nextDraft = this.projects.validateDraft({ ...draft, camere, corpuri });

      let draftRevision = project.draftRevision;
      if (writes.length) {
        const up = await tx.quotingProject.update({
          where: { id: project.id },
          data: {
            draft: nextDraft as unknown as Prisma.InputJsonValue,
            draftRevision: { increment: 1 },
            requestId: claim.requestId,
            sourceRequestVersion: requestVersion,
          },
        });
        draftRevision = up.draftRevision;
        for (const w of writes) {
          await tx.quotingImportSource.upsert({
            where: { projectId_sourceKey: { projectId: project.id, sourceKey: w.key } },
            create: { projectId: project.id, sourceKey: w.key, requestVersion, fingerprint: w.fingerprint, batchId, status: 'ADDED', cabinetIds: w.cabinetIds },
            update: {
              requestVersion, fingerprint: w.fingerprint, batchId, status: 'ADDED', cabinetIds: w.cabinetIds,
              previousState: w.previous ? (w.previous as unknown as Prisma.InputJsonValue) : Prisma.DbNull,
            },
          });
        }
      }
      const out: QuotingImportResultDto = {
        id: project.id,
        projectId: project.id,
        batchId: writes.length ? batchId : null,
        added,
        updated,
        cabinets: writes.reduce((s, w) => s + w.written, 0),
        draftRevision,
      };
      if (getIdempotentOperation()?.transactional) await saveIdempotentResult(tx, out);
      return out;
    });
  }

  /* ------------------------------------------------------------------ din Studio 3D ------------------------------------------------------------------ */

  /**
   * „Trimite în Ofertare”: camerele desenate de firma in Studio 3D devin un proiect nou, cu aceeasi mapare ca importul (corpurile,
   * locurile lor, peretii, golurile, culorile). Nu are cerere in spate, deci corpurile nu poarta `sursa` („din cerere”).
   */
  async createFromStudio(ctx: CompanyContext, userId: string, raw: unknown): Promise<QuotingFromStudioResultDto> {
    // plafonul de marime inaintea parcurgerii zod, ca la ciornele Studio din cont
    const text = JSON.stringify(raw ?? null);
    if (Buffer.byteLength(text, 'utf8') > MAX_STUDIO_DRAFT_BYTES) {
      throw new BadRequestException({ code: ERROR_CODES.STUDIO_DRAFT_TOO_LARGE, message: 'The studio data exceeds the size limit' });
    }
    const clean = text.replace(UNSTORABLE, '$1');
    const parsed = quotingFromStudioSchema.safeParse(clean === text ? raw : JSON.parse(clean));
    if (!parsed.success) throw new BadRequestException({ code: ERROR_CODES.STUDIO_DRAFT_INVALID, message: 'The studio data failed validation' });
    const { pieces } = parsed.data;
    // proiectul il vede toata firma si titlul ajunge pe documente: numele camerelor intra mascate, ca la importul din cerere (D-OR-37)
    const scenes = parsed.data.scenes.map((s) => ({ ...s, name: maskSceneName(s.name) }));
    return runTx(this.prisma, 'write', async (tx) => {
      await lockIdempotentOperation(tx);
      const firm = this.firmDefaults(await this.resolver.resolve(ctx.companyId, 'v2', tx));
      const camere: DraftRoom[] = [];
      const corpuri: DraftCabinet[] = [];
      const used: StudioScene[] = [];
      let skipped = 0;
      scenes.forEach((scene, i) => {
        const mapped = studioSceneToQuoting(scene, pieces, firm);
        const usable = mapped.pieces.filter((p) => !p.plan.problem);
        skipped += mapped.pieces.length - usable.length;
        if (!usable.length) return;
        const cameraId = `studio-${i + 1}`;
        used.push(scene);
        camere.push({ id: cameraId, tip: roomKindForPieces(usable.map((p) => p.plan.roomKind)), nume: scene.name, ...mapped.room } as DraftRoom);
        usable.forEach((p, k) => {
          for (const spec of p.plan.cabinets) {
            const amplasare = p.amplasari[spec.parte];
            corpuri.push({ ...cabinetFields(spec), id: `st${i + 1}-${k + 1}-${spec.parte}`, cameraId, ...(amplasare?.length ? { amplasare } : {}) } as DraftCabinet);
          }
        });
      });
      if (!corpuri.length) throw new BadRequestException({ code: ERROR_CODES.VALIDATION_ERROR, message: 'There is no furniture to add', details: { skipped } });
      if (corpuri.length > MAX_DRAFT_CABINETS) throw new BadRequestException({ code: ERROR_CODES.VALIDATION_ERROR, message: 'Too many cabinets in the project' });

      const sections = sectionsFromRow(await this.resolver.rulesRow(ctx.companyId, tx));
      const draft = this.projects.validateDraft(seedNewProjectAdjustments({ camere, corpuri, extra: [], ajustari: {} }, sections));
      const number = await this.projects.nextNumber(tx, ctx.companyId, sections.document.numberPrefix || DEFAULT_NUMBER_PREFIX, Number(bucharestToday().slice(0, 4)));
      const project = await tx.quotingProject.create({
        data: { companyId: ctx.companyId, number, title: quotingTitleOfScenes(used), recipeSet: 'v2', draft: draft as unknown as Prisma.InputJsonValue, createdByUserId: userId },
      });
      const out: QuotingFromStudioResultDto = { id: project.id, number: project.number, title: project.title, rooms: camere.length, cabinets: corpuri.length, skipped };
      if (getIdempotentOperation()?.transactional) await saveIdempotentResult(tx, out);
      return out;
    });
  }

  /* ------------------------------------------------------------------ anularea lotului ------------------------------------------------------------------ */

  async undo(ctx: CompanyContext, projectId: string, batchId: string) {
    return runTx(this.prisma, 'write', async (tx) => {
      const locked = await tx.$queryRaw<{ id: string }[]>`
        SELECT "id" FROM "quoting_projects" WHERE "id" = ${projectId} AND "company_id" = ${ctx.companyId} AND "deleted_at" IS NULL FOR UPDATE`;
      if (!locked.length) throw new NotFoundException({ code: ERROR_CODES.QUOTING_PROJECT_NOT_FOUND, message: 'Quoting project not found' });
      const project = await this.projects.requireProject(ctx, projectId, tx);
      const rows = await tx.quotingImportSource.findMany({ where: { projectId, batchId, status: 'ADDED' } });
      if (!rows.length) return { projectId, removed: 0, restored: 0, draftRevision: project.draftRevision };
      const keys = new Set(rows.map((r) => r.sourceKey));
      const draft = this.projects.storedDraft(project);
      // doar corpurile care poarta inca lotul (un corp actualizat de un import mai nou apartine lotului nou)
      const isBatch = (c: DraftCabinet) => {
        const s = (c as AnyRec).sursa as AnyRec | undefined;
        return !!s && s.lot === batchId && keys.has(String(s.cheie));
      };
      const removed = draft.corpuri.filter(isBatch);
      const corpuri = draft.corpuri.filter((c) => !isBatch(c));
      // o piesa actualizata de lot revine la corpurile de dinainte (cu alegerile firmei de atunci), nu dispare
      const roomIds = new Set(draft.camere.map((r) => r.id));
      const restoredIds = new Set<string>();
      const givenWalls = new Map<string, NonNullable<PreviousState['camera']>['pereti']>();
      // o piesa stearsa intre timp de firma (lotul nu mai are corpuri ale ei) nu revine
      const stillThere = (r: QuotingImportSource) => removed.some((c) => ((c as AnyRec).sursa as AnyRec).cheie === r.sourceKey);
      for (const r of rows) {
        const prev = readPrevious(r.previousState);
        if (!prev || !stillThere(r)) continue;
        if (prev.camera) givenWalls.set(prev.camera.id, prev.camera.pereti);
        const taken = new Set(corpuri.map((c) => c.id));
        for (const c of prev.cabinets) {
          if (taken.has(c.id)) continue;
          const { cameraId, ...rest } = c as AnyRec;
          corpuri.push((typeof cameraId === 'string' && roomIds.has(cameraId) ? c : rest) as DraftCabinet);
          restoredIds.add(c.id);
        }
      }
      // camerele create de import ramase goale pleaca; camerele firmei raman
      const used = new Set(corpuri.map((c) => c.cameraId));
      // (si camerele propuse de AI, OR-5: id-uri „ai-…”)
      // ce tine in camera peretii dati de lot: un corp cu loc, sau unul care nu vine din anulare (al firmei)
      const holds = new Set(corpuri.filter((c) => placesOf(c) || !restoredIds.has(c.id)).map((c) => c.cameraId));
      const camere = draft.camere
        .filter((r) => !((String(r.id).startsWith('cerere-') || String(r.id).startsWith('ai-')) && !used.has(r.id) && removed.some((c) => c.cameraId === r.id)))
        // o camera fara pereti care i-a primit pe ai clientului la acest lot revine cum era: doar daca firma nu i-a schimbat
        // intre timp si in camera stau numai corpurile de dinainte
        .map((r) => (givenWalls.has(r.id) && !holds.has(r.id) && sameRoomWalls(r.pereti, givenWalls.get(r.id)) ? withoutClientRoom(r) : r));
      const up = await tx.quotingProject.update({
        where: { id: projectId },
        data: { draft: this.projects.validateDraft({ ...draft, camere, corpuri }) as unknown as Prisma.InputJsonValue, draftRevision: { increment: 1 } },
      });
      for (const r of rows) {
        const prev = readPrevious(r.previousState);
        await tx.quotingImportSource.update({
          where: { id: r.id },
          data: prev
            ? {
                batchId: prev.batchId, fingerprint: prev.fingerprint, requestVersion: prev.requestVersion, cabinetIds: prev.cabinetIds, status: 'ADDED',
                previousState: readPrevious(prev.previous) ? (prev.previous as unknown as Prisma.InputJsonValue) : Prisma.DbNull,
                // randul refacut isi pastreaza locul in ordinea loturilor (ultimul import ramane ultimul)
                ...(prev.importedAt ? { updatedAt: new Date(prev.importedAt) } : {}),
              }
            : { status: 'REMOVED', previousState: Prisma.DbNull },
        });
      }
      return { projectId, removed: removed.length, restored: restoredIds.size, draftRevision: up.draftRevision };
    });
  }

  /* ------------------------------------------------------------------ starea surselor (spatiul de lucru) ------------------------------------------------------------------ */

  // Amprentele se calculeaza din camerele cererii (config3d / material / numar, fara text liber); raspunsul are doar
  // stari si id-uri, deci nu arata nimic din cerere unui membru care nu ar vedea-o.
  async requestSources(ctx: CompanyContext, projectId: string): Promise<QuotingRequestSourcesDto> {
    const project = await this.projects.requireProject(ctx, projectId);
    // ordinea dupa ultima scriere a randului (importul / actualizarea): ultimul lot e ultimul din lista
    const rows = await this.prisma.quotingImportSource.findMany({ where: { projectId }, orderBy: [{ updatedAt: 'asc' }, { createdAt: 'asc' }] });
    if (!rows.length) return { claimSlotId: project.claimSlotId, sources: [], batches: [] };
    const roomIds = rows.filter((r) => r.sourceKey.startsWith('room:')).map((r) => r.sourceKey.replace(/^room:/, ''));
    const rooms = project.requestId
      ? await this.prisma.requestRoom.findMany({ where: { requestId: project.requestId, id: { in: roomIds } }, select: { id: true, roomType: true, answers: true, flowVersion: true, needsDesignHelp: true } })
      : [];
    // OR-8a (D-OR-33): bucataria propusa din raspunsuri are amprenta propunerii (alte raspunsuri decat piesele 3D)
    const fp = new Map(
      rooms.map((r) => {
        const answers = (r.answers ?? null) as AnyRec | null;
        const proposal = kitchenProposalPlan({ id: r.id, roomType: r.roomType, answers, flowVersion: r.flowVersion, needsDesignHelp: r.needsDesignHelp }, PROPOSAL_FP_FIRM);
        return [r.id, proposal?.plan.fingerprint ?? sourceFingerprint({ id: r.id, roomType: r.roomType, answers })];
      }),
    );
    const draft = this.projects.storedDraft(project);
    const batches = new Map<string, number>();
    const sources = rows.map((r) => {
      const roomId = r.sourceKey.replace(/^room:/, '');
      const present = cabinetsOfSource(draft, r.sourceKey);
      // OR-5: corpurile propuse de AI (ai:…) nu au o camera a cererii in spate: nu sunt niciodata GONE / CHANGED
      const ai = r.sourceKey.startsWith('ai:');
      const status: QuotingRequestSourcesDto['sources'][number]['status'] =
        r.status === 'REMOVED' ? 'UNDONE' : ai ? (present.length ? 'ADDED' : 'REMOVED_BY_FIRM') : !fp.has(roomId) ? 'GONE' : !present.length ? 'REMOVED_BY_FIRM' : fp.get(roomId) !== r.fingerprint ? 'CHANGED' : 'ADDED';
      if (r.status === 'ADDED' && present.length) {
        const inBatch = present.filter((c) => ((c as AnyRec).sursa as AnyRec).lot === r.batchId).length;
        if (inBatch) batches.set(r.batchId, (batches.get(r.batchId) ?? 0) + inBatch);
      }
      return { key: r.sourceKey, status, batchId: r.status === 'ADDED' ? r.batchId : null, cabinetIds: present.map((c) => c.id) };
    });
    return { claimSlotId: project.claimSlotId, sources, batches: [...batches.entries()].map(([batchId, cabinets]) => ({ batchId, cabinets })) };
  }
}
