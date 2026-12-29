'use client';

import { useTranslations } from 'next-intl';
import {
  FURNITURE_BED_BASES,
  FURNITURE_BED_STORAGES,
  FURNITURE_BENCH_STYLES,
  FURNITURE_INSTALL_HOURS_MAX,
  FURNITURE_LEGS_MAX,
  FURNITURE_LEGS_MIN,
  FURNITURE_TABLE_SHAPES,
  type FurniturePieceInput,
} from '@marketplace/shared';
import type { QuotingCatalogItem } from '@/lib/quoting/types';
import type { CabinetPatch, CabinetTypeDef, DraftCabinet } from '@/lib/quoting/workspace-model';
import { CheckField, FieldBox, NumField, SelectField } from './fields';
import { useCatalogName } from './material-options';

/* OR-P (D-OR-32): campurile pieselor fara corp, in fila „Principal” a panoului. Valorile lipsa sunt implicitele tipului
   (registrul motorului: implicite.piesa), ca motorul (optiuniPiesa) sa calculeze exact ce se vede aici. */
type Piece = FurniturePieceInput;

function pieceOf(def: CabinetTypeDef, c: DraftCabinet): Required<Piece> {
  const imp = ((def.implicite ?? {}).piesa ?? {}) as Piece;
  const own = (c.piesa && typeof c.piesa === 'object' ? c.piesa : {}) as Piece;
  return {
    depozitare: own.depozitare ?? imp.depozitare ?? 'NONE',
    baza: own.baza ?? imp.baza ?? 'LAMELE',
    forma: own.forma ?? imp.forma ?? 'RECTANGULAR',
    stil: own.stil ?? imp.stil ?? 'SIMPLE',
    tablie: own.tablie ?? imp.tablie ?? false,
    tapitat: own.tapitat ?? imp.tapitat ?? false,
    rama: own.rama ?? imp.rama ?? false,
    picioare: own.picioare ?? imp.picioare ?? 4,
  };
}

export function FurnitureFields({
  cabinet,
  def,
  catalog,
  catalogItems,
  onPatch,
  readOnly,
  toComplete = false,
}: {
  cabinet: DraftCabinet;
  def: CabinetTypeDef;
  catalog: Map<string, QuotingCatalogItem>;
  catalogItems: QuotingCatalogItem[];
  onPatch: (p: CabinetPatch) => void;
  readOnly: boolean;
  toComplete?: boolean;
}) {
  const t = useTranslations('Quoting.furniture');
  const tl = useTranslations('Quoting.list');
  const name = useCatalogName(catalog);
  const p = pieceOf(def, cabinet);
  const own = (cabinet.piesa && typeof cabinet.piesa === 'object' ? cabinet.piesa : {}) as Piece;
  const set = <K extends keyof Piece>(k: K, v: Piece[K]) => onPatch({ piesa: { ...own, [k]: v } });
  const select = <K extends 'depozitare' | 'baza' | 'forma' | 'stil'>(k: K, label: string, values: readonly string[], valueKey: string) => (
    <FieldBox key={k} label={label} className="col-span-3">
      <SelectField ariaLabel={label} value={String(p[k])} onChange={(v) => set(k, v as Piece[K])} disabled={readOnly} testId={`piece-${k}`}>
        {values.map((v) => (
          <option key={v} value={v}>
            {t(`${valueKey}.${v}` as never)}
          </option>
        ))}
      </SelectField>
    </FieldBox>
  );
  const check = (k: 'tablie' | 'tapitat' | 'rama', label: string) => (
    <div key={k} className="col-span-3">
      <CheckField label={label} checked={p[k]} onChange={(v) => set(k, v)} disabled={readOnly} testId={`piece-${k}`} />
    </div>
  );
  const legs = (
    <FieldBox key="picioare" label={t('legs')} className="col-span-3">
      <NumField ariaLabel={t('legs')} value={p.picioare} min={FURNITURE_LEGS_MIN} max={FURNITURE_LEGS_MAX} onCommit={(v) => set('picioare', v)} disabled={readOnly} testId="piece-picioare" />
    </FieldBox>
  );

  if (def.forma === 'produs') {
    const products = catalogItems.filter((i) => i.group === 'PRODUCT' && i.active);
    // produsele rolului tipului primele (canapelele la „Canapea”), apoi restul
    const ordered = [...products.filter((i) => def.rolProdus && i.roleCode === def.rolProdus), ...products.filter((i) => !def.rolProdus || i.roleCode !== def.rolProdus)];
    const current = typeof cabinet.produsId === 'string' && cabinet.produsId ? cabinet.produsId : '';
    const listed = !current || ordered.some((i) => i.id === current);
    const install = cabinet.montaj === true;
    return (
      <>
        <FieldBox label={t('product')} className="col-span-6">
          <SelectField ariaLabel={t('product')} value={current} onChange={(v) => onPatch({ produsId: v || null })} disabled={readOnly} testId="piece-product">
            <option value="">{def.rolProdus ? t('productAuto') : t('productPick')}</option>
            {!listed && <option value={current}>{catalog.has(current) ? tl('inactive', { name: name(current) ?? current }) : tl('missing', { id: current })}</option>}
            {ordered.map((i) => (
              <option key={i.id} value={i.id}>
                {name(i.id, i.name)}
              </option>
            ))}
          </SelectField>
        </FieldBox>
        {products.length === 0 && <p className="col-span-6 text-meta text-muted-foreground" data-testid="piece-no-products">{t('productNone')}</p>}
        <div className="col-span-3 self-end">
          <CheckField label={t('install')} checked={install} onChange={(v) => onPatch({ montaj: v })} disabled={readOnly} testId="piece-install" />
        </div>
        {install && (
          <FieldBox label={t('installHours')} className="col-span-3">
            <NumField ariaLabel={t('installHours')} value={typeof cabinet.oreMontaj === 'number' ? cabinet.oreMontaj : (def.oreMontaj ?? 0)} min={0} max={FURNITURE_INSTALL_HOURS_MAX} step={0.25} onCommit={(v) => onPatch({ oreMontaj: v })} disabled={readOnly} testId="piece-install-hours" />
          </FieldBox>
        )}
        {toComplete && (
          <p className="col-span-6 rounded bg-amber-soft px-2 py-1 text-meta text-brass-ink" role="status" data-testid="piece-to-complete">
            <span className="font-semibold">{t('toComplete')}.</span> {t('toCompleteHint')}
          </p>
        )}
      </>
    );
  }
  if (def.forma === 'pat') return [select('depozitare', t('storage'), FURNITURE_BED_STORAGES, 'storageValues'), select('baza', t('base'), FURNITURE_BED_BASES, 'baseValues'), check('tablie', t('headboard')), check('tapitat', t('upholstered'))];
  if (def.forma === 'masa_libera') return [select('forma', t('tableShape'), FURNITURE_TABLE_SHAPES, 'tableShapeValues'), legs, check('rama', t('apron'))];
  if (def.forma === 'banca') return [select('stil', t('benchStyle'), FURNITURE_BENCH_STYLES, 'benchStyleValues'), check('tapitat', t('upholstered'))];
  if (def.forma === 'taburet') return [legs, check('rama', t('apron'))];
  if (def.forma === 'oglinda') return [check('rama', t('frame'))];
  return null;
}
