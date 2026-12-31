import { CABINET_TYPES, DEFAULT_CABINET_OPTIONS, ownCabinet, type EngineCatalog, type EngineItem } from '@marketplace/pricing';
import { maskFreeText } from '../../common/privacy/contact-masking';
import {
  AI_ZONE_KEYS,
  MAX_ZONE_COUNTS,
  aiCategoryGroup,
  aiSourceKey,
  cabinetZonesSchema,
  cutAtCharBoundary,
  furniturePieceSchema,
  type AiCabinet,
  type AiMaterial,
  type AiMaterialCategory,
  type AiMaterialPickDto,
  type AiProposalCabinetDto,
  type AiProposalRoomDto,
  type AiSketchResponse,
  type AiZoneHints,
  type AiZoneKey,
  type ImportFlagCode,
  type QuotingDraft,
} from '@marketplace/shared';

/* OR-5 — raspunsul validat al AI-ului → camerele si corpurile ciornei (pur, determinist; fara AI, fara ceas).
   Materialele (docs/19 §9.6, „fronturi PAL sus, MDF jos”):
   - pe camera, in zoneMaterials (carcass / frontLower / frontUpper / frontTall / worktop), ca motorul sa aleaga singur
     frontul dupa zona corpului (suspendat → frontUpper, inalt → frontTall, restul → frontLower) si dupa componenta
     (DOOR_UPPER / DOOR_LOWER la coloane);
   - categoria pe zona: mentiunea firmei citita determinist (hints) > ce a pus modelul; un id de material de la model se
     foloseste doar daca e in catalogul firmei, activ si din grupa categoriei finale; altfel implicitul firmei pe rol (daca
     e in aceeasi grupa), apoi primul articol activ al grupei (semn „decor”); fara articol → null + semn „front” (alege);
   - pe corp doar suprascrierile care nu contrazic mentiunea firmei pe zona lui. CAPCANA motorului (engine.js, normalizarea
     corpului): un corp cu palId fara palFrontId primeste palFrontId = palId (fronturile ar lua materialul corpului si
     zonele camerei n-ar mai conta) — deci la un corp cu carcasa proprie scriem si palFrontId explicit. */

type AnyRec = Record<string, unknown>;
type DraftCabinet = QuotingDraft['corpuri'][number];
type DraftRoom = QuotingDraft['camere'][number];
type TypeDef = { nume?: string; camera?: string | null; forma?: string; superior?: boolean; ascuns?: boolean; dims: { latime: number; inaltime: number; adancime: number; latime2?: number }; optiuni?: string[]; campuri?: string[]; implicite?: AnyRec };
type FrontZone = 'frontLower' | 'frontUpper' | 'frontTall';

const TYPES = CABINET_TYPES as unknown as Record<string, TypeDef>;
// optiunile de pozitie (laturi vazute, umpleri) le au toate tipurile cu carcasa (tipuri-corpuri.js, optiuniPermise)
const POSITION_OPTIONS = ['lateralaVazutaSt', 'lateralaVazutaDr', 'umplereSt', 'umplereDr'];
const NO_POSITION_FORMS = new Set(['panou', 'masa', 'front']);
const ROOM_ZONE_FIELD: Record<AiZoneKey, 'materialCorp' | 'frontJos' | 'frontSus' | 'frontColoane' | 'blat'> = {
  carcass: 'materialCorp',
  frontLower: 'frontJos',
  frontUpper: 'frontSus',
  frontTall: 'frontColoane',
  worktop: 'blat',
};
const ROLE_OF_ZONE: Record<AiZoneKey, string> = { carcass: 'CARCASS_SHEET', frontLower: 'FRONT_MATERIAL', frontUpper: 'FRONT_MATERIAL', frontTall: 'FRONT_MATERIAL', worktop: 'WORKTOP' };
const MDF_SUBTYPE_WORD: Partial<Record<AiMaterialCategory, RegExp>> = { MDF_VOPSIT: /vopsit/, MDF_INFOLIAT: /infoliat|folie/, MDF_FURNIR: /furnir/ };

export const aiReadKey = (readId: string): string => readId.replace(/-/g, '').slice(0, 12);
export const aiRoomId = (readId: string, room: number): string => `ai-${aiReadKey(readId)}-${room}`;
export const aiCabinetId = (readId: string, room: number, wall: number, cab: number): string => `ai-${aiReadKey(readId)}-${room}-${wall}-${cab}`;

