'use client';

import { production } from '@marketplace/pricing';
import { Fragment } from 'react';
import { Cabinet } from './how-we-work-drawings-cabinet';
import { bandedEdges, PROBE } from './how-we-work-drawings-geometry';
import { Board, C, Choice, columns, Dim, fitted, Grain, Label, spot, W, widthOf, type Scene, type Sheet, type View } from './how-we-work-drawings-kit';

// Lista de debitare: foaia ei, codurile pieselor si ale cantului, codul de bare, materialul in plus.
const { G } = PROBE;
const SHEET_COLUMNS = 14;

export function listFormatScene(s: Sheet): Scene {
  const path = 'lists.format', chosen = s.pick(path);
  const others = [...new Set(production.CUT_FORMATS.map((f) => f.ext.toUpperCase()))].slice(0, 3);
  return {
    height: 170,
    alt: s.t('alt.lists.format', { answer: s.t(`words.listFormat.${chosen}`) }),
    body: (['SHEET14', 'STANDARD'] as const).map((kind, i) => {
      const box = columns(2, 3, 164)[i]!, on = kind === chosen, lit = on && s.on(path), x = box[0] + 8, y = box[1] + 16, w = box[2] - 16, cell = w / SHEET_COLUMNS;
      return (
        <Choice key={kind} box={box} name={s.t(`words.listFormat.${kind}`)} chosen={on} lit={lit}>
          {kind === 'SHEET14' ? (
            <>
              <Board x={x} y={y} w={w} h={102} fill="paper" />
              <Board x={x} y={y} w={w} h={17} fill="metal" on={lit} />
              {Array.from({ length: SHEET_COLUMNS }, (_, n) => <Label key={n} x={x + cell * (n + 0.5)} y={y + 9} text={String.fromCharCode(65 + n)} size={11} flat ink />)}
              <g stroke={C.faint} strokeWidth={0.9}>
                {Array.from({ length: SHEET_COLUMNS - 1 }, (_, n) => <line key={n} x1={x + cell * (n + 1)} y1={y} x2={x + cell * (n + 1)} y2={y + 102} />)}
                {[1, 2, 3, 4].map((n) => <line key={n} x1={x} y1={y + 17 * (n + 1)} x2={x + w} y2={y + 17 * (n + 1)} />)}
              </g>
              {[0, 1, 2, 3, 4].map((n) => <g key={n} fill={C.metal}>{[1, 2, 4, 5, 8].map((c) => <rect key={c} x={x + cell * c + 2} y={y + 24 + n * 17} width={cell - 4} height={4} rx={1} />)}</g>)}
            </>
          ) : others.map((ext, n) => {
            const fx = x + 10 + n * 40, fy = y + 6 + (n % 2) * 26;
            return <g key={ext}><path d={`M${fx} ${fy}h34l14 14v48h-48z`} fill={C.paper} stroke={lit ? C.accent : C.line} strokeWidth={1.2} strokeLinejoin="round" /><path d={`M${fx + 34} ${fy}v14h14`} fill="none" stroke={lit ? C.accent : C.line} strokeWidth={1} /><Label x={fx + 24} y={fy + 42} text={ext} size={11} ink flat /></g>;
          })}
        </Choice>
      );
    }),
  };
}

