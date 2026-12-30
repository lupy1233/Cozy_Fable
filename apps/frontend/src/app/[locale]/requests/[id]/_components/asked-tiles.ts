import { summarizeAnswers, type AnswerMap, type QuestionStep, type RequestRoomDto, type RoomType } from '@marketplace/shared';
import { getIllustration } from '@/components/configurator/illustrations';
import { flowStepsById, summaryLabel, type Translate } from '@/components/configurator/summary-rows';

// „Ce ai cerut”, in poze: exact pozele pe care clientul a apasat in formular, asezate ca pe o plansa cu mostre.
// Intra doar alegerile care au o poza adevarata; restul (dimensiuni, note, sisteme) ramane in detaliile camerei.

export interface AskedTile {
  key: string;
  Picture: NonNullable<ReturnType<typeof getIllustration>>;
  /** „Cuarț compozit” */
  value: string;
  /** „Blat”; lipseste cand valoarea se intelege singura */
  about: string | null;
}

/** cate incap pe telefon (doua randuri) si in total; restul se citeste in detalii */
export const PHONE_TILES = 6;
export const MAX_TILES = 10;

// intrebarile cu poze, in ordinea in care spun ce mobila e; materialul fronturilor vine mereu al doilea
export const ASKED_STEPS: Partial<Record<RoomType, readonly string[]>> = {
  KITCHEN: ['layout', 'hasIsland', 'countertop', 'wallCabinets', 'appliances'],
  DRESSING: ['layout', 'doorType', 'interiorModules'],
  PANTRY: ['wallsUsed', 'storageStyle'],
  LIVING: ['piecesNeeded', 'tvStyle'],
  OFFICE: ['piecesNeeded', 'deskShape'],
  BEDROOM: ['piecesNeeded', 'wardrobeDoorType', 'bedSize', 'bedStorage', 'nightstandsCount'],
  BATHROOM: ['piecesNeeded'],
  HALLWAY: ['piecesNeeded', 'wardrobeDoorType'],
  LAUNDRY: ['piecesNeeded', 'applianceSetup'],
  BALCONY: ['piecesNeeded', 'enclosed'],
};
const MATERIAL_STEP = /^(material|frontMaterial)/;
// raspunsuri fara chip: „hotaraste firma”, „alta”, „fara”
const NOT_PICTURED = /^(FIRM_DECIDES|OTHER|ALTUL|NONE|NO_.*)$/;

const chosen = (step: QuestionStep, answer: unknown): string[] =>
  answer === true ? ['YES'] : typeof answer === 'string' ? [answer] : Array.isArray(answer) ? answer.filter((v): v is string => typeof v === 'string') : [];

export function askedTiles(room: Pick<RequestRoomDto, 'roomType' | 'flowVersion' | 'answers' | 'needsDesignHelp'>, t: Translate): AskedTile[] {
  const ids = ASKED_STEPS[room.roomType];
  if (!ids || !room.answers || room.needsDesignHelp) return [];
  const answers = room.answers as AnswerMap;
  const version = room.flowVersion ?? 1;
  const steps = flowStepsById(room.roomType, version);
  // un raspuns ramas de la o alegere schimbata intre timp nu mai conteaza (aceeasi regula ca in fisa camerei)
  let shown: Set<string>;
  try {
    shown = new Set(summarizeAnswers(room.roomType, answers, version).map((e) => e.stepId));
  } catch {
    return [];
  }

  const tilesOf = (id: string): AskedTile[] => {
    const step = steps.get(id);
    if (!step || !shown.has(id)) return [];
    const about = summaryLabel(t, step);
    return chosen(step, answers[id]).flatMap((value) => {
      if (NOT_PICTURED.test(value)) return [];
      const Picture = getIllustration(room.roomType, id, value);
      if (!Picture) return [];
      if (step.type === 'boolean') return [{ key: id, Picture, value: about, about: null }];
      if (step.type !== 'single-choice' && step.type !== 'multi-choice') return [];
      const option = step.options.find((o) => o.value === value);
      if (!option) return [];
      const text = t(option.labelKey);
      const clear = step.type === 'multi-choice' || text.toLowerCase().includes(about.toLowerCase());
      return [{ key: `${id}:${value}`, Picture, value: text, about: clear ? null : about }];
    });
  };

  const [first, ...rest] = ids.flatMap(tilesOf);
  const materialId = [...steps.keys()].find((id) => MATERIAL_STEP.test(id) && tilesOf(id).length > 0);
  const material = materialId ? tilesOf(materialId) : [];
  return [...(first ? [first] : []), ...material, ...rest].slice(0, MAX_TILES);
}
