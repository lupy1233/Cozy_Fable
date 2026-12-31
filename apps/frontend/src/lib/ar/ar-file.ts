import type { ArModel } from './ar-model';
import { arStudioOf, STUDIO_DETAILS } from './ar-studio';
import type { ArWhat } from './ar-what';
import { frontOf, toPerson } from './front';
import { AR_LIMITS } from './limits';
import { inSlices } from './slices';
import { entriesOf, usdzOf } from './usdz';
import { WOOD_PICTURE, woodPixels, woodTones } from './wood-image';

/* „Vezi in camera ta” — de la mobila la fisierul gata de deschis. Se incarca doar pe un telefon care stie Quick Look. */

export type WoodPainter = (color: string) => Promise<Uint8Array>;

/* fibra se calculeaza o data, iar un decor se vopseste o data, oricate corpuri se deschid dupa aceea */
let tones: Promise<Uint8Array> | null = null;
const painted = new Map<string, Promise<Uint8Array>>();
const QUALITY = 0.86, KEPT = 8;

async function jpegOf(pixels: Uint8ClampedArray<ArrayBuffer>, width: number, height: number): Promise<Uint8Array> {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  try {
    /* pixelii se citesc inapoi pe loc: fara placa video, altfel pagina sta sa o astepte (aceiasi octeti) */
    const pen = canvas.getContext('2d', { willReadFrequently: true });
    if (!pen) throw new Error('canvas 2d');
    pen.putImageData(new ImageData(pixels, width, height), 0, 0);
    const blob = await new Promise<Blob | null>((done) => { canvas.toBlob(done, 'image/jpeg', QUALITY); });
    if (blob?.type !== 'image/jpeg') throw new Error('jpeg');
    return new Uint8Array(await blob.arrayBuffer());
  } finally {
    /* iPhone tine putina memorie pentru canvas: o da inapoi pe loc */
    canvas.width = canvas.height = 0;
  }
}
/** poza decorului cu fibra. Fara semnal de oprire: se tine minte, iar un corp schimbat repede nu o strica pentru urmatorul */
export const paintWood: WoodPainter = (color) => {
  let picture = painted.get(color);
  if (!picture) {
    const { width, height } = WOOD_PICTURE;
    tones ??= inSlices(woodTones(width, height));
    picture = tones.then((t) => inSlices(woodPixels(t, color))).then((pixels) => jpegOf(pixels, width, height));
    picture.catch(() => { painted.delete(color); tones = null; });
    painted.set(color, picture);
    if (painted.size > KEPT) painted.delete(painted.keys().next().value!);
  }
  return picture;
};

export interface ArOptions { signal?: AbortSignal; paint?: WoodPainter }
/** mobila in cifre si pozele lemnului ei (JPEG), dupa culoarea decorului */
export interface ArMade { model: ArModel; pictures: Map<string, Uint8Array> }

/* aceeasi mobila, de la cel mai amanuntit desen la cel mai simplu. Partea firmei porneste de la modelul de productie, deci vine cu
   motorul de pret (209 kB comprimati): se incarca doar cand se cere un corp sau o camera din productie ori din oferta */
async function stepsOf(what: ArWhat): Promise<(() => Generator<void, ArModel | 'HEAVY' | null>)[]> {
  if ('studio' in what || 'piece' in what) return STUDIO_DETAILS.map((detail) => () => arStudioOf(what, detail));
  const { AR_DETAILS, arModelOf, cabinetRoom } = await import('./ar-model');
  const room = 'room' in what ? what.room : cabinetRoom(what.model, what.cabinetId, what.visuals), cabinet = 'room' in what ? (what.cabinet ?? null) : null;
  return AR_DETAILS.map((detail) => () => arModelOf(room, { cabinet, detail }));
}
/* prima treapta care incape la triunghiuri si pe care `finish` o primeste (null = mai simplu); mobila se uita spre om */
async function firstThatFits<T>(what: ArWhat, { signal, paint = paintWood }: ArOptions, finish: (made: ArMade) => Promise<T | null>): Promise<T | null> {
  const front = frontOf(what);
  for (const step of await stepsOf(what)) {
    const drawn = await inSlices(step(), signal);
    if (!drawn) return null;
    if (drawn === 'HEAVY' || drawn.triangles > AR_LIMITS.triangles) continue;
    const model = toPerson(drawn, front);
    const pictures = new Map<string, Uint8Array>();
    for (const { uvs, look } of model.meshes) if (uvs && !pictures.has(look.color)) pictures.set(look.color, await paint(look.color));
    signal?.throwIfAborted();
    const done = await finish({ model, pictures });
    if (done) return done;
  }
  return null;
}

/** mobila in cifre, cu pozele ei, fara fisier; null = nu e nimic de aratat sau e prea multa pentru un telefon, oricat de simplu am desena-o */
export const makeArModel = (what: ArWhat, options: ArOptions = {}): Promise<ArMade | null> => firstThatFits(what, options, async (made) => made);

/** fisierul .usdz; null = nu e nimic de aratat sau mobila e prea multa pentru un telefon, oricat de simplu am desena-o */
export const makeArFile = (what: ArWhat, options: ArOptions = {}): Promise<Uint8Array<ArrayBuffer> | null> => firstThatFits(what, options, async ({ model, pictures }) => {
  const file = await inSlices(usdzOf(model, pictures), options.signal);
  if (file.length > AR_LIMITS.bytes) return null;
  entriesOf(file);
  return file as Uint8Array<ArrayBuffer>;
});
