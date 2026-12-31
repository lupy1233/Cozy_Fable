import { CABINET_TYPES, isFurnitureShape, sheetSvg, type ConstructionRules, type CutListV2 } from '@marketplace/pricing';
import { plainContactText } from '../../../common/privacy/contact-masking';
import { DOCUMENT_FONT_CSS, DOCUMENT_FONT_FAMILY } from './document-font';

// OR-4 2b — paginile HTML ale documentelor uneltei (randate in PDF de QuotingDocumentsService, cu Chrome).
// Functii pure: primesc doar ce au voie sa arate si intorc textul paginii, deci se testeaza fara Chrome.
// Reguli:
//  - fiecare text venit de la utilizator (nume, client, conditii, antet) trece prin `esc`;
//  - oferta pentru client ia campurile dintr-o lista (allow-list), nu sterge campuri din rezultatul motorului: un camp nou
//    al motorului (sau pretul de cost al unei linii extra, care sta in acelasi obiect) nu ajunge pe document fara sa fie ales aici;
//  - aceeasi pagina pentru orice membru: fisierul e comun versiunii, deci nu depinde de cine il genereaza;
//  - fara caractere din afara fontului incorporat (sageti, ≈, ✓), ca PDF-ul sa nu ia fonturi de pe server.

type AnyRec = Record<string, unknown>;
const rec = (v: unknown): AnyRec => (v && typeof v === 'object' && !Array.isArray(v) ? (v as AnyRec) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const num = (v: unknown): number => {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
};
const str = (v: unknown): string => (typeof v === 'string' ? v : v === null || v === undefined ? '' : String(v));

export function esc(v: unknown): string {
  return plainContactText(str(v)).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
}

const LEI = new Intl.NumberFormat('ro-RO', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: 'always' } as unknown as Intl.NumberFormatOptions);
export const lei = (v: unknown): string => `${LEI.format(Math.round(num(v) * 100) / 100)} lei`;
const dec = (v: unknown): string => new Intl.NumberFormat('ro-RO', { maximumFractionDigits: 2 }).format(num(v));
// data calendaristica (zi.luna.an), din „AAAA-LL-ZZ”
export function roDate(isoDay: string): string {
  const [y, m, d] = isoDay.slice(0, 10).split('-');
  return `${d}.${m}.${y}`;
}
export function addDays(isoDay: string, days: number): string {
  const t = new Date(`${isoDay.slice(0, 10)}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + days);
  return t.toISOString().slice(0, 10);
}

export function page(title: string, body: string, extraCss = ''): string {
  return `<!DOCTYPE html><html lang="ro"><head><meta charset="utf-8"><title>${esc(title)}</title><style>
${DOCUMENT_FONT_CSS}
* { font-family: "${DOCUMENT_FONT_FAMILY}"; color: #1f2937; box-sizing: border-box; }
body { margin: 0; font-size: 10.5pt; line-height: 1.4; }
h1 { font-size: 17pt; margin: 0 0 6px; font-weight: 600; }
h2 { font-size: 12.5pt; margin: 16px 0 6px; font-weight: 600; color: #6d451f; border-bottom: 1.5px solid #8a5a2b; }
table { width: 100%; border-collapse: collapse; }
th, td { padding: 4px 6px; border-bottom: 1px solid #e5e7eb; text-align: left; vertical-align: top; }
th { font-weight: 600; background: #f6f1ea; }
.num { text-align: right; white-space: nowrap; }
.hint { color: #6b7280; font-size: 9pt; }
.warn { border-left: 3px solid #b45309; background: #fffbeb; padding: 4px 8px; margin: 6px 0; font-size: 9.5pt; }
${extraCss}
</style></head><body>${body}</body></html>`;
}

/* docs/23: paginile de productie sunt scrise in @marketplace/pricing (workerul motorului), care nu are fontul documentelor;
   il primesc aici, dupa stilurile lor, ca PDF-ul sa nu ia fonturi de pe server (imaginea de productie nu are ș, ț, ă).
   Un font cerut explicit pe o clasa (ex. monospace pe coduri) ramane al paginii: `*` cedeaza in fata oricarei clase. */
export function withDocumentFont(html: string): string {
  const style = `<style>${DOCUMENT_FONT_CSS}\n* { font-family: "${DOCUMENT_FONT_FAMILY}", sans-serif; }</style>`;
  const at = html.indexOf('</head>');
  return at < 0 ? style + html : html.slice(0, at) + style + html.slice(at);
}

/* ------------------------------------------------------------------ oferta ------------------------------------------------------------------ */

export interface OfferDocumentInput {
  company: { name: string };
  header: { slogan?: string | null; phone?: string | null; email?: string | null; address?: string | null };
  // OR-4 2d: logo-ul firmei, incorporat (data:image/...;base64); altceva nu intra in document
  logo?: string | null;
  rules: { validityDays: number | null; advancePercent: number | null; terms: string | null };
  // D-OR-37 (sprintul 18b): fara datele clientului. Fisierul ramane in storage si il descarca oricine din firma vede
  // proiectul; regulile de dezvaluire (D-OR-34) se schimba in timp, deci identitatea clientului nu intra in document
  project: { number: string; title: string };
  version: { versionNo: number; day: string }; // ziua versiunii la Bucuresti (AAAA-LL-ZZ)
  vatRate: number; // fractie (0,21)
  draft: { camere?: unknown[]; corpuri?: unknown[]; extra?: unknown[] };
  result: AnyRec; // rezultatul inghetat al motorului (version.result)
}

const typeName = (tip: string): string => {
  const t = Object.hasOwn(CABINET_TYPES, tip) ? rec((CABINET_TYPES as AnyRec)[tip]) : {};
  return str(t.nume) || tip;
};

// liniile documentului, alese din rezultat (allow-list); totalurile din rezultatul inghetat
export function offerDocumentModel(input: OfferDocumentInput) {
  const res = input.result;
  const camere = arr(input.draft.camere).map(rec);
  const rezultate = arr(res.rezultate).map(rec);
  const camereCalc = rec(res.camereCalc);
  type Row = { name: string; sub: string; dims: string; material: string; qty: string; unit: number; value: number };
  const groups: { title: string; rows: Row[]; subtotal: number }[] = [];
  const roomIds = new Set(camere.map((c) => str(c.id)));
  const byRoom = (id: string | null) => rezultate.filter((x) => (id === null ? !roomIds.has(str(rec(x.corp).cameraId)) : str(rec(x.corp).cameraId) === id));
  const cabinetRow = (x: AnyRec): Row => {
    const corp = rec(x.corp);
    const r = rec(x.r);
    const q = Math.max(1, Math.round(num(x.q) || 1));
    const unit = Math.round(num(rec(r.costuri).vanzare) * 100) / 100;
    const opt = rec(r.optiuni);
    const matCorp = str(rec(r.matCorp).nume);
    const matFront = str(rec(r.matFront).nume);
    // OR-P: piesele fara corp — frontul doar cand piesa chiar are fronturi (sertarele patului); produsul = numele lui
    const mobilier = isFurnitureShape(r.forma);
    const cuFront = !mobilier || arr(r.panouri).some((p) => rec(p).mat === 'front');
    const material = opt.sticla && !mobilier ? `${matCorp} · fronturi sticlă cu ramă aluminiu` : !cuFront || !matFront || matFront === matCorp ? matCorp || matFront : `${matFront} · corp: ${matCorp}`;
    const name = str(corp.nume) || typeName(str(corp.tip));
    return {
      name,
      sub: str(corp.nume) ? typeName(str(corp.tip)) : '',
      dims: [corp.latime, corp.inaltime, corp.adancime].every((d) => num(d) > 0) ? `${num(corp.latime)} × ${num(corp.inaltime)} × ${num(corp.adancime)} mm` : '—',
      material: material || '—',
      qty: String(q),
      unit,
      value: Math.round(unit * q * 100) / 100,
    };
  };
  const roomRow = (camId: string, camName: string): Row | null => {
    const rc = rec(camereCalc[camId]);
    const sale = num(rec(rc.cost).vanzare);
    if (!(num(rec(rc.cost).total) > 0) || !(sale > 0)) return null;
    // etichetele scurte ale liniilor (fara furnizori, coduri sau sume), ca in aplicatia veche
    const labels = arr(rc.linii)
      .map(rec)
      .map((l) => (l.eticheta === undefined ? str(l.nume).replace(/\s*\(estimare[^)]*\)/i, '') : str(l.eticheta)))
      // „(de verificat)” e starea interna a pretului (articol neconfirmat), nu ceva pentru client
      .filter((t) => t && !/\d[\d.,\s]*\s*(lei|ron|eur)/i.test(t) && !/\(de verificat\)/i.test(t))
      .map((t) => t.replace(/(\d)\.(\d)/g, '$1,$2'));
    return { name: `Elemente comune ${camName}`.trim(), sub: labels.join(' · '), dims: '—', material: '—', qty: '1', unit: sale, value: sale };
  };
  const pushGroup = (title: string, rows: Row[]) => {
    if (rows.length) groups.push({ title, rows, subtotal: Math.round(rows.reduce((s, r) => s + r.value, 0) * 100) / 100 });
  };
  for (const cam of camere) {
    const rows = byRoom(str(cam.id)).map(cabinetRow);
    const common = roomRow(str(cam.id), str(cam.nume));
    if (common) rows.push(common);
    pushGroup(str(cam.nume) || 'Cameră', rows);
  }
  pushGroup('Alte corpuri', byRoom(null).map(cabinetRow));
  const extraDraft = arr(input.draft.extra).map(rec);
  pushGroup(
    'Alte produse și servicii',
    arr(res.extraLinii).map(rec).map((l, i) => ({
      name: str(l.nume),
      sub: '',
      dims: '—',
      material: '—',
      qty: `${dec(l.cant)} ${str(extraDraft[i]?.um) || 'buc'}`,
      unit: num(l.pretUnit),
      value: num(l.val),
    })),
  );
  const plates = num(res.ajustarePlaciVanzare);
  if (plates > 0) {
    const detail = arr(res.detaliiPlaci).map(rec).map((d) => `${str(d.nume)}: ${num(d.nrPlaci)} ${num(d.nrPlaci) === 1 ? 'placă' : 'plăci'}`).join(' · ');
    pushGroup('Material debitat pe plăci întregi', [{ name: 'Plăci întregi (debitare optimizată)', sub: detail, dims: '—', material: '—', qty: '1', unit: plates, value: plates }]);
  }
  const final = Math.round(num(res.final) * 100) / 100;
  const advanceFraction = input.rules.advancePercent === null ? 0 : Math.min(Math.max(num(input.rules.advancePercent), 0), 1);
  const advance = Math.round(final * advanceFraction * 100) / 100;
  const validityDays = input.rules.validityDays === null ? null : Math.max(0, Math.round(num(input.rules.validityDays)));
  return {
    groups,
    totals: {
      products: num(res.produse), discount: num(res.discount), installation: num(res.montaj), transport: num(res.transport),
      net: num(res.net), vat: num(res.tva), final,
    },
    advance: advanceFraction > 0 ? { percent: Math.round(advanceFraction * 10000) / 100, value: advance, rest: Math.round((final - advance) * 100) / 100 } : null,
    deliveryDays: Math.round(num(rec(res.livrare).zileTotal)),
    validUntil: validityDays === null ? null : addDays(input.version.day, validityDays),
    validityDays,
  };
}

// Conditiile scrise de firma, fara frazele despre avans, termenul de executie si valabilitatea OFERTEI (calculate pe
// document), ca sa nu se contrazica. Aplicatia veche (app.js, `curata`) scotea orice fraza cu „valabil” sau „avans” si
// lipea randurile: disparea si „Garanția este valabilă 24 de luni.”, iar o lista fara puncte cu un rand despre avans
// disparea toata. Aici: pe randuri, apoi pe fraze; doar expresiile despre avans / ofertă / termenul de executie.
const OFFER_TERMS_RE = /\bavans|termen(ul)? (de )?execu[tț]ie|valabilitate(a)? ofertei|ofert[aă]\s+(este\s+)?valabil/i;
export function cleanTerms(terms: string | null | undefined): string {
  return str(terms)
    .split(/\r?\n/)
    .map((line) => line.split(/(?<=\.)\s+/).filter((p) => !OFFER_TERMS_RE.test(p)).join(' ').trim())
    .filter((line) => line && !/^[-–•*·\s]*$/.test(line))
    .join('\n');
}

// doar imaginile raster incorporate trec in document (nimic din retea, nimic care poate rula cod)
const LOGO_DATA_URI_RE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/;
export const safeLogo = (v: string | null | undefined): string | null => (typeof v === 'string' && LOGO_DATA_URI_RE.test(v) ? v : null);

export function offerHtml(input: OfferDocumentInput): string {
  const m = offerDocumentModel(input);
  const h = input.header;
  const logo = safeLogo(input.logo);
  const contact = [h.phone ? `Tel. ${esc(h.phone)}` : '', esc(h.email), esc(h.address)].filter(Boolean);
  const rows = m.groups
    .map(
      (g) => `<tr><td colspan="7" class="room">${esc(g.title)}</td></tr>${g.rows
        .map(
          (r, i) => `<tr><td class="num">${i + 1}</td><td><b>${esc(r.name)}</b>${r.sub ? `<div class="hint">${esc(r.sub)}</div>` : ''}</td><td>${esc(r.dims)}</td><td>${esc(r.material)}</td><td class="num">${esc(r.qty)}</td><td class="num">${lei(r.unit)}</td><td class="num">${lei(r.value)}</td></tr>`,
        )
        .join('')}<tr><td colspan="6" class="sub">Subtotal ${esc(g.title)}</td><td class="num sub">${lei(g.subtotal)}</td></tr>`,
    )
    .join('');
  const t = m.totals;
  const vatPct = Math.round(num(input.vatRate) * 10000) / 100;
  const terms = cleanTerms(input.rules.terms);
  const validity = m.validUntil
    ? `Ofertă valabilă ${m.validityDays} ${m.validityDays === 1 ? 'zi' : 'de zile'} de la data emiterii (până la ${roDate(m.validUntil)}).`
    : '';
  const body = `
<header class="top"><div class="id">${logo ? `<img class="logo" src="${logo}" alt="">` : ''}<div><div class="brand">${esc(input.company.name)}</div>${h.slogan ? `<div class="hint">${esc(h.slogan)}</div>` : ''}</div></div>
<div class="contact">${contact.join('<br>')}</div></header>
<div class="titlebar"><h1>Ofertă de preț</h1><div class="meta">Nr. ${esc(input.project.number)} / v${input.version.versionNo}<br>Data: ${roDate(input.version.day)}${m.validUntil ? `<br>Valabilă până la: ${roDate(m.validUntil)}` : ''}</div></div>
<p class="client"><b>Proiect:</b> ${esc(input.project.title) || '—'}</p>
<table class="lines"><thead><tr><th class="num">#</th><th>Produs</th><th>Dimensiuni</th><th>Material / finisaj</th><th class="num">Cant.</th><th class="num">Preț unitar</th><th class="num">Valoare</th></tr></thead>
<tbody>${rows || '<tr><td colspan="7">Nicio poziție în ofertă.</td></tr>'}</tbody></table>
<table class="totals">
<tr><td>Subtotal produse</td><td class="num">${lei(t.products)}</td></tr>
${t.discount > 0 ? `<tr><td>Discount</td><td class="num">−${lei(t.discount)}</td></tr>` : ''}
${t.installation ? `<tr><td>Montaj</td><td class="num">${lei(t.installation)}</td></tr>` : ''}
${t.transport ? `<tr><td>Transport</td><td class="num">${lei(t.transport)}</td></tr>` : ''}
<tr><td>Total fără TVA</td><td class="num">${lei(t.net)}</td></tr>
<tr><td>TVA (${dec(vatPct)}%)</td><td class="num">${lei(t.vat)}</td></tr>
<tr class="grand"><td>TOTAL DE PLATĂ</td><td class="num" data-total="${t.final.toFixed(2)}">${lei(t.final)}</td></tr>
${m.advance ? `<tr><td>Avans la comandă (${dec(m.advance.percent)}%)</td><td class="num">${lei(m.advance.value)}</td></tr><tr><td>Rest de plată la livrare</td><td class="num">${lei(m.advance.rest)}</td></tr>` : ''}
${m.deliveryDays > 0 ? `<tr><td>Termen estimat de execuție</td><td class="num">aprox. ${m.deliveryDays} zile lucrătoare de la confirmarea comenzii${m.advance ? ' și plata avansului' : ''}</td></tr>` : ''}
</table>
${validity || terms ? `<div class="terms">${validity ? `<h3>Valabilitate</h3><p>${esc(validity)}</p>` : ''}${terms ? `<h3>Condiții</h3><p>${esc(terms)}</p>` : ''}</div>` : ''}
<div class="sign"><div>Furnizor<br>${esc(input.company.name)}</div><div>Client<br>&nbsp;</div></div>`;
  return page(`Ofertă ${input.project.number}`, body, `
.top { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #8a5a2b; padding-bottom: 8px; margin-bottom: 10px; }
.brand { font-size: 18pt; font-weight: 600; color: #6d451f; }
.id { display: flex; align-items: center; gap: 10px; }
.logo { max-height: 56px; max-width: 160px; object-fit: contain; }
.contact { text-align: right; font-size: 9.5pt; }
.titlebar { display: flex; justify-content: space-between; align-items: flex-end; margin: 8px 0; }
.meta { text-align: right; font-size: 9.5pt; }
.client { margin: 8px 0 12px; }
.lines td.room { font-weight: 600; background: #faf6f0; color: #6d451f; }
.lines td.sub { text-align: right; font-weight: 600; }
.lines tr { page-break-inside: avoid; }
.totals { width: 60%; margin: 12px 0 0 auto; }
.totals .grand td { font-size: 12pt; font-weight: 600; border-top: 2px solid #8a5a2b; }
.terms { margin-top: 14px; font-size: 9.5pt; page-break-inside: avoid; }
.terms h3 { font-size: 10pt; margin: 6px 0 2px; }
.terms p { margin: 0; white-space: pre-line; }
.sign { display: flex; justify-content: space-between; margin-top: 36px; page-break-inside: avoid; }
.sign div { width: 40%; border-top: 1px solid #9ca3af; padding-top: 4px; text-align: center; }`);
}

/* -------------------------------------------------------------- planul de taiere -------------------------------------------------------------- */

export interface PlanDocumentInput {
  title: string; // numarul proiectului si versiunea
  rules: { kerfMm: number; nestingMarginMm: number; minOffcutMm: number; construction?: ConstructionRules };
  list: CutListV2;
}

// ce cota scrie pe plan: cu regulile firmei, cea la care se taie, cu cantul scazut si cu ce ia masina din muchie pus la loc
const cutSizeNote = (k?: ConstructionRules): string =>
  k
    ? `Cotele de tăiere sunt cele finite, minus cantul${k.bands.premillMm > 0 ? `, plus cei ${dec(k.bands.premillMm)} mm pe care mașina îi ia din fiecare muchie înainte de cant` : ''}.`
    : 'Dimensiuni brute de tăiere (fără cantul de 2 mm).';
// planul si etichetele ofertei pleaca din lista ei de placi: nu stiu ce piese are de corectat Productia (usile glisante, cutia altei glisiere)
const offerOnly = (k?: ConstructionRules): string =>
  k ? '<p class="warn">Pentru ofertă și estimare. La tăiere folosiți „Fișe de producție”: unele piese au acolo alte cote sau nu se taie încă.</p>' : '';

// desenul placii din aplicatia veche: sagetile (rotit, fibra) nu sunt in fontul incorporat → text scurt / nimic (fibra e in titlu)
const planSvg = (sheet: unknown): string => sheetSvg(sheet, { latimePx: 680 }).replace(/ \u21bb/g, " rot.").replace(/ \u2195/g, "");

export function cuttingPlanHtml(input: PlanDocumentInput): string {
  const list = input.list as unknown as AnyRec;
  const groups = Object.values(rec(list.peMaterial)).map(rec).filter((g) => g.nesting);
  let body = `<h1>Plan de tăiere — ${esc(input.title)}</h1>
<p class="hint">Kerf ${dec(input.rules.kerfMm)} mm, margine ${dec(input.rules.nestingMarginMm)} mm pe latură; reperele cu fibră nu sunt rotite. Resturile punctate de cel puțin ${dec(input.rules.minOffcutMm)} mm sunt utilizabile. ${cutSizeNote(input.rules.construction)}</p>${offerOnly(input.rules.construction)}`;
  body += arr(list.avertizariDebitare).map((a) => `<div class="warn">${esc(a)}</div>`).join('');
  if (!groups.length) body += '<p>Nu există repere de așezat pe plăci.</p>';
  for (const g of groups) {
    const n = rec(g.nesting);
    const placa = rec(g.placa);
    const sheets = arr(n.placi).map(rec);
    body += `<h2>${esc(g.nume)}${g.cod ? ` · cod ${esc(g.cod)}` : ''}</h2>
<p class="hint">${num(n.nrPlaci)} ${num(n.nrPlaci) === 1 ? 'placă' : 'plăci'} de ${num(placa.latime)} × ${num(placa.inaltime)} mm · utilizare ${Math.round(num(n.utilizare) * 100)}% · repere ${dec(n.arieRepere)} m² · resturi utilizabile ${dec(n.arieResturiUtilizabile)} m²${g.fibra ? ' · cu fibră (fără rotire)' : ''}</p>`;
    for (const p of sheets) {
      const placements = arr(p.plasari).map(rec);
      body += `<div class="sheet"><b>Placa ${num(p.index)} / ${num(n.nrPlaci)}</b> — ${placements.length} repere, utilizare ${Math.round(num(p.utilizare) * 100)}%
${planSvg(p)}
<table><tr><th>#</th><th>Reper</th><th>Corp · reper</th><th class="num">L × l brut (mm)</th><th class="num">Poziție x, y</th><th>Rotit</th></tr>
${placements
  .map((pl, i) => {
    const r = rec(pl.reper);
    return `<tr><td>${i + 1}</td><td>${esc(r.id)}</td><td>${esc(`${r.nr ? `${str(r.nr)} ` : ''}${str(r.eticheta)}`)}</td><td class="num">${Math.round(num(pl.l))} × ${Math.round(num(pl.w))}</td><td class="num">${Math.round(num(pl.x))}, ${Math.round(num(pl.y))}</td><td>${pl.rotit ? 'da' : ''}</td></tr>`;
  })
  .join('')}</table></div>`;
    }
    const missing = arr(n.neplasate).map(rec);
    if (missing.length) body += `<div class="warn">${missing.length} repere nu încap pe placă: ${missing.map((r) => `${esc(r.eticheta || r.id)} ${num(r.l)} × ${num(r.w)}`).join('; ')}</div>`;
  }
  // desenul vechi scrie font-family="sans-serif" pe etichete: textul din SVG ia tot fontul incorporat, nu fontul serverului
  return page(`Plan de tăiere ${input.title}`, body, `
.sheet { page-break-inside: avoid; margin: 10px 0 14px; }
.sheet svg { display: block; margin: 6px 0; }
svg text { font-family: "${DOCUMENT_FONT_FAMILY}" !important; }
.sheet table { font-size: 8.5pt; }`);
}

/* ----------------------------------------------------------------- etichetele ----------------------------------------------------------------- */

export interface LabelsDocumentInput {
  title: string;
  labels: AnyRec[]; // cutLabels(list)
  construction?: ConstructionRules;
}

export function labelsHtml(input: LabelsDocumentInput): string {
  const cells = input.labels
    .map((e) => {
      const dimsBrut = str(e.dimsBrut);
      return `<div class="label"><b>${esc(e.corpNr)} ${esc(e.corp)}</b>${e.camera ? ` · ${esc(e.camera)}` : ''}<br>${esc(e.reper)} <span class="hint">${esc(e.nr)} · ${esc(e.id)}</span><br><span class="dims">${esc(e.dims)}</span>${dimsBrut ? ` <span class="hint">(brut ${esc(dimsBrut)})</span>` : ''}<br>${esc(e.material)} ${esc(e.grosime)} mm<br>Cant: ${esc(e.muchii || e.cant)}${e.fibra ? ' · fibră' : ''}</div>`;
    })
    .join('');
  return page(`Etichete ${input.title}`, `<h1 class="no-print-title">Etichete repere — ${esc(input.title)} (${input.labels.length})</h1>${offerOnly(input.construction)}<div class="grid">${cells}</div>`, `
.grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 0; }
.label { border: 1px dashed #9ca3af; padding: 5px 7px; height: 36mm; overflow: hidden; font-size: 8.5pt; line-height: 1.35; page-break-inside: avoid; }
.label .dims { font-size: 11pt; font-weight: 600; }`);
}
