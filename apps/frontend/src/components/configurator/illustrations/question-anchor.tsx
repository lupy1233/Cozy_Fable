'use client';

// Banda-tinta pentru intrebarile de material / sistem de deschidere (PO r10,
// marita in r11): sub titlul intrebarii apar TOATE corpurile relevante ale
// camerei, cu highlight pe cel la care se refera intrebarea — cititorul vede
// tinta fara sa parcurga textul.
// Rezolvare: flow-urile per-piesa prin screenGroup 'piece:<VALUE>' (toate
// piesele selectate, activa cea din grup); bucataria pe zone (baza/suspendate/
// insula); debaraua pe stilul de depozitare; altfel registrul cu un singur
// corp; altfel null (ramane iconul lucide).
import {
  getFlow,
  PIECE_ALL_GROUP,
  SAME_FINISH_STEP_ID,
  type AnswerMap,
  type QuestionStep,
  type RoomType,
} from '@marketplace/shared';
import { useTranslations } from 'next-intl';
import { cn } from '@/lib/utils';
import { getIllustration, SHOWROOM, type Illustration } from './index';
import { optionPhoto } from './option-photo';

export interface TargetItem {
  key: string;
  Illu: Illustration;
  labelKey?: string;
}

export interface TargetStrip {
  items: TargetItem[];
  // '*' = toate corpurile sunt vizate (bucataria v3: acelasi material peste tot)
  active: string;
}

// tinta unica pentru intrebarile cu id-uri fixe (dressing, flow-uri legacy cu
// material/sisteme comune pe camera, piesele ghidate PIECE_*)
const SINGLE_TARGET: Partial<Record<RoomType, Record<string, Illustration>>> = {
  KITCHEN: { frontMaterial: SHOWROOM['base-cabinet'], openingSystems: SHOWROOM['base-cabinet'] },
  PANTRY: { material: SHOWROOM['closed-cabinet'] },
  DRESSING: { material: SHOWROOM.wardrobe },
  BEDROOM: { material: SHOWROOM.wardrobe, openingSystems: SHOWROOM.wardrobe },
  LIVING: { material: SHOWROOM['tv-unit'], openingSystems: SHOWROOM['tv-unit'] },
  BATHROOM: { material: SHOWROOM['vanity-sink'] },
  LAUNDRY: { material: optionPhoto('laundry-appliance-housing') },
  BALCONY: { material: SHOWROOM['storage-bench'] },
  HALLWAY: { material: SHOWROOM['shoe-cabinet'] },
  OFFICE: { material: SHOWROOM.desk, openingSystems: SHOWROOM.desk },
  PIECE_WARDROBE: { material: SHOWROOM.wardrobe, openingSystems: SHOWROOM.wardrobe },
  PIECE_TV_UNIT: { material: SHOWROOM['tv-unit'], openingSystems: SHOWROOM['tv-unit'] },
  PIECE_BOOKCASE: { material: SHOWROOM.bookcase, openingSystems: SHOWROOM.bookcase },
  PIECE_DESK: { material: SHOWROOM.desk, openingSystems: SHOWROOM.desk },
  PIECE_BED: { material: SHOWROOM.bed, openingSystems: SHOWROOM.bed },
  PIECE_DRESSER: { material: SHOWROOM.dresser, openingSystems: SHOWROOM.dresser },
  PIECE_TABLE: { material: SHOWROOM['dining-table'], openingSystems: SHOWROOM['dining-table'] },
  PIECE_SHOE_CABINET: { material: SHOWROOM['shoe-cabinet'], openingSystems: SHOWROOM['shoe-cabinet'] },
  PIECE_NIGHTSTAND: { material: SHOWROOM.nightstand, openingSystems: SHOWROOM.nightstand },
  PIECE_BENCH: { material: SHOWROOM.bench, openingSystems: SHOWROOM.bench },
};

