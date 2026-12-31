'use client';

import { production } from '@marketplace/pricing';
import { useTranslations } from 'next-intl';
import { useEffect, useId, useState, type MouseEvent } from 'react';
import { bandFirstParts, listHasRemarks, namesThickness, sheetRowNames, withBoardCode, type BoardCodes, type CutFormatId } from '@/lib/quoting/production-files';
import { pieceCount, type ProductionIndex } from '@/lib/quoting/production-model';
import { FormField, TextInput } from '../../../admin/_ui';
import { useProductionText } from './bits';
import { Warn } from './files-bits';
import { CodeChips } from './station-frame';
import type { StationProps } from './station-props';

// docs/23 §11 — foaia de debitare a firmei (14 coloane), pe pagina: codul fiecarei placi, care se poate corecta inainte de descarcare,
// si ce nu are loc in foaie, fiindca ea nu are coloana de observatii.

// atatea piese se numesc intr-o fraza
const NAMED = 12;

/** cate placi nu au un cod citit: fisierul se face, dar nu e gata de import */
export const unknownBoards = (sheet: production.Sheet14): number => sheet.textures.filter((b) => b.from === 'NONE').length;

/** codul din coloana TEXTURA, cate unul pe placa. Un cod gresit taie din alta placa, deci cele necitite se spun primele */
export function BoardCodeFields({ sheet, codes, onCodes }: { sheet: production.Sheet14; codes: BoardCodes; onCodes: (codes: BoardCodes) => void }) {
  const t = useTranslations('Quoting.production.files.sheet');
  const title = useId();
  const unknown = unknownBoards(sheet);
  if (!sheet.textures.length) return null;
  return (
    <section aria-labelledby={title} className="grid gap-3" data-testid="files-boards">
      <div>
        <h4 id={title} className="text-lead font-semibold">
          {t('boards')}
        </h4>
        <p className="adm-pr-ff-hint">{t('boardsHint')}</p>
      </div>
      {unknown > 0 && <Warn testId="files-boards-unknown">{t('unknown', { n: unknown })}</Warn>}
      <div className="adm-pr-ff-form">
        {sheet.textures.map((b) => (
          <BoardCode key={b.materialId} board={b} onCode={(code) => onCodes(withBoardCode(codes, b.materialId, code))} />
        ))}
      </div>
    </section>
  );
}

function BoardCode({ board, onCode }: { board: production.Sheet14Texture; onCode: (code: string | null) => void }) {
  const t = useTranslations('Quoting.production.files.sheet');
  const x = useProductionText();
  const [text, setText] = useState(board.code);
  const [wrong, setWrong] = useState(false);
  // alt calcul sau codul pus la loc: campul arata mereu ce merge in fisier
  useEffect(() => {
    setText(board.code);
    setWrong(false);
  }, [board.code]);
  const commit = () => {
    const own = text.trim();
    const code = production.textureCode(own);
    if (own && !code) return setWrong(true);
    setWrong(false);
    setText(code ?? board.code);
    // campul golit = inapoi la codul citit de aplicatie
    if (!code) {
      if (board.from === 'FIRM') onCode(null);
    } else if (code !== board.code) onCode(code);
  };
  /* butonul apasat dispare: focusul ramane pe placa lui, nu se pierde si nici nu deschide tastatura telefonului */
  const press = (code: string | null) => (e: MouseEvent<HTMLButtonElement>) => {
    e.currentTarget.parentElement?.focus({ preventScroll: true });
    onCode(code);
  };
  return (
    <div className="adm-pr-ff-field outline-none" tabIndex={-1} data-testid="files-board">
      <FormField label={namesThickness(board.name, board.thickness) ? board.name : t('board', { name: board.name, mm: x.mm(board.thickness) })} hint={t(`from.${board.from}`)} error={wrong ? t('invalid') : undefined}>
        <TextInput
          value={text}
          onChange={(e) => setText(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commit();
            else if (e.key === 'Escape') {
              setText(board.code);
              setWrong(false);
            }
          }}
          autoCapitalize="characters"
          autoComplete="off"
          spellCheck={false}
          maxLength={60}
        />
      </FormField>
      {board.from === 'NONE' && (
        <button type="button" className="adm-pr-ff-link justify-self-start text-ui" onClick={press(board.code)} data-testid="files-board-keep">
          {t('keep')}
        </button>
      )}
      {board.from === 'FIRM' && (
        <button type="button" className="adm-pr-ff-link justify-self-start text-ui" onClick={press(null)} data-testid="files-board-reset">
          {t('reset')}
        </button>
      )}
    </div>
  );
}