const CODED = ['SIDE_LEFT', 'SIDE_RIGHT', 'BOTTOM', 'RAIL_FRONT', 'SHELF_LOOSE', 'BACK_THIN'] as const;
const codesOf = (s: Sheet): Record<string, string> => { const v = s.raw('lists.codes'); return v && typeof v === 'object' && !Array.isArray(v) ? { ...s.lists.codes, ...(v as Record<string, string>) } : s.lists.codes; };
const codeText = (v: unknown): string => (typeof v === 'string' ? v.trim() : '').slice(0, 24) || '–';
export function partCodesScene(s: Sheet): Scene {
  const codes = codesOf(s), lit = s.on('lists.codes'), H = s.k.sizes.baseH, D = s.k.sizes.baseD, B = PROBE.W, k = fitted(0.125, [B, H, D], 116, 122), v: View = { x: 8, y: 136, s: k };
  const places = [spot(v, G / 2 + 20, H * 0.72, 0), spot(v, B, H * 0.62, D * 0.55), spot(v, B * 0.3, G / 2, 0), spot(v, B * 0.62, H - G / 2, 0), spot(v, B * 0.62, H * 0.5 + G, 0), spot(v, B * 0.66, H * 0.8, D)];
  const code = codeText(codes.SIDE_LEFT), cw = widthOf(code, 13, true), edges = bandedEdges(s.k.bands.side), digits = [edges.l1, edges.l2, edges.w1, edges.w2].map((b) => (b ? '1' : '0'));
  const dw = widthOf('0', 13, true), x = W / 2 - (cw + 16 + dw * 6) / 2, dx = x + cw + 16, y = 164, words = ['front', 'back', 'end', 'end'] as const, last = Math.min(312, Math.max(dx + 84, 226));
  return {
    height: 232,
    alt: s.t('alt.lists.partCodes', { code, digits: digits.join('') }),
    body: (
      <>
        <Cabinet v={v} s={s} with={['shelf']} />
        {places.map(([px, py], i) => <g key={CODED[i]}><circle cx={px} cy={py} r={7.5} fill={C.paper} stroke={i === 0 && lit ? C.accent : C.ink} strokeWidth={1.2} /><Label x={px} y={py} text={String(i + 1)} size={11} flat ink /></g>)}
        {CODED.map((key, i) => <g key={key}><Label x={150} y={14 + i * 21} text={String(i + 1)} size={11} anchor="start" /><Label x={163} y={14 + i * 21} text={codeText(codes[key])} size={11} mono anchor="start" ink={i > 0} on={i === 0 && lit} /></g>)}
        {/* randul din lista: codul laterale si cantul pe cele patru muchii */}
        <Label x={x + cw / 2} y={y} text={code} size={13} mono on={lit} ink />
        <Label x={dx} y={y} text="[" size={13} mono anchor="start" ink />
        {digits.map((d, i) => {
          const at = dx + dw * (i + 1.5), to = last - (3 - i) * 44;
          return <Fragment key={i}><Label x={at} y={y} text={d} size={13} mono ink /><line x1={at} y1={y + 9} x2={to} y2={y + 25} stroke={d === '1' ? C.ink : C.muted} strokeWidth={0.9} /><Label x={to} y={y + 33} text={s.t(`words.edge.${words[i]!}`)} size={11} ink={d === '1'} /></Fragment>;
        })}
        <Label x={dx + dw * 5} y={y} text="]" size={13} mono anchor="start" ink />
        <Label x={W / 2} y={221} text={s.t('words.bandDigits')} size={11} />
      </>
    ),
  };
}

export function bandCodesScene(s: Sheet): Scene {
  const rows = [['thin', 'lists.bandThin', G, s.k.bands.thinMm], ['thick', 'lists.bandThick', G, s.k.bands.thickMm], ['double', 'lists.bandDouble', 2 * G, s.k.bands.thickMm], ['back', 'lists.backTexture', 3, 0]] as const, x = 14, w = 84;
  const text = (path: (typeof rows)[number][1]): string => codeText(s.raw(path));
  return {
    height: 190,
    alt: s.t('alt.lists.bandCodes', { thin: text('lists.bandThin'), thick: text('lists.bandThick'), double: text('lists.bandDouble'), back: text('lists.backTexture') }),
    body: rows.map(([kind, path, thick, band], i) => {
      const lit = s.on(path), y = 25 + i * 46, h = thick * 0.95, strip = band * 3.2;
      return (
        <g key={kind}>
          {/* capatul placii, din profil: cantul e aratat mai gros decat este */}
          <Board x={x} y={y - h / 2} w={w} h={h} torn={h > 8 ? 'l' : ''} fill={kind === 'back' ? 'seen' : 'cut'} on={kind === 'back' && lit} />
          {kind === 'double' && <line x1={x} y1={y} x2={x + w} y2={y} stroke={C.line} strokeWidth={0.9} />}
          {strip > 0 && <Board x={x + w} y={y - h / 2 - 1} w={strip} h={h + 2} fill="front" on={lit} />}
          <Label x={122} y={y - 8} text={kind === 'back' ? s.t('words.thinBack') : kind === 'double' ? s.t('words.doubleBoard', { value: s.fmt(2 * G) }) : s.t('words.bandOf', { value: s.fmt(band) })} size={11} anchor="start" />
          <Label x={122} y={y + 9} text={text(path)} mono anchor="start" on={lit} ink />
        </g>
      );
    }),
  };
}

