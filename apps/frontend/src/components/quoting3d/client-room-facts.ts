import { pieceElevation, placementHalfExtents, studioRoomPlan, STUDIO_WALL_IDS, STUDIO_WALLS, type StudioOpeningKind, type StudioPiece, type StudioScene, type StudioWall } from '@marketplace/shared';

/* Camera clientului in cifre (vizualizarea din cerere si din preluare): marimea ei, golurile pe fiecare perete si cat e de la
   fiecare piesa pana la pereti. Aceeasi masurare ca maparea in ofertare: peretele privit din camera, de la coltul lui din stanga. */

const cm = (mm: number) => Math.round(mm) / 10;
/** o suprapunere de sub un milimetru cu peretele nu se arata ca „−0” */
const gap = (m: number) => Math.max(0, Math.round(m * 1000) / 10);

export interface OpeningFact { id: string; kind: StudioOpeningKind; widthCm: number; heightCm: number; sillCm: number; leftCm: number; rightCm: number }
export interface PieceFact { id: string; nr: number; piece: StudioPiece; widthCm: number; heightCm: number; depthCm: number; mountedCm: number; gaps: Record<StudioWall, number> }
export interface RoomFacts { areaM2: number; walls: { wall: StudioWall; openings: OpeningFact[] }[]; pieces: PieceFact[] }

export function clientRoomFacts(scene: StudioScene, pieces: Readonly<Record<string, StudioPiece>>): RoomFacts {
  const { widthM: w, depthM: d } = scene.room;
  const goluri = studioRoomPlan(scene.room, scene.openings).goluri ?? [];
  const walls = STUDIO_WALLS.map((wall) => {
    const length = (wall === 'N' || wall === 'S' ? w : d) * 1000;
    const openings = goluri.filter((o) => o.perete === STUDIO_WALL_IDS[wall]).sort((a, b) => a.cotaMm - b.cotaMm).map((o): OpeningFact => ({
      id: o.id, kind: o.fel, widthCm: cm(o.latimeMm), heightCm: cm(o.inaltimeMm), sillCm: cm(o.parapetMm),
      leftCm: Math.max(0, cm(o.cotaMm)), rightCm: Math.max(0, cm(length - o.cotaMm - o.latimeMm)),
    }));
    return { wall, openings };
  }).filter((x) => x.openings.length > 0);
  const placed = scene.placements.flatMap((p) => (pieces[p.pieceId] ? [{ p, piece: pieces[p.pieceId] }] : []));
  return {
    areaM2: Math.round(w * d * 100) / 100,
    walls,
    pieces: placed.map(({ p, piece }, i): PieceFact => {
      const { hx, hz } = placementHalfExtents(piece.config, p.rotation);
      const { widthM, heightM, depthM } = piece.config;
      return {
        id: p.id, nr: i + 1, piece,
        widthCm: gap(widthM), heightCm: gap(heightM), depthCm: gap(depthM), mountedCm: gap(pieceElevation(piece.config)),
        gaps: { N: gap(p.z - hz + d / 2), E: gap(w / 2 - p.x - hx), S: gap(d / 2 - p.z - hz), W: gap(p.x - hx + w / 2) },
      };
    }),
  };
}