/** tipurile pe care le poate propune AI-ul: cele vizibile in spatiul de lucru (fara cele ascunse ale motorului vechi) */
export function aiCabinetTypeIds(): string[] {
  return Object.keys(TYPES).filter((id) => !TYPES[id].ascuns);
}

/** zona de front a unui tip, ca in motor (engine.js: zonaCorp) */
export function frontZoneOfType(tip: string): FrontZone {
  const def = TYPES[tip] ?? TYPES.custom;
  return def?.superior ? 'frontUpper' : (def?.dims.inaltime ?? 0) > 1500 ? 'frontTall' : 'frontLower';
}

const strip = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const activeItems = (eng: EngineCatalog, group: string): EngineItem[] =>
  eng.items
    .filter((it) => it.row.group === group && it.active && it.row.isActive)
    .sort((a, b) => a.position - b.position || a.row.nameRo.localeCompare(b.row.nameRo, 'ro'));
const itemById = (eng: EngineCatalog, id: string): EngineItem | undefined => eng.items.find((it) => it.engineId === id);

/** Lista de materiale trimisa modelului (doar id + nume din catalogul firmei, fara preturi): placi PAL, MDF, blaturi. */
export function aiMaterialMenu(eng: EngineCatalog, perGroup = 60): { group: 'SHEET' | 'MDF_FINISHED' | 'WORKTOP'; id: string; name: string }[] {
  const out: { group: 'SHEET' | 'MDF_FINISHED' | 'WORKTOP'; id: string; name: string }[] = [];
  for (const group of ['SHEET', 'MDF_FINISHED', 'WORKTOP'] as const) {
    for (const it of activeItems(eng, group).slice(0, perGroup)) out.push({ group, id: it.engineId, name: cutAtCharBoundary(it.row.nameRo, 80) });
  }
  return out;
}

/** cotele cu care porneste un corp nou: ale tipului, trecute prin regulile firmei cand le are (docs/23 §11) */
const startDims = (tip: string, eng: EngineCatalog): TypeDef['dims'] => {
  const { dims } = TYPES[tip];
  const own = eng.resolved.rules.construction;
  return own ? ownCabinet(dims, tip, own) : dims;
};
/** cotele de pornire ale firmei, la tipurile la care difera de „implicit” din lista trimisa modelului („tip: L×H×A”) */
export function ownStartSizes(eng: EngineCatalog): string[] {
  const size = (d: TypeDef['dims']) => `${d.latime}×${d.inaltime}×${d.adancime}`;
  return aiCabinetTypeIds().flatMap((tip) => (size(startDims(tip, eng)) === size(TYPES[tip].dims) ? [] : [`${tip}: ${size(startDims(tip, eng))}`]));
}

const pickOf = (it: EngineItem | undefined, category: AiMaterialCategory, fromNote: boolean, flag: AiMaterialPickDto['flag']): AiMaterialPickDto => ({
  id: it?.engineId ?? null,
  name: it?.row.nameRo ?? null,
  category,
  fromNote,
  flag,
});

/** Articolul catalogului pentru o categorie (si eventual id-ul propus de model). null = categoria nu spune nimic. */
export function resolveMaterial(eng: EngineCatalog, category: AiMaterialCategory, aiId: string, zone: AiZoneKey, fromNote: boolean): AiMaterialPickDto | null {
  if (zone === 'worktop') {
    // blatul: doar un articol de blat numit de model, din catalog; altfel implicitul firmei
    const it = aiId ? itemById(eng, aiId) : undefined;
    return it && it.row.group === 'WORKTOP' && it.active ? pickOf(it, category, fromNote, null) : null;
  }
  if (!category) return null;
  const group = aiCategoryGroup(category);
  if (!group) return pickOf(undefined, category, fromNote, 'front');
  const named = aiId ? itemById(eng, aiId) : undefined;
  if (named && named.row.group === group && named.active && named.row.isActive) return pickOf(named, category, fromNote, null);
  const items = activeItems(eng, group);
  const word = MDF_SUBTYPE_WORD[category];
  const roleId = (eng.resolved.roleDefaults as Record<string, string | undefined>)[ROLE_OF_ZONE[zone]];
  const roleItem = roleId ? items.find((it) => it.engineId === roleId) : undefined;
  if (roleItem && (!word || word.test(strip(roleItem.row.nameRo)))) return pickOf(roleItem, category, fromNote, 'decor');
  const bySubtype = word ? items.find((it) => word.test(strip(it.row.nameRo))) : undefined;
  const first = bySubtype ?? roleItem ?? items[0];
  return first ? pickOf(first, category, fromNote, 'decor') : pickOf(undefined, category, fromNote, 'front');
}

