// OR-3 — migrarea primei firme din aplicatia veche Ofertare Rapida (docs/19 §8.2).
//
// Ruleaza (operatorul, dupa ce firma si-a facut contul):
//   pnpm -F backend import:ofertare-rapida -- --company <companyId> --file <export.json> --dry-run [--report <raport.json>]
//   pnpm -F backend import:ofertare-rapida -- --company <companyId> --file <export.json> [--user <userId>] [--report <raport.json>] [--overwrite]
//
// Exportul (JSON, salvat IN AFARA depozitului — depozitul e public):
//   { "materiale": <GET /api/materiale>, "setari": <GET /api/setari>, "sabloane": <GET /api/sabloane>,
//     "oferte": [<GET /api/oferte/:id>, ...], "contor": { "an": 2026, "ultimul": 57 } }   // contor = optional
// Fisierul de configurare al aplicatiei vechi (cheile AI) NU se citeste si NU face parte din export.
//
// --dry-run: acelasi drum ca scrierea, intr-o tranzactie anulata la final (nimic scris); raportul arata ce s-ar crea /
// actualiza si verificarea la ban pe fiecare oferta. Proba nu ia FOR UPDATE pe randul firmei (doar scrierea reala), deci
// proiectele noi, cererile si ofertele firmei nu o asteapta. Dar lotul de import pe care il scrie (si il anuleaza) tine
// pe randul firmei o blocare de cheie straina (FOR KEY SHARE) pana la final, asa ca, cat ruleaza proba, asteapta
// operatiile care iau FOR UPDATE pe randul firmei: salvarea regulilor de pret si crearea unui sablon in ofertare,
// adaugarea unei lucrari in portofoliu, o penalizare pe firma si ridicarea suspendarii din Admin (peste 20 s de
// asteptare → 503 DATABASE_BUSY). La fel pe articolele din catalogul comun spre care scrie: inainte de prima selectie,
// rularea le blocheaza pe toate cu FOR KEY SHARE (in ordinea id-urilor; aceeasi ordine ca Adminul si CSV-ul platformei,
// articol apoi selectii, deci fara blocaj reciproc). De atunci pana la final asteapta aplicarea unui CSV al platformei
// din Admin care atinge unul dintre ele (FOR UPDATE), o editare din Admin a unui astfel de articol care trimite furnizorul
// sau codul (FOR UPDATE) si o schimbare de moneda din Admin pe un articol a carui selectie a fost rescrisa (selectia e
// blocata). Randurile de catalog pe care le scrie raman si ele blocate cat ruleaza. Rulati-o cand firma nu lucreaza in
// ofertare (reguli, sabloane, catalog), nu e in curs o actiune de Admin pe firma si nici un import CSV al platformei, o
// redenumire de articole comune sau o schimbare de moneda din Admin pe articole comune pe care firma le are in catalog.
// O oferta cu prea multe piese de debitat (peste limita unui calcul, TOO_MANY_PIECES), cu un corp cu peste 50 de usi /
// sertare / polite sau peste 200 de fronturi descrise (limitele pe corp) ori cu doua camere cu acelasi id e o eroare pe oferta.
// Fara --dry-run: o singura tranzactie; refuza (nimic scris) daca raportul are erori — inclusiv o oferta cu diferente
// neasteptate fata de motorul vechi (poarta de paritate). Se poate rula de mai multe ori (cheia = id-ul vechi al
// articolului si numarul vechi al ofertei); daca firma a schimbat intre timp randuri deja migrate (pret, arhivare,
// reguli, articole implicite, un articol vechi care ar trece intre catalogul comun si articolele proprii), rularea le
// listeaza si refuza, iar --overwrite le suprascrie cu exportul (randul vechi al unui articol mutat se retrage).
// Ofertele: ciorna → DRAFT; trimisa / acceptata / refuzata → ARCHIVED cu statusul vechi, data si totalul salvat.
// „Clean import” (D-OR-37, sprintul 18b): clientul, contactul, numele vechi al proiectului si notele ofertei NU se aduc;
// titlul e „Oferta veche <numar>”. Raportul spune doar cate oferte aveau astfel de date.
// Raportul nu contine preturile catalogului sau date de contact (doar numere de oferta, totalurile ofertelor si diferente);
// e totusi un fisier al firmei: se pastreaza in afara depozitului.
import 'reflect-metadata';
import { readFileSync, writeFileSync } from 'node:fs';
import { PrismaClient } from '@prisma/client';
import { importOfertareRapida, type ImportReport, type OfertareRapidaExport } from '../src/modules/quoting/ofertare-rapida-import';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