// eticheta unei optiuni dintr-un step al flow-ului (relativa la 'Configurator')
function optionLabelKey(
  roomType: RoomType,
  flowVersion: number | undefined,
  stepId: string,
  value: string,
): string | undefined {
  try {
    const flow = getFlow(roomType, flowVersion);
    const step = flow.steps.find((s) => s.id === stepId);
    if (step && (step.type === 'single-choice' || step.type === 'multi-choice')) {
      return step.options.find((o) => o.value === value)?.labelKey;
    }
  } catch {
    // versiune neinregistrata → fara eticheta
  }
  return undefined;
}

// zona de bucatarie vizata de fiecare intrebare din kitchen v2
const KITCHEN_ZONE_BY_STEP: Record<string, string> = {
  frontMaterialBase: 'BASE_UNITS',
  openingSystemsBase: 'BASE_UNITS',
  frontMaterialWall: 'WALL_UNITS',
  openingSystemsWall: 'WALL_UNITS',
  frontMaterialIsland: 'ISLAND_UNITS',
  openingSystemsIsland: 'ISLAND_UNITS',
};

// Piesele care intra in intrebarea comuna: lista din conditia pasului sameFinishAll
// (`piecesNeeded in <comune>`, pusa de constructorul din shared). null = nu se stie.
function commonPieceValues(roomType: RoomType, flowVersion: number | undefined): string[] | null {
  try {
    const step = getFlow(roomType, flowVersion).steps.find((s) => s.id === SAME_FINISH_STEP_ID);
    const cond = step?.visibleIf;
    if (cond && 'in' in cond && cond.questionId === 'piecesNeeded') return cond.in;
  } catch {
    // versiune neinregistrata
  }
  return null;
}

function buildItems(
  roomType: RoomType,
  flowVersion: number | undefined,
  sourceStepId: string,
  values: string[],
): TargetItem[] {
  return values
    .map((v) => {
      const Illu = getIllustration(roomType, sourceStepId, v);
      if (!Illu) return null;
      const labelKey = optionLabelKey(roomType, flowVersion, sourceStepId, v);
      return { key: v, Illu, ...(labelKey ? { labelKey } : {}) };
    })
    .filter((x): x is TargetItem => x !== null);
}

