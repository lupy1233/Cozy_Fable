import { Vector3, type Camera, type Matrix4, type Plane } from 'three';
import { M } from './board-geometry';
import { dimensionsOf } from './dimensions';
import { isOccluded, type PickTarget } from './picking';
import type { ViewerBoard, ViewerModel } from './viewer-model';

/* Productie — etichetele din scena: numerele pieselor si cotele. Aici se hotaraste DOAR unde stau pe ecran si care se ascund;
   elementele HTML le tine scena (viewer-canvas), iar poza PNG foloseste aceeasi asezare. */

export interface Label {
  text: string;
  kind: 'OUTER' | 'INNER' | 'PART';
  /** locurile posibile in scena, in ordinea preferata; se ia primul care se vede. Puncte noi la fiecare chemare */
  spots: () => Vector3[];
  board: ViewerBoard | null;
  /** cele mai mari se aseaza primele */
  size: number;
}
/** `spot` = locul folosit data trecuta: se incearca intai, ca numarul sa nu sara in timp ce se roteste corpul */
export interface LabelBox { label: Label; w: number; h: number; spot: number }
export interface PlacedLabel { x: number; y: number; w: number; h: number; text: string; kind: Label['kind'] }

/* pe placa: mijlocul, apoi spre laturi, apoi spre colturi */
const SPOTS = [[0.5, 0.5], [0.28, 0.5], [0.72, 0.5], [0.5, 0.28], [0.5, 0.72], [0.14, 0.14], [0.86, 0.14], [0.14, 0.86], [0.86, 0.86]] as const;
/* cota: mijlocul liniei ei, apoi mai spre capete */
const ALONG = [0.5, 0.3, 0.7] as const;
const GAP = 2;

export function labelsFor(viewer: ViewerModel, matrixOf: (board: number) => Matrix4, o: { numbers: boolean; dimensions: boolean; formatMm: (v: number) => string }): Label[] {
  const list: Label[] = [];
  if (o.dimensions) for (const d of dimensionsOf(viewer)) {
    list.push({ text: o.formatMm(d.value), kind: d.kind, spots: () => ALONG.map((t) => new Vector3(...d.from).lerp(new Vector3(...d.to), t)), board: null, size: d.kind === 'OUTER' ? 1e9 : 1e8 });
  }
  if (o.numbers) for (const board of viewer.boards) {
    const { length, width, thickness, id } = board.part;
    list.push({ text: id.split('-').pop() ?? id, kind: 'PART', spots: () => SPOTS.map(([u, v]) => new Vector3(u * length * M, v * width * M, (thickness / 2) * M).applyMatrix4(matrixOf(board.index))), board, size: length * width });
  }
  return list.sort((a, b) => b.size - a.size);
}

/** locul fiecarei etichete pe ecran (px), sau null cand se ascunde: in afara ecranului, peste alta, in spatele altei placi, taiata */
export function placeLabels(boxes: readonly LabelBox[], camera: Camera, size: { width: number; height: number }, targets: readonly PickTarget[], section: Plane | null): (PlacedLabel | null)[] {
  const kept: PlacedLabel[] = [], eye = new Vector3().setFromMatrixPosition(camera.matrixWorld);
  return boxes.map((b) => {
    const { label, w, h } = b;
    /* placa care nu e inca aici (montajul pas cu pas) nu are numar */
    if (label.board && !targets.some((t) => t.board === label.board)) { b.spot = 0; return null; }
    const spots = label.spots();
    for (const s of [b.spot, ...spots.keys()]) {
      const world = spots[s];
      if (!world) continue;
      const v = world.clone().project(camera), x = ((v.x + 1) / 2) * size.width, y = ((1 - v.y) / 2) * size.height;
      if (!(v.z > -1 && v.z < 1 && x >= w / 2 && x <= size.width - w / 2 && y >= h / 2 && y <= size.height - h / 2)) continue;
      if (kept.some((k) => Math.abs(k.x - x) < (k.w + w) / 2 + GAP && Math.abs(k.y - y) < (k.h + h) / 2 + GAP)) continue;
      if (label.board && ((section && section.distanceToPoint(world) < 0) || isOccluded(world, eye, targets, label.board, section))) continue;
      const placed = { x, y, w, h, text: label.text, kind: label.kind };
      b.spot = s;
      kept.push(placed);
      return placed;
    }
    b.spot = 0;
    return null;
  });
}