const clampInt = (v: number, min: number, max: number) => Math.min(max, Math.max(min, Math.round(v)));

// frontul pe care il mostenesc compartimentele / fronturile corpului (zona camerei sau suprascrierea corpului)
type Inherited = { cat: string | undefined; id: string | null | undefined };
// acelasi material ca cel mostenit (aceeasi categorie, fara un id ales anume, altul) = nu se scrie: altfel implicitul
// categoriei ar inlocui decorul ales pe zona
const sameAsInherited = (cat: string, materialId: string, pickId: string | null | undefined, inh: Inherited) =>
  cat === inh.cat && (!materialId || !pickId || pickId === inh.id);

function zonesOf(c: AiCabinet, eng: EngineCatalog, frontZone: FrontZone, hint: AiMaterialCategory | undefined, inh: Inherited): { zones: DraftCabinet['zones'] | undefined; flags: ImportFlagCode[] } {
  const flags: ImportFlagCode[] = [];
  if (!c.zone.length) return { zones: undefined, flags };
  const columns = c.zone
    .filter((col) => col.compartimente.length)
    .map((col) => ({
      ...(col.latimeMm > 0 ? { widthMm: col.latimeMm } : {}),
      cells: col.compartimente.map((z) => {
        const cell: AnyRec = { type: z.fel };
        if (z.umplere) cell.fill = z.umplere;
        const max = z.fel === 'DRAWERS' ? MAX_ZONE_COUNTS.DRAWERS : z.umplere ? MAX_ZONE_COUNTS[z.umplere] : 0;
        const min = z.fel === 'DRAWERS' || z.umplere === 'HANGING' || z.umplere === 'SHOE_RACK' ? 1 : 0;
        if (max) cell.count = clampInt(z.numar, min, max);
        if (z.inaltimeMm > 0) cell.heightMm = z.inaltimeMm;
        if (z.fel === 'DOOR' && (z.foi === 1 || z.foi === 2)) cell.doorLeaves = z.foi;
        // materialul pe compartiment: doar daca nu contrazice mentiunea firmei pe zona corpului
        const cat = z.material.categorie;
        if (cat && z.fel !== 'OPEN' && (!hint || hint === cat)) {
          const pick = resolveMaterial(eng, cat, z.material.materialId, frontZone, false);
          if (!sameAsInherited(cat, z.material.materialId, pick?.id, inh)) {
            if (pick?.id) cell.frontMaterialId = pick.id;
            if (pick?.flag) flags.push(pick.flag);
          }
        }
        return cell;
      }),
    }));
  const parsed = cabinetZonesSchema.safeParse({ columns });
  // zonele care nu trec limitele (prea multe sertare, compartimente goale) raman pe dinafara: firma le pune de mana
  return parsed.success ? { zones: parsed.data, flags } : { zones: undefined, flags: [...flags, 'composite'] };
}

function pieceOf(c: AiCabinet): AnyRec | undefined {
  const p = c.piesa;
  const raw: AnyRec = {};
  if (p.depozitare) raw.depozitare = p.depozitare;
  if (p.baza) raw.baza = p.baza;
  if (p.forma) raw.forma = p.forma;
  if (p.stil) raw.stil = p.stil;
  if (p.tablie) raw.tablie = true;
  if (p.tapitat) raw.tapitat = true;
  if (p.rama) raw.rama = true;
  if (p.picioare >= 3 && p.picioare <= 8) raw.picioare = p.picioare;
  if (!Object.keys(raw).length) return undefined;
  const parsed = furniturePieceSchema.safeParse(raw);
  return parsed.success ? parsed.data : undefined;
}

function optionsOf(c: AiCabinet, def: TypeDef): { optiuni: AnyRec; flags: ImportFlagCode[] } {
  const imp = def.implicite ?? {};
  const optiuni: AnyRec = {};
  for (const k of Object.keys(DEFAULT_CABINET_OPTIONS)) optiuni[k] = k in imp ? imp[k] : (DEFAULT_CABINET_OPTIONS as AnyRec)[k];
  // doar optiunile pe care tipul le are: altfel motorul le ignora cu avertizare (engine.js, permiseTip)
  const allowed = new Set([...(def.optiuni ?? []), ...(NO_POSITION_FORMS.has(def.forma ?? 'standard') ? [] : POSITION_OPTIONS)]);
  const o = c.optiuni as AnyRec;
  for (const k of Object.keys(o)) {
    if (!allowed.has(k)) continue;
    if (k === 'imbinare' && !o[k]) continue;
    optiuni[k] = o[k];
  }
  if (allowed.has('nisa') && c.nisaMm > 0) optiuni.nisa = c.nisaMm;
  const flags: ImportFlagCode[] = [];
  if (c.maner === 'FARA_MANER' && allowed.has('deschidere') && optiuni.deschidere === 'balamale') optiuni.deschidere = 'push';
  if (c.maner === 'MANER' || c.maner === 'GOLA') flags.push('handle');
  return { optiuni, flags };
}