function bucharestToday(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Bucharest', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

function summary(r: ImportReport): string {
  const ok = r.offers.filter((o) => o.equalAtBan === true).length;
  const expected = r.offers.filter((o) => o.expected).length;
  const bad = r.offers.filter((o) => o.equalAtBan === false && !o.expected);
  return [
    `${r.dryRun ? 'PROBA (nimic scris)' : 'SCRIS'} — firma ${r.companyId}${r.batchId ? `, lot ${r.batchId}` : ''}`,
    `catalog: ${r.catalog.create} noi, ${r.catalog.update} schimbate, ${r.catalog.unchanged} la fel, ${r.catalog.retired} retrase (${r.catalog.selections} din catalogul comun, ${r.catalog.companyItems} proprii, ${r.catalog.roleDefaults} roluri)`,
    `deja migrate si schimbate de firma: ${r.divergences.length}${r.divergences.length ? (r.overwrite ? ' (SUPRASCRISE, --overwrite)' : ' (refuzat fara --overwrite)') : ''}`,
    ...r.divergences.slice(0, 20).map((d) => `  ${d}`),
    `reguli schimbate: ${r.rulesChanged ? 'da' : 'nu'}; chei moarte: ${r.legacy.deadSettings.join(', ') || '-'}; chei necunoscute: ${r.legacy.unknownSettings.join(', ') || '-'}; id-uri dublate: ${r.legacy.duplicateIds.join(', ') || '-'}`,
    `firma: nume ${r.firm.nameMatches === null ? '-' : r.firm.nameMatches ? 'la fel' : 'DIFERIT'}, CUI ${r.firm.cuiMatches === null ? '-' : r.firm.cuiMatches ? 'la fel' : 'DIFERIT'}`,
    `sabloane: ${r.templates.created} noi, ${r.templates.existing} existente`,
    `oferte: ${r.offers.length} (${r.offers.filter((o) => o.status === 'EXISTS').length} deja migrate); egale la ban: ${ok}; diferente asteptate (bifa „Activ”): ${expected}; NEASTEPTATE: ${bad.length}`,
    ...bad.map((o) => `  ${o.number}: ${o.differences.slice(0, 5).join('; ')}`),
    // D-OR-37: doar numarul, niciodata valorile
    `oferte cu date despre client sau text liber lasate deoparte (clean import: client, contact, nume de proiect, note, observatii / note de pe corpuri si camere): ${r.clientDataSkipped}`,
    `arhivate cu statusul vechi: ${r.offers.filter((o) => o.legacyStatus).length}; total salvat diferit de recalcul: ${r.offers.filter((o) => o.savedTotalMatches === false).map((o) => o.number).join(', ') || '-'}`,
    `curs: export ${r.rates.legacy.eurRate} (${r.rates.legacy.eurRateUpdatedAt ?? '-'}), platforma ${r.rates.platform.eurRate} (${r.rates.platform.eurRateUpdatedAt ?? '-'})`,
    `contor: ${r.counters.map((c) => `${c.year} → ${c.lastValue}`).join(', ') || '-'}`,
    ...(r.errors.length ? ['ERORI:', ...r.errors.map((e) => `  ${e}`)] : []),
  ].join('\n');
}

async function main() {
  const companyId = arg('company');
  const file = arg('file');
  const dryRun = process.argv.includes('--dry-run');
  if (!companyId || !file) throw new Error('Folosire: --company <id> --file <export.json> [--dry-run] [--user <id>] [--report <raport.json>] [--overwrite]');
  const data = JSON.parse(readFileSync(file, 'utf8')) as OfertareRapidaExport;
  if (!data || typeof data !== 'object' || !data.materiale) throw new Error('Exportul nu are blocul "materiale"');
  const prisma = new PrismaClient();
  try {
    let report: ImportReport;
    try {
      report = await importOfertareRapida(prisma, { companyId, data, dryRun, today: bucharestToday(), userId: arg('user'), overwrite: process.argv.includes('--overwrite') });
    } catch (e) {
      const r = (e as { report?: ImportReport }).report;
      if (r) console.log(summary(r));
      throw e;
    }
    console.log(summary(report));
    const out = arg('report');
    if (out) writeFileSync(out, JSON.stringify(report, null, 2));
    const unexpected = report.offers.filter((o) => o.equalAtBan === false && !o.expected).length;
    if (unexpected) process.exitCode = 2;
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
