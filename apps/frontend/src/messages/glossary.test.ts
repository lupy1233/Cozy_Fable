import { describe, expect, it } from 'vitest';
import en from './en.json';
import ro from './ro.json';

// Etapa 8, problema 42 (i1): glosarul de termeni (docs/glosar.md). Variantele vechi nu mai apar
// in textele pentru client si firma. In afara glosarului: Admin* (D7 — texte interne) si Legal.*
// (textele juridice sunt versionate si acceptate de utilizatori; se schimba doar cu o versiune noua).

type Flat = Record<string, string>;
function flatten(o: unknown, prefix = '', acc: Flat = {}): Flat {
  if (typeof o === 'string') acc[prefix] = o;
  else if (o && typeof o === 'object') {
    for (const [k, v] of Object.entries(o)) flatten(v, prefix ? `${prefix}.${k}` : k, acc);
  }
  return acc;
}

const RO = flatten(ro);
const EN = flatten(en);
const OUTSIDE = /^(Admin[A-Za-z]*|Legal)\./;

// Dupa acceptare se spune „comandă” / „order” (PO i1-3); referinta de plata ramane „Comanda {ref}” (D6).
const AFTER_ACCEPTANCE = [
  /^Fulfillment\./,
  /^Requests\.(statusValue\.CANCELLED|next\.(line|title|body)\.(ACCEPTED|IN_EXECUTION|DELIVERED_BY_COMPANY|COMPLETED|DISPUTED|CANCELLED))$/,
  /^(Marketplace|Lifecycle)\.claimStatus\.CANCELLED_PROJECT$/,
  /^(Quotes|Marketplace)\.apiErrors\.PROJECT_/,
  /^Quotes\.workspace\.clientHiddenRetention$/,
  /^Notifications\.type\.(delivery\.|project\.|execution\.|claim\.withdrawn_PROJECT_CANCELLED$)/,
  /^Billing\.bankTransfer\.referenceValue$/,
];
// „order” cu alt sens: „in this order” (ordinea intrebarilor)
const ORDER_OTHER_MEANING = new Set(['Configurator.cart.basketNext']);

interface Rule {
  name: string;
  re: RegExp;
  allowed?: (key: string) => boolean;
  // textul se curata inainte de verificare (de ex. „mobilier la comandă” = facut pe masura)
  strip?: RegExp;
}

const isAfterAcceptance = (k: string) => AFTER_ACCEPTANCE.some((r) => r.test(k));

const RO_RULES: Rule[] = [
  { name: 'atelier', re: /atelier/i },
  { name: 'SLA', re: /\bSLA\b/ },
  { name: 'sloturi', re: /\bslot/i },
  { name: 'RON', re: /\bRON\b/ },
  { name: 'marketplace', re: /marketplace/i },
  { name: 'Anulată (neatribuită)', re: /\(neatribuit[ăa]\)/i },
  { name: 'comandă înainte de acceptare', re: /\bcomand/i, strip: /la comand[ăa]/gi, allowed: isAfterAcceptance },
  { name: 'lucrare (= comanda)', re: /\blucrare(a)?\b/i, allowed: (k) => LUCRARE_OTHER_MEANING.has(k) },
  {
    name: 'proiectare cu plată — alte nume',
    re: /proiectare plătită|proiectare cu plată inclusă|include proiectare cu plată|ajutor la proiectare|cu proiectantul|contra cost/i,
  },
  // „ajutor” ca al doilea nume pentru proiectarea cu plata (revizuire M1)
  { name: 'ajutor (= proiectare cu plată)', re: /cer(i)? ajutor|bifa de ajutor|debifezi ajutorul|am nevoie de ajutor”|camera asta am nevoie de ajutor/i },
  // dupa acceptare: „comandă”, nu „proiect” (revizuire M3); „proiectare” e alt cuvant
  { name: 'proiect (= comanda acceptată)', re: /\bproiect(ul|ului)?(?![a-zăâîșț])/i, allowed: (k) => !isAfterAcceptance(k) },
  { name: 'Detalii generale', re: /detalii generale/i },
  { name: 'Am proiectul propriu', re: /proiectul propriu|proiect propriu/i },
  { name: 'Detaliile proiectului', re: /detaliile proiectului/i },
  { name: 'Locul montajului', re: /locul montajului/i },
  { name: 'Configurează-ți proiectul', re: /configureaz[ăa]-[țt]i proiectul/i },
  { name: 'Comandă nouă', re: /comand[ăa] nou[ăa]/i },
  { name: 'Sumar (numele pasului)', re: /\bsumar(ul)?\b/i },
  // 28.12.2026: documentul din care se cumpara; „Listă pentru furnizor (Excel)” e altceva, un format al listei de debitare
  { name: 'Lista pentru furnizori (= Necesarul pe furnizor)', re: /\blist[aăe]i? pentru furnizori\b/i },
  { name: 'variantă (= versiune a ofertei)', re: /\bvariant/i, allowed: (k) => !OFFER_TEXT.test(k) || VARIANT_FOR_FIRMS.test(k) },
  { name: 'mărime (= dimensiunile unui corp)', re: /\bmărim/i, allowed: (k) => !UNIT_MEASURES.test(k) },
];