export interface AiMappedRoom {
  room: DraftRoom;
  dto: AiProposalRoomDto;
  cabinets: DraftCabinet[];
}

/** Camerele si corpurile propuse (toate; „Adauga” alege apoi cheile bifate). `batchId` = lotul scris in sursa corpului. */
export function mapAiResponse(resp: AiSketchResponse, hints: AiZoneHints, eng: EngineCatalog, readId: string, batchId: string): AiMappedRoom[] {
  const firmFront = (eng.resolved.roleDefaults as Record<string, string | undefined>).FRONT_MATERIAL ?? null;
  return resp.camere.map((cam, r) => {
    const roomId = aiRoomId(readId, r);
    // categoria finala pe zona: mentiunea firmei > modelul
    const zoneCat = {} as Record<AiZoneKey, AiMaterialCategory>;
    const materials = {} as Record<AiZoneKey, AiMaterialPickDto | null>;
    for (const z of AI_ZONE_KEYS) {
      const m: AiMaterial = cam[ROOM_ZONE_FIELD[z]];
      const hinted = z !== 'worktop' ? hints[z] : undefined;
      zoneCat[z] = hinted || m.categorie;
      // id-ul modelului conteaza doar daca a pus aceeasi categorie ca cea finala
      materials[z] = resolveMaterial(eng, zoneCat[z], !hinted || hinted === m.categorie ? m.materialId : '', z, !!hinted);
    }
    const zoneMaterials: AnyRec = {};
    for (const z of AI_ZONE_KEYS) if (materials[z]?.id) zoneMaterials[z] = materials[z]!.id;
    const room: DraftRoom = {
      id: roomId,
      tip: cam.tip,
      // textele scrise de model intra in proiect mascate (ar putea copia un telefon / e-mail din schita sau din cerere)
      nume: cutAtCharBoundary(maskFreeText(cam.nume || cam.tip), 120),
      ...(Object.keys(zoneMaterials).length ? { zoneMaterials } : {}),
    } as DraftRoom;

    const cabinets: DraftCabinet[] = [];
    const dtoCabinets: AiProposalCabinetDto[] = [];
    cam.pereti.forEach((wall, w) => {
      wall.corpuri.forEach((c, k) => {
        const tip = TYPES[c.tip] && !TYPES[c.tip].ascuns ? c.tip : 'custom';
        const def = TYPES[tip];
        const start = startDims(tip, eng);
        const flags = new Set<ImportFlagCode>(['ai']);
        const fz = frontZoneOfType(tip);
        const hintFront = hints[fz];
        const hintCarcass = hints.carcass;
        // suprascrierile pe corp: doar cand nu contrazic mentiunea firmei pe zona lui
        const cf = c.materialFront.categorie && (!hintFront || hintFront === c.materialFront.categorie) && c.materialFront.categorie !== zoneCat[fz]
          ? resolveMaterial(eng, c.materialFront.categorie, c.materialFront.materialId, fz, false)
          : null;
        const cc = c.materialCorp.categorie && (!hintCarcass || hintCarcass === c.materialCorp.categorie) && c.materialCorp.categorie !== zoneCat.carcass
          ? resolveMaterial(eng, c.materialCorp.categorie, c.materialCorp.materialId, 'carcass', false)
          : null;
        const zoneFront = materials[fz];
        const zoneCarcass = materials.carcass;
        const inherited: Inherited = cf ? { cat: c.materialFront.categorie, id: cf.id } : { cat: zoneCat[fz], id: zoneFront?.id };
        for (const p of [cf, cc, zoneFront, zoneCarcass]) if (p?.flag) flags.add(p.flag);

        const { optiuni, flags: optFlags } = optionsOf(c, def);
        optFlags.forEach((f) => flags.add(f));
        const forma = def.forma ?? 'standard';
        const { zones, flags: zoneFlags } = forma === 'standard' ? zonesOf(c, eng, fz, hintFront, inherited) : { zones: undefined, flags: [] as ImportFlagCode[] };
        zoneFlags.forEach((f) => flags.add(f));
        const isProduct = tip.startsWith('prod_');
        if (isProduct) flags.add('product');

        const cab: AnyRec = {
          id: aiCabinetId(readId, r, w, k),
          tip,
          nume: cutAtCharBoundary(maskFreeText(c.nume || def.nume || tip), 120),
          cameraId: roomId,
          latime: c.latimeMm > 0 ? c.latimeMm : start.latime,
          inaltime: c.inaltimeMm > 0 ? c.inaltimeMm : start.inaltime,
          adancime: c.adancimeMm > 0 ? c.adancimeMm : start.adancime,
          cantitate: Math.max(1, Math.min(100, c.cantitate || 1)),
          usi: zones ? 0 : Math.min(50, c.usi),
          sertare: zones ? 0 : Math.min(50, c.sertare),
          polite: zones ? 0 : Math.min(50, c.polite),
          bara: zones ? false : c.bara,
          optiuni,
        };
        if (c.latime2Mm > 0) cab.latime2 = c.latime2Mm;
        if (c.inaltimeUsiMm > 0) cab.inaltimeUsi = c.inaltimeUsiMm;
        if (zones) cab.zones = zones;
        const piesa = pieceOf(c);
        if (piesa && forma !== 'standard') cab.piesa = piesa;
        if (isProduct) cab.produsId = null;
        // materialele pe corp (vezi capcana de mai sus)
        if (cf?.id) cab.palFrontId = cf.id;
        if (cc?.id) {
          cab.palId = cc.id;
          if (!cab.palFrontId) {
            const front = zoneFront?.id ?? firmFront;
            if (front) cab.palFrontId = front;
          }
        }
        // fronturile individuale (doar la corpurile fara zone): fronts[] pe fel, in ordinea indicelui
        if (!zones && c.fronturi.length) {
          const byKind = new Map<string, AnyRec[]>();
          for (const f of [...c.fronturi].sort((a, b) => a.index - b.index)) {
            const cat = f.material.categorie;
            if (!cat || (hintFront && hintFront !== cat)) continue;
            const pick = resolveMaterial(eng, cat, f.material.materialId, fz, false);
            if (sameAsInherited(cat, f.material.materialId, pick?.id, inherited)) continue;
            if (pick?.flag) flags.add(pick.flag);
            if (!pick?.id) continue;
            const list = byKind.get(f.fel) ?? [];
            while (list.length < f.index) list.push({ kind: f.fel });
            if (list.length === f.index) list.push({ kind: f.fel, materialId: pick.id });
            byKind.set(f.fel, list);
          }
          const fronts = [...byKind.values()].flat();
          if (fronts.length) cab.fronts = fronts;
        }
        const semne = [...flags];
        cab.sursa = {
          cheie: aiSourceKey(readId, r, w, k),
          lot: batchId,
          parte: `${r}-${w}-${k}`,
          semne,
          pozitie: { perete: `P${w + 1}`, ordine: k },
          ...(c.observatii.trim() ? { nota: cutAtCharBoundary(maskFreeText(c.observatii.trim()), 600) } : {}),
          incredere: c.incredere,
        };
        cabinets.push(cab as DraftCabinet);
        dtoCabinets.push({
          key: aiSourceKey(readId, r, w, k),
          wall: w,
          order: k,
          tip,
          nume: cab.nume as string,
          latime: cab.latime as number,
          inaltime: cab.inaltime as number,
          adancime: cab.adancime as number,
          cantitate: cab.cantitate as number,
          usi: cab.usi as number,
          sertare: cab.sertare as number,
          polite: cab.polite as number,
          zonesSummary: zones ? { columns: zones.columns.length, cells: zones.columns.reduce((s, col) => s + col.cells.length, 0) } : null,
          frontZone: fz,
          carcass: cc ?? zoneCarcass,
          front: cf ?? zoneFront,
          frontOverrides: Array.isArray(cab.fronts) ? (cab.fronts as AnyRec[]).filter((f) => f.materialId).length : 0,
          semne,
          incredere: c.incredere,
          observatii: maskFreeText(c.observatii),
          sale: null,
        });
      });
    });
    return {
      room,
      cabinets,
      dto: {
        index: r,
        tip: cam.tip,
        nume: room.nume as string,
        materials,
        walls: cam.pereti.map((p, i) => ({ index: i, label: p.eticheta, lengthMm: p.lungimeMm, linkedRight: p.legatDreapta })),
        cabinets: dtoCabinets,
      },
    };
  });
}