/** ce trebuie stiut inainte de descarcare si nu incape in foaie: acelasi cod la doua placi, piesele fara rand si de ce */
const NOTE = { SAME_TEXTURE: 'sameTexture', NO_SIZE: 'noSize', STOPPED: 'stopped', OTHER_SIZE: 'otherSize', DOUBLED: 'doubled' } as const;
export function SheetNotes({ index, sheet, onOpenPart }: { index: ProductionIndex; sheet: production.Sheet14; onOpenPart: StationProps['onOpenPart'] }) {
  const t = useTranslations('Quoting.production.files.sheet');
  const x = useProductionText();
  return sheet.notes.map((n) => {
    // codul necitit se spune langa campul lui
    if (n.code === 'NO_TEXTURE') return null;
    const parts = n.parts.flatMap((id) => index.parts.get(id) ?? []);
    return (
      <div key={`${n.code} ${JSON.stringify(n.params)}`} className="grid gap-2" data-testid="files-sheet-note" data-code={n.code}>
        <Warn bad={n.code === 'STOPPED'}>{t(NOTE[n.code], { n: pieceCount(parts), mm: x.mm(Number(n.params.thickness ?? 0)), texture: n.params.texture ?? '', names: n.params.names ?? '' })}</Warn>
        {n.code !== 'SAME_TEXTURE' && (
          <div className="adm-pr-ff-codes">
            <CodeChips index={index} parts={parts} onOpenPart={onOpenPart} />
          </div>
        )}
      </div>
    );
  });
}

/** piesele mai mici decat ia cantuitoarea: cota din lista ramane buna, dar cine taie trebuie sa stie. Lista pentru furnizor o spune pe randul
    piesei; la celelalte formate se spune aici, cu numele randului din foaie si codul piesei */
export function BandFirst({ index, format, sheet }: { index: ProductionIndex; format: CutFormatId; sheet: production.Sheet14 | null }) {
  const t = useTranslations('Quoting.production.files');
  const x = useProductionText();
  const [said, asked] = [bandFirstParts(index), bandFirstParts(index, true)];
  if ((!said.length && !asked.length) || listHasRemarks(format)) return null;
  const rows = sheet ? sheetRowNames(sheet, x.size) : new Map<string, string>();
  const values = (parts: typeof said) => {
    const names = parts.map((p) => (rows.has(p.id) ? `${rows.get(p.id)} (${p.id})` : p.id));
    return { n: pieceCount(parts), list: [...names.slice(0, NAMED), ...(names.length > NAMED ? [t('moreLeft', { n: names.length - NAMED })] : [])].join(', ') };
  };
  return (
    <>
      {said.length > 0 && <Warn testId="files-cut-band-first">{t('sheet.bandFirst', values(said))}</Warn>}
      {asked.length > 0 && <Warn testId="files-cut-band-ask">{t('sheet.bandAsk', values(asked))}</Warn>}
    </>
  );
}

/** corpurile provizorii: lista pentru furnizor o spune pe randul fiecarei piese, celelalte nu au unde */
export function Provisional({ index, format }: { index: ProductionIndex; format: CutFormatId }) {
  const t = useTranslations('Quoting.production.files');
  const own = index.provisional.map((i) => i.cabinetNo ?? '');
  if (!own.length || listHasRemarks(format)) return null;
  const list = [...own.slice(0, NAMED), ...(own.length > NAMED ? [t('moreLeft', { n: own.length - NAMED })] : [])].join(', ');
  return <Warn testId="files-cut-provisional">{t('sheet.provisional', { n: own.length, list })}</Warn>;
}