export function getQuestionTargets(
  roomType: RoomType,
  step: QuestionStep,
  answers: AnswerMap,
  flowVersion?: number,
): TargetStrip | null {
  // doar intrebarile de material / sisteme de deschidere au banda-tinta
  if (!/material|system/i.test(step.id)) return null;

  // etapa 6: ecranul comun `piece:ALL` — toate piesele comune bifate, toate vizate
  if (step.screenGroup === PIECE_ALL_GROUP) {
    const selected = Array.isArray(answers.piecesNeeded) ? (answers.piecesNeeded as string[]) : [];
    const commons = commonPieceValues(roomType, flowVersion);
    const values = commons ? selected.filter((v) => commons.includes(v)) : selected;
    const items = buildItems(roomType, flowVersion, 'piecesNeeded', values);
    if (items.length > 0) return { items, active: '*' };
    return null;
  }

  // flow-urile per-piesa: toate piesele selectate, activa cea din screenGroup
  const piece = step.screenGroup?.match(/^piece:([A-Z0-9_]+)/)?.[1];
  if (piece) {
    const selected = Array.isArray(answers.piecesNeeded)
      ? (answers.piecesNeeded as string[])
      : [];
    const values = selected.includes(piece) ? selected : [...selected, piece];
    const items = buildItems(roomType, flowVersion, 'piecesNeeded', values);
    if (items.length > 0) return { items, active: piece };
  }

  // bucataria v2: zonele de corpuri — baza si suspendatele se intreaba mereu,
  // insula doar daca exista (v2 nu are pasul cabinetZones, deci etichetele vin
  // din cheile dedicate anchors.kitchenZones, nu din optiuni)
  const zone = roomType === 'KITCHEN' ? KITCHEN_ZONE_BY_STEP[step.id] : undefined;
  if (zone) {
    // etapa 10 (v5): "Fara corpuri suspendate" scoate zona suspendatelor si din banda
    const shown = ['BASE_UNITS'];
    if (zone === 'WALL_UNITS' || answers.wallCabinets !== 'NO_WALL_CABINETS') shown.push('WALL_UNITS');
    if (zone === 'ISLAND_UNITS' || answers.hasIsland === true) shown.push('ISLAND_UNITS');
    const items = buildItems(roomType, flowVersion, 'cabinetZones', shown).map((it) => ({
      ...it,
      labelKey: it.labelKey ?? `anchors.kitchenZones.${it.key}`,
    }));
    // v3: fara "materiale diferite pe zone", materialul de baza e pentru toata bucataria
    const allZones = step.id === 'frontMaterialBase' && (flowVersion ?? 0) >= 3 && answers.separateFrontMaterials !== true;
    if (items.length > 0) return { items, active: allZones ? '*' : zone };
  }

  // debaraua v2: rafturi deschise vs dulapuri inchise, dupa stilul ales
  if (roomType === 'PANTRY' && /^(materialShelves|materialCabinets|systemsCabinets)$/.test(step.id)) {
    const active = step.id === 'materialShelves' ? 'OPEN_SHELVES' : 'CLOSED_CABINETS';
    const style = answers.storageStyle;
    const shown =
      style === 'MIXED' ? ['OPEN_SHELVES', 'CLOSED_CABINETS'] : [active];
    const items = buildItems(roomType, flowVersion, 'storageStyle', shown);
    if (items.length > 0) return { items, active };
  }

  const single = SINGLE_TARGET[roomType]?.[step.id];
  if (single) return { items: [{ key: 'main', Illu: single }], active: 'main' };
  return null;
}

// Banda propriu-zisa: corpurile camerei, cel vizat colorat si etichetat.
export function QuestionTargetStrip({ data }: { data: TargetStrip }) {
  const t = useTranslations('Configurator');
  const single = data.items.length === 1;
  // telefon, peste trei piese: un singur rand care se trage in lateral, cu piesa intrebata prima; pe doua randuri, banda
  // impingea raspunsurile sub marginea ecranului
  const many = data.items.length > 3;
  return (
    <div
      className={cn(
        'flex flex-wrap items-stretch gap-2 rounded-xl border border-border-2 bg-surface-2/50 p-2.5',
        single && 'w-fit',
        many && 'max-sm:flex-nowrap max-sm:overflow-x-auto max-sm:[scrollbar-width:none]',
      )}
    >
      {data.items.map(({ key, Illu, labelKey }) => {
        const active = data.active === '*' || key === data.active;
        return (
          <div
            key={key}
            className={cn(
              'flex flex-col items-center gap-1 rounded-lg border px-2.5 pb-1.5 pt-2 transition-colors',
              single ? 'w-36' : 'w-[104px] sm:w-28',
              many && 'max-sm:w-[92px] max-sm:shrink-0',
              many && key === data.active && 'max-sm:order-first',
              !active
                ? 'border-transparent text-muted-2 opacity-55'
                : data.active === '*'
                  ? // intrebate toate deodata: o legenda. Chenarul de aici le-ar arata ca trei raspunsuri deja alese
                    'border-transparent text-ink-2'
                  : 'border-walnut bg-walnut-soft text-walnut shadow-[0_0_0_2px_hsl(var(--walnut)/0.14)]',
            )}
          >
            <span className={cn('w-full [&_svg]:h-full [&_svg]:w-full', single ? 'h-20' : 'h-14 sm:h-16')}>
              <Illu />
            </span>
            {labelKey && (
              <span
                className={cn(
                  'text-center text-xs leading-tight',
                  active ? 'font-medium' : 'text-muted-foreground',
                )}
              >
                {t(labelKey)}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}