// oferta trimisa din nou e „Versiunea 2”: grupurile pe care le citeste clientul (singur sau impreuna cu firma).
// Textele doar pentru firme mai spun „variantă” (trecere separata, ca la „firm”)
const OFFER_TEXT = /^(Requests|Quotes|Chat|Scene3d|Notifications|Dashboard|Fulfillment|Lifecycle)\./;
const VARIANT_FOR_FIRMS = /^Quotes\.(builder\.|confirm\.|limitNoticeCompany$|extraVersion$|extensionsExhausted$|apiErrors\.QUOTE_VERSION_LIMIT_REACHED$)/;
// „Mărime” ramane marimea cererii (mica, medie, mare); un corp din oferta are dimensiuni
const UNIT_MEASURES = /^(Quotes|Scene3d)\./;

// „lucrare” cu alt sens decat comanda: lucrarile din portofoliu, manopera din oferta, o expresie
const LUCRARE_OTHER_MEANING = new Set([
  'Quotes.workSubtotal', // subtotalul manoperei in oferta (inainte de acceptare)
  'Configurator.flows.LIVING.tvStyle.options.COMPLEX_UNIT.info.cons1', // „montajul e o lucrare în sine”
]);

const EN_RULES: Rule[] = [
  { name: 'workshop / atelier', re: /workshop|atelier/i },
  { name: 'SLA', re: /\bSLA\b/ },
  { name: 'slots', re: /\bslots?\b/i },
  { name: 'RON', re: /\bRON\b/ },
  { name: 'marketplace', re: /marketplace/i },
  { name: 'Cancelled (unassigned)', re: /\(unassigned\)/i },
  {
    name: 'order before acceptance',
    re: /\border(s|ed)?\b/i,
    allowed: (k) => isAfterAcceptance(k) || ORDER_OTHER_MEANING.has(k),
  },
  { name: 'paid design — other names', re: /paid design included|design help|with the designer|for a fee/i },
  { name: 'help (= paid design)', re: /ask for help|help box|untick the help|“I need help”|I need help with/i },
  { name: 'project (= accepted order)', re: /\bproject\b/i, allowed: (k) => !isAfterAcceptance(k) },
  { name: 'General info', re: /general info\b/i },
  { name: 'I have my own project', re: /i have my own project|has own project/i },
  { name: 'Project details', re: /project details/i },
  { name: 'Installation location', re: /installation location/i },
  { name: 'Configure your project', re: /configure your project/i },
  { name: 'Summary (step name)', re: /\bSummary\b|to summary/ },
  { name: 'supplier list (= Supplier needs)', re: /\bsupplier list\b/i },
  { name: 'e-mail (= email)', re: /\be-mails?\b/i },
  // „by when they signed up” se citea ca un termen-limita: se spune cine e primul
  { name: 'by when', re: /\bby when\b/i },
];

function violations(flat: Flat, rules: Rule[]): string[] {
  const out: string[] = [];
  for (const [key, raw] of Object.entries(flat)) {
    if (OUTSIDE.test(key)) continue;
    for (const rule of rules) {
      const value = rule.strip ? raw.replace(rule.strip, '') : raw;
      if (!rule.re.test(value)) continue;
      if (rule.allowed?.(key)) continue;
      out.push(`[${rule.name}] ${key} = ${raw}`);
    }
  }
  return out;
}