export function barcodeScene(s: Sheet): Scene {
  const path = 'lists.programName', chosen = s.pick(path), code = codeText(codesOf(s).SIDE_LEFT);
  const names = { CODE: production.programCode(code, 1, 1) ?? '', PART: 'C1-01' };
  return {
    height: 176,
    alt: s.t('alt.lists.barcode', { name: names[chosen as keyof typeof names] }),
    body: (['CODE', 'PART'] as const).map((kind, i) => {
      const box = columns(2, 3, 170)[i]!, on = kind === chosen, lit = on && s.on(path), name = names[kind], mid = box[0] + box[2] / 2, size = 13, char = widthOf('0', size, true), from = mid - (char * name.length) / 2, y = box[1] + 78;
      const parts = kind === 'CODE' ? ([[0, 5, 'code'], [5, 7, 'cabinet'], [7, 9, 'piece']] as const) : ([[0, 2, 'cabinet'], [3, 5, 'piece']] as const), spread = kind === 'CODE' ? 48 : 52;
      return (
        <Choice key={kind} box={box} name={s.t(`words.barcode.${kind}`)} chosen={on} lit={lit}>
          <Board x={mid - 62} y={box[1] + 14} w={124} h={78} fill="paper" on={false} />
          {/* codul de bare: barele sunt doar un semn */}
          {Array.from({ length: 27 }, (_, n) => <rect key={n} x={mid - 52 + n * 3.9} y={box[1] + 22} width={[1.2, 2.4, 1.2, 1.8, 3][(n * 7 + kind.length) % 5]} height={40} fill={lit ? C.accent : C.ink} />)}
          <Label x={mid} y={y} text={name} size={size} mono ink />
          {parts.map(([a, b, word], n) => {
            const at = from + (char * (a + b)) / 2, to = mid + (n - (parts.length - 1) / 2) * spread;
            return <g key={word}><path d={`M${from + a * char + 1} ${y + 10}H${from + b * char - 1}M${at} ${y + 10}L${to} ${y + 26}`} stroke={C.muted} strokeWidth={0.9} fill="none" /><Label x={to} y={y + 34} text={s.t(`words.name.${word}`)} size={11} ink={on} /></g>;
          })}
        </Choice>
      );
    }),
  };
}

export function extraScene(s: Sheet): Scene {
  const rows = [['sheets', 'lists.extraSheetsPct'], ['band', 'lists.extraBandPct']] as const, x = 14, need = 150;
  return {
    height: 178,
    alt: s.t('alt.lists.extra', { sheets: s.text('lists.extraSheetsPct'), band: s.text('lists.extraBandPct') }),
    body: rows.map(([kind, path], i) => {
      const lit = s.on(path), more = s.mm(path) * (need / 100), y = 30 + i * 86, h = kind === 'sheets' ? 30 : 12, top = y + (30 - h) / 2;
      return (
        <g key={kind}>
          <Label x={x} y={y - 14} text={s.t(`words.extra.${kind}`)} anchor="start" ink />
          <Board x={x} y={top} w={need} h={h} fill="cut" />
          {kind === 'sheets' && <Grain x={x} y={top} w={need} h={h} step={6} />}
          {more > 0 && <Board x={x + need} y={top} w={more} h={h} fill="seen" on={lit} />}
          <Dim axis="x" a={x} b={x + need} at={y + 44} from={top + h} text={s.t('words.needed')} />
          <Dim axis="x" a={x + need} b={x + need + more} at={y + 44} from={top + h} text={`+ ${s.text(path)} %`} on={lit} />
        </g>
      );
    }),
  };
}