describe('glosar (problema 42) — termeni interzisi', () => {
  it('RO: nicio varianta veche in afara exceptiilor', () => {
    expect(violations(RO, RO_RULES)).toEqual([]);
  });

  it('EN: nicio varianta veche in afara exceptiilor', () => {
    expect(violations(EN, EN_RULES)).toEqual([]);
  });

  it('„atelier” / „workshop” lipsesc peste tot, inclusiv in Admin si Legal', () => {
    const all = [...Object.values(RO), ...Object.values(EN)];
    expect(all.filter((v) => /atelier|workshop/i.test(v))).toEqual([]);
  });

  it('exceptiile declarate exista inca (altfel se scot din lista)', () => {
    for (const k of [...LUCRARE_OTHER_MEANING, ...ORDER_OTHER_MEANING]) {
      expect(RO[k] ?? EN[k], k).toBeTypeOf('string');
    }
  });
});

// Etapa 12, problema 55 (i2): anglicismele scoase din romana nu revin; engleza e una singura (britanica).
// Argumentele ICU ({draft}, {color}) nu sunt text vazut de om, deci se scot inainte de verificare.
const ICU_ARGS = /\{[A-Za-z0-9_]+\}/g;
const RO_ENGLISH_WORDS: Rule[] = [
  { name: 'draft (= ciornă)', re: /\bdraft/i, strip: ICU_ARGS },
  { name: 'custom', re: /\bcustom/i },
  { name: 'atelier', re: /atelier/i },
  { name: 'showroom', re: /showroom/i },
  { name: 'live', re: /\blive\b/i },
  { name: 'King', re: /\bking\b/i },
  { name: 'click (= clic)', re: /\bclick/i },
  { name: 'slim (= îngust)', re: /\bslim\b/i },
  { name: 'Configurează: X (= Creează X)', re: /Configurează:/ },
  { name: 'Bancuță fără diacritice', re: /bancuț/i },
  // „amortizarea merită” se putea citi ca amortizarea investitiei (plan i2)
  { name: 'Amortizarea merită', re: /amortizarea merită/i },
];
// „pantry” ramane doar la coloanele de bucatarie (camara din bucatarie), nu ca nume al debaralei
const PANTRY_KITCHEN = new Set(['Configurator.flows.KITCHEN.cabinetZones.options.TALL_PANTRY.label']);
const CLIENT_FACING = /^(Configurator|Requests|Studio|Inspiration|Notifications\.stageUpdated|Fulfillment\.client[A-Za-z]*)\./;
const FIRM_OTHER_MEANING = new Set(['Configurator.config3d.catalog.options.FIRM']); // fermitatea pernei
const EN_BRITISH: Rule[] = [
  { name: 'maker (= company)', re: /\bmakers?\b/i },
  { name: 'closet (= dressing room)', re: /\bclosets?\b/i },
  { name: 'color (= colour)', re: /\bcolor/i, strip: ICU_ARGS },
  { name: 'center (= centre)', re: /\bcenters?\b/i },
  { name: 'meter (= metre)', re: /\b(centi|milli)?meters?\b/i },
  { name: 'gray (= grey)', re: /\bgray\b/i },
  { name: '-ize (= -ise)', re: /\b(minimiz|maximiz|organiz|customiz|favorit)/i },
  { name: 'Pantry (= Storage room)', re: /\bpantry\b/i, allowed: (k) => PANTRY_KITCHEN.has(k) },
  // m13: in tot en.json (in afara Admin* / Legal.*), nu doar in Studio; si „hookup” (= connection)
  { name: 'outlet (= socket)', re: /\boutlets?\b/i },
  { name: 'hookup (= connection)', re: /\bhook-?ups?\b/i },
  // revizuire M2: in textele pentru client se spune „company”. „Firm” = fermitatea pernei ramane.
  // Textele pentru firme (Marketplace, Quotes, Lifecycle, Nav, Penalties...) folosesc inca „firm” —
  // trecere separata, de hotarat de PO; regula le lasa deocamdata in afara.
  {
    name: 'firm (= company) in textele pentru client',
    re: /\bfirms?\b|\bfirm['’]s\b/i,
    allowed: (k) => !CLIENT_FACING.test(k) || FIRM_OTHER_MEANING.has(k),
  },
];

describe('glosar (problema 55) — anglicisme in romana, o singura engleza', () => {
  it('RO: fara draft, custom, atelier, showroom, live, King, click, slim', () => {
    expect(violations(RO, RO_ENGLISH_WORDS)).toEqual([]);
  });

  it('EN: engleza britanica, „company” in loc de „maker”, „Storage room” pentru debara', () => {
    expect(violations(EN, EN_BRITISH)).toEqual([]);
    expect(en.Configurator.rooms.type.PANTRY).toBe('Storage room');
    expect(en.Requests.roomType.PANTRY).toBe('Storage room');
    expect(ro.Configurator.rooms.type.PANTRY).toBe('Debara');
  });

  it('Studio spune „ciornă”, ca restul aplicatiei', () => {
    const studio = Object.entries(RO).filter(([k]) => k.startsWith('Studio.'));
    expect(studio.filter(([, v]) => /ciorn/i.test(v)).length).toBeGreaterThan(5);
    expect(ro.Studio.myDrafts).toBe('Ciornele mele');
  });

  it('regula ICU nu ascunde un cuvant interzis scris in text', () => {
    expect(violations({ 'X.a': 'Continuă ciorna: {draft}' }, RO_ENGLISH_WORDS)).toEqual([]);
    expect(violations({ 'X.a': 'Draft salvat {draft}' }, RO_ENGLISH_WORDS)).toHaveLength(1);
  });

  it('regula „firm”: prinde „the firm”, nu „confirm” / „firmly”; „Firm” la perna e permis', () => {
    expect(violations({ 'Configurator.a': 'Not sure — the firm will measure it' }, EN_BRITISH)).toHaveLength(1);
    expect(violations({ 'Configurator.a': 'Please confirm; it holds firmly' }, EN_BRITISH)).toEqual([]);
    expect(violations({ 'Configurator.config3d.catalog.options.FIRM': 'Firm' }, EN_BRITISH)).toEqual([]);
    expect(en.Configurator.pieces.firmDecidesShort).toBe('Company decides');
  });
});

// Etapa 12, problema 62 (c11): glosarul de piese si sablonul unic de titlu
describe('glosar de piese (problema 62)', () => {
  const C = ro.Configurator;
  it('o eticheta pe fiecare piesa (RO + EN), aceeasi in optiune si in titluri', () => {
    expect(C.rooms.type.PIECES).toBe('Altă piesă');
    expect(en.Configurator.rooms.type.PIECES).toBe('Other piece');
    expect(ro.Requests.roomType.PIECES).toBe('Altă piesă');
    // PO c11-1: camera „Birou”, piesa „Birou de lucru”
    expect(C.rooms.type.OFFICE).toBe('Birou');
    expect(C.rooms.type.PIECE_DESK).toBe('Birou de lucru');
    expect(C.flows.OFFICE.piecesNeeded.options.DESK.label).toBe('Birou de lucru');
    expect(C.rooms.type.PIECE_NIGHTSTAND).toBe('Noptieră');
    expect(C.flows.LIVING.piecesNeeded.options.TV_UNIT.label).toBe('Comodă TV');
    expect(C.flows.LIVING.materialTvUnit.title).toBe('Materialul comodei TV');
    expect(en.Configurator.flows.LIVING.piecesNeeded.options.BOOKSHELF.label).toBe('Bookcase');
    expect(C.flows.LIVING.piecesNeeded.options.WALL_SHELVES.label).toBe('Rafturi de perete');
    expect(C.flows.OFFICE.piecesNeeded.options.WALL_SHELVES.label).toBe('Rafturi de perete');
    expect(C.flows.OFFICE.piecesNeeded.options.STORAGE.label).toBe('Dulap de depozitare');
    expect(C.flows.HALLWAY.piecesNeeded.options.BENCH.label).toBe('Băncuță');
    expect(C.flows.LIVING.piecesNeeded.options.OTHER.label).toBe('Altă piesă');
    for (const v of [C.flows.KITCHEN.layout.options.STRAIGHT.label, C.flows.DRESSING.layout.options.LINEAR.label, C.flows.PANTRY.wallsUsed.options.ONE_WALL.label]) {
      expect(v).toBe('Pe un perete');
    }
  });

  // 28.12.2026: titlul e si eticheta raspunsului (in rezumat si pe fisa firmei), deci e o expresie intreaga, nu „Material — pat”
  it('titlurile de material si deschidere au o singura forma: „Materialul patului”, „Materialul fronturilor la dulap”, „Cum se deschide comoda”', () => {
    const titles = Object.entries(RO).filter(([k]) => /^Configurator\.(flows\.[A-Z_]+\.(v\d+\.)?(material|systems|frontMaterial|openingSystems)[A-Za-z]*|common\.finish\.all(Material|Opening))\.title$/.test(k));
    expect(titles.length).toBeGreaterThan(100);
    // formele vechi nu mai apar
    const old = titles.filter(([, v]) => /^(Ce material|Din ce material|Ce sistem|Ce sisteme|Sisteme de deschidere)|^Material pentru (?!fronturi|cadru|ramă)|^Deschidere pentru|Material pentru fronturile /.test(v));
    expect(old).toEqual([]);
    // bucataria intreaga, fara o piesa numita (versiunile 1 si 3), are titlul scurt
    const wholeKitchen = new Set(['Configurator.flows.KITCHEN.frontMaterial.title', 'Configurator.flows.KITCHEN.v3.frontMaterial.title']);
    const other = titles.filter(([k, v]) => {
      if (wholeKitchen.has(k)) return false;
      const [roForm, enForm] = /\.(systems|openingSystems|allOpening)[A-Za-z]*\.title$/.test(k)
        ? [/^Cum se deschide? [a-zăâîșț]/, /^How (all )?the .+ opens?$/]
        : [/^Materialul [a-zăâîșț]/, /^Front material (for (all )?the \w|\()|^Material for the other piece$|[a-z] material$/];
      return !roForm.test(v) || !enForm.test(EN[k]) || /—/.test(v + EN[k]);
    });
    expect(other).toEqual([]);
  });

  it('formularul: nicio linie lunga in texte (RO + EN)', () => {
    const dashed = (flat: Flat) => Object.entries(flat).filter(([k, v]) => k.startsWith('Configurator.') && v.includes('—'));
    expect([...dashed(RO), ...dashed(EN)]).toEqual([]);
  });

  it('o singura intrebare pentru piese si pentru schita camerei; titlurile 3D „Creează …”', () => {
    for (const room of ['BEDROOM', 'LIVING', 'OFFICE', 'BATHROOM', 'HALLWAY', 'LAUNDRY', 'BALCONY'] as const) {
      expect(C.flows[room].piecesNeeded.title, room).toBe('Ce piese îți trebuie?');
    }
    expect(C.flows.HALLWAY.sketch.title).toBe('Ai o schiță a holului?');
    const titles3d = Object.entries(RO).filter(([k]) => /^Configurator\.flows\.PIECE_[A-Z_]+\.config3d\.title$/.test(k));
    expect(titles3d.length).toBe(17);
    expect(titles3d.filter(([, v]) => !v.startsWith('Creează '))).toEqual([]);
  });
});

describe('glosar (problema 42) — termenii alesi', () => {
  it('formularul: titlul, modul, mesajul, adresa, datele generale, marimea, ultimul pas', () => {
    expect(ro.Configurator.title).toBe('Cerere nouă');
    expect(en.Configurator.title).toBe('New request');
    expect(ro.Configurator.kicker).toBe('Mobilier la comandă');
    expect(ro.Requests.field.hasOwnProject).toBe('Am deja un proiect');
    expect(ro.Configurator.start.OWN_PROJECT.title).toBe('Am deja un proiect');
    expect(ro.Requests.field.message).toBe('Mesaj pentru firme');
    expect(ro.Configurator.review.facts.description).toBe('Mesaj pentru firme');
    expect(ro.Configurator.review.facts.location).toBe('Adresa montajului');
    expect(ro.Requests.sectionAddress).toBe('Adresa montajului');
    expect(ro.Requests.sectionGeneral).toBe('Date generale');
    expect(ro.Configurator.phases.details).toBe('Date generale');
    expect(en.Configurator.phases.details).toBe('General details');
    expect(ro.Requests.size).toBe('Mărime');
    expect(ro.Configurator.phases.review).toBe('Verifică și publică');
    expect(ro.Configurator.review.title).toBe('Verifică și publică');
    expect(en.Configurator.phases.review).toBe('Review and publish');
  });

  it('proiectarea cu plata: un singur nume, cu drumul spus (firmele trimit intai pretul proiectarii)', () => {
    expect(ro.Configurator.start.DESIGN_HELP.badge).toBe('Proiectare cu plată');
    expect(ro.Configurator.cart.designHelpLegend).toBe('Proiectare cu plată');
    expect(ro.Marketplace.includesPaidDesign).toBe('Proiectare cu plată');
    expect(en.Marketplace.includesPaidDesign).toBe('Paid design');
    for (const v of [ro.Configurator.start.DESIGN_HELP.desc, ro.Configurator.cart.designHelpHint, ro.Requests.designHelpIncludedHint]) {
      expect(v).toContain('prețul proiectării');
    }
    expect(ro.Configurator.sheet.withDesigner).toBe('cu firma');
    // revizuire M1: dialogul de comutare spune limpede ca serviciul e cu plata, inainte de confirmare
    expect(ro.Configurator.designHelpSwitch.confirm).toBe('Da, cer proiectare cu plată');
    expect(ro.Configurator.designHelpSwitch.titleRoom).toContain('proiectare cu plată');
    expect(ro.Configurator.designHelpSwitch.body).toContain('prețul proiectării');
    expect(ro.Configurator.cart.designHelpRoom).toBe('Proiectare cu plată pentru camera asta');
  });

  it('revizuire: eticheta scurta nu contine un raspuns (M2), plural corect (m4), campul de strada (m2)', () => {
    expect(ro.Configurator.flows.BALCONY.enclosed.summaryLabel).toBe('Tip de balcon');
    expect(en.Configurator.flows.BALCONY.enclosed.summaryLabel).toBe('Balcony type');
    expect(ro.Configurator.pieces.quantityMax).toContain('other {Cel mult # de bucăți.}');
    expect(ro.Requests.field.street).toBe('Stradă și număr');
    expect(ro.Requests.field.addressText).toBe('Adresa montajului');
  });

  it('firma: „Cereri disponibile”, „Locuri ocupate”, „Termen de răspuns”', () => {
    expect(ro.Nav.marketplace).toBe('Cereri disponibile');
    expect(en.Nav.marketplace).toBe('Available requests');
    expect(ro.Marketplace.title).toBe('Cereri disponibile');
    expect(ro.Marketplace.slots).toBe('Locuri ocupate {active} din {max}');
    expect(en.Marketplace.slots).toBe('{active} of {max} places taken');
    expect(ro.Marketplace.full).toBe('Toate locurile ocupate');
    expect(ro.Quotes.workspace.slaLabel).toBe('Termen de răspuns');
    expect(ro.Marketplace.claimStatus.CANCELLED_UNASSIGNED).toBe('Anulată: nu a fost atribuită la timp');
    expect(ro.Requests.statusValue.IN_MARKETPLACE).toBe('Disponibilă firmelor');
    expect(en.Requests.statusValue.IN_MARKETPLACE).toBe('Open to companies');
  });

  it('plati: „plată”, dar referinta din transfer ramane „Comanda {ref}” (D6); „lei” si in engleza (D10)', () => {
    expect(ro.Billing.orders).toBe('Plăți și facturi');
    expect(ro.Billing.bankTransfer.referenceValue).toBe('Comanda {ref}');
    expect(en.Common.money).toBe('{amount} lei');
  });

  it('oferta: „versiune” si „dimensiuni”, la client peste tot', () => {
    expect(ro.Quotes.versionLabel).toBe('Versiunea {n}');
    expect(ro.Quotes.history.title).toBe('Versiunile ofertei');
    expect(ro.Scene3d.titleClient).toBe('Oferta în 3D (versiunea {version})');
    expect(ro.Notifications.type.quote.updated_NEW_VERSION).toBe('Versiune nouă a ofertei');
    expect(ro.Scene3d.client.tap).toBe('Apasă pe un corp ca să-i vezi numele și dimensiunile.');
    expect(ro.Scene3d.client.note).toMatch(/^Dimensiunile /);
  });

  it('documentul din care se cumpara: „Necesarul pe furnizor”, si in Productie, si la „Documente”', () => {
    for (const [m, name] of [[ro, 'Necesarul pe furnizor'], [en, 'Supplier needs']] as const) {
      expect(m.Quoting.production.order.supplier).toBe(name);
      expect(m.Quoting.production.collect.hardwareNote).toContain(name);
      expect(m.Quoting.documents.kinds.supplier_needs_csv.startsWith(name)).toBe(true);
    }
  });
});

// 28.12.2026: acelasi lucru, vazut din doua locuri, are acelasi nume
describe('glosar: un nume, doua locuri', () => {
  it('Regulile pentru firme: legaturile au numele paginii', () => {
    for (const m of [ro, en]) expect([m.Nav.firmRules, m.LandingV2.firms.rules, m.Meta.pages.firmRules.title]).toEqual(Array(3).fill(m.Legal.firmRules.title));
    expect(en.LandingV2.faq.f2.a).toContain(`the ${en.Legal.firmRules.title}.`);
  });

  it('feroneria: legenda 3D si lista de cumparat', () => {
    // HANGER lipseste: motorul nu pune nicaieri agatatoare, deci textele lui nu se vad
    for (const m of [ro, en]) for (const kind of ['CONFIRMAT', 'DOWEL', 'SHELF_PIN', 'HINGE', 'RUNNER', 'HANDLE', 'RAIL', 'LIFT'] as const) expect(m.Production3d.legend.groups[kind], kind).toBe(m.Quoting.production.hardware.name[kind]);
    expect(en.Production3d.legend.title).toContain(en.Production3d.fittings.toLowerCase());
    expect(JSON.stringify(en.Production3d.legend)).not.toMatch(/fittings/i);
    // cardul gaurilor de polita: titlul si optiunile vorbesc de aceleasi gauri
    const { holes } = en.Quoting.rulesPage.production.fields.shelves;
    expect(holes.label).toBe('Holes for the shelf pins');
    expect(holes.options.NONE.text).toContain('holes for the shelf pins');
    expect(JSON.stringify(holes)).not.toMatch(/support/i);
  });

  // „Planul de tăiere din ofertă (estimare)” e alt document: cel dupa care se taie e „planul de debitare”
  it('planul de debitare: pe prima pagina, ca in Productie', () => {
    expect(ro.LandingV2.firms.production.body).toMatch(/^Planul de debitare/);
    expect(Object.keys(RO).filter((k) => /plan\w* de tăiere/i.test(RO[k]))).toEqual(['Quoting.documents.openHint', 'Quoting.documents.kinds.cutting_plan_pdf']);
  });

  it('Studio 3D: aceleasi piese in cele trei locuri care il prezinta', () => {
    for (const text of [ro.Inspiration.none.studioBody, ro.LandingV2.see.studio.body, ro.Meta.pages.studio.description]) expect(text).toMatch(/dulapuri, biblioteci, comode/);
    for (const text of [en.Inspiration.none.studioBody, en.LandingV2.see.studio.body, en.Meta.pages.studio.description]) expect(text).toMatch(/^Place wardrobes, bookcases, dressers/);
  });

  // stergerea unei colectii sterge si lista ei: se spune, cu cuvantul din numaratoarea paginii („5 idei”)
  it('colectia de idei: numara idei, deci si la stergere se pierd idei, nu „salvări”', () => {
    expect(ro.Inspiration.pinCount).toContain('idei');
    expect(ro.Inspiration.deleteBoardBody).toBe('Pierzi lista de idei salvate și notițele din ea. Ideile rămân în Caietul de idei.');
    expect(en.Inspiration.deleteBoardBody).toBe('You lose the list of saved ideas and the notes in it. The ideas themselves stay in the Idea Book.');
  });
});
