# 19. Ofertare Rapida v3 in Cozyhome — documentul de integrare

Data: 2026-12-10. Stare: **PROPUNERE** (Sprint OR-0, doar documente; niciun cod de produs, nicio migratie).
Sprinturile OR-1…OR-7 sunt in `docs/20-ofertare-rapida-v3-sprinturi.md`. Deciziile sunt in `docs/07`, D-OR-1…D-OR-35 (raspunsurile PO din 2026-12-12: D-OR-30…D-OR-35 noi).

**Surse citite**
- Codul Cozyhome la `a5cccc4` (ramura `claude/ofertare-sprint-0-c308fb`).
- Aplicatia veche „Ofertare Rapida”, la commitul `dff43fe`, doar citita (e inghetata, D-OR-1):
  - planul `PLAN-v3.md`;
  - rapoartele `docs/v3-cercetare/01..06`;
  - motorul `public/motor.js`, `tipuri-corpuri.js`, `debitare.js`, `nesting.js`, `spec.js`, `rapid.js`;
  - testele de aur din `test/`.
- **Nu** au fost citite: fisierul de configurare cu cheile AI al aplicatiei vechi si datele de productie ale aplicatiei vechi (sunt pe volumul ei de pe Railway).

**Ce e final si ce nu**
- Hotararile PO din 2026-12-10 sunt finale (D-OR-1).
- Restul documentului e propunerea coordonatorului, marcata in `docs/07` „de confirmat de PO”.
- Lipsurile care blocheaza sunt marcate **DECIZIE NECESARA**.

Terminologie (`docs/glosar.md`):
- „firma”, niciodata „atelier”;
- „comanda” doar dupa acceptare;
- in unealta, lucrul firmei se numeste **proiect de ofertare** (in cod `QuotingProject`), ca sa nu se confunde cu cererea clientului (`Request`) sau cu oferta trimisa (`Quote`).

---

## 0. Pe scurt

1. **Motorul.**
   - Motorul vechi devine pachetul `packages/pricing` (`@marketplace/pricing`): copiat neschimbat, cu un API public in engleza si cu tipuri.
   - Testele de aur se muta cu el si trec la ban.
2. **Doua module noi pe server:**
   - `quoting`: proiecte, versiuni inghetate, calcul, documente, import din cerere, trimitere ca oferta, AI;
   - `supplier-catalog`: catalogul comun, administrat din Admin, si catalogul firmei.
3. **Drepturile.**
   - Doua chei noi de abonament: `QUOTING_TOOL` (acces) si `AI_SKETCH_READS` (citiri AI pe luna, cu limita).
   - Platforma nu verifica azi nicio limita si nu numara nimic: contorul si verificarea limitei sunt cod nou.
4. **Legatura cu cererea.**
   - Propunerea: firma importa o cerere intr-un proiect dupa ce a preluat-o (are un loc de preluare activ). E o alegere de produs, nu o regula de vizibilitate (§6.1).
   - Oferta pleaca prin `QuotesService` (cu regulile lui), nu pe langa el.
   - O oferta trimisa poarta un singur pret, campuri structurate, o descriere de cel mult 5000 de caractere si cel mult 5 fisiere. Nu are linii de pret.
5. **Motorul v2 e definit ca date.**
   - Lista de materiale de azi devine setul de retete „v1” al platformei. Cu el, preturile raman identice.
   - Suruburile noi intra intr-un set „v2”, aplicat doar proiectelor noi.

---

## 1. Harta platformei (verificata in cod)

### 1.1 Firme si roluri
- **`Company`.** Campuri: `name`, `cui`, `regComNumber`, `isVatPayer`, `billingEmail`, adresa.
- **`CompanyMember`.**
  - `@@unique([userId])`: un utilizator apartine unei singure firme.
  - Roluri: `OWNER`, `MANAGER`, `EMPLOYEE_TRUSTED`, `EMPLOYEE_MANAGED`.
- **Permisiuni** (`packages/shared/src/company-permissions.ts`): `BILLING_MANAGE`, `MEMBERS_MANAGE`, `COMPANY_PROFILE_EDIT`, `CLAIMS_ASSIGN`, `CLAIMS_CREATE`.
  - OWNER si MANAGER au toate permisiunile.
  - TRUSTED are `CLAIMS_CREATE`.
  - MANAGED nu are niciuna.
- **`CompanyOfferFieldPermission(companyId, role, fieldKey, canEdit)`.** Spune ce camp al ofertei poate edita fiecare rol. `OfferFieldKey` = `PRICE`, `DELIVERY_TERM`, `DELIVERY_DATE`, `WARRANTY`, `DESCRIPTION`.

### 1.2 Abonamente si drepturi
- **Modelele.**
  - `SubscriptionPlan`: `code`, `nameRo` / `nameEn`, `priceRon` Int, `includedCredits`, `marketplaceGatingDelayMin`, `isActive`.
  - `SubscriptionPlanFeature(planId, featureKey, enabled, limitValue Int?)`.
  - `Subscription(status, isTrial, startedAt, expiresAt)`.
- **Cheile.** `packages/shared/src/plan-features.ts` are o singura cheie, `PLAN_FEATURE_KEYS = ['MARKETPLACE_ACCESS']`, plus `PLAN_FEATURE_DEFAULTS`. `resolvePlanFeatures` ignora cheile necunoscute.
- **Serviciul `EntitlementsService`.**
  - Abonamentul activ = `status ACTIVE` si `expiresAt > now`.
  - `has()` verifica doar `enabled`: **`limitValue` nu e citit nicaieri**, iar consumul nu e numarat nicaieri.
- **Garda.** `RequirePlanFeature(key)` + `PlanFeatureGuard` raspund 403 `PLAN_FEATURE_REQUIRED`, dar **nicio ruta de productie nu le foloseste**.
- **Editorul de planuri din Admin.**
  - Pe server, salvarea (`admin.service.ts:554`) parcurge `PLAN_FEATURE_KEYS`, deci accepta o cheie noua, cu `enabled` si `limit`.
  - Interfata (`admin/settings/_components/plans-section.tsx`, `use-pending-ops.ts`) are campul `MARKETPLACE_ACCESS` scris de mana: cheile noi trebuie adaugate acolo (OR-3).
- **Decizia deschisa** `docs/03:453` (E-admin-platform-58): grila de preturi, facturarea recurenta, planul gratuit si ce functii ale uneltei intra in fiecare plan.

### 1.3 Plati
- Stripe Checkout intr-o singura plata, care da 30 de zile (D-L0-1, D-L0-2).
- Facturarea recurenta nu exista; e o decizie deschisa (`docs/03:453`, punctul 2).

### 1.4 Oferte: ce poate purta o oferta trimisa
**`Quote`**
- `claimSlotId` e **obligatoriu**: oferta exista doar pe un loc de preluare, adica dupa ce firma a platit credite.
- Alte campuri: `requestId`, `companyId`, `currency`, `status`, `acceptedVersionId`.

**`QuoteVersion`**
- Pretul: `price` Decimal(12,2), `designFee`, `designIncludes`, `currency` RON/EUR.
- TVA-ul: `vatMode` (`VAT_INCLUDED` / `VAT_EXCLUDED` / `NOT_VAT_PAYER`) si `vatRatePercent`.
- Termenul: `deliveryTermValue` + `deliveryTermUnit` (`WEEKS` / `WORKING_DAYS`), `deliveryDate`.
- Garantia: `warrantyMonths`.
- Ce include: `includesTransport`, `includesAssembly`.
- Textul si valabilitatea: `description`, `validUntil`.
- `QuoteVersionRoomPrice(quoteVersionId, requestRoomId, price)`: suma preturilor pe camere trebuie sa fie egala cu `price`.

**Ce accepta DTO-ul** (`OfferFieldsDto`)
- `price` intre 0,01 si 100.000.000;
- `description` intre 1 si 5000 de caractere;
- `validityDays` cel mult 365;
- `attachmentIds` cel mult 5 (`MAX_ATTACHMENTS_PER_QUOTE`), cu `entity_type = 'QUOTE_VERSION'`;
- `roomPrices` cel mult 50.

**Regulile din `QuotesService`**
- `createQuote`:
  - rolul `EMPLOYEE_MANAGED` nu poate crea oferte;
  - locul de preluare e al firmei si e `ACTIVE`;
  - cererea primeste inca oferte;
  - firma respecta permisiunile pe campuri.
- O versiune noua apare doar asa:
  - `revise`: exista o cerere de modificare a clientului in asteptare;
  - `reoffer`: la expirare, si consuma un loc;
  - `extra`: doar dupa 3 versiuni normale.
- `MAX_QUOTE_VERSIONS = 3`.

**PDF-ul ofertei**
- PDF-ul e generat de platforma (`quote-pdf.service.ts`, puppeteer).
- Cuprinde numele firmei, CUI-ul, nr. de la Registrul Comertului, adresa, pretul, taxa de proiectare, afisarea dubla RON/EUR si descrierea.

**Concluzie: o oferta trimisa nu are linii de pret.** Detaliul pe camere si corpuri poate pleca doar in:
- `roomPrices`;
- descriere;
- un PDF atasat.

### 1.5 Cereri
- **`Request`.**
  - Campuri: buget, adresa, `configuratorState` Json.
  - Relatii: `rooms`, `quotes`, `studioScenes` (`RequestStudioScene`: `name` + `data` Json, desenele din Studio 3D) si `versions` (`RequestVersion`: `version` + `snapshot` Json).
- **`RequestRoom`.**
  - `roomType` (`KITCHEN`, `DRESSING`, `LIVING`, `OFFICE`, `BEDROOM`, `BATHROOM`, `PIECES`, `HALLWAY`, `PANTRY`, `LAUNDRY`, `BALCONY` si 17 tipuri `PIECE_*`);
  - `lengthM` / `widthM` / `heightM` Float (metri);
  - `answers` Json, `flowVersion`, `needsDesignHelp`, `approxLengthM`.
- **`RequestRoomItem`** (tabelul `request_items`): `name`, `material` (enum `Material`), `systems[]` (`ItemSystem`), `description`, `quantity`.
- **`Attachment`** e generic: `entity_type` / `entity_id`, fara cheie straina.
  - Cererile folosesc `entity_type = 'REQUEST'`.
  - Starile: `PENDING_UPLOAD` / `PENDING_SCAN` / `SAFE` / `BLOCKED`.
- **`answers.config3d` exista doar la piesele ghidate** (`PIECE_*`, `pieceConfig3dSchema(kind)`).
- **Bucatariile** (flow-urile `kitchen.v4` / `v5`) nu au `config3d`. Dau:
  - laturile A / B / C;
  - inaltimea pana la tavan;
  - corpurile suspendate;
  - chiuveta, frigiderul, electrocasnicele;
  - si articole cu materialul fronturilor pe zone: `frontMaterialBase`, `frontMaterialWall`, `frontMaterialIsland`, plus `openingSystemsBase`.
  - Materialele pe zone se potrivesc direct cu zonele jos / sus ale motorului v2.

### 1.6 Fisiere si cursul EUR
- **Fisierele.**
  - `StorageService` emite adrese presemnate. Pentru fisierele generate pe server are si `putObject` si `getObjectBytes`.
  - `UploadsService.presign(entityType, entityId, input, maxCount)` e generic: 25 MB pe fisier, numarul maxim dat de apelant.
- **Cursul EUR.** Pe aceasta ramura exista doar `system_settings.eur_ron_rate`, introdus manual (implicit 5,2).
  - Modulul `exchange-rate` (cursul BNR zilnic, `eur_ron_rate_date`) e scris, dar **necomis**, pe ramura locala `claude/curs-bnr-admin-2026-12-10`.
  - Pe acea ramura, `docs/07` are deja D-E15-1…3.

### 1.7 Constructorul 3D `piece3d`: se poate refolosi pentru corpuri?
- **Ce este.** Codul e in `packages/shared/src/questionnaire/piece3d/` (~4800 de linii).
  - Configuratorul e pe coloane si zone, in metri.
  - Constantele sunt fixe: `PANEL_T 0.018`, `FRONT_GAP 0.004`, `BACK_T 0.008`.
  - `finish` e o paleta vizuala, nu un material din catalog.
  - Tipurile de piese: dulap, biblioteca, comoda etc.
  - Nu stie corpuri de bucatarie, colturi, blaturi sau asezarea pe pereti.
- **Ce se refoloseste:**
  - **contractul `Panel3d`** (`role`, `x/y/z`, `w/h/d`, `hinge`, `motion`);
  - **primitivele de randare** din frontend: `createShowroomBatches(panels)`, `ShowroomBatches`, `ShowroomPanel`;
  - **Studio 3D**, pentru camera (pereti, goluri, coliziuni).
- **Ce nu se refoloseste:**
  - `piece-canvas.tsx` primeste `(kind, config)` si cheama singur `buildPanels`;
  - generatorul `buildPanels`.
- **Ce trebuie adaugat:**
  - primitivele primesc azi un singur `FinishSpec` pentru toate panourile. Motorul v2 are nevoie de un material pe panou: `materialId`, cu culoare, textura si luciu din catalog.
- **Concluzie:** nu scriem un al doilea configurator de piese. Scriem un al doilea **generator** de `Panel3d` (`layoutCorp`, din motor), randat cu aceleasi primitive.

### 1.8 Rute si limbi
- **`/company` nu e panoul firmei.** E doar formularul de profil si inscriere (`app/[locale]/company/page.tsx`).
- **Spatiul firmei** (`app-header.tsx`, `NAV_BY_ROLE.COMPANY_USER`): `/dashboard`, `/marketplace`, `/marketplace/claims`, `/marketplace/messages`, `/marketplace/wallet`, `/company`.
- **Admin:** `/admin/{audit, calendar, companies, contact-detections, disputes, inspiration, jobs, payments, requests, settings, sizing, users, withdrawals}`.
- **Limbile.** next-intl, cu `messages/ro.json` + `en.json` (40 de spatii de nume) si fusul orar `Europe/Bucharest`. Rutele stau sub `app/[locale]/`.

### 1.9 Verificarea PLAN-v3 §1.2

| Afirmatia din plan | Verdict | Ce e de fapt |
|---|---|---|
| `E:\Cozy Fable` este proiectul Cozyhome.ro | corect | `cozyhome.ro` ruleaza din acest depozit. |
| Panoul firmei este `/company` | **gresit** | `/company` e doar profilul. Spatiul firmei e `/dashboard` + `/marketplace/*`. |
| Plati Stripe (Checkout); facturarea recurenta nu e facuta, decizie deschisa | corect | O singura plata = 30 de zile; recurenta = `docs/03:453`, punctul 2. |
| `SubscriptionPlanFeature.limit_value` e „un loc pregatit pentru limite” | **incomplet** | Coloana exista si se editeaza din Admin, dar nu o citeste nimeni. Nu exista contor de consum. |
| `PlanFeatureGuard` in `entitlements` | corect, dar nefolosit | Garda exista; nicio ruta de productie nu o foloseste. |
| „Intr-un test apare deja `AI_READS`” | **inselator** | Apare doar ca exemplu de cheie necunoscuta, care trebuie ignorata (`entitlements.service.spec.ts:101`, `plan-features.test.ts:16`). Nu e o functie pregatita. |
| `Request` „cu configuratie 3D” | **partial** | `config3d` exista doar la piesele ghidate `PIECE_*`. Bucatariile au materiale pe zone, laturi si electrocasnice. Atasamentele sunt generice, fara cheie straina. |
| `Quote` + `QuoteVersion` (oferta cu versiuni) | corect, cu limite | Cere un loc de preluare activ (credite platite), are cel mult 3 versiuni, iar o versiune noua apare doar la cerere de modificare, la expirare sau ca extra. Nu are linii de pret; PDF-ul e al platformei. |
| Cursul BNR: modulul `exchange-rate` | **gresit pentru `main`** | Modulul exista doar necomis, pe o ramura locala. Pe `main` cursul e introdus manual. |
| three 0.169, React Three Fiber 9, drei 10 | corect | |
| RO + EN cu next-intl | corect | Fisiere unice `ro.json` / `en.json`. |
| AI in backend: nimic | corect | Nicio biblioteca AI in dependintele backend-ului. |

---

## 2. Module noi

### 2.1 Pachetul motorului: `packages/pricing` (`@marketplace/pricing`)
- **Fara interfata si fara I/O.** Motorul vechi nu atinge `document`, `window` sau `localStorage` (verificat cu grep).
- **Contine:**
  - motorul de calcul;
  - tipurile de corp;
  - lista de debitare;
  - planul de taiere;
  - contractul FurnitureSpec;
  - functiile de lucru rapid: serii, sabloane, estimare pe metru;
  - in OR-2: retetele, rolurile si `layoutCorp`.
- **Il folosesc** backend-ul (calculul de referinta la inghetare si trimitere) si frontend-ul (calculul pe loc in editor).
- Detaliile sunt in §10.

### 2.2 Backend: `apps/backend/src/modules/quoting`
- **`QuotingProjectsService`:**
  - proiecte (ciorna cu revizie si stergere logica);
  - versiuni inghetate;
  - numerotarea pe firma.
- **`QuotingCalculationService`:**
  - construieste catalogul rezolvat al firmei (§3.2);
  - cheama `@marketplace/pricing`;
  - scrie fotografia de pret (price snapshot).
- **`QuotingImportService`:** importa din `Request` (§6).
- **`QuotingSendService`:** trimite o versiune ca `Quote` / `QuoteVersion`, prin `QuotesService` (§7).
- **`QuotingDocumentsService`:**
  - oferta PDF pentru clientul din afara platformei;
  - lista de debitare (CSV);
  - planul de taiere;
  - etichetele;
  - necesarul pe furnizor: cu preturile de achizitie pentru cine are `QUOTING_COSTS_VIEW` (dupa setarea firmei, D-OR-26), altfel doar cantitatile si codurile (D-OR-26 (b)).
  - In modul doar citire (abonament expirat, D-OR-12; plan fara `QUOTING_TOOL`, D-OR-16 — hotarat de PO pe 2026-12-12): documentele generate deja se descarca, iar cele noi se genereaza doar din versiunile inghetate (D-OR-27); din ciorna, nimic.
  - Cel mult 50 de fisiere pe proiect (schite, poze si documente impreuna); regenerarea aceluiasi tip din aceeasi versiune inlocuieste fisierul vechi (D-OR-28).
  - Fisierele se genereaza pe server, se urca prin `StorageService.putObject` si se descarca prin adresa presemnata (invarianta 3.4).
- **`QuotingTemplatesService`:** sabloane de camera.
- **`QuotingAiService`** (OR-5, livrat 2026-12-13; `apps/backend/src/modules/quoting/ai/`): citirea schitei si propunerea din cerere, doar cu Claude (D-OR-8), cu cheia platformei (`ANTHROPIC_API_KEY`, doar pe server) si cu limita lunara `AI_SKETCH_READS` din plan.
  - **Rutele** (`QuotingAiController`, lista in `test/quoting-ai-routes.ts`; garzile uneltei, orice membru cu `QUOTING_USE`):
    - `GET /quoting/ai/usage` — citirile lunii, limita, daca cheia e pusa si daca pozele clientului pot pleca;
    - `GET|POST|DELETE /quoting/projects/:id/sketches…` — schitele firmei: atasamente `QUOTING_PROJECT` fara rand in `quoting_documents`, presign → PUT → confirm → scanare (continutul trebuie sa fie imaginea declarata); numarate cu documentele (50, D-OR-28);
    - `POST /quoting/ai/sketch-reads` — citeste 1–5 schite SAFE ale proiectului + mentiunile firmei;
    - `POST /quoting/ai/request-proposals` — propunerea din raspunsurile cererii preluate, pe camerele alese (bucatariile fara `kitchen3d`, camerele fara piese 3D);
    - `POST /quoting/ai/imports` — „Adauga”: corpurile bifate intra in proiect (al schitei sau al preluarii, creat la primul import, ca OR-5a).
  - **Ordinea unei citiri:** fara cheie → 503 `AI_PROVIDER_UNAVAILABLE` (`NOT_CONFIGURED`) fara consum; consum atomic (`EntitlementsService.consume`), la limita 403 `PLAN_LIMIT_REACHED` fara apel si un eveniment `REFUSED_LIMIT`; apelul in afara tranzactiilor (stream, `max_tokens` 64000, gandire adaptiva, iesire structurata cu schema JSON); refuzul, raspunsul taiat, raspunsul care nu trece zod, eroarea furnizorului sau o imagine stricata → restituire o singura data pe luna rezervata, eveniment `FAILED`, 503 cu motivul; succesul → eveniment `SUCCEEDED` (id-uri, tokeni, durata) si `quoting.ai_read.completed` doar catre cel care a cerut.
  - **Actualizare 2026-12-30 (D-OR-41):** la limita lunii se iau intai mesajele AI cumparate de firma; 403 `PLAN_LIMIT_REACHED` vine abia cand nu ajung nici ele. Restituirea pune inapoi ce s-a luat, de unde s-a luat. Un apel are cel mult 280 s (sub taietura de 330 s a site-ului); peste ele, 503 cu motivul `TIMEOUT` si restituire. Evenimentul `SUCCEEDED` se scrie abia cand raspunsul e gata de trimis. La fel in chatul 3D, unde orice eroare dupa raspunsul AI-ului restituie. Ordinea intreaga: `docs/24` §4.2 si §5.
  - **Ce nu se pastreaza:** nici textul trimis, nici imaginile, nici raspunsul brut. Propunerea validata se intoarce firmei semnata (HMAC peste firma, citire, ora, tinta, raspuns si indiciile mentiunii; cheia derivata din secretul JWT), valabila 24 h; `ai_usage_events` are doar id-urile atasamentelor. Rutele de citire folosesc `@Idempotent({ keepResponse: false })`: raspunsul nu ramane nici in `idempotency_keys` (o reluare cu aceeasi cheie = 409; interfata trimite o cheie noua la fiecare citire).
  - **Materialele pe zone:** schema cere categoria (PAL / MDF / MDF vopsit / infoliat / furniruit / lemn masiv / sticla / alt) si id-ul din lista catalogului firmei pentru corp, fronturi jos / sus / coloane si blat, plus suprascrieri pe corp si pe un front anume. Mentiunile firmei sunt citite si determinist (`readMaterialNote` din shared): cand spun o categorie pentru o zona, ea castiga peste ce a citit modelul. Un id necunoscut nu se scrie; o categorie fara articol in catalog primeste semnul „alege materialul”. Corpul cu carcasa proprie primeste explicit si frontul zonei (motorul ar copia altfel carcasa pe front).
  - **Pe corp raman:** `sursa` cu cheia `ai:<citire>:<camera>-<perete>-<corp>`, lotul, semnele („propunerea AI” + cele de verificat), peretele si ordinea, observatia si increderea modelului; in nota proiectului: descrierea, ipotezele si intrebarile pentru client (o data pe citire). Anularea lotului e cea din OR-5a; randurile `ai:` nu devin niciodata „disparute” / „schimbate in cerere”.
  - **Date personale (D-OR-13):** la Claude pleaca schitele firmei si mentiunile ei (mascate); din cerere descrierea cererii si raspunsurile camerelor alese, cu piesele lor (fara cheile de contact / adresa / fisiere / 3D, pe cuvinte intregi ale cheii; telefoanele, e-mailurile si linkurile din texte mascate; fara id-uri de fisiere; numele si adresa scrise liber de client nu sunt detectate de mascare); pozele camerelor alese doar cu `quoting_ai_client_photos_enabled` pornit in Admin (oprit din oficiu), citit la fiecare apel. Modelul se alege in Admin (`quoting_ai_model`: Opus 5.5 / Sonnet 5.5 / Fable 5.2).

### 2.3 Backend: `apps/backend/src/modules/supplier-catalog`
- **Admin:** articolele comune, rolurile si retetele implicite ale platformei; import si export.
  - Cine actualizeaza preturile comune si cat de des = **DECIZIE NECESARA** (D-OR-10).
  - Pana la decizie, regula din PLAN §4 („pretul firmei bate pretul de lista”) face ca preturile vechi din catalogul comun sa nu schimbe ofertele firmelor care si-au pus preturile lor.
- **Firma:**
  - bifeaza ce foloseste din catalogul comun;
  - isi pune preturile si articolele proprii;
  - alege articolul implicit pe fiecare rol;
  - poate suprascrie retete;
  - import si export.

### 2.4 Module existente care se schimba
- **`entitlements`:**
  - cheile noi;
  - `assertLimit` / `consume` cu contor lunar atomic (§3.11);
  - `PlanFeatureGuard` pus pe rutele `quoting`.
- **`quotes`:**
  - fara schimbari de tabel;
  - `QuotingSendService` cheama metodele existente;
  - PDF-ul ofertei poate primi o sectiune „Detaliu pe camere” din versiunea inghetata (OR-6).
- **`uploads`:** tipuri noi de entitate `QUOTING_PROJECT` si `CATALOG_ITEM` (§3.12).
- **`packages/shared`:** cheile de abonament, permisiunile noi si codurile de eroare noi (§11).

---

## 3. Tabele noi (propunere)

Reguli (`prisma-migration`):
- nume `snake_case`;
- banii in `NUMERIC`, niciodata `FLOAT`;
- datele in `TIMESTAMPTZ`;
- PII cu `deleted_at` + `anonymized_at`;
- coloanele de tip fotografie se scriu o singura data;
- index pe cheile straine folosite in filtre.

Numele finale intra in `docs/04` in OR-3, nu acum. Forma datelor (roluri, retete, versiuni inghetate, legatura cu oferta) e propunerea D-OR-6.

Enum-uri noi:
- `catalog_item_group`: `SHEET`, `MDF_FINISHED`, `GLASS`, `EDGE_BAND`, `WORKTOP`, `HARDWARE`, `CONSUMABLE`, `SERVICE`;
- `catalog_item_unit`: `SHEET`, `M2`, `ML`, `PIECE`, `SET`, `BAR`;
- `catalog_price_status`: `LIST`, `ESTIMATED` (adica „de verificat”), `CONFIRMED`;
- `quoting_project_status`: `DRAFT`, `SENT`, `ARCHIVED`;
- `ai_usage_status`: `SUCCEEDED`, `FAILED`, `REFUSED_LIMIT`.

### 3.1 `catalog_roles`: rolurile
| coloana | tip | note |
|---|---|---|
| id | uuid | |
| code | text | de ex. `HINGE`, `HINGE_PLATE`, `EURO_SCREW`, `HANDLE`, `M4_SCREW`, `DRAWER_BALL_SLIDE`, `LEG` (lista in §9.2) |
| company_id | uuid null | NULL = rolul platformei; altfel, rol propriu al firmei |
| group | `catalog_item_group` | |
| name_ro, name_en | text | |
| default_unit | `catalog_item_unit` | |
| is_active | bool | |

Unic pe `(company_id, code)`; `code` e unic si intre rolurile platformei.

### 3.2 `supplier_catalog_items`: catalogul comun (scris doar de admin)
| coloana | tip | note |
|---|---|---|
| id | uuid | |
| role_code | text | rolul din `catalog_roles` |
| group | `catalog_item_group` | |
| supplier_name | text | de ex. Egger, Kronospan, Häfele, Blum |
| supplier_code | text | codul furnizorului |
| name_ro, name_en | text | |
| unit | `catalog_item_unit` | |
| list_price | NUMERIC(12,4) | pretul de lista |
| currency | `QuoteCurrency` (RON/EUR) | |
| attributes | jsonb | validat cu zod in `@marketplace/pricing`, pe grupa (vezi lista de sub tabel) |
| color_hex | text null | culoarea decorului |
| texture_attachment_id | uuid null | mostra; `attachments` cu tipul `CATALOG_ITEM` |
| gloss | text null | `MATTE` / `SATIN` / `GLOSS` |
| grain | text null | `NONE` / `LENGTH` / `WIDTH` |
| price_status | `catalog_price_status` | |
| price_updated_at | timestamptz | pentru avertizarea de pret vechi |
| is_active | bool | |
| created_at, updated_at | timestamptz | |

Ce poate tine `attributes`, pe grupa:
- placi: `widthMm`, `heightMm`, `thicknessMm`;
- blaturi: `sheetLengthMm` (0 = se vinde la ml), `backsplashPricePerMl` si `backsplashCurrency`;
- articole cu lungimi: `variants` = `[{lengthMm, code, price, currency}]`.

**Moneda fiecarui pret (runda 2 a review-ului OR-3).** Pretul unei variante, al contrablatului si pretul firmei pe o varianta (§3.3) poarta moneda in care a fost scris (`currency` / `backsplashCurrency`). Cine scrie randul (Admin, firma, importul CSV, migrarea) completeaza moneda lipsa cu moneda in care a scris pretul: la un articol, moneda articolului de dupa scriere pentru ce trimite acum; la o schimbare de moneda fara atribute in cerere (sau din CSV, care nu poarta variantele), preturile pastrate primesc moneda de dinainte. Motorul converteste fiecare pret din moneda lui in moneda efectiva a articolului, la cursul platformei. Un rand scris inainte (fara moneda) se citeste in moneda articolului, ca pana acum. Asa, schimbarea monedei unui articol nu mai redenumeste in tacere variantele si contrablatul (un pret de 120 lei citit drept 120 EUR).

Unic pe `(supplier_name, supplier_code)` cand codul exista.

### 3.3 `company_catalog_selections`: ce foloseste firma din catalogul comun
| coloana | tip | note |
|---|---|---|
| company_id, supplier_item_id | uuid | unic pe pereche |
| is_active | bool | |
| price_override | NUMERIC(12,4) null | pretul firmei bate pretul de lista |
| currency_override | RON/EUR null | |
| variant_price_overrides | jsonb null | `[{lengthMm, price, currency}]`; moneda lipsa = moneda efectiva (a pretului firmei, altfel a listei) |
| price_status | `catalog_price_status` null | „de verificat” pana confirma firma |
| price_updated_at | timestamptz null | |

### 3.4 `company_catalog_items`: articolele proprii ale firmei
- Aceleasi coloane ca la `supplier_catalog_items`, plus `company_id` si `archived_at`.
- Nu se sterg fizic: ciornele le pot referi, iar versiunile au fotografia lor.

### 3.5 `company_role_defaults`: articolul implicit pe rol
| coloana | tip | note |
|---|---|---|
| company_id, role_code | | unic pe pereche |
| supplier_item_id | uuid null | |
| company_item_id | uuid null | CHECK: exact unul dintre cele doua e completat |

Inlocuieste regulile „primul articol activ din lista” (§9.3).

### 3.6 `quantity_recipes`: retetele (rol → componente)
| coloana | tip | note |
|---|---|---|
| id | uuid | |
| company_id | uuid null | NULL = reteta platformei; a firmei, cu acelasi `code`, o suprascrie |
| code | text | de ex. `HINGE.standard`, `DRAWER.ball_slide`, `CABINET.joinery_minifix` |
| applies_to | text | rolul sau elementul care declanseaza reteta (§9.4) |
| recipe_set | text | `v1` = lista de materiale de azi; `v2` = cu suruburile noi |
| lines | jsonb | `RecipeLine[]` (§9.4), validat cu zod |
| schema_version | int | |
| is_active | bool | |

Unic pe `(company_id, code, recipe_set)`.

### 3.7 `company_pricing_rules`: regulile firmei
| coloana | tip | note |
|---|---|---|
| company_id | uuid | cheie primara |
| simple | jsonb | pagina „Preturi si procente”, ≈ 10 cifre (§9.11) |
| advanced | jsonb | regulile tehnice: grosimi, rosturi, joc, balamale pe inaltime, ore pe tip de corp |
| labour | jsonb | manopera A si B, plus modul care intra in pret (§9.7–9.8) |
| installation_transport | jsonb | §9.9 |
| document | jsonb | prefixul numerotarii, valabilitatea, conditiile, avansul, antetul pentru documentele din afara platformei |
| production | jsonb | regulile de gaurire (`docs/23` §4): doar ce difera de valorile implicite; nu intra in pret |
| schema_version | int | |
| updated_by_user_id | uuid | |
| updated_at | timestamptz | |

Procentele se pastreaza peste tot ca fractii (de ex. 0,25 pentru 25 %) si se afiseaza ca procente. Aplicatia veche le amesteca (§8.2).

Implicitele unui proiect nou (OR-4 2c): la crearea proiectului, serverul scrie in ajustarile ciornei montajul (`installation_transport.install`, cu `montajActiv: false`), transportul (`installation_transport.transport`, daca e peste 0) si discountul (`simple.defaultDiscount` `{tip: procent | valoare, value}`, daca e peste 0), doar acolo unde ciorna trimisa nu are deja cheile lor. Procentul montajului e fractie in reguli si procent intreg in ajustari (motorul imparte la 100): 0,075 devine 7,5. Motorul si testele de aur nu se schimba (motorul nu citeste `defaultDiscount`); proiectele existente nu primesc nimic. `installation_transport.transportPerKm` ramane stocat, dar nu se foloseste si nu apare pe pagina (nu exista distanta in proiect).

### 3.8 `quoting_projects`: proiectele de ofertare
| coloana | tip | note |
|---|---|---|
| id | uuid | |
| company_id | uuid | index |
| number | text | de ex. `OF-YYYY-NNNN`; unic pe `(company_id, number)` |
| legacy_number | text null | numarul din aplicatia veche |
| title | text | |
| status | `quoting_project_status` | |
| request_id | uuid null | cererea din care a fost importat; index |
| claim_slot_id | uuid null | locul de preluare folosit la import si trimitere |
| source_request_version | int null | versiunea cererii la import (vezi lista de sub tabel) |
| ~~client_name, client_email, client_phone, client_address_text~~ | — | **scoase in sprintul 18b (D-OR-37)**: pe platforma nu stau date despre clientii din afara platformei; clientul unei cereri se vede doar pe fisa preluarii |
| legacy_status | text null | doar proiecte migrate: `trimisa` / `acceptata` / `refuzata` din aplicatia veche (CHECK; D-OR-17) |
| legacy_total | numeric(12,2) null | doar proiecte migrate: totalul salvat in aplicatia veche |
| draft | jsonb | ciorna editabila (camere, corpuri, extra, ajustari, note); se salveaza automat |
| draft_revision | int | blocare optimista: `If-Match` la salvare |
| recipe_set | text | `v1` sau `v2` (§9.10) |
| created_by_user_id | uuid | |
| created_at, updated_at | timestamptz | |
| deleted_at | timestamptz null | stergere logica (`anonymized_at` scos in 18b: proiectul nu mai tine date personale prin constructie) |

Note:
- `source_request_version` vine din `request_versions.version` si arata daca cererea s-a schimbat dupa import.
- Pentru proiectele legate de o cerere, datele de contact ale clientului **nu se copiaza** (§6.3).
- OR-5a: cel mult un proiect viu pe loc de preluare — index unic partial `quoting_projects_one_live_per_claim_slot` pe `claim_slot_id` unde `claim_slot_id IS NOT NULL AND deleted_at IS NULL` (doar in SQL; Prisma nu stie indexuri partiale). Primul import creeaza proiectul preluarii; urmatoarele il gasesc.

### 3.8.1 `quoting_import_sources`: piesele din cerere intrate in proiect (OR-5a)
| coloana | tip | note |
|---|---|---|
| id | uuid | |
| project_id | uuid | FK spre `quoting_projects`, ON DELETE CASCADE |
| source_key | text | `room:<RequestRoom.id>` (id-ul camerei cererii ramane la editarea cererii); unic pe `(project_id, source_key)` |
| request_version | int null | versiunea cererii la ultimul import al piesei |
| fingerprint | text | amprenta datelor piesei (16 hex, FNV-1a peste `roomType` + `config3d` / `kitchen3d` / material / numar / `liftUpDoors` / materialul fronturilor bucatariei — `frontMaterialBase`, `frontMaterialWall`, `separateFrontMaterials` —, fara text liber) |
| batch_id | uuid | lotul ultimului import al piesei (anularea scoate lotul); index `(project_id, batch_id)` |
| status | `quoting_import_source_status` | `ADDED` / `REMOVED` (import anulat) |
| cabinet_ids | text[] | id-urile corpurilor scrise de ultimul import (si ale partilor sterse de firma, ca o actualizare sa nu le readuca) |
| previous_state | jsonb null | starea piesei inainte de ultima actualizare (corpurile cu alegerile firmei, lotul, amprenta, versiunea, momentul importului, peretii dati camerei), ca stiva de cel mult 5 niveluri; anularea lotului reface nivelul de sus; nu iese niciodata din server |
| created_at, updated_at | timestamptz | |

Corpurile importate poarta in ciorna `sursa` `{cheie, lot, parte, semne?, pozitie?, culoare?}` (schema `importSourceSchema` din shared). Fara date personale: doar id-ul camerei cererii si semnele. Duplicarea unui corp nu copiaza `sursa`; seria si sabloanele nu o au.

### 3.9 `quoting_project_versions`: versiunile inghetate (nu se modifica)
| coloana | tip | note |
|---|---|---|
| id | uuid | |
| project_id | uuid | |
| version_no | int | unic pe `(project_id, version_no)` |
| data | jsonb | datele proiectului in momentul salvarii |
| price_snapshot | jsonb | vezi lista de sub tabel |
| result | jsonb | iesirea motorului: linii pe corp si camera, necesar, ore A si B, avertizari |
| engine_version | text | versiunea pachetului `@marketplace/pricing` |
| cost_total, products_total, net_total, vat_total, final_total | NUMERIC(12,2) | |
| currency | RON/EUR | |
| eur_ron_rate | NUMERIC(10,4) | |
| eur_ron_rate_date | date null | |
| labour_mode_priced | text | `A` / `B` |
| created_by_user_id | uuid | |
| created_at | timestamptz | |

`price_snapshot` contine:
- articolele folosite: id, nume, cod, pret efectiv, moneda, unitate, `price_status`;
- regulile si retetele aplicate;
- cursul si TVA-ul;
- regulile de gaurire ale firmei, complete (`production`, `docs/23`);
- `arrangement`: cu ce reguli stau usile, sertarele si balamalele in corp (`docs/23` §2.2). Versiunile fara el se deseneaza cum au fost trimise.

Nicio coloana nu se actualizeaza dupa scriere (eventual un trigger `BEFORE UPDATE`, ca la `audit_logs`).

### 3.9.1 `quoting_documents`: documentele generate (OR-4 2b)
- Un document = o versiune inghetata + un fel; fisierul e un atasament `QUOTING_PROJECT` (SAFE), cheia `quoting_project/{projectId}/{attachmentId}/{filename}`, dat doar prin adresa presemnata. Unic pe `(version_id, kind)`: regenerarea inlocuieste atasamentul (fisierul vechi se sterge dupa commit). Generarea si numararea locurilor (cel mult 50 de atasamente pe proiect, D-OR-28) se fac sub `FOR UPDATE` pe proiect si sub lacatul consultativ `QUOTING_PROJECT:{id}`. Azi documentele sunt singurele atasamente `QUOTING_PROJECT`; incarcarea schitelor si pozelor (OR-5) trebuie sa ia acelasi lacat si sa numere la fel.
- Serviciul: `QuotingDocumentsService` (`modules/quoting/documents`); paginile HTML sunt functii pure (`quoting-documents.html.ts`), PDF-ul prin Chrome (`PdfBrowserHolder`, JavaScript oprit, A4), cu fontul Inter (OFL, latin + latin-ext) incorporat, deci ș, ț, ă, î, â apar la fel pe orice masina.
- Ce se ia din versiune: sumele ofertei vin din `result` (totalul = `final_total`, nu se recalculeaza); lista de debitare, planul de taiere, etichetele si necesarul se recalculeaza din `data` + `price_snapshot`, in ziua versiunii (ora Bucurestiului), cu aceleasi functii ca motorul (`debitare.js` / `nesting.js` portate in `packages/pricing`, fara schimbari de pret).
- Ce se ia la generare: numele firmei (din firma), sloganul, contactul, valabilitatea, procentul de avans si conditiile din sectiunea `document` a regulilor curente ale firmei (`price_snapshot` nu le contine); valabilitatea se numara de la ziua versiunii. Deci o oferta refacuta dupa schimbarea avansului are acelasi total, dar alt avans / rest de plata (abatere de la „aceleasi cifre”, voita: sectiunea document nu se ingheata). Conditiile pierd doar frazele despre avans, termenul de executie si valabilitatea ofertei (calculate pe document); randurile raman. Aceleasi date le primeste si modul de prezentare (`GET /quoting/document-header`).
- Oferta PDF e pentru client: doar preturile de vanzare (fara cost, manopera, ore, avertizari). Necesarul pe furnizor are doua feluri: fara preturi (cantitati si coduri, pentru oricine) si cu preturi de achizitie (`with_costs`, doar `QUOTING_COSTS_VIEW`, D-OR-26). CSV-urile: UTF-8 cu BOM, separator `;`, CRLF; o celula care incepe cu `= + - @` primeste un apostrof (formula).

### 3.10 `quoting_project_sends`: legatura cu oferta trimisa
| coloana | tip | note |
|---|---|---|
| id | uuid | |
| project_version_id | uuid | unic |
| quote_id | uuid | |
| quote_version_id | uuid | unic |
| sent_by_user_id | uuid | |
| sent_at | timestamptz | |

Tabelele ofertelor (`quotes`, `quote_versions`) raman neschimbate.

### 3.11 Numerotare, sabloane, consum
- **`quoting_number_counters`** `(company_id, year, last_value)`, cu cheia primara `(company_id, year)`.
  - Incrementul se face in tranzactie: `INSERT … ON CONFLICT DO UPDATE … RETURNING`.
  - Prefixul vine din `company_pricing_rules.document`; implicit `OF-`, ca azi.
- **`quoting_templates`**: `company_id`, `name`, `room_type`, `room_options` jsonb, `cabinets` jsonb (fara materiale, ca azi), `created_by_user_id`, `created_at`, `archived_at`. Cel mult 100 pe firma, ca azi.
- **`company_feature_usage`** `(company_id, feature_key, period_start date, used_count int, updated_at)`, cu cheia primara `(company_id, feature_key, period_start)`.
  - `period_start` = prima zi a lunii calendaristice, la ora Bucurestiului (invarianta 3.3).
  - Consumul e atomic: `INSERT … ON CONFLICT DO UPDATE SET used_count = used_count + 1 WHERE company_feature_usage.used_count < :limit RETURNING used_count`.
  - Fara rand intors → 403 `PLAN_LIMIT_REACHED`.
  - Citirea se rezerva inainte de apelul AI. Daca furnizorul AI nu raspunde, citirea se restituie (decrement) si se scrie `ai_usage_events.status = FAILED`.
- **`company_ai_wallets`** `(company_id, balance, updated_at)` si **`ai_message_transactions`** (2026-12-30, D-OR-41): soldul de mesaje AI cumparate si registrul lui.
  - Se folosesc doar cand consumul lunar de mai sus nu intoarce niciun rand: un sold pentru amandoua functiile AI, 1 mesaj la chatul 3D, `ai_sketch_read_messages` (3) la o citire.
  - 403 `PLAN_LIMIT_REACHED` vine abia cand nu ajunge nici soldul. Coloanele: `docs/04`; regulile si ordinea: `docs/24`.
- **`ai_usage_events`**:
  - `company_id`, `user_id`, `feature_key`, `project_id` null, `request_id` null;
  - `provider`, `model`, `status`, `input_tokens`, `output_tokens`, `duration_ms`, `created_at`.
  - **Nu** se pastreaza textul trimis, imaginile sau raspunsul brut: doar id-urile atasamentelor.

### 3.12 Atasamente
- **`QUOTING_PROJECT`:** schite, poze si documentele generate ale proiectului: cel mult 50 pe proiect, numarate impreuna; regenerarea unui document de acelasi tip din aceeasi versiune il inlocuieste pe cel vechi (D-OR-28, confirmata de PO 2026-12-12; se implementeaza cu documentele).
- **`CATALOG_ITEM`:** mostrele de decor, urcate de admin sau de firma.
- Cererea si atasamentele ei **nu se copiaza**; proiectul le refera dupa id (§6).

---

## 4. Chei noi de abonament si permisiuni

### 4.1 Cheile
| cheie | tip | implicit | verificare |
|---|---|---|---|
| `QUOTING_TOOL` | acces | `enabled: false` | `@RequirePlanFeature('QUOTING_TOOL')` pe toate rutele `/quoting/*` |
| `AI_SKETCH_READS` | contorizat lunar | `enabled: false`, `limit: 0` | `EntitlementsService.consume(companyId, 'AI_SKETCH_READS')` inainte de fiecare citire AI |
| `AI_3D_CHAT` (PL-1) | contorizat lunar, separat de citiri (D-OR-8 punctul 3) | `enabled: false`, `limit: 0` | `EntitlementsService.consume(companyId, 'AI_3D_CHAT')` inainte de fiecare raspuns AI in chatul 3D (OR-7c); un raspuns esuat la furnizor se restituie |
| `PORTFOLIO_INSPIRATION` (PL-1) | acces | `enabled: false` | portofoliul firmei in Caietul de idei (PL-3) |
| `BRANDED_REQUEST_FORM` (PL-1) | acces | `enabled: false` | formularul de cerere cu brandul firmei (PL-3) |

- **Regula pentru cheile contorizate:**
  - `limit_value` e obligatoriu (≥ 0); NULL e refuzat la salvare in Admin;
  - `enabled: false` = nicio citire; `limit 0` = nicio citire din abonament, dar cu functia pornita merg mesajele AI cumparate (D-OR-41, 2026-12-30).
- **Ce plan include unealta si cate citiri pe luna** (D-OR-8 / D-OR-30, hotarate de PO pe 2026-12-12): Gold (10 citiri pe luna) si Platinum (50); Silver nu are unealta; limitele se modifica din Admin; chatul 3D are o cheie separata. **Implementat in PL-1 (2026-12-13):** grila de pornire (seed, doar pe o baza noua): Silver 899 lei (marketplace), Gold 1.499 lei (+ Ofertare, 10 citiri, 30 de raspunsuri in chatul 3D), Platinum 2.999 lei (+ 50 de citiri, 150 de raspunsuri, portofoliul, formularul cu brandul); creditele incluse neschimbate (15 / 50 / 120). Toate se schimba din Admin → Setari → Planuri (jurnal `PLAN_UPDATED`). Garzile citesc planul la fiecare cerere, deci o limita noua se aplica imediat. „Ce plan deblocheaza o cheie” = `cheapestPlanWithFeature` (`packages/shared`): cel mai ieftin plan activ, cu pret > 0, care are cheia pornita (la cele contorizate si cu limita > 0); textul „Disponibil cu {plan}” (`components/billing/available-with-plan.tsx`) apare pe ecranul Ofertare fara unealta, pe banda doar-citire „plan fara Ofertare” si la abonamentul curent din Portofel.
- **Abonament expirat** (D-OR-12, hotarata de PO 2026-12-10):
  - proiectele raman vizibile si se pot exporta;
  - editarea, versiunile noi, trimiterea si AI-ul se blocheaza;
  - documentele (D-OR-27, confirmata de PO 2026-12-12): cele generate deja se descarca; documente noi se genereaza doar din versiunile inghetate inainte de expirare; din ciorna curenta nimic pana la reinnoire.
- **Plan activ fara `QUOTING_TOOL`** (D-OR-16): aceeasi regula a documentelor (D-OR-27, hotarata si pentru D-OR-16 de PO pe 2026-12-12: „Da, la fel ca la expirare (Recommended)”).

### 4.2 Permisiuni noi in firma (in `COMPANY_PERMISSIONS`)
| permisiune | OWNER | MANAGER | TRUSTED | MANAGED |
|---|---|---|---|---|
| `QUOTING_USE` (proiecte, editor) | da | da | da | da |
| `QUOTING_CATALOG_MANAGE` (catalog, reguli, retete) | da | da | nu | nu |
| `QUOTING_COSTS_VIEW` (preturi de cost, adaosuri, marja) | da | da | da | setarea firmei, implicit da (D-OR-26) |

- Valorile: D-OR-7 (confirmata de PO 2026-12-10), modificata de D-OR-26 (confirmata de PO 2026-12-12): pentru `EMPLOYEE_MANAGED` permisiunea vine dintr-o setare a firmei („angajatii obisnuiti vad costurile”), pornita implicit; firma care vrea sa ascunda adaosurile o opreste. `QUOTING_CATALOG_MANAGE` nu se schimba. Setarea o schimba doar OWNER si MANAGER; documentele urmeaza aceeasi regula; cu setarea pornita, D-OR-15 nu-l mai opreste pe angajatul obisnuit. Firmele existente / migrate o primesc pornita (PO, 2026-12-12: „Da, ca implicit”). Implementata in felia 2b a OR-4.
- D-OR-15 (montajul pe ore) si D-OR-18 (orele fara lei) raman pentru membrii fara permisiune, adica in firmele care opresc setarea (D-OR-26 (c)).
- Trimiterea ca oferta urmeaza regulile existente: `EMPLOYEE_MANAGED` nu poate, plus `CompanyOfferFieldPermission`.
- **Consecinta pentru `QUOTING_COSTS_VIEW`.**
  - Calculul pe loc din browser are nevoie de preturile de cost.
  - Cine nu are permisiunea primeste rezultatul calculat pe server (`POST /quoting/projects/:id/calculate`), cu preturile de vanzare, iar catalogul ajunge la el fara preturi de cost.

---

## 5. Rute

### 5.1 Backend
Toate rutele `/quoting/*` au:
- `@Roles(COMPANY_USER)`;
- `CompanyApprovedGuard`;
- `PlanFeatureGuard('QUOTING_TOOL')`;
- permisiunile din §4.2.

| metoda si ruta | ce face | note |
|---|---|---|
| GET / POST `/quoting/projects` | lista / proiect nou | |
| GET / PUT / DELETE `/quoting/projects/:id` | citire / salvarea ciornei / stergere logica | PUT cu `If-Match: "<draft_revision>"` → 409 `QUOTING_DRAFT_CONFLICT` |
| POST `/quoting/projects/:id/calculate` | calculul ciornei pe server | pentru cine nu are `QUOTING_COSTS_VIEW` si pentru verificare |
| POST `/quoting/projects/:id/estimate` | estimarea pe metru pe server (OR-4 2a, runda 1) | WRITE (refuzata in doar citire: 403 cu `readOnly`); `QUOTING_USE`; corpul `{draft}`; serverul pune `extra: []` si `ajustari: {}` pentru oricine; raspunsul = vederea `/calculate` a membrului |
| GET `/quoting/access` | modul uneltei pentru firma si membru (OR-4) | fara garda de acces (merge si fara `QUOTING_TOOL`); `QUOTING_USE`; `{mode: FULL / READ_ONLY / NONE, readOnlyReason, lastExpired, permissions {viewCosts, manageCatalog}, engineVersion, today, catalogStamp}` |
| GET `/quoting/projects/:id/engine` | datele pentru calculul in browser (OR-4) | WRITE (refuzata in modul doar citire); `QUOTING_COSTS_VIEW`; `{engineVersion, today, recipeSet, catalogStamp, snapshot, catalogWarnings}` |
| POST `/quoting/projects/:id/versions` | ingheata o versiune | `Idempotency-Key` |
| GET `/quoting/projects/:id/versions` | versiunile proiectului, cea mai noua prima | READ |
| GET `/quoting/projects/:id/versions/:versionNo` | versiunea inghetata | READ |
| POST `/quoting/projects/:id/production` | modelul 3D exact, gaurile si planul de debitare ale ciornei (`docs/23`), fara preturi | READ; `QUOTING_USE`; corpul `{draft?}`; in doar citire se calculeaza ciorna salvata; acelasi contor ca `/calculate` |
| GET `/quoting/projects/:id/versions/:versionNo/production` | la fel, dintr-o versiune inghetata, cu regulile ei | READ; `QUOTING_USE` |
| POST `/quoting/projects/from-studio` | camerele desenate in Studio 3D devin un proiect nou (`docs/23` §8) | WRITE; `Idempotency-Key`; corpul = datele Studio, cu aceleasi limite ca ciornele din cont |
| POST `/quoting/projects/:id/versions/:versionNo/documents` | genereaza un document `{kind}` din versiunea inghetata (OR-4 2b): `offer_pdf`, `cut_list_csv`, `cutting_plan_pdf`, `labels_pdf`, `supplier_needs_csv`, `supplier_needs_priced_csv`, iar din `docs/23` `production_sheets_pdf` si `production_labels_pdf` | READ (merge si in doar citire, D-OR-27); `QUOTING_USE`; `supplier_needs_priced_csv` cere `QUOTING_COSTS_VIEW` (403). Regenerarea aceluiasi fel pe aceeasi versiune il inlocuieste (`replaced: true`); un fel nou peste 50 de fisiere pe proiect → 409 `QUOTING_PROJECT_FILES_LIMIT` (D-OR-28). Raspunde cu documentul si o adresa presemnata (5 min). 10 pe minut pe membru |
| GET `/quoting/projects/:id/documents` | documentele proiectului `{items, used, limit}` | READ; necesarul cu preturi lipseste din lista pentru cine nu vede costurile; `used` numara toate atasamentele proiectului |
| GET `/quoting/projects/:id/documents/:documentId/download` | adresa presemnata a documentului | READ; necesarul cu preturi → 404 pentru cine nu vede costurile |
| DELETE `/quoting/projects/:id/documents/:documentId` | sterge documentul (atasamentul si fisierul), elibereaza locul | WRITE (refuzata in doar citire) |
| GET `/quoting/document-header` | antetul firmei pentru documente si modul de prezentare `{companyName, slogan, phone, email, address, validityDays, logoUrl}` | READ; orice membru. OR-4 2d: `logoUrl` = adresa presemnata a logo-ului firmei (5 min) sau null; in oferta PDF logo-ul intra incorporat (data URI, PNG / JPEG / WebP, cel mult 2 MB), nu ca adresa |
| GET `/quoting/onboarding` | starea asistentului de pornire (OR-4 2d), dedusa din date (fara tabel nou): numele firmei, antetul propus (adresa din profilul firmei, e-mailul de facturare sau al membrului), antetul salvat, logo-ul (`NONE` / `PENDING` / `SAFE` / `BLOCKED` + adresa), catalogul (articole in catalogul comun, bifate, proprii, implicite pe rol), procentele puse (orice adaos > 0), tariful pus (`labourRateValue` ≥ 0), numarul de proiecte si ultimul proiect | READ; `QUOTING_CATALOG_MANAGE`; limita citirii proiectului |
| POST `/quoting/onboarding/common-catalog` | „Folosește catalogul comun”: bifeaza toate articolele active din catalogul comun care lipsesc din selectiile firmei si pune, pe fiecare rol fara implicit, primul articol bifat al rolului (dupa nume) | WRITE; `QUOTING_CATALOG_MANAGE`; `@Audit('QUOTING_COMMON_CATALOG_ADOPTED')`; selectiile si implicitele existente nu se ating (nici pretul firmei, nici bifa oprita); blocare pe firma (doua apasari simultane = un singur rezultat); raspuns `{selected, roleDefaults, commonAvailable}` |
| POST `/quoting/logo`, POST `/quoting/logo/:attachmentId/confirm`, DELETE `/quoting/logo` | logo-ul firmei (OR-4 2d): adresa presemnata pentru incarcare (PNG / JPEG / WebP, cel mult 2 MB, verificat dupa continut la scanare), confirmarea, stergerea | WRITE; `QUOTING_CATALOG_MANAGE`; atasament `QUOTING_LOGO` pe firma; cel mult 3 incarcari in curs (cele mai vechi de o ora nu se mai numara); activ e cel mai nou logo SAFE, iar cele vechi se sterg (randul si fisierul) la urmatoarea incarcare; scanul blocheaza un logo care, re-encodat, trece de 2 MB; `@Audit('QUOTING_LOGO_UPDATED' / 'QUOTING_LOGO_REMOVED')` |
| POST `/quoting/claims/:claimSlotId/import-preview` | OR-5a pasul 1: piesele 3D ale cererii, fiecare cu corpurile propuse, semnele, starea (`NEW` / `ADDED` / `CHANGED` / `REMOVED_BY_FIRM` / `UNDONE` / `BLOCKED`), amprenta si pretul de vanzare (`salesOfferView` peste o ciorna de proba cu materialele proiectului) | WRITE (ruleaza motorul: dupa expirare se refuza); `QUOTING_USE`; acelasi contor pe membru ca `/calculate`; nu scrie nimic; nicio cheie de cost (D-OR-26) |
| POST `/quoting/claims/:claimSlotId/import` `{keys, fingerprints}` | OR-5a pasul 2: piesele bifate intra in proiectul preluarii (creat la primul import); o piesa deja adaugata si neschimbata se sare; una schimbata se actualizeaza pe aceleasi id-uri, cu alegerile firmei (`palId`, `palFrontId`, `blatId`, `produsId`, `montaj`, `oreMontaj`, `nume`) pastrate | WRITE; `QUOTING_USE`; `Idempotency-Key` (in tranzactie); `@Audit('QUOTING_REQUEST_IMPORTED')`; blocare pe locul de preluare (doua importuri simultane = un proiect); 409 `QUOTING_IMPORT_SOURCE_CHANGED` cand o amprenta trimisa nu mai e a cererii; 403 `QUOTING_REQUEST_NOT_CLAIMED` fara loc `ACTIVE` / `OFFER_SENT` al firmei sau pe o preluare limitata (`REDACTED` / `TOMBSTONE`); 400 pe piesele `BLOCKED` |
| POST `/quoting/projects/:id/import/:batchId/undo` | anularea unui import: pleaca doar corpurile care poarta inca lotul (un corp actualizat de un import mai nou ramane) si camerele `cerere-*` ramase goale; o piesa pe care lotul a actualizat-o revine la corpurile de dinainte (`previous_state`), cu alegerile firmei de atunci, iar randul sursei la lotul si amprenta vechi. Camera care a primit peretii clientului la acel lot revine fara ei doar daca firma nu i-a schimbat si nu mai are alt corp in ea | WRITE; `QUOTING_USE`; `@Audit('QUOTING_IMPORT_UNDONE')`; limita salvarii ciornei |
| GET `/quoting/projects/:id/request-sources` | starea pieselor importate fata de cererea de azi (`ADDED` / `CHANGED` / `REMOVED_BY_FIRM` / `UNDONE` / `GONE`) si loturile cu corpuri in proiect, in ordinea ultimei scrieri (ultimul = cel anulat din spatiul de lucru); doar stari si id-uri | READ; `QUOTING_USE`; limita citirii proiectului |
| GET `/quoting/projects/:id/send-options` | ce cale de trimitere e posibila: create / revise / reoffer / extra / niciuna | §7 |
| POST `/quoting/projects/:id/versions/:versionId/send` | trimite ca oferta | `Idempotency-Key`; §7 |
| GET `/quoting/catalog` | catalogul rezolvat al firmei | fara preturi de cost pentru cine nu are `QUOTING_COSTS_VIEW` |
| GET `/quoting/catalog/overview` | pagina catalogului (OR-4 2c): articolele firmei (fara articolele proprii arhivate), rolurile, implicitele pe rol, `stalePriceDays`; pe articolele comune `listPrice` / `ownPrice` doar pentru cine vede costurile | READ; `QUOTING_USE`; fara niciun pret pentru cine nu are `QUOTING_COSTS_VIEW` |
| GET `/quoting/catalog/supplier` | cautare in catalogul comun; din OR-4 2c fiecare articol are `selected` / `selectedActive` (bifa firmei) | READ; `QUOTING_CATALOG_MANAGE` |
| PUT `/quoting/catalog/selections/:supplierItemId` | bifa, pretul firmei (`priceOverride`, null = pretul de lista) si confirmarea pretului (`confirmPrice`) | WRITE; `QUOTING_CATALOG_MANAGE` |
| POST / PATCH `/quoting/catalog/items[/:id]`, POST `/quoting/catalog/items/:id/archive` | articolele proprii | WRITE; `QUOTING_CATALOG_MANAGE`; arhivare, nu stergere; un pret scris de mana e si verificat azi |
| PUT / DELETE `/quoting/catalog/role-defaults/:roleCode` | articolul implicit pe rol (DELETE = „Automat”) | WRITE; `QUOTING_CATALOG_MANAGE`; articolul trebuie sa fie din grupa rolului (`roleDefaultMismatch`) |
| GET `/quoting/catalog/export`; POST `/quoting/catalog/imports` `{csv, fileName}` → previzualizarea; POST `/quoting/catalog/imports/:id/apply` / `/discard`; GET `/quoting/catalog/imports[/:id]` | preturile firmei in CSV (D-OR-10: previzualizare → aplicare; 409 `CATALOG_IMPORT_STALE` daca s-a schimbat ceva intre timp) | `QUOTING_CATALOG_MANAGE`; exportul si listele READ, restul WRITE. OR-4 2c: Excel (.xlsx) se face in browser din / in acelasi CSV (`lib/quoting/xlsx.ts`, fara biblioteca noua); serverul primeste doar CSV |
| GET / PUT `/quoting/rules` | regulile firmei pe sectiuni (`simple`, `advanced`, `labour`, `installationTransport`, `document`) | GET: READ, `QUOTING_COSTS_VIEW`; PUT: WRITE, `QUOTING_CATALOG_MANAGE`, `@Audit('QUOTING_RULES_UPDATED')`; fiecare sectiune trimisa o inlocuieste pe cea stocata (pagina trimite sectiunea intreaga). OR-4 2c: `simple.defaultDiscount`. 2026-12-30: `PUT` cu `production` peste reguli deja salvate cere `If-Match` (= `updatedAt` din GET); fara el → 409 `CONCURRENT_MODIFICATION`, nimic scris. Prima salvare a unei firme fara reguli si celelalte sectiuni merg si fara antet |
| PATCH `/quoting/rules/answers` (2026-12-30, docs/23 §11.4) | raspunsurile firmei la „Cum lucreaza firma”: `{ production, unset?, later? }`, imbinate cheie cu cheie sub blocarea randului; `If-Match` facultativ → 409 `CONCURRENT_MODIFICATION` | WRITE, `QUOTING_CATALOG_MANAGE`, `@Audit('QUOTING_RULES_UPDATED')` |
| GET / PUT `/quoting/catalog/recipes`, DELETE `/quoting/catalog/recipes/:set/:code` | retetele; o suprascriere sau revenirea la reteta platformei | GET: READ, `QUOTING_USE`; PUT / DELETE: WRITE, `QUOTING_CATALOG_MANAGE` |
| GET / POST `/quoting/templates`, PATCH `/quoting/templates/:id`, POST `/quoting/templates/:id/archive` | sabloanele de camera | GET: READ, `QUOTING_USE`; din OR-4 2c scrierea cere `QUOTING_CATALOG_MANAGE` (OWNER, MANAGER), cu `@Audit` (`QUOTING_TEMPLATE_CREATED` / `_UPDATED` / `_ARCHIVED`); cel putin un corp, cel mult 200; serverul curata corpurile si optiunile camerei ca aplicarea (`quoting-templates.clean.ts`); PATCH pe alt sablon al firmei sau pe unul arhivat → 404 |
| POST `/quoting/ai/sketch-reads` | citirea unei schite (OR-5) | `Idempotency-Key`; consuma `AI_SKETCH_READS` |
| POST `/quoting/ai/request-proposals` | propunerea din cerere (OR-5) | idem |
| GET `/quoting/usage` | consumul lunii si limita | |
| `/admin/supplier-catalog/items`, `/roles`, `/recipes`, `/import` | catalogul comun (Admin) | `@Roles(ADMIN)`; `@Audit` pe schimbarile de pret |
| GET `/admin/quoting/usage` | consumul AI pe firme | |

Migrarea nu are ruta HTTP: e un script rulat de operator (§8).

#### Spatiul de lucru pe server (OR-4)
- `GET /quoting/access`: interfata il cere prima, apoi la 60 s si la revenirea in fereastra. La `NONE` arata ce include planul, nu un 403 gol. Un cont care nu mai e membru al unei firme primeste 404 (`CompanyApprovedGuard`): interfata arata „Contul nu mai face parte dintr-o firmă”, fara „Reîncearcă”.
- `GET /quoting/projects/:id/engine`: doar cine vede costurile; datele stau doar in memoria paginii (fara persistare; cheia interogarii are utilizatorul; la deconectare se sterg).
- **Fara cache HTTP:** toate raspunsurile celor trei controlere `/quoting` (`QuotingController`, `QuotingWorkspaceController`, `QuotingDocumentsController`) poarta `Cache-Control: no-store` si `Pragma: no-cache` (`common/http/no-store.interceptor.ts`), si erorile din servicii. Exceptie: refuzurile din garzi (autentificare, rol, acces) se dau inainte de interceptor si nu poarta antetul; nu contin date.
- **Amprenta catalogului (`catalogStamp`):** md5 peste numarul si ultima modificare a selectiilor din catalogul firmei, a articolelor furnizorilor selectate, a articolelor proprii, a rolurilor implicite, a retetelor (ale firmei si ale platformei), a regulilor de pret si a cursului EUR. Se schimba la orice modificare de pret sau de reguli si la o stergere; interfata reincarca datele motorului cand amprenta din `/access` difera de cea din `/engine`.
- `POST /quoting/projects/:id/calculate`, pentru cine nu vede costurile, intoarce in plus:
  - `cabinets[]`, cate unul pe corp: zona (ca motorul: `superior` → sus, tip mai inalt de 1500 mm → coloane, front / panou → panouri, altfel jos), carcasa si frontul `{id, name, kind PAL / MDF / GLASS}`, `layout` (inaltimea = a carcasei, plus soclul separat), avertizarile proprii corpului, fara sume, „ce intra” (piesele cu dimensiuni si canturi; feroneria / consumabilele cu nume, cod, rol, cantitate, unitate) si `workHours` (orele de manopera, modelul A, D-OR-18);
  - frontul = materialul cu cea mai mare suprafata de front a corpului; un corp cu usa de sticla e „Sticla” cat timp sticla e cel putin cat cel mai mare front propriu (panourile laterale vizibile, fillerele, soclul si cornisa nu intra in comparatie); aceeasi regula in browser (`price-local.ts`);
  - `projectWarnings[]`: avertizarile camerelor (blat, cornisa, banda LED, si cele care schimba pretul) si avertizarile de catalog repetate pe corpuri, fiecare o singura data, nu pe fiecare corp. Din toata lista (si din avertizarile camerelor) se scot cele care poarta o suma (lei, EUR sau procent) si preturile vechi (acestea vin in `sales.stalePrices`); avertizarea cursului EUR cu „0 lei” ajunge doar prin `sales.warnings`;
  - `workHours`: totalul orelor de manopera al proiectului (D-OR-18);
  - fara pret, cost, furnizor, tarif sau lei de manopera (lista de campuri permise; teste: `quoting-workspace.view.spec.ts`, `quoting-workspace.integration.spec.ts`).
- In modul doar citire, `/calculate` cu o ciorna in cerere calculeaza tot ciorna salvata (D-OR-12) si spune asta: `usedSavedDraft: true`.
- `POST /quoting/projects/:id/estimate` (etapa 2a, runda 1): estimarea pe metru a celui care nu vede costurile. Calculeaza ciorna trimisa (corpurile si camera estimarii, cu materialele proiectului) cu `extra: []` si `ajustari: {}` puse de server, pentru oricine: nici liniile extra, nici montajul (pe ore sau procent), nici discountul proiectului sau din cerere nu intra. Fara punerea la loc a campurilor ascunse si fara fixarea lor (`restoreHiddenForNonViewer` / `pinForNonViewer` de la `/calculate`, care adaugau extra-urile si montajul pe ore ale proiectului salvat). Raspunsul are forma `/calculate` pentru acel membru; preturile de vanzare = `estimatePerMeterV2` al proprietarului din browser (test pe baza reala). Ruta de scriere: in doar citire 403 cu `readOnly` (`SUBSCRIPTION_INACTIVE` sau `PLAN_FEATURE_REQUIRED`), deci nu exista un raspuns `usedSavedDraft` (fereastra l-ar trata oricum ca eroare).
- Ciorna salvata cu doua corpuri cu acelasi id (date vechi) se citeste cu id-uri unice (`uniqueCabinetIds` din `packages/shared`: `k1`, `k1~2`, determinist), deci citirea nu scrie nimic, iar doi membri care deschid acelasi proiect vad aceleasi id-uri; ciorna se rescrie doar la urmatoarea editare. Listele de corpuri ale camerei care tin id-ul vechi (`cornisaMembri`, `ledMembri`) primesc si id-ul nou, deci cornisa si banda LED acopera aceleasi corpuri si pretul ramane acelasi; taierea la 64 de caractere nu rupe un caracter din doua unitati UTF-16 (un emoji), pe care baza de date l-ar refuza (runda 3).
- CORS expune `Retry-After` (`common/http/cors-options.ts`): browserul poate respecta un 429 venit de pe alta origine.

#### Limitele spatiului de lucru (OR-4, `quoting-throttle.ts`)
Rutele chemate des de spatiul de lucru au limita pe **membru** (cheia = utilizatorul, dupa autentificare), pe minut, separat pe fiecare ruta; exceptie: `/calculate` si `/estimate` impart acelasi contor (`QUOTING_PRICING_BUCKET`), altfel estimarea ar dubla calculele pe minut. Interfata ramane sub ele:

| ruta | limita pe membru / minut | ce trimite interfata |
|---|---|---|
| `POST /quoting/projects/:id/calculate` si `POST /quoting/projects/:id/estimate` (un singur contor) | 20 impreuna | cel mult 15 calcule in orice 60 s, cel putin 3 s intre porniri, bugetul comun tuturor filelor si estimarii |
| `POST /quoting/projects/:id/versions` | 20 | inghetarea la cerere |
| `PUT /quoting/projects/:id` (ciorna) | 60 | salvarea automata la 1,5 s dupa ultima editare: cel mult ~40 pe minut |
| `PATCH /quoting/rules/answers` | 60 | un raspuns la o apasare; toate raspunsurile propuse = o singura cerere |
| `GET /quoting/access` | 30 | o citire pe minut pe fila, plus la revenirea in fereastra |
| `GET /quoting/projects/:id` | 30 | la deschidere, la revenirea in fereastra, dupa un conflict |
| `GET /quoting/projects/:id/engine` | 20 | la schimbarea amprentei sau a zilei, la revenirea in fereastra, la 10 minute |
| `POST /quoting/projects/:id/versions/:versionNo/documents` | 10 | la cerere (generarea unui document) |
| `GET` lista documentelor, descarcarea, `DELETE`, `GET /quoting/document-header` | 30 (ca citirea proiectului) | la deschiderea dialogului, la cerere |

- Garda globala (inainte de autentificare, fara membru) numara pe IP doar ca plafon de siguranta: cu IP-ul din antetul de incredere (`TRUSTED_CLIENT_IP_HEADER`) plafonul e limita × 20 (un birou cu ~20 de membri in spatele aceluiasi IP, fiecare la limita lui, trece); fara antet, IP-ul proxy-ului e al tuturor vizitatorilor, deci plafonul e limita × 100 (doar impotriva unui val de cereri).
- Test: 8 membri ai aceleiasi firme, acelasi IP, fiecare la bugetul interfetei intr-un minut (15 calcule, 40 de salvari, citirile periodice) → niciun 429; al 21-lea calcul al aceluiasi membru → 429 cu `Retry-After` (`quoting-workspace.integration.spec.ts`).

### 5.2 Frontend (sub `app/[locale]/`)
- `/quoting`: lista proiectelor;
- `/quoting/[projectId]`: spatiul de lucru (lista + panoul lateral; detaliile mai jos);
- `/quoting/catalog` (OR-4 2c): filele „Articolele firmei” (cautare, grupa, doar preturile vechi; pretul de lista si pretul firmei, editabil; „Confirmă prețul”; comutatorul „Folosit”), „Articole implicite” (pe rol, doar articole folosite din grupa rolului; „Automat” = fara implicit), „Catalogul comun” (cautare + bifa) si „Import și export” (Excel sau CSV; previzualizarea diferentelor, apoi „Aplică” / „Renunță”). Ultimele doua file doar cu `QUOTING_CATALOG_MANAGE`; fara costuri (D-OR-26) nicio coloana de pret;
- `/quoting/rules` (OR-4 2c): sus comutatorul D-OR-26 (mutat aici din pagina firmei, care pastreaza doar trimiterea), apoi „Preturi si procente” (adaosuri, TVA, rotunjire, discountul implicit, manopera A / B, procentele B pe cele 7 categorii, montajul si transportul propuse unui proiect nou) + „Avansat” (cotele, materialele si croirea, orele si operatiile, echipa si termenele, numerotarea si textele documentelor, retetele). Procentele se arata ca procente si se pastreaza ca fractii; un camp invalid opreste salvarea; se trimit doar sectiunile schimbate, intregi. Fara costuri: doar nota;
- `/quoting/templates` (OR-4 2c): lista, sablon nou, editare (nume, tipul camerei, cornisa / banda LED / blatul din placa intreaga, corpurile cu cote si bucati, adaugare pe serie de latimi), stergere (arhivare) cu confirmare. In spatiul de lucru, meniul „Șabloane” are „Salvează camera ca șablon” (doar `QUOTING_CATALOG_MANAGE`, unealta activa);
- Toate trei: se vad si in doar citire si fara `QUOTING_CATALOG_MANAGE` (campurile oprite); legaturile Proiecte / Catalog / Reguli / Șabloane deasupra fiecarei pagini Ofertare (`QuotingNav`);
- `/quoting/onboarding` (OR-4 2d): asistentul de pornire, in cinci pasi — (1) datele firmei din antetul documentelor (telefon, e-mail, adresa, slogan; numele firmei doar citit, cu trimitere spre profilul firmei) si logo-ul; (2) catalogul comun dintr-un clic sau importul (trimitere spre `/quoting/catalog?tab=transfer`); (3) adaosurile pe materiale, feronerie si manopera si TVA; (4) tariful manoperei pe ora (lei sau euro); (5) o bucatarie exemplu: proiect nou „Bucătărie exemplu”, deschis cu `?example=bucatarie&m=<metri>`, iar spatiul de lucru pune estimarea pe metru o singura data, doar intr-o ciorna goala pe care o poate schimba, si scoate parametrii din adresa. Fiecare pas are valori propuse (pasul 1: adresa si e-mailul firmei, doar cat nu exista un antet salvat; pasii 3–4: `QUOTING_ONBOARDING_PROPOSED` din shared — TVA 21 %, adaosuri 30 %, 50 lei / ora — doar cat firma nu are valorile ei), „Sari peste” si „Înapoi”; un pas e „gata” dupa date, nu dupa clicuri; pasul curent sta in `?step=`. Regulile se salveaza prin `PUT /quoting/rules`, cu sectiunea intreaga (`document` sau `simple`). Doar pentru `QUOTING_CATALOG_MANAGE` (ceilalti: o nota); in doar citire se vede cu campurile oprite, ca paginile de setari;
- legaturile Ofertare au „Pornire” (doar `QUOTING_CATALOG_MANAGE` + unealta activa), deci asistentul se reia oricand; pe `/quoting`, o firma cu catalogul gol vede cardul „Pregătește ofertarea în câțiva pași” (fara redirectionare automata);
- `/admin/supplier-catalog` (2026-12-23): lista articolelor, adaugare / modificare, confirmarea pretului, rolurile fara articol, import / export cu previzualizare.

Meniul (OR-4 2d):
- „Ofertare” sta dupa „Preluări” in meniul firmei, cand `GET /quoting/access` intoarce `FULL` sau `READ_ONLY` (planul si `QUOTING_USE`, pe care il are orice rol din firma); la `NONE` sau la o eroare de citire legatura lipseste. Abatere voita de la „pagina arata ce include planul”: legatura nu apare fara unealta (un meniu cu o pagina de vanzare la fiecare firma fara plan ar fi zgomot); pagina `/quoting` deschisa direct arata tot ce include planul. Citirea accesului pentru meniu e aceeasi interogare ca a paginilor Ofertare (o singura cerere), fara interval si fara reincercari;
- cu 7 legaturi, butonul contului din dreapta arata la firma doar avatarul (numele si firma raman in meniul deschis), iar intre 1024 si 1279 px legaturile au margini mai mici; masurat in browser: nicio suprapunere la 1024 / 1280 / 1366 / 1536 / 1920 px, RO si EN (cel putin 39 px liberi, EN la 1024 px).

#### Telefonul si tableta (OR-4 2d, livrabilul 2)
- Pragul e `lg` (1024 px): sub el (telefon, tableta in picioare, si ferestrele de PC de 960–1023 px, unde R8 se masurase pentru PC) lista ia toata latimea, iar panoul corpului se deschide peste tot ecranul (`fixed inset-0`), cu bara „Înapoi la listă” sus. Deschis, panoul ia focusul (pe „Înapoi la listă”), iar lista de dedesubt e inerta (iese din tabulare si din cititorul de ecran); Esc sau butonul il inchid, focusul revine pe randul corpului. Iesirea din proiect inchide panoul. De la 1024 px ramane asezarea de PC (lista + panoul de 400 px, R8).
- Bara de sus pe telefon: (1) inapoi, titlul, salvarea; (2) totalul cu TVA (sub 640 px pe randul lui) si cele patru butoane mari (Ajustări, Prezentare, Documente, Exportă), mereu la vedere, si in doar citire. Se ascund numarul proiectului (sub 1024 px) si calea pretului (sub 640 px); restul totalurilor cedeaza loc ca pe PC.
- Lista pe telefon: randul are cel putin 56 px, bifa o zona de 44 × 44 px, iar latimea, cantitatea, frontul si orele trec in panou (raman pe rand de la 1024 px); controalele de adaugare trec pe randul urmator. Toate butoanele spatiului de lucru au cel putin 44 × 44 px, campurile text si listele 44 px inaltime (masurat: 0 butoane mai mici la 375 × 812 si 768 × 1024).

Textele (RO + EN): spatiul de nume `Quoting` (din OR-4 2c si `Quoting.nav`, `Quoting.settings`, `Quoting.catalogPage`, `Quoting.rulesPage`, `Quoting.templatesPage`), `QuotingOnboarding`, `AdminSupplierCatalog`.

#### Spatiul de lucru (OR-4)
- `/quoting`: proiectele firmei + „Proiect nou”; `NONE` → ce include planul; doar citire → banner. Erorile de incarcare si de creare se arata pe cod (`Quoting.apiErrors`), nu cu un mesaj generic.
- `/quoting/[projectId]`:
  - Bara de sus, pe un singur rand la orice latime de PC: starea salvarii, calea pretului (browser / server / asteptare cu secunde ramase), totalurile (inclusiv orele, pentru toti membrii), „Ajustări”, „Prezentare”, „Exportă” (la esec: mesaj cu motivul); sub 1440 px butoanele „Ajustări”, „Prezentare” si „Exportă” sunt doar iconite, cu eticheta la trecerea mouse-ului.
    - Cand nu incape totul (etapa 2a, R8): butoanele nu cedeaza niciodata loc — „Exportă” e singura actiune si in doar citire. Intai se scurteaza titlul proiectului (pana la 5rem; intreg la trecerea mouse-ului), apoi totalurile se ascund de la cel mai putin important: produsele, discountul, montajul, orele. Totalul cu TVA ramane mereu.
    - Produsele, discountul si montajul se vad si in modul de prezentare; montajul si in „Ajustări”.
    - Masurat in browser (Chrome, GTX 1070) la 960–1440 px, ca proprietar si in doar citire, RO si EN, cu sume de 7 cifre si cel mai lung text de asteptare: exportul in ecran, fara derulare orizontala, bara de 32 px. Cu marcajul de dinainte (HEAD `55fe9d0`, emulat in aceeasi pagina: totalurile toate pe rand, fara butonul „Prezentare”) si aceleasi date, exportul iesea din ecran de la 1280 px in jos in EN si de la 1150 px in jos in RO.
  - Bannerul doar citire, conflictul de salvare si celelalte anunturi stau deasupra listei, in coloana ei, ca panoul sa pastreze toata inaltimea.
  - Lista corpurilor + panoul lateral, pe toata inaltimea ferestrei, fara `max-w-6xl` (nu incape panoul la 1366 px).
  - Panoul: zona derulata (desenul, filele, campurile) si, fix dedesubt, rezumatul: pretul, orele, avertizarile corpului si „ce intra” (buton, accesibil de la tastatura).
  - Avertizarile corpului in rezumat: numarul lor mereu la vedere; cele care schimba pretul (ceva NU a fost inclus, s-a calculat cu 0, s-a folosit alt material / alta balama) primele, marcate; prima intreaga, restul dupa „+N” (buton). Desenul ramane de cel putin 110 px la 1366 × 650; doar cu lista de avertizari deschisa (la cererea omului) se strange, ca sa ramana campurile la vedere. Ca sa incapa, campurile si filele panoului sunt mai joase decat cele din lista (28 px, filele 36 px). Materialul neales (al corpului, al fronturilor, blatul) se spune simplu, „Materialul fronturilor nu e ales — s-a calculat cu materialul corpului”, nu ca un articol „(nesetat)” lipsa din catalog; textul motorului (si paritatea) raman neschimbate (runda 1 a etapei 2a). Textul simplu e in romana, ca toate avertizarile motorului, si il vede si cine foloseste interfata in engleza (runda 2 a corectat descrierea; traducerea avertizarilor motorului e alta lucrare).
  - Desenul urmeaza ciorna, nu ultimul pret. Cat pretul asteapta (calcul in zbor, 429, calcul renuntat, fara retea): la schimbarea tipului sau a numarului de usi / sertare / polite desenul vechi nu se mai arata, desenul asteapta pretul („Se calculează desenul…”); orice alta schimbare a corpului (cotele, deschiderea, sticla, inaltimea usilor, fronturile, materialele) pastreaza desenul calculat, scalat la cote si marcat „Desen aproximativ” (runda 3). Numele si cantitatea nu schimba desenul. Pe calea din browser (etapa 2a, punctul 1) desenul exact de dinainte ramane 300 ms (pretul vine in ~120 ms) si abia apoi trece pe „Se calculează desenul…” / „Desen aproximativ”, ca sa nu clipeasca la fiecare editare; pe calea prin server marcajul apare imediat, ca inainte. Din runda 1 asteptarea e a spatiului de lucru: nu reporneste cand panoul se redeschide pe alt corp sau dupa prezentare; reporneste la fiecare editare (o rafala de editari nu mai clipeste), dar cel mult 1,2 s de la prima; copia proaspata (Dublează, Ctrl+Enter), inca fara pret, se deseneaza din corpul din care s-a facut cat tine asteptarea.
  - Pretul si orele calculate pentru o ciorna mai veche decat cea afisata (aceleasi asteptari) nu stau langa valorile noi ca pret curent: pe rand si in panou se estompeaza, cu „se recalculează…” (in panou pe randul etichetei, ca rezumatul sa nu creasca la 1366 × 650; pe rand pentru cititorul de ecran si la trecerea mouse-ului), ca randul de final. Marcajul apare dupa 300 ms, ca pretul calculat in browser (120 ms) sa nu clipeasca la fiecare editare (runda 3). Din etapa 2a la fel si totalurile din bara de sus (produse, discount, montaj, ore, total cu TVA), suma fiecarei grupe din lista si totalul montajului din „Ajustări” (punctul 0). Runda 1: o grupa aparuta cat pretul e vechi (corpul trecut in alta zona) se estompeaza si ea abia dupa 300 ms; „Ce intră” si avertizarile din rezumatul panoului se estompeaza ca pretul, iar lista „Ce intră” spune „se recalculează…”.
  - Avertizarile proiectului (preturi vechi, curs EUR) stau o data, intr-o banda deasupra listei, nu pe fiecare rand. Preturile vechi: cine poate edita catalogul vede „Verifică catalogul”; ceilalti sunt trimisi la proprietar sau manager.
  - Randul: marginea stanga colorata dupa categoria frontului (PAL / MDF / Sticla), eticheta categoriei, mostra de culoare doar daca materialul are culoare in catalog; numele corpului e un buton (Enter / Space deschide panoul).
  - In modul doar citire toate campurile (lista si panou) sunt dezactivate, si de la tastatura, cu acelasi aspect.
  - Campurile numerice: un text respins (in afara limitelor) ramane afisat si marcat, nu devine valoarea; daca limitele se schimba (ex. discountul trece din % in lei), textul se verifica din nou si se aplica daca acum e bun. Daca valoarea se schimba odata cu limitele (ex. montajul trece din procent pe lei pe corp, cu alta valoare), se arata valoarea noua si textul vechi nu se mai aplica (runda 3: un procent de 10 nu devine 10 lei pe corp). Sagetile nu taie un text respins la limita. Inaltimea usilor golita revine la toata inaltimea.
- Pretul pe loc:
  - cine vede costurile, cu unealta activa (`mode FULL`) → `@marketplace/pricing` in browser (aceeasi compunere ca `priceDraft`), la 120 ms dupa ultima modificare; in modul doar citire calculul din browser se opreste;
  - datele motorului se reincarca: cand se schimba amprenta catalogului sau ziua, la revenirea in fereastra si la 10 minute; pretul la inghetare vine mereu de la server;
  - ceilalti (sau datele motorului lipsesc / alt motor) → `POST /calculate` prin `CalculateScheduler`:
    - ciorna intreaga la fiecare apel, cel mult un apel in zbor, ultima ciorna castiga;
    - un buget pe membru: cel mult 15 apeluri in orice 60 s (serverul permite 20), cel putin 3 s intre porniri, cu pauza care creste cand bugetul se apropie de capat; bugetul e comun tuturor proiectelor din pagina si tuturor filelor deschise (BroadcastChannel) si se pastreaza la reincarcarea filei (`localStorage`, cheia `mm-quoting-calc:<utilizator>`: doar momentele apelurilor, fara date; se sterge la deconectare);
    - la 429 asteapta `Retry-After` (10 s fara antet) si arata secundele ramase; erorile trecatoare (retea, 5xx) se reiau cu pauza crescatoare; dupa ce renunta, „Recalculează”;
    - la iesirea din proiect, calculul in asteptare se arunca (nu mai consuma bugetul); blocarea dupa un 429 ramane;
    - in modul doar citire nu se trimite ciorna (serverul calculeaza ciorna salvata); rezultatul se potriveste ciornei salvate afisate, deci randul de inchidere si totalurile nu raman „…”.
- Salvarea automata (`DraftSaver`, in afara React, una pe utilizator + proiect, tinuta in `saver-registry.ts` impreuna cu clientul TanStack curent, reluat si dupa schimbarea limbii):
  - `PUT` cu `If-Match: "<draftRevision>"` la 1,5 s dupa ultima editare; o editare facuta cat un PUT e in zbor pleaca intr-un PUT urmator, tot la 1,5 s (si dupa un 400);
  - la parasirea paginii, ce n-a plecat se trimite cu `keepalive` (pana la 60 KB; browserul nu primeste mai mult de 64 KB); cat exista modificari nesalvate, browserul intreaba inainte de inchidere (`beforeunload`), deci si o ciorna prea mare pentru `keepalive` e aparata;
  - o revenire in proiect (sau o montare din nou) reia ciorna nesalvata, nu o inlocuieste cu cea de pe server; o citire esuata sau mai veche (revizie mai mica) nu inlocuieste ciorna; daca citirea esueaza fara ciorna, apare eroarea cu „Reîncearcă”, nu un ecran gol;
  - un esec arata motivul; o eroare trecatoare (retea, 5xx, 429) se reia singura, cu pauza crescatoare; un 400 (si celelalte raspunsuri care nu se schimba la reincercare) asteapta butonul „Reîncearcă” sau urmatoarea editare;
  - `409 QUOTING_DRAFT_CONFLICT` opreste salvarea si cere reincarcarea; o reincarcare care nu reuseste lasa conflictul (nu se incarca o versiune veche din cache) si spune de ce;
  - un 403 cu `readOnly` (abonamentul a expirat in timpul lucrului) reincarca accesul: apare bannerul doar citire, iar modificarile nesalvate raman in fila, marcate „nesalvate”; linkul de reinnoire se deschide in alta fila (din runda 2, pe orice pagina Ofertare — lista sau orice proiect — cat fila are editari pastrate ale oricarui proiect); cand accesul se citeste din nou `FULL` (cel tarziu la 60 s; la revenirea in fereastra, daca ultima citire are peste 30 s), salvarea porneste singura in proiectul deschis, iar din etapa 2a si intr-un proiect parasit cat era doar citire, cat fila ramane pe o pagina Ofertare (cea care citeste accesul); pana atunci inchiderea filei intreaba, iar deconectarea le numara in confirmare (vezi „Probleme cunoscute dupa OR-4, punctul 1”, 1). Un PUT in zbor cand accesul trece pe doar citire nu mai e urmat de alt PUT: starea ramane doar citire (runda 3);
  - un 404 cu `QUOTING_PROJECT_NOT_FOUND` (proiect sters de alt membru) opreste salvarea fara reincercari; orice alt 404 (membrul scos din firma si readaugat, infrastructura) e, din etapa 2a, o eroare obisnuita: editarile raman de salvat, „Reîncearcă” trimite din nou (vezi „Probleme cunoscute dupa OR-4, punctul 1”, 6); daca proiectul dispare cat e deschis (o recitire primeste 404), spatiul de lucru arata „nu exista / fara acces” in locul listei, deci nu se mai editeaza in tacere intr-o salvare oprita; proiectul iese din salvarile pastrate la iesirea din pagina (runda 3).
- Deconectarea: intai se trimite ce e nesalvat in ofertare (cel mult ~2 s); daca tot ramane ceva, se cere confirmarea, cu cate proiecte si corpuri s-ar pierde, iar „Anulează” pastreaza sesiunea.
- Sesiunea altui membru (runda 3, R3-2): o ciorna nu pleaca sub sesiunea altui membru decat cel care a facut editarea (exceptia ramasa: fereastra dintre raspunsul la login si scrierea cheii de catre fila care se conecteaza, vezi „Probleme cunoscute dupa OR-4, punctul 1”, punctul 5; reincercarea dupa refresh din `api()` intreaba si ea cheia, din etapa 2a). Fiecare salvare (si calcul programat) are proprietarul ei; sesiunea browserului, comuna filelor, e cheia `mm_local_owner` (login o scrie, deconectarea o sterge; o fila cu sesiune refacuta o scrie la deschiderea spatiului de lucru, daca lipseste).
  - O deconectare din alta fila (cheia stearsa) sau conectarea altui membru in alta fila (cheia rescrisa): fila aceasta uita, FARA sa trimita, salvarile si calculele membrului de dinainte — editarile lui nesalvate de aici se pierd, nu se poate intreba din alta fila — si duce omul la login.
  - Inainte de fiecare salvare sau calcul cheia se reciteste (evenimentul altei file vine dupa scriere); inchiderea filei, confirmarea la deconectare si reluarea dupa reinnoire vad doar salvarile membrului de acum.
  - Expirarea sesiunii fara deconectare nu sterge nimic: dupa reconectarea aceluiasi membru salvarea continua (la urmatoarea editare sau cu „Reîncearcă”); conectarea altui membru, in orice fila, le uita.
- Angajatul fara `QUOTING_COSTS_VIEW` vede orele de manopera pe corp si in total, niciodata leii manoperei (D-OR-18).

#### Ce se pastreaza din aplicatia veche (OR-4 etapa 2a, livrabilul 3)
Portat din codul aplicatiei vechi (`rapid.js`, `app.js`), pe ciorna v3. Fiecare actiune de mai jos e o singura editare a ciornei (o salvare, un calcul).
- **Seria de latimi** (`lib/quoting/series-templates.ts`, `quick-add.tsx`): campul de langa „Adaugă” primeste „600 600 800”, „3x600” sau „2×450 800 900” (intre latimi: spatiu, virgula, punct si virgula sau plus) si adauga corpurile tipului ales, in camera corpului deschis cand e de tipul potrivit (runda 1; la fel „Adaugă”), altfel in prima camera a tipului, altfel intr-o camera noua a tipului (runda 2, vezi „Camera corpului nou” mai jos), cu latimea din serie si restul din tipul corpului.
  - Limitele vechi: latimea intre 100 si 3.000 mm, cel mult 40 de corpuri intr-o serie. Enter adauga; Esc goleste campul.
  - O eroare (text care nu e latime, latime sau multiplicator in afara limitelor, serie prea lunga, ciorna plina) se arata sub camp, pe cod si in limba paginii; nu se adauga nimic, iar textul ramane de corectat.
  - Ciorna are cel mult 1.000 de corpuri si 50 de camere (schema); seria, sablonul, estimarea si dublarea se opresc inainte, cu motivul.
- **Sabloanele de camera** (meniul „Șabloane”): lista firmei se citeste la deschiderea meniului (`GET /quoting/templates`); un sablon se adauga ca o camera noua, cu id-uri noi pentru camera si corpuri.
  - Corpurile iau materialele proiectului (ca in aplicatia veche); un tip necunoscut devine corp personalizat; optiunile care nu sunt ale tipului sau au valori necunoscute se scot; legaturile cornisei si ale LED-ului se refac pe id-urile noi.
  - Crearea si editarea sabloanelor e pagina din livrabilul 5; pana atunci sabloanele vin prin API.
  - Runda 1: tipul camerei din sablon ramane si cand nu e in lista (ca in aplicatia veche; lipsa lui se completeaza din corpuri, apoi „bucatarie”); un id de corp repetat in sablon pastreaza fiecare copie in lista cornisei / LED-ului; numele taiate la 120 de caractere nu rup un caracter (emoji) in doua.
  - Runda 1: optiunile camerei sablonului (cornisa, bandoul LED, blatul pe placa intreaga) se vad pe randul meniului, inainte de adaugare; Comutatoarele optiunilor unei camere vin cu pagina sabloanelor (livrabilul 5).
  - **Camerele golite (runda 2, `r1-remove-prunes-any-emptied-room`).** O camera iese singura din ciorna doar cand a creat-o un sablon sau o estimare pe metru si a ramas exact cum a pus-o acolo, iar ultimul ei corp pleaca: sters (din panou sau in bloc) sau mutat in alta camera (selectul „Cameră” din panou, sau o editare in bloc a camerei). O singura functie face asta pe toate drumurile (`pruneEmptiedRooms` in `workspace-model.ts`).
    - Semnul: `applyTemplate` pune pe camera campul `origine` = `{ sursa: 'sablon' | 'estimare', nume?, optiuni }`, cu numele si optiunile simple (da/nu, numere, texte) pe care le-a pus. Schema ciornei pastreaza campul (camera e `passthrough`), serverul il salveaza si il intoarce neschimbat, si pentru angajat (test de integrare).
    - „Neschimbata”: acelasi nume, aceleasi optiuni simple, fara `zoneMaterials` / `roleOverrides` / `frontMaterials`. Listele de corpuri ale cornisei si LED-ului nu conteaza: tin id-uri de corpuri, nu optiuni alese de om (ele nu se golesc cand corpurile pleaca si nu primesc corpurile suspendate noi; vezi „Probleme cunoscute dupa OR-4, bucata 2a”, 2). In 2a nicio parte a interfetei nu schimba o camera; regula verifica totusi, pentru clientii API si pentru pagina din livrabilul 5.
    - Ramane, si goala, orice alta camera: cu nume sau setari puse de om, importata dintr-o oferta veche (fara semn), creata odata cu primul ei corp (fara nume si fara optiuni) sau schimbata dupa sablon. Camerele deja goale nu se ating.
    - O camera goala pastrata nu apare in prezentare (acolo sunt doar camerele cu corpuri) si ramane in selectul „Cameră” din panou (fila „Avansat”). Daca are cornisa sau bandoul LED bifate, motorul lasa la proiect avertizarea „Cornișa e bifată, dar camera nu are corpuri superioare…” pana cand primeste un corp suspendat; in 2a interfata nu are un buton care scoate o camera.
  - **Camera corpului nou (runda 2).** Un corp cu tip de camera (de ex. orice „buc_*”) nu intra niciodata intr-o camera de alt tip: intra in camera corpului deschis cand aceasta il primeste (acelasi tip sau un tip din afara listei, de ex. „general” dintr-un sablon), altfel in prima camera a tipului lui, altfel intr-o camera noua a tipului, fara nume. Prima camera a proiectului ramane doar pentru corpurile fara tip de camera (panouri, corpuri personalizate). Cu toate cele 50 de camere ocupate si fara camera a tipului, „Adaugă” e oprit (cu motivul in titlu), iar seria spune „Proiectul are deja 50 de camere, cât se poate salva.”, ca sablonul si estimarea.
- **Estimarea pe metru** (butonul „Pe metru”, `per-meter.tsx`, `lib/quoting/per-meter-estimate.ts`): tipul camerei si lungimea in metri (virgula sau punct) → totalul cu TVA, produsele, TVA-ul, pretul pe metru (fara si cu TVA), orele, metrii construiti fata de cei ceruti; cine vede costurile vede si costul si raportul pret / materiale fata de tinta.
  - Pretul vine din acelasi motor ca ciorna (§10.4), cu materialele proiectului. Cine vede costurile calculeaza in browser (fara apel); ceilalti prin `POST /quoting/projects/:id/estimate` (runda 1; ruta de scriere) cu ciorna estimarii, in bugetul lor de calcule (acelasi contor pe server ca `/calculate`), fara cost in raspuns. Serverul calculeaza doar corpurile estimarii: liniile extra si montajul proiectului nu intra, pentru nimeni. In 2a cererea mergea la `/calculate`, care le punea la loc din ciorna salvata pentru cine nu vede costurile, deci estimarea angajatului iesea mai mare decat a proprietarului.
  - Pauza scurta a bugetului (de ex. cele 3 s dupa calculul ciornei) se asteapta singura, cu „Se calculează…”, cel mult 15 s; o asteptare mai lunga sau un 429 se spun, cu secundele. Schimbarea intrarii sau orice inchidere a ferestrei (Esc, fundalul, „Închide”, dupa „Adaugă în proiect”, iesirea din proiect) opreste calculul in asteptare (nu consuma bugetul); fereastra redeschisa e goala.
  - In doar citire nu se calculeaza: butonul „Pe metru” e oprit, iar daca abonamentul expira cu fereastra deschisa rezultatul se sterge si fereastra spune ca estimarea nu e disponibila in doar citire (la fel la refuzul serverului).
  - Avertizarile repetate de motor pe fiecare corp nu se repeta in estimare: preturile vechi ale corpurilor ei stau intr-o singura linie (cu pragul firmei; si cele ale articolelor pe care proiectul nu le foloseste, deci nu apar deasupra listei). Cursul EUR lipsa apare o singura data pentru cine vede costurile; celorlalti serverul nu-l trimite (textul se termina in „0 lei”, deci e scos ca suma), iar in practica nu apare (cursul are o valoare implicita, `DEFAULT_EUR_RON_RATE`) — runda 2 a corectat aceasta fraza.
  - Runda 2: si cine nu vede costurile primeste in estimare avertizarile corpurilor (materialul neales, un pret lipsa, un blat prea lung), o data fiecare, ca pe drumul local; serverul le trimite deja fara sume (`cabinets[].warnings`).
  - „Adaugă în proiect” (sau Ctrl+Enter) pune compozitia ca o camera noua, cu id-uri noi; pretul ei in proiect e cel din estimare.
- **Modul de prezentare** (butonul „Prezentare”, `presentation.tsx`, `lib/quoting/presentation.ts`): ecranul pentru client, in locul spatiului de lucru: titlul proiectului si data (fara numele clientului, D-OR-37 / 18b); pe fiecare camera corpurile cu cotele, cantitatea si pretul de vanzare, subtotalul camerei; corpurile fara camera la sfarsit; „alte elemente”; totalurile (produse, discount, montaj, transport, TVA, total cu TVA — randurile zero lipsesc).
  - Fara contactul clientului, ore, cost, avertizari sau materiale. Cat pretul asteapta, sumele se estompeaza cu „se recalculează…”, ca in spatiul de lucru. Runda 1: cantitatea e a ciornei (un pret calculat pe alta cantitate se arata „…” pana vine cel nou); un calcul esuat se spune neutru („Prețul nu s-a putut actualiza.”, fara motivul tehnic) cu „Recalculează”; iesirea din proiect inchide prezentarea (proiectul redeschis porneste in spatiul de lucru).
  - Esc sau „Ieși din prezentare” revine; focusul trece pe butonul de iesire la intrare si inapoi pe „Prezentare” la iesire.
- **Scurtaturile:**
  - Enter: aplica campul (ca inainte), adauga seria, calculeaza estimarea.
  - Ctrl+Enter (Cmd+Enter pe Mac) in panou: aplica valoarea scrisa, dubleaza corpul deschis si deschide copia cu latimea selectata, gata de scris („adauga si inca unul” din configuratorul vechi). In doar citire sau cu ciorna plina nu face nimic (butonul de dublare e oprit, cu motivul). Un text refuzat in camp (in afara limitelor) opreste si dublarea: campul ramane marcat, cu motivul. Runda 1: tasta tinuta apasata face o singura copie; copia se deschide pe fila principala (cu latimea), si cand Ctrl+Enter vine din fila Poziție sau Avansat.
  - Esc, in ordine: in prezentare → iesire; intr-o fereastra (dialog, meniu) → o inchide; intr-un camp cu text schimbat → anuleaza textul; in panou → focusul pe randul corpului din lista; altfel → goleste selectia.
- **Numele tipurilor de corpuri** in limba paginii (`Quoting.cabinetTypes`, RO = registrul motorului, EN tradus), in lista, panou si prezentare; un tip fara cheie se arata cu numele din registru.
- **Abateri fata de aplicatia veche** (voite):
  - seria nu are „capete” (corpurile de capat se pun din panou sau in bloc) si nu scrie nume in ciorna (lista arata numele tipului in limba paginii; aplicatia veche scria „<tip> <latime>” in romana);
  - estimarea nu preia suprascrierea optiunilor camerei (`opt.optiuniCamera`): camera primeste optiunile compozitiei (§10.4);
  - prezentarea nu are numele, logo-ul si sloganul firmei: datele firmei nu sunt in raspunsul proiectului; antetul firmei vine cu documentele (livrabilul 4);
  - Ctrl+Enter dubleaza corpul deschis (nu deschide un configurator gol); Shift+Enter nu e scurtatura;
  - corpul 1.001 nu se mai poate dubla: inainte copia se facea si salvarea era respinsa de schema.

---

## 6. Legatura cu cererea clientului (import)

### 6.1 Cand
- **Ce vede firma azi, inainte de preluare.** Detaliul din marketplace (`marketplace.service.ts`, `detail`) arata deja:
  - camerele, cu dimensiunile si raspunsurile;
  - articolele;
  - atasamentele, cu nume neutre;
  - scenele din Studio 3D.
  - Textele libere sunt mascate. Lipsesc contactele clientului si adresa exacta.
  - Dupa preluare, fisa de lucru (`by-claim`) arata si textele nemascate.
- **Propunerea:** importul se face doar cu un loc de preluare activ al firmei pe cerere (`claim_slots.status = ACTIVE`). E o alegere de produs, nu o regula de vizibilitate:
  - oferta se poate trimite oricum doar dupa preluare;
  - citirile AI din import costa.
- **Importul ramane doar dupa preluare.** D-OR-11 e inchisa de D-OR-21 (PO, 2026-12-12): inainte de preluare firma vede doar volumul estimat, fara lei (OR-8a); dupa preluare, si intervalul in lei calculat cu preturile ei.
- **OR-5a (livrat):** locul firmei trebuie sa fie `ACTIVE` sau `OFFER_SENT` (oferta trimisa se poate revizui), iar fisa de lucru sa vada cererea intreaga (`visibility = FULL`). Cererea se citeste doar prin `QuotesService.getClaimContext` (aceeasi mascare si aceleasi reguli ale membrului ca fisa). Butonul „Adaugă în ofertă piesele clientului” e pe fisa, in filele Ofertă si Proiect; firma fara `QUOTING_TOOL` il vede inactiv, cu „Disponibil cu {plan}” (D-OR-24), iar abonamentul expirat il face inactiv, cu motivul.

### 6.2 Ce se copiaza
| din cerere | in proiect |
|---|---|
| `RequestRoom.roomType` | tipul de camera: KITCHEN → bucatarie, BEDROOM → dormitor, DRESSING, LIVING, HALLWAY → hol, BATHROOM → baie, OFFICE → birou. PANTRY, LAUNDRY, BALCONY si PIECE_* → tipul cel mai apropiat, cu nota „de verificat” (tabelul exact in OR-5). |
| `lengthM` / `widthM` / `heightM` | mm, intregi (× 1000, rotunjit) |
| `answers` bucatarie | laturile A / B / C si inaltimea → lungimile peretilor; `frontMaterialBase` / `Wall` / `Island` → **categoria** frontului pe zona (PAL; MDF, MDF_INFOLIAT, MDF_VOPSIT, MDF_FURNIR → MDF, cu indiciul de finisaj; LEMN_MASIV, ALTUL → „nu e in catalog — alege”); chiuveta, frigiderul, electrocasnicele → propuneri de corpuri (OR-5) |
| `RequestRoomItem` | note pe camera; `systems[]` (PUSH, MANER, GOLA, AVENTOS, GLISANTE, BUTON_PRESIUNE) → indicii pentru deschidere si maner |
| `answers.config3d` (PIECE_*) | corpuri, in doi pasi (OR-5a, D-OR-19 / D-OR-31 / D-OR-32): tabelul din §6.5 |
| `answers.kitchen3d` (KITCHEN) | corpuri de bucatarie cu pozitia pe perete (D-OR-33): formatul din §6.6. Fara `kitchen3d`, bucataria ramane la importul AI (OR-5) |
| atasamentele `REQUEST` | **referinte** (id), afisate prin adrese presemnate; nu se copiaza fisierele |
| `RequestStudioScene.data` | peretii si golurile camerei, pentru 3D (OR-7) |
| `request_versions.version` | `quoting_projects.source_request_version` |

Decorul exact nu vine niciodata din cerere: clientul alege o categorie, firma alege decorul din catalogul ei.

### 6.3 Ce **nu** se copiaza
- Numele, telefonul, e-mailul si adresa exacta ale clientului (invariantele de mascare; datele vin doar prin fluxul existent).
- Textele libere ale clientului se copiaza exact cum i le arata platforma firmei in acel moment: mascate in marketplace, iar pe fisa de lucru, dupa preluare, cum le arata ea.

### 6.4 Cand cererea se schimba dupa import
- Proiectul arata „cererea s-a schimbat (v N → v M)”.
- Firma poate reimporta camerele afectate; nimic nu se rescrie singur.
- OR-5a: fiecare piesa are amprenta ei (`quoting_import_sources.fingerprint`). O piesa schimbata de client dupa import primeste semnul „S-a schimbat în cerere” pe randul corpului si in panou (`GET request-sources`), iar in pasul 1 starea `CHANGED`, bifata din oficiu; „Adaugă” o actualizeaza pe aceleasi id-uri, cu alegerile firmei pastrate; o parte a piesei stearsa de firma (de ex. oglinda holului) nu revine. Al doilea import al unei piese neschimbate nu scrie nimic. In proiect titlul cererii si numele scenelor intra mascate (`maskFreeText` / `maskSceneName`), fiindca proiectul il vede toata firma.

### 6.5 Piesele 3D (`config3d`) → corpurile ciornei (OR-5a)
Maparea e in `packages/shared/src/quoting-import.ts` (`planForRoom`): pura, determinista, fara AI. Serverul o ruleaza pe cererea citita de el; browserul nu trimite niciodata corpuri. Testele de aur: `quoting-import.test.ts` (shared, cu snapshot) si `quoting-import.engine.spec.ts` (backend: fiecare tip × configuratia implicita / initiala × soclul firmei 0 / 60 / 100 / 150 mm prin motor, fara nimic ignorat si cu zonele aplicate).

| piesa (PIECE_*) | corpul (tipul motorului) | cum |
|---|---|---|
| WARDROBE | `dor_dulap` (`dor_dulap_glisant` la `doorMode = SLIDING`) | un corp cu zone, coloana cu coloana, zona cu zona (sus → jos): OPEN / DOOR / DRAWERS si umplerea SHELVES / HANGING, cu numarul; inaltimile si latimile blocate in configurator raman blocate; la glisante usile vin din tip (DOOR → OPEN in zone); peste 0,65 m o coloana cu usa are doua foi |
| BOOKCASE / TV_UNIT / SHOE_CABINET / DRESSER / SIDEBOARD / WALL_CABINET | `liv_biblioteca` / `liv_comoda_tv` / `hol_pantofar` / `dor_comoda` / `corp_baza` / `corp_suspendat` | la fel, un corp cu zone |
| NIGHTSTAND | `dor_noptiera` cu zone | cantitate 2 daca clientul a cerut doua |
| DESK | `bir_birou` (forma masa) + `bir_corp_sertare` cu zone pe fiecare casetiera (420 mm) | semnul `composite` |
| BATHROOM_VANITY | `bai_masca` (pe picioare / plinta) sau `bai_masca_suspendata` + `prod_lavoar` (cantitate = numarul de lavoare) | usile si sertarele = unitati × 2; semnul `product` pe lavoar |
| ENTRYWAY | `hol_pantofar` (450 mm) + `hol_cuier` (agatatorile in `polite`, ca motorul) + `mob_oglinda` daca are oglinda | semnul `composite` |
| BED / TABLE / BENCH | `mob_pat` / `mob_masa` / `mob_banca` (OR-P, `piesa`) | patul: amprenta saltelei, depozitarea, tablia, baza cu lamele, tapitat; masa: forma, inaltimea, rama, 4 picioare |
| SOFA / ARMCHAIR / OTTOMAN | `prod_canapea` / `prod_fotoliu` / `prod_taburet_tapitat` (produs cumparat) | fara produs ales: semnul `product` („Alege”), pret „de completat” |

Ce nu alege clientul vine din implicitele firmei, cu semn:
- **soclul**: carcasa = inaltimea clientului − soclul firmei (`plinthHeightMm`; la bucatarie `plinthHeightKitchenMm`), ca piesa sa ramana la inaltimea ceruta; semnul `plinth` cand soclul firmei difera de baza din configurator (plinta 60 mm, picioare 120 mm). Daca toate zonele unei coloane au inaltimea blocata, cea mai inalta se deblocheaza (soclul trebuie sa incapa); daca toate coloanele au latimea blocata, ultima se deblocheaza;
- **materialul**: PAL → grupa `SHEET`, MDF* → `MDF_FINISHED`; grupa egala cu frontul implicit al firmei → semnul `decor` (de verificat), alta grupa → `front` (alege); „recomandarea firmei” → `firmMaterial`. Decorul exact nu vine niciodata din cerere;
- **manerele** (`frontStyle = HANDLE`) → `deschidere: balamale` + semnul `handle`; PUSH → `push`; usile care se ridica → semnul `pistons`.

Semnul `zonesDontFit` („Alege: zonele”) il pune serverul in pasul 1, dupa calcul: soclul firmei a micsorat carcasa si motorul nu mai poate aseza zonele, deci interiorul si fronturile nu sunt in pret (in spatiul de lucru apare avertizarea motorului).
Semnele „Alege” sunt `front`, `product` si `zonesDontFit`; restul sunt „De verificat”. „Am verificat” (panoul corpului) le scoate.
Piesele care nu incap intr-un corp (peste 50 de compartimente, `TOO_COMPLEX`) sau cu date care nu se citesc (`INVALID`) apar in pasul 1 ca „Nu se poate adăuga”, fara bifa.

Camerele de ofertare: piesele unei scene Studio (legate prin `requestEntryIds`) intra in camera `cerere-<scena>`, cu numele scenei; celelalte in „Piese din cerere” (`cerere-piese`); bucataria in `cerere-<camera>`, „Bucătărie”. Tipul camerei = tipul cel mai des al pieselor ei. Id-ul corpului e determinist: `imp-<camera cererii>-<parte>`.

### 6.6 Bucataria desenata in 3D (`kitchen3d`, D-OR-33)
Formatul e pregatit in `packages/shared` (`kitchen3dSchema`), testat cu o bucatarie de proba in L; constructorul care il scrie nu exista inca (sprintul bucatariilor 3D). O camera KITCHEN cu `answers.kitchen3d` intra in import ca orice piesa.

| camp | tip | note |
|---|---|---|
| `version` | 1 | |
| `walls[]` | `{id, lengthMm, heightMm?}` | peretii, cu id unic |
| `units[]` | `{id, wall, level, kind, offsetMm, widthMm, heightMm?, depthMm?, mountingHeightMm?, doors?, drawers?, shelves?, corner?}` | `level`: BASE / WALL / TALL; `kind` permis pe nivel (`KITCHEN3D_KINDS_BY_LEVEL`): DOORS, DRAWERS, OPEN, SINK, CORNER, OVEN, DISHWASHER, FRIDGE, HOOD, FLAP, PANTRY, FILLER; `offsetMm` = distanta de la capatul stang al peretelui; corpul nu iese din perete; coltul cere `corner {otherWall, armMm}` pe alt perete |
| `frontStyle` | PUSH / HANDLE | optional |

Validari: id-uri unice, peretele exista, felul e permis pe nivel, corpul nu iese din perete; coltul sta la un capat al peretelui lui, iar bratul (`armMm`) incape pe peretele vecin. Materialul fronturilor: `frontMaterialBase` pentru corpurile de jos si coloane; `frontMaterialWall` pentru cele suspendate doar cu `separateFrontMaterials`.

Maparea: tipurile `buc_*` (baza, sertare, chiuveta, colt, cuptor, masina de vase, frigider = coloana + front, hota, suspendat, clapeta, coloana, panou de umplere), `sursa.pozitie {perete, ordine, cotaMm, inaltimeMontajMm}` si semnele `kitchenPlan` (pozitia e a clientului), `appliance` (electrocasnicul nu intra in pret) si `handle`.

---

## 7. Trimiterea ca oferta (`Quote` / `QuoteVersion`)

### 7.1 Conditii
- Toate regulile `QuotesService` raman: loc de preluare activ al firmei, cerere deschisa, rol care nu e `EMPLOYEE_MANAGED`, permisiuni pe campuri, cel mult 3 versiuni.
- Unealta **nu ocoleste** niciuna; `GET /send-options` spune ce cale e posibila:
  - fara oferta → `createQuote`;
  - cu o cerere de modificare a clientului in asteptare → `revise`;
  - oferta expirata → `reoffer` (consuma un loc);
  - dupa 3 versiuni → `extra`;
  - altfel: nu se poate trimite acum.
- OR-6 (implementat): `QuotingSendService` (`modules/quoting/send`) intoarce calea sau motivul (`QUOTING_SEND_BLOCK_REASONS`, in ordinea: doar citire → `EMPLOYEE_MANAGED` → proiect arhivat → fara preluare → versiune deja trimisa → produse fara pret → fara total → campurile PRICE / DESCRIPTION needitabile → locul / cererea (la prima oferta si DELIVERY_TERM / WARRANTY) → starea ofertei). La trimitere, inainte de randare, campurile atinse se verifica cu aceeasi regula ca QuotesService (touchedFieldKeys, fata de ultima varianta). In tranzactia ofertei, carligul verifica din nou ca oferta e inca expirata (reoffer) si ca proiectul nu a fost arhivat. `reoffer` doar pe oferta **expirata** (regula `QuotesService` permite si SENT, dar unealta urmeaza `docs/20`). Doar citire (D-OR-16 / D-OR-27): optiunile spun motivul, iar `POST …/send` e oprit de `QuotingAccessGuard` (403 cu `readOnly`).
- Trimiterea cheama metodele `QuotesService` (`createQuote` / `reviseQuote` / `reofferModify` / `extraVersion`) cu un carlig in aceeasi tranzactie (`QuoteWriteHooks.afterVersion`): randul `quoting_project_sends` si proiectul `SENT` se scriu impreuna cu versiunea ofertei; `project_version_id` unic opreste a doua trimitere a aceleiasi versiuni. Raspunsul e `QuoteDto` (idempotenta prin cheia ofertei, ca la formularul obisnuit).

### 7.2 Ce campuri se completeaza
| camp `QuoteVersion` | din versiunea inghetata |
|---|---|
| `price` | firma platitoare de TVA: `final_total` cu `VAT_INCLUDED` (sau `net_total` cu `VAT_EXCLUDED`, la alegere); firma neplatitoare: `net_total` cu `NOT_VAT_PAYER` |
| `vatRatePercent` | TVA-ul din reguli. **Motorul foloseste TVA 0 cand `Company.isVatPayer = false`**, ca pretul sa nu contina TVA facturat de o firma neplatitoare. OR-6: oferta scrie cota platformei (`vat_rate`, ca `QuotesService`); daca cota din reguli (cea din versiune) difera, regimurile cu TVA sunt refuzate (`RATE_DIFFERS`), ca totalul trimis sa fie exact cel din versiune. Firma neplatitoare: doar `NOT_VAT_PAYER` cu netul. |
| `currency` | RON implicit; EUR → conversie cu cursul inghetat in versiune |
| `roomPrices` | doar daca **fiecare** camera din proiect e legata de o camera a cererii: impartire proportionala cu subtotalurile pe camere, rotunjita la ban, restul la camera cea mai mare. Altfel, `roomPrices` lipseste. OR-5a: legatura e pe corp (`sursa.cheie = room:<RequestRoom.id>`), nu pe camera de ofertare (o scena Studio poate aduna mai multe camere ale cererii); OR-6 aduna subtotalurile corpurilor pe camera cererii. |
| `deliveryTermValue` / `Unit` | zilele de lucru din manopera A (echipa) + zilele de aprovizionare → `WORKING_DAYS`; editabil. OR-6: `result.livrare.zileTotal` (1…520), altfel termenul ultimei versiuni a ofertei |
| `warrantyMonths` | din regulile documentului. OR-6: regulile nu au garantie → camp pe ecran, precompletat din ultima versiune a ofertei (la prima oferta, gol) |
| `includesTransport` / `includesAssembly` | adevarat daca linia de transport / montaj > 0 |
| `validityDays` | din reguli (≤ 365) |
| `description` | rezumat pe camere si corpuri, generat si editabil (≤ 5000 de caractere), fara suruburi (PLAN §4) |
| `attachmentIds` (≤ 5) | PDF-ul „Detaliu oferta” din versiune, in formatul platformei; imagini ale corpurilor (D-OR-9, hotarata 2026-12-12: intai imagini). OR-6: PDF-ul + cel mult 4 desene frontale 2D cu cote (PNG, cate unul pe camera sau pe perete), randate pe server si scrise ca atasamente SAFE ale versiunii. Desenele sunt o lista de surse (`SEND_IMAGE_SOURCES`, felul `front_2d`); OR-7a adauga cadrele 3D ca sursa noua, fara cod nou de trimitere. |

**OR-6, D-OR-14 hotarata (PO, 2026-12-13):** datele firmei nu se ascund de client: „Detaliul ofertei” poarta blocul firmei din PDF-ul ofertei platformei (numele, CUI, Reg. Com., adresa). Telefonul si e-mailul firmei raman dupa regula de azi pana la PL-2 (nu apar in detaliu). Textele generate (numele pieselor, descrierea) trec prin `maskContactInfo`; descrierea editata de om urmeaza regula formularului obisnuit al ofertei. Costurile, adaosurile, leii de manopera si suruburile nu ajung la client (lista din detaliu e cea a ofertei PDF, fara liniile de suruburi).

Istoric — **fara date de contact ale firmei** in descriere si in fisiere:
- regula `docs/03` e1-1 / D-E5-6 spune ca datele firmei ajung la client doar dupa acceptare (PO, 2026-12-12, D-OR-14 / D-OR-34: datele firmei nu se ascund de client; regula se actualizeaza in sprintul PL-2; pana atunci unealta nu adauga date de contact ale firmei);
- antetul firmei (telefon, e-mail) e folosit doar pe documentele pentru clientii din afara platformei.

### 7.3 Dupa trimitere
- Se scrie `quoting_project_sends`; proiectul trece in `SENT` (OR-6: in tranzactia ofertei; daca oferta e refuzata, atasamentele urcate se sterg).
- Evenimentele existente ale ofertelor (prin `EventBusService`) raman singura sursa de notificari.
- Pretul trimis ramane inghetat: versiunea nu se mai schimba.

### 7.4 Ce vede clientul
- Pretul, campurile, descrierea si PDF-ul atasat.
- D-OR-9 (PO, 2026-12-12): „Întâi imagini, apoi 3D” — la OR-6 imagini; vizualizarea 3D interactiva pe pagina ofertei in OR-7a.

---

## 8. Migrarea primei firme (din aplicatia veche)

### 8.1 Sursa
- **Exportul prin API-ul aplicatiei vechi**, cat inca ruleaza: `GET /api/materiale`, `/api/sabloane`, `/api/oferte` (+ `/api/oferte/:id`) si `/api/setari` pentru blocul `firma`. Serverul vechi nu intoarce niciodata cheile AI.
- Sau: o copie a volumului de productie facuta de PO.
- Datele locale din depozitul vechi **nu** sunt reprezentative: sunt mult mai putine oferte decat arata contorul, iar cele existente nu au corpuri.
- Fisierul de configurare cu cheile AI nu se citeste si nu se copiaza.

### 8.2 Pasii (scriptul `apps/backend/prisma/import-ofertare-rapida.ts`)
- **Cum ruleaza:** cu `--dry-run` (raport, fara scriere) si idempotent (cheia = id-ul vechi).
1. **Catalogul.**
   - Fiecare articol din `materiale.json` se potriveste cu `supplier_catalog_items` dupa `(furnizor, cod)` → `company_catalog_selections`, cu pretul firmei ca `price_override`.
   - Fara potrivire → `company_catalog_items`.
   - Variantele (`glisiera_bile`, `tandembox`, `picior_reglabil`) → `attributes.variants` / `variant_price_overrides`.
   - `pretFrontSticla` → un articol `GLASS` per m², cu acelasi pret.
2. **Rolurile.**
   - Cele ≈ 35 de id-uri scrise in cod → `company_role_defaults`, pe rolul lor (tabelul din §9.2).
   - Regulile „primul activ” (PFL pentru spate si fund de sertar, PAL pentru corp si front, blat) → valori implicite explicite, egale cu primul articol activ de azi.
3. **Regulile** (`setari`, 65 de chei) → `company_pricing_rules`, cu conversiile de unitati:
   - procentele scrise ca numere intregi (`avansProcent`, procentul de montaj din oferta) → N / 100;
   - `manoperaOra` in EUR → tarif in EUR pastrat ca moneda, convertit la calcul;
   - `oreAtelierPeZi` → o echipa implicita cu acelasi total de ore pe zi (oameni × ore pe zi = valoarea veche, eficienta 1);
   - minutele `op*` → activitati (§9.7).
   - Cheile moarte (`lungimeBlatImplicita`, `firma.valabilitate`) se raporteaza, nu se migreaza tacut.
4. **Sabloanele** (`sabloane.json`, azi gol) → `quoting_templates`.
5. **Ofertele.**
   - Fiecare oferta → `quoting_projects` (`legacy_number` = `OF-YYYY-NNNN`, `recipe_set = v1`) + o versiune.
   - **Statusul (D-OR-17):** `ciorna` → `DRAFT`; `trimisa` / `acceptata` / `refuzata` → `ARCHIVED`, cu statusul vechi in `legacy_status`. Pe toate: data ofertei ca `created_at`, totalul salvat in `legacy_total`. Un proiect arhivat se poate readuce la ciorna.
   - **„Clean import” (D-OR-37, sprintul 18b):** clientul, `clientContact`, numele vechi al proiectului (`proiect`, de regula numele clientului) si notele ofertei (`note`, text liber) **nu se citesc si nu se scriu nicaieri** (nici in ciorna, nici in versiune, nici in raport). De pe corpuri si camere se scoate textul liber pe care motorul nu-l citeste: `observatii` (observatiile de productie), `materialHint`, `incredere`, `nota` / `note` / `notite` / `comentariu` si orice cheie de contact (`client`, `contact`, `telefon`, `email`, `adresa`); raportul spune doar numele cheilor scoase („campuri ignorate: corpuri.observatii”), fara valori. Titlul proiectului e mereu „Oferta veche <numar>”. Raportul (si `--dry-run`) spune cate oferte scrise aveau astfel de date („lasate deoparte”). Raman numele camerelor, corpurilor si liniilor extra (fara ele lista de piese si paritatea nu se pot verifica); vezi „Probleme cunoscute dupa 18b”. Corpurile sabloanelor (`sabloane[].corpuri`) pierd acelasi text liber. Numarul din raport cuprinde si ofertele care aveau doar text liber pe corpuri (de ex. `incredere`, pus de aplicatia veche pe corpurile citite cu AI), deci e o margine de sus.
   - Versiunea are `price_snapshot` cu catalogul exportat si `result` recalculat.
   - **Acceptarea:** pentru fiecare oferta, totalurile din motorul nou, cu datele migrate, sunt egale la ban cu totalurile motorului vechi (copia inghetata din `packages/pricing/legacy`), cu catalogul exportat.
   - Diferentele asteptate (reparatia bifei „Activ”) se listeaza pe oferta in raport. O diferenta e „asteptata” doar daca dispare cand articolele inactive se taxeaza ca in aplicatia veche (recalcul); orice alta diferenta opreste scrierea (poarta de paritate).
- **Proba si a doua rulare (review OR-3):** `--dry-run` ruleaza acelasi drum ca scrierea, intr-o tranzactie anulata la final. Daca firma a schimbat intre timp randuri deja migrate (pret, arhivare, reguli, articol implicit), rularea le listeaza si refuza; `--overwrite` le suprascrie cu exportul.
- **Runda 2 a review-ului:**
  - o oferta cu peste 5.000 de piese de debitat (limita unui calcul, `TOO_MANY_PIECES`) e o eroare pe oferta, verificata inainte de motorul vechi (care ar face nesting fara limita); rularea continua cu celelalte, scrierea se refuza;
  - un articol vechi nu se potriveste cu un articol comun inactiv (adminul l-a oprit) si nici daca n-are pret de baza: ramane articol propriu, cu motivul in `notMatched`;
  - un id vechi sta pe un singur rand: daca la a doua rulare articolul ar trece intre selectie si articol propriu, sau pe alt articol comun, e o divergenta; cu `--overwrite` randul vechi se retrage (fara id vechi, oprit; articolul propriu si arhivat) inainte de scriere;
  - un articol implicit pe rol sters de firma e tot o divergenta (nu se readuce in tacere);
  - diferenta „asteptata” acopera doar bifa „Activ” din export: un articol activ in export, dar inactiv in catalogul citit din baza, face diferenta neasteptata;
  - proba nu mai blocheaza randul firmei (doar un lacat consultativ pe firma, comun cu scrierea): firma poate lucra cat ruleaza proba. Randurile pe care proba le scrie si le anuleaza raman blocate pana la final, deci proba se ruleaza cand firma nu lucreaza in catalog.
6. **Blocul `firma`.**
   - `nume` si `cui` se compara cu `Company`, nu se suprascriu.
   - Sloganul, telefonul, e-mailul, adresa si conditiile → `company_pricing_rules.document`, doar pentru documentele din afara platformei.
7. **Contorul** (`an`, `ultimul`) → `quoting_number_counters`, ca numerotarea sa continue.

### 8.3 Cine si cand
- Scriptul il ruleaza operatorul (PO) pe productie, dupa OR-3 si dupa ce firma si-a facut contul de firma.
- Aplicatia veche ramane inghetata si se opreste dupa ce oamenii lucreaza doar in platforma (PLAN, „Dupa Sprint 4 (sau dupa 6)”).
- Niciun pret, adaos sau date de contact ale firmei nu intra in fisierele din depozit: depozitul e public.

---

## 9. Forma datelor pentru motorul v2

### 9.1 Principiul: lista de azi devine date, cu preturi identice
- Lista de materiale de azi (cod imperativ, id-uri fixe, cantitati constante) se rescrie ca **setul de retete `v1` al platformei**, cu exact aceleasi cantitati, rotunjiri si comportamente la lipsa.
- **Testul de paritate** (OR-2) compara, pe fiecare corp din setul de aur extins (OR-1), liniile `(articol, cantitate, pret unitar, valoare)` dintre motorul vechi si motorul v2 cu `recipe_set = v1`.
- Orice diferenta opreste sprintul.
- Forma de mai jos e propunerea D-OR-6. Tabelele de catalog din OR-3 depind de ea, deci trebuie confirmata inainte ca OR-3 sa inceapa in paralel cu OR-1 / OR-2.

### 9.2 Rolurile
Fiecare articol are un rol. Rolurile platformei, cu sursa lor de azi (`motor.js`):

| rol (cod) | id-ul de azi | regula de azi | la lipsa |
|---|---|---|---|
| `HINGE` | `balama_amortizare` | balamale pe usa dupa inaltime: ≤ 900 → 2, ≤ 1500 → 3, ≤ 2000 → 4, altfel 5 (motor.js:237) | WARN |
| `HINGE_PUSH`, `PUSH_OPENER` | `balama_standard`, `push_opener` | cand deschiderea e „push” | WARN |
| `HINGE_CORNER` | `balama_unghi` | corp de colt | WARN |
| `HINGE_PLATE` | `placuta_balama` | una pe balama, pentru orice id `balama_*` | SKIP |
| `DRAWER_BALL_SLIDE` | `glisiera_bile` | varianta dupa lungime (`LUNGIMI_GLISIERE`) | WARN; pretul de baza daca lipseste varianta |
| `DRAWER_BOX_SYSTEM` | `tandembox` | varianta dupa lungime (`LUNGIMI_TANDEMBOX`) | WARN |
| `HANDLE` | `maner` | unul pe usa sau pe sertar | WARN |
| `LEG` | `picior_reglabil` | 4, sau 6 daca latimea > 1000 sau la colt; varianta = inaltimea plintei (80 / 120) | WARN |
| `LEG_SUPPORT`, `PLINTH_CLIP` | `suport_picior`, `clips_plinta` | un suport pe picior; clipsuri = picioare / 2 | SKIP |
| `SHELF_SUPPORT` | `suport_polita` | 4 pe polita pe compartiment, 8 la colt | WARN |
| `HANGING_RAIL`, `WALL_HANGER`, `COAT_HOOK` | `bara_haine`, `agatator_suspendat`, `agatatoare_cuier` | | WARN |
| `SLIDING_DOOR_SET` | `glisante_set` | rezerva cand lipsesc articolele ÄDOOR | WARN |
| `SLIDING_ROLLER`, `SLIDING_TRACK_TOP`, `SLIDING_TRACK_BOTTOM` | `adoor_role`, `adoor_sina_sus`, `adoor_sina_jos` | toate trei sau niciunul (grup) | SKIP (grup) |
| `SLIDING_DAMPER`, `SLIDING_HANDLE_PROFILE` | `adoor_amortizor`, `adoor_profil_maner` | | SKIP |
| `LIFT_PISTON`, `BOTTLE_PULLOUT`, `CAROUSEL`, `LED_KIT` | `pistoane_clapeta`, `flacon_jolly`, `polita_rotativa`, `kit_led` | | WARN |
| `LED_STRIP`, `LED_DRIVER`, `LED_SWITCH` | `led_banda`, `led_driver`, `led_intrerupator` | elemente de camera | WARN |
| `EDGE_BAND_THIN`, `EDGE_BAND_THICK` | `cant_04`, `cant_2` | grosimea e scrisa in cod | ZERO |
| `CONNECTOR_CONFIRMAT`, `CONNECTOR_CAP` | `surub_confirmat`, `capac_surub` | dupa `imbinare = confirmat`; 8 (+ 4 daca H > 1500) | WARN |
| `CONNECTOR_MINIFIX_CAM`, `CONNECTOR_MINIFIX_BOLT`, `CONNECTOR_MINIFIX_CAP` | `minifix_excentric`, `minifix_bolt`, `capac_minifix` | dupa `imbinare = demontabil` | WARN |
| `WOOD_SCREW_4X16` | `holzsurub_4x16` | 4 pe balama, 8 pe set de glisiere, 6 pe tandembox, plus alte locuri (motor.js:282, 295, 340, 367, 437, 586, 594) | WARN |
| `WOOD_SCREW_3X16` | `holzsurub_3x16` | unul la fiecare 150 mm din perimetrul spatelui | WARN |
| `WOOD_DOWEL` | `diblu_lemn` | 4 sau 6 pe corp | WARN |
| `PLINTH_PVC` | `plinta_pvc_${h}`, altfel `plinta_pvc` | varianta dupa inaltime, cu rezerva | WARN |
| `WORKTOP_CUTOUT`, `WORKTOP_JOINT` | `decupaj_blat`, `imbinare_blat` | | WARN |
| `CARCASS_SHEET`, `FRONT_MATERIAL`, `BACK_PANEL`, `DRAWER_BOTTOM`, `WORKTOP` | primul PAL / PFL / blat activ | pozitia in lista | FALLBACK |

**Comportamentul la lipsa** e camp de date (`missingPolicy`):
- `WARN_EXCLUDE`: avertizare, linia nu intra in pret;
- `SKIP`: sarit in tacere;
- `ZERO_PRICE`: pret 0, cu avertizare (la corp, linie cu pret 0; intr-o camera doar avertizarea, fara linie);
- `FALLBACK_FIRST_ACTIVE`: primul articol activ, cu avertizare.

**Rolurile noi din v2** (absente azi), toate in setul `v2`:
- `EURO_SCREW` (6,3 × 13);
- `M4_SCREW` (manere);
- `LEG_SUPPORT_SCREW`;
- `WALL_HANGING_RAIL`, `WALL_PLUG`, `WALL_SCREW`;
- `ANTI_TIP_BRACKET`;
- `CABINET_CONNECTOR` (intre corpuri);
- `PLINTH_END_CAP`, `PLINTH_CORNER`, `PLINTH_SEAL`;
- `WORKTOP_END_CAP`, `WORKTOP_JOINT_PROFILE`, `SILICONE`;
- `DOOR_BUMPER`;
- `GLUE`;
- `PACKAGING`.

Cantitatile exacte de azi nu se rescriu in acest document: se copiaza din `motor.js` in OR-2, iar testul de paritate le dovedeste.

### 9.3 Articolul implicit pe rol si suprascrierile pe corp
**Rezolvarea unui rol la un articol** (primul gasit castiga):
1. suprascrierea pe front sau componenta (doar materialele, §9.6);
2. suprascrierea pe corp;
3. valoarea implicita pe camera;
4. valoarea implicita pe proiect;
5. `company_role_defaults`;
6. regula de lipsa a liniei.

**Suprascrierile pe corp** (campuri noi pe corp, toate optionale):
- `handleItemId`;
- `hingeItemId`;
- `drawerSystem`: `BALL_SLIDE` / `BOX_SYSTEM`, plus `drawerSystemItemId`;
- `legItemId`.

Corpurile fara aceste campuri se comporta ca azi.

### 9.4 Retetele
```ts
type Driver =
  | 'CABINET' | 'DOOR' | 'HINGE' | 'DRAWER' | 'HANDLE' | 'SHELF'
  | 'JOINT_POINT' | 'LINEAR_M' | 'AREA_M2' | 'ADJACENT_PAIR' | 'TALL_CABINET'
  | 'LEG' | 'COMPARTMENT' | 'FILLER' | 'END_PANEL' | 'APPLIANCE_FRONT'
  | 'WORKTOP_CUTOUT' | 'WORKTOP_JOINT' | 'LED_RUN' | 'SLIDING_DOOR' | 'ROOM';

type RecipeLine = {
  componentRole: string;          // rolul componentei, rezolvat ca in 9.3
  qty: number;                    // pe unitatea de driver
  driver: Driver;
  measure?: 'EDGE_THIN' | 'EDGE_THICK' | 'BACK_PERIMETER' | 'PLINTH' | 'WORKTOP' | 'LED' | 'CORNICE' | 'FRONT_AREA' | 'GLASS_AREA';
  step?: number;                  // ex. 150 (mm): ceil(masura / step)
  rounding?: 'NONE' | 'CEIL' | 'FLOOR' | 'ROUND';
  condition?: Condition;          // vezi lista de sub bloc
  variantBy?: 'SLIDE_LENGTH_FROM_DEPTH' | 'PLINTH_HEIGHT' | 'DOOR_HEIGHT';
  missingPolicy: 'WARN_EXCLUDE' | 'SKIP' | 'ZERO_PRICE' | 'FALLBACK_FIRST_ACTIVE';
  group?: string;                 // toate liniile grupului sau niciuna (ÄDOOR)
  fallbackRecipe?: string;        // ex. glisante_set cand grupul ÄDOOR lipseste
};

type Recipe = { code: string; appliesTo: string; recipeSet: 'v1' | 'v2'; lines: RecipeLine[] };
```

`Condition` poate cere:
- forma corpului (`corner`, `tall`, `upper`);
- o optiune (`opening = push`, `joinery = minifix`);
- un prag de dimensiune (`heightMm > 1500`, `widthMm > 1000`);
- tipul de corp.

**Exemple:**
- „Balama: 1 placuta + 2 euro 6,3 × 13” devine reteta `HINGE.standard` cu liniile:
  - `HINGE_PLATE` × 1 / `HINGE`;
  - `EURO_SCREW` × 2 / `HINGE` (setul `v2`).
- In `v1`, aceeasi reteta pastreaza `WOOD_SCREW_4X16` × 4 / `HINGE`, ca azi.
- „Maner bara: 2 × M4 × 25” devine reteta `HANDLE.bar` cu linia `M4_SCREW` × 2 / `HANDLE`.

**Driverele se numara in motor**, din geometria corpului (aceleasi cifre ca `layoutCorp`) si din optiuni:
- `ADJACENT_PAIR` = perechi de corpuri vecine pe acelasi perete (din ordinea pe perete);
- `TALL_CABINET` = corpuri cu forma `tall`.

### 9.5 Ce nu e driver
Cateva reguli raman in motor, ca **reguli de firma** (`company_pricing_rules.advanced`), nu ca retete:
- numarul de balamale pe usa dupa inaltime (tabel);
- grosimea placii (din articolul `CARCASS_SHEET`, in locul constantei `G = 18`);
- rosturile fronturilor;
- jocul sertarelor;
- inaltimea cutiei de sertar (150);
- banda de cornisa (100);
- reducerea de median ÄDOOR (50);
- `compartimentMax` si celelalte reguli de constructie (§9.11).

Datele migrate pastreaza valorile de azi.

### 9.6 Fronturile: zone si componente
- **Pe camera:** `carcass`, `frontLower` (jos), `frontUpper` (sus), `frontTall` (coloane), `worktop`.
- **Zona unui corp** vine din tipul lui:
  - `def.superior` → sus;
  - tipurile inalte → coloane;
  - restul → jos.
- **Componentele de front:** `DOOR`, `DRAWER_FRONT`, `END_PANEL`, `FILLER`, `PLINTH`, `CORNICE`, `APPLIANCE_FRONT`.
- **La coloane:** `DOOR_UPPER` ia implicit zona „sus”, `DOOR_LOWER` zona „jos”.

**Ordinea de rezolvare a materialului unei piese** (primul definit castiga):
1. suprascrierea pe frontul individual (`fronts[i].materialId`);
2. suprascrierea pe componenta corpului (`frontMaterials.DOOR`, `.DRAWER_FRONT` …);
3. `palFrontId` al corpului (campul de azi);
4. zona camerei, pentru zona componentei;
5. valoarea implicita a proiectului (`materialeImplicite.palFrontId`);
6. `company_role_defaults[FRONT_MATERIAL]`;
7. primul PAL activ, cu avertizare (comportamentul `R` de azi).

**Plinta:**
- `plintaAlteCamere = "front"` → materialul componentei `PLINTH`;
- `"pvc"` → rolul `PLINTH_PVC`.

**Paritatea.** Un corp de azi are doar `palFrontId`, deci toate componentele lui se rezolva la acelasi material, ca azi.

**Fiecare piesa poarta `materialId`.** Pe material se calculeaza:
- costul;
- lista de debitare;
- planul de taiere (grupat pe material si grosime);
- taxarea pe placi intregi;
- raportul PAL / MDF.

**Inaltimile pe front.** `fronts: [{kind, heightMm?, materialId?}]`. Fara `heightMm`, impartirea ramane egala, ca azi.

### 9.7 Manopera A: ore de om
- **Doua surse de ore**, amandoua date, nu cod:
  - **„pe tip de corp”**: `baseHours[tipCorp]` + cresteri `{driver, hoursPerUnit, condition}`. Migrate exact din cele 43 de valori `oreBaza` si cele ≈ 26 de cresteri de azi. **Testele de aur folosesc sursa asta** (`manoperaMod = "corp"`).
  - **„pe operatii”**: minute pe operatie (`op*`), legate de activitati.
- **Activitatile:** `CUTTING`, `EDGE_BANDING`, `DRILLING`, `ASSEMBLY`, `FINISHING`, `INSTALLATION`.
- **Tarifele:** fiecare activitate are tariful ei (lei/ora sau EUR/ora). Implicit, toate = `manoperaOra` de azi, ca preturile sa nu se schimbe.
- **Echipa** (pe proiect, cu valori implicite din reguli):
  - `people`, `hoursPerDay`, `efficiency`;
  - zile = ceil(ore / (oameni × ore pe zi × eficienta)).
  - Suprascriere manuala `{people, days}`: daca e aleasa, orele de pret = oameni × zile × ore pe zi.
- **Termenul:** zilele de lucru, plus `zileAprovizionare`, plus minimul `zileLucruMin`, numarate pe calendarul de lucru al platformei (invarianta 3.3), nu pe lista de sarbatori din motorul vechi.
- **Elementele de camera** (imbinari de blat, cornisa, LED) raman in minute, ca azi.

### 9.8 Manopera B: procent din costul fiecarei piese
- **Categoriile** (procent pe categorie):
  - `CARCASS_PAL`, `FRONT_PAL`, `FRONT_MDF`, `GLASS`, `WORKTOP`, `EDGE_BAND`, `HARDWARE`;
  - PFL → `CARCASS_PAL`; consumabilele → `HARDWARE` (D-OR-6, confirmata pe 2026-12-10).
- **Baza** = costul piesei calculat de motor:
  - **fara adaos**;
  - **cu pierderile incluse** implicit;
  - `excludeWaste: true` scoate pierderile;
  - adaosul nu intra niciodata in baza.
- **Optional:** un minim pe piesa si un minim pe corp.
- **Adaosul pe manopera** (`adaosManopera`) se aplica si lui B, ca azi lui A (confirmat de PO, D-OR-6).
- **A si B se calculeaza mereu amandoua.**
  - `labour.pricedBy = 'A' | 'B'` alege ce intra in pret.
  - Ecranul arata diferenta si avertizeaza peste ±15 %.
  - Termenul vine din A, oricare ar fi modul de pret.
- **Fara dubla taxare:**
  - debitarea sau cantuirea cumparate ca serviciu se declara in regula firmei `purchasedServices` (`CUTTING`, `EDGE_BANDING`), nu prin roluri `SERVICE` in necesar; in modul „pe operatii” anuleaza minutele activitatii respective; in modul „pe tip de corp” (implicitul firmelor noi) nu scad nimic din A, pentru ca orele pe tip de corp nu se impart pe activitati;
  - montajul procentual si montajul pe ore nu pot fi active deodata (validare);
  - baza lui B nu contine adaos.
- **Calibrarea:**
  - dupa o lucrare, firma introduce orele reale;
  - aplicatia propune corectii, dar nu le aplica singura.

**Procentele implicite — hotarate de PO pe 2026-12-10, varianta „cant cel mult 200 %” (punct de plecare aproximativ, pe preturi anonimizate):**

| Categorie | Procent ales | Fitul liber (referinta) | Parte din B (ales) |
|---|---|---|---|
| CARCASS_PAL | 200 % | 155 % | 57,4 % |
| FRONT_PAL | 175 % | 0 % | 11,6 % |
| FRONT_MDF | 10 % | 15 % | — (doar in proba MDF) |
| GLASS | 60 % | 65 % | 2,1 % |
| WORKTOP | 30 % | 25 % | 5,0 % |
| EDGE_BAND | 200 % | 1000 % | 7,9 % |
| HARDWARE | 35 % | 25 % | 16,0 % |

- **Eroarea setului ales** (aceleasi 631 de corpuri, aceeasi metoda de masurare ca la fit):

| Grup | Corpuri | Eroare medie | Abatere medie | Mediana | In ±15 % |
|---|---|---|---|---|---|
| **Total** | 631 | 25,1 % | −10,5 % | 18,8 % | 42,9 % |
| baie | 58 | 27,2 % | −27,2 % | 26,8 % | 15,5 % |
| birou | 28 | 26,3 % | −26,3 % | 33,3 % | 3,6 % |
| bucatarie | 314 | 22,0 % | −17,8 % | 13,1 % | 53,8 % |
| dormitor | 93 | 28,2 % | +3,2 % | 31,4 % | 25,8 % |
| dressing | 35 | 14,7 % | +10,8 % | 13,0 % | 60,0 % |
| general | 26 | 39,2 % | −16,7 % | 17,2 % | 30,8 % |
| hol | 31 | 30,4 % | +20,3 % | 12,5 % | 71,0 % |
| living | 46 | 20,8 % | −6,9 % | 23,5 % | 37,0 % |
| cu CARCASS_PAL | 617 | 23,5 % | −9,2 % | 18,6 % | 43,3 % |
| cu FRONT_PAL | 564 | 24,1 % | −13,3 % | 18,3 % | 44,3 % |
| cu GLASS | 22 | 28,6 % | −9,3 % | 27,7 % | 18,2 % |
| cu WORKTOP | 185 | 18,4 % | −9,6 % | 11,5 % | 54,6 % |
| cu EDGE_BAND / HARDWARE | 631 | 25,1 % | −10,5 % | 18,8 % | 42,9 % |
| fronturi MDF (proba) | 564 | 28,0 % | −19,2 % | 21,3 % | 35,6 % |

- **Pe ofertele din setul de aur** (procentele alese; manopera camerei e aceeasi in A si B):
  - bucataria in L: A 2.660,45 lei, B 2.325,48 lei (−12,6 %); pe corp, de la −40,5 % (hota) la +24,9 % (coltul);
  - dormitorul: A 2.566,84 lei, B 3.088,41 lei (+20,3 %, peste pragul de avertizare);
  - oferta mixta (living, hol, baie): A 2.836,15 lei, B 2.601,49 lei (−8,3 %).
- **De ce nu fitul liber:** fitul minimizeaza exact eroarea fata de ore, dar ajunge la cant 1000 % si front PAL 0 %. PO a ales un set care seamana cu felul in care gandeste o firma (cantul cel mult 200 %), cu o eroare mai mare. Testul `v2-calibration` reface ambele seturi si verifica: procentele fitului liber si eroarea lui medie (17,4 %), plus eroarea, abaterea si partea in ±15 % a setului ales pe TOTAL (25,1 % / −10,5 % / 42,9 %). Randurile pe categorie, coloana „Parte din B” si cifrele pe oferta sunt doar orientative: le reface `scripts/calibreaza-b.mjs`, nu le verifica testul.

**Fitul liber (OR-2, referinta):**
- **Cum s-au obtinut** (`packages/pricing/scripts/calibreaza-b.mjs`, determinist; testul `v2-calibration` reface calculul):
  - cele 631 de corpuri din setul de aur extins cu orele „pe tip de corp” (38 de tipuri), cu catalogul **anonimizat** din fixturi, nu cu preturile reale;
  - tinta: B = manopera A a fiecarui corp; eroarea relativa, fiecare tip de corp cantareste la fel;
  - cele mai mici patrate cu procente ≥ 0, apoi rotunjire la pasi de 5 % (combinatia jos / sus cu eroarea cea mai mica);
  - FRONT_MDF nu apare in setul de aur: s-a calibrat pe aceleasi corpuri cu fronturile trecute pe primul MDF activ, cu celelalte procente fixate.
- **Rezultatul:**

| Categorie | Procent | Fara rotunjire | Corpuri cu baza | Parte din B |
|---|---|---|---|---|
| CARCASS_PAL | 155 % | 155,3 % | 617 | 43,6 % |
| FRONT_PAL | 0 % | 0,0 % | 564 | 0 % |
| FRONT_MDF | 15 % | 12,8 % | 0 (564 in proba MDF) | — |
| GLASS | 65 % | 67,5 % | 22 | 2,2 % |
| WORKTOP | 25 % | 24,9 % | 185 | 4,1 % |
| EDGE_BAND | 1000 % | 1000,8 % | 631 | 38,8 % |
| HARDWARE | 25 % | 22,8 % | 631 | 11,2 % |

- **Eroarea** (B fata de A; eroarea medie e ponderata pe tip; „abaterea” are semn: minus = B sub A):

| Grup | Corpuri | Eroare medie | Abatere medie | Mediana | In ±15 % |
|---|---|---|---|---|---|
| **Total** | 631 | 17,4 % | −4,2 % | 13,7 % | 53,7 % |
| baie | 58 | 18,9 % | −18,8 % | 14,8 % | 51,7 % |
| birou | 28 | 18,8 % | −18,8 % | 22,5 % | 7,1 % |
| bucatarie | 314 | 17,8 % | −9,1 % | 12,4 % | 58,0 % |
| dormitor | 93 | 23,2 % | +6,0 % | 22,8 % | 18,3 % |
| dressing | 35 | 6,3 % | +5,7 % | 3,2 % | 94,3 % |
| general | 26 | 10,2 % | −0,2 % | 6,4 % | 84,6 % |
| hol | 31 | 24,8 % | +18,6 % | 8,1 % | 67,7 % |
| living | 46 | 13,7 % | −0,5 % | 12,2 % | 69,6 % |
| cu CARCASS_PAL | 617 | 17,8 % | −5,5 % | 13,7 % | 53,6 % |
| cu FRONT_PAL | 564 | 15,9 % | −4,6 % | 13,4 % | 55,7 % |
| cu GLASS | 22 | 25,7 % | −7,7 % | 24,2 % | 18,2 % |
| cu WORKTOP | 185 | 17,1 % | −7,2 % | 11,2 % | 63,8 % |
| cu EDGE_BAND / HARDWARE | 631 | 17,4 % | −4,2 % | 13,7 % | 53,7 % |
| fronturi MDF (proba) | 564 | 29,1 % | −17,0 % | 22,9 % | 28,5 % |

  - Eroarea „pe categorie” e eroarea corpurilor care au acea categorie: orele A nu se impart pe materiale, deci nu exista o eroare proprie a categoriei.
- **De ce arata ciudat:** cantul ajunge la 1000 % si poarta 39 % din B, frontul PAL la 0 %. Orele pe tip de corp nu depind de pretul materialului, iar fitul se sprijina pe ce creste cu numarul de piese (cantul, carcasa). Nu e sigur ca preturile reale schimba forma.
- **Variantele grupate** (procent comun pe grup), pe aceleasi date, au eroare mai mare:

| Varianta | Procente | Eroare medie | In ±15 % |
|---|---|---|---|
| un singur procent pe tot | 90 % | 41,2 % | 13,9 % |
| placi (carcasa + front + cant) / sticla / blat / feronerie | 195 / 65 / 30 / 35 % | 25,2 % | 42,3 % |
| placi + sticla / blat / feronerie | 155 / 40 / 50 % | 30,1 % | 29,8 % |
| pe categorii (fitul liber) | vezi tabelul | 17,4 % | 53,7 % |
| cant cel mult 200 % (**ales de PO**) | 200 / 175 / 10 / 60 / 30 / 200 / 35 % | 25,1 % | 42,9 % |

- **Pe ofertele din setul de aur, cu fitul liber:** bucataria in L −5,1 %, dormitorul +18,2 %, oferta mixta −2,7 % (B fata de A).
- **Decizia PO (2026-12-10):** setul „cant cel mult 200 %” de mai sus. Constanta e una (`DEFAULT_LABOUR_B_PERCENT`); scriptul raporteaza erorile ei si ale fitului liber.

### 9.9 Montaj si transport
- **Montajul**, o singura metoda activa:
  - `PERCENT` (procent din produse dupa discount, ca azi);
  - `PER_CABINET` (lei / corp);
  - `PER_ML` (lei / ml de front montat);
  - `HOURS` (oameni × ore × tariful `INSTALLATION`).
- **Transportul:** `fixed` + `perKm × km`, cu km pe proiect. Azi e doar suma fixa: `perKm = 0` da paritatea.
- **Lantul ofertei ramane cel de azi** (`totaluriOferta`):
  1. produse;
  2. − discount (negativ refuzat, reparatia din OR-1);
  3. + montaj;
  4. + transport;
  5. = net;
  6. + TVA (0 la firma neplatitoare, §7.2);
  7. = final.

### 9.10 Articolele noi „de verificat”
- Retetele `v2` adauga liniile care lipsesc azi (§9.2). **Se aplica automat doar proiectelor noi** (decizia PO):
  - `quoting_projects.recipe_set = v2` pentru proiectele create dupa OR-2;
  - proiectele migrate si testele de aur raman pe `v1`;
  - trecerea unui proiect pe `v2` se face doar cu acordul firmei, cu diferenta afisata.
- **Preturile:**
  - articolele noi intra cu pret estimat si `price_status = ESTIMATED`;
  - liniile cu pret estimat sunt marcate „de verificat” pe ecran si in calculul intern;
  - pe documentul pentru client nu apar suruburi (PLAN §4).
- Marcajul dispare cand firma (sau admin, in catalogul comun) confirma pretul.
- **Selectia firmei (runda 2):** doar confirmarea explicita (`confirmPrice`) sau un pret propriu confirma. Stergerea pretului propriu readuce selectia la „de verificat” (motorul arata statusul listei); moneda sau preturile pe variante, trimise singure, nu confirma pretul de lista.
- **Articolul implicit pe rol (runda 2):** `PUT /quoting/catalog/role-defaults/:roleCode` primeste doar un rol cunoscut si un articol pe care motorul il cauta pentru rol: din grupa rolului (corpul si frontul si din `MDF_FINISHED`) si din lista in care se cauta rolul (spatele doar din pfl). Altfel 400 `VALIDATION_ERROR` (`docs/ERROR_CODES.md`).
- **Exportul CSV al firmei (runda 2):** o cheie furnizor + cod pe un singur rand. Cand firma are aceeasi cheie si ca articol propriu, si ca selectie, exportul arata doar articolul propriu (pe care il tinteste importul: articolul propriu il bate pe cel comun); reimportat neschimbat nu schimba nimic, iar o schimbare pe acel rand schimba articolul propriu (selectia se schimba din aplicatie). Data verificarii din fisier e ziua de la Bucuresti (si in comparatia din previzualizare).

### 9.11 Constantele care devin reguli
- **`simple`** („Preturi si procente”):
  - adaosurile pe categorii: materiale, feronerie, consumabile (azi impreuna cu feroneria), manopera;
  - tariful;
  - montajul;
  - TVA-ul;
  - avansul;
  - valabilitatea;
  - rotunjirea.
- **`advanced`:**
  - grosimea placii pe material;
  - rosturile;
  - jocul sertarelor;
  - balamalele pe inaltime;
  - orele de baza pe tip;
  - cresterile;
  - `compartimentMax`, `traverseSubBlat`, `inaltimePlinta*`, `plintaAlteCamere`, `imbinare`, `inaltimeSertarCuUsi`, `adaosPanouCapat`, `latimeMaxUmplere`, `blatPePlacaIntreaga`;
  - `pierderiPal`, `pierderiCant`, `kerf`, `margineNesting`, `restMinim`, `taxarePlaci`;
  - `raportTinta*` (doar verificare);
  - zilele de aprovizionare, minimul de zile, vechimea preturilor (`zileVechime`).
- **Cursul EUR nu e regula de firma:** vine din platforma (`exchange-rate` dupa unirea ramurii BNR, altfel `eur_ron_rate`) si se ingheata in versiune.

### 9.12 `layoutCorp`: iesirea pentru desen si 3D
- `layoutCorp(cabinet, rules, catalog) → { panels: PanelLayout[] }`, in mm.
- Un `PanelLayout` are:
  - `role` (`SIDE`, `TOP`, `BOTTOM`, `BACK`, `SHELF`, `DOOR`, `DRAWER_FRONT`, `END_PANEL`, `FILLER`, `PLINTH`, `WORKTOP` …);
  - `x / y / z`, `w / h / d`;
  - `materialId`, `hinge`, `motion`.
- Se poate converti direct in `Panel3d` (metri).
- Din aceleasi cifre se fac desenul frontal din panoul lateral si 3D-ul.
- **Test:** suprafata fronturilor desenate = suprafata de front platita.
- **Conventia pe perete** („stanga” = capatul `wall.from`) se fixeaza printr-un test (OR-1).

---

## 10. Pachetul motorului: locul, JS → TS, testele de aur

### 10.1 Locul: `packages/pricing` (D-OR-2)
**De ce un pachet separat, nu in `packages/shared`:**
- `shared` e un pachet CommonJS cu `export *`: motorul (~3200 de linii) ar ajunge in fiecare import al platformei;
- testele de aur si fixturile lor stau separat;
- motorul nu depinde de nimic din platforma (doar zod), iar `shared` nu depinde de el.

**Ce costa:**
- `pnpm-workspace` il vede deja (`packages/*`);
- trebuie adaugat in `Dockerfile.app` (liniile cu `packages/shared`: 18, 21, 88, 117–119), in `apps/backend/Dockerfile` si in `apps/frontend/Dockerfile`;
- in `transpilePackages` din Next;
- in pasul `pnpm build:shared` din CI (`.github/workflows/ci.yml`), plus un script `build:pricing`;
- `tsconfig` cu `module commonjs`, ca `shared`.

### 10.2 JS → TS (D-OR-3)
1. **Copia.** Fisierele motorului se copiaza **neschimbate**, de la `dff43fe`, in `packages/pricing/src/legacy/`:
   - `motor.js`, `tipuri-corpuri.js`, `debitare.js`, `nesting.js`, `spec.js`, `rapid.js`, `schema-analiza.js`;
   - cu `allowJs` si o conversie ESM → CJS facuta de build, nu de mana;
   - numele interne raman romanesti;
   - exceptie (D-OR-5, depozitul e public): randurile in care codul vechi scria numele unei firme, pe ale furnizorilor ei sau cifrele ei reale sunt schimbate. Sunt listate, cu sumele de control, in `packages/pricing/test/integrity.test.ts`.
2. **Fatada.** `src/index.ts` expune API-ul in engleza, cu tipuri:
   - `priceCabinet`, `priceRoom`, `priceOffer`, `cutList`, `nest`;
   - `parseSeries`, `estimatePerMeter`, `specToOffer`;
   - in OR-2: `layoutCabinet` si `resolveCatalog`.
3. **Conversia.** Un fisier se converteste in TS doar sub testele de aur si de paritate, unul cate unul, cand e nevoie (nu o traducere in masa).
4. **Oracolul.** Copia `legacy/` ramane ca oracol pentru testele de paritate si pentru migrare, chiar dupa ce motorul v2 o inlocuieste.
5. **Copia nu se repara.** Reparatiile din PLAN-v3 se fac in afara ei:
   - discountul negativ: refuzat de validarea fatadei (`priceOffer`), in OR-1;
   - conventia stanga / dreapta pe perete: un test, in OR-1;
   - bifa „Activ” la feronerie (singura care schimba necesarul, `motor.js:755`): in rezolvarea articolelor din motorul v2, in OR-2. Testul de paritate listeaza ca diferente asteptate doar articolele inactive din fotografia de catalog;
   - textul de valabilitate (`firma.valabilitate`): e in interfata veche (`app.js`), nu in motor, deci intra la documente, in OR-4.

### 10.3 Testele de aur (D-OR-4)
- **Ce se muta** in `packages/pricing/test/fixtures/`:
  - `kitchen-L.quote.json`;
  - `galerie.json`;
  - `catalog.snapshot.json`;
  - `furniture-spec.v1.example.json` (sursa bucatariei);
  - generatorul `genereaza-fixtures.mjs`, adaptat.
- **Data fixa:** `azi = 2026-07-22`, injectata (fara `Date.now`).
- **Testele citesc doar fotografia de catalog, niciodata date reale.** In aplicatia veche, `motor-harness.js` citeste catalogul live: e unul dintre defectele reparate.
- **Tolerantele raman cele de azi:**
  - galeria: 0,005 (faza1b.test.js:133);
  - bucataria: 0,02 pe totaluri si pe cost; exact pe `vanzare` si pe repere; placile de blat si imbinarile pe camera (faza7.test.js:145).
- **Calibrarile pastrate:**
  - mediana modului pe operatii ≈ orele pe corp (faza4b.test.js:88);
  - bucataria ≈ 30 de ore (faza8.test.js:161);
  - optiunile pe care un tip nu le are nu schimba pretul (faza7c.test.js:163);
  - placuta de balama se taxeaza doar daca e in catalog (faza8.test.js:170).
- **Setul de aur acopera azi doar valorile implicite** (`corpDin(tip, {})`). OR-1 il extinde din motorul vechi, inainte de orice schimbare: optiuni, deschideri, imbinare, plinta, sertare, ÄDOOR, colt, inalt.
- **Atentie:** `catalog.snapshot.json` **nu** e identic cu catalogul live (raportul vechi spunea ca e). Verificat cu `cmp`; valorile nu au fost afisate.
- **Fotografia de catalog: anonimizata** (D-OR-5, decisa de PO pe 2026-12-10, varianta b).
  - Fotografia contine preturile de cost si adaosurile reale ale unei firme, iar depozitul e public.
  - Propunerea: o fotografie **anonimizata** (preturi inmultite cu un factor), cu valorile de aur regenerate din motorul vechi inghetat. Dovada de paritate ramane aceeasi: ambele motoare ruleaza pe aceeasi fotografie.

### 10.4 Estimarea pe metru (v2, OR-4 etapa 2a)

Estimarea „la telefon” a aplicatiei vechi (cati lei costa N metri liniari dintr-un tip de camera), mutata pe motorul v2 ca
functie pura in `@marketplace/pricing`. Serverul o reia in OR-8 (tip de camera + metri). Din etapa 2a, runda 1, estimarea celui care nu vede costurile trece deja prin server, dar altfel: `POST /quoting/projects/:id/estimate` (§5.1) primeste ciorna compusa in browser (`composePerMeter`) si o calculeaza ca orice ciorna, fara extra si ajustari; aceleasi cifre ca `estimatePerMeterV2`, verificat pe baza reala. Interfata (spatiul de lucru, §5.2 „Ce se pastreaza din aplicatia veche”) o foloseste din etapa 2a. `estimatePerMeter` (motorul vechi) ramane neschimbat,
ca oracol.

Doua functii:

- `composePerMeter(roomType, metres)` — doar compozitia (corpurile), fara catalog si fara pret;
- `estimatePerMeterV2(roomType, metres, catalog, options)` — compozitia plus pretul ofertei cu o singura camera.

#### Intrari

| Camp | Ce primeste |
|---|---|
| `roomType` | o cheie din `PER_METER_ROOM_TYPES`: `bucatarie`, `dormitor`, `dressing`, `living`, `hol`, `baie`, `birou`. Interfata traduce cheia; tabelul nu are nume afisate. |
| `metres` | un numar finit intre `PER_METER_MIN_METRES` = 0,6 si `PER_METER_MAX_METRES` = 30, cu capete incluse. Un text (de ex. `"3"`), `null`, `NaN` sau infinit sunt refuzate. |
| `catalog` | catalogul motorului, ca la `priceOfferV2`. |
| `options` | `PricingOptionsV2`, ca la `priceOfferV2`. `today` e obligatoriu. Setul de retete vine din `options.recipeSet` sau din `options.resolved`; fara ele se foloseste `v1`, implicitul fatadei. |

Intrarea e stricta. v2 nu mai are trei comportamente ale estimarii vechi: primele doua sunt trecute ca defecte in docs/20 (OR-8), al treilea s-a gasit la port:

- un tip de camera necunoscut devenea bucatarie;
- o lungime lipsa devenea 3 m;
- o lungime sub 0,6 m era ridicata, fara niciun semn, la 0,6 m.

Corpurile compozitiei nu au materiale: nu au `palId`, `palFrontId` sau `blatId`. Materialul se alege pe lantul obisnuit al
motorului, in aceasta ordine:

1. corpul;
2. zona camerei;
3. `options.projectMaterials`;
4. implicitul firmei pe rol (`roleDefaults` din `options.resolved`).

Daca nu se da nimic, motorul calculeaza cu prima placa si primul blat activ si adauga avertizarile „Materialul … (nesetat)”.
Apelantul trimite deci materialele proiectului (sau catalogul rezolvat al firmei).

#### Compozitiile (`PER_METER_COMPOSITIONS`)

Tabelul e acelasi cu `COMPOZITII` din aplicatia veche: aceleasi module, latimi, ponderi si maxime. Un test il compara cu
copia veche. Tabelul e inghetat (`Object.freeze`).

| Camera | Module (tip, latime mm, pondere, maxim bucati) | Optiunile camerei |
|---|---|---|
| bucatarie | `buc_baza` 600 · 0,75; `buc_sertare` 600 · 0,25; `buc_suspendat` 600 · 1 | `cornisa: false`, `bandouLed: false` |
| dormitor | `dor_dulap` 1000 · 1 | — |
| dressing | `dre_modul_polite` 600 · 0,5; `dre_modul_bara` 1000 · 0,35; `dre_modul_sertare` 600 · 0,15 | — |
| living | `liv_comoda_tv` 1600 · 0,45 · max 1; `liv_biblioteca` 900 · 0,55 | — |
| hol | `hol_dulap` 600 · 0,7; `hol_pantofar` 800 · 0,3 | — |
| baie | `bai_masca` 600 · 0,7; `bai_coloana` 350 · 0,3 | — |
| birou | `bir_birou` 1400 · 0,45 · max 1; `bir_corp_sertare` 400 · 0,2 · max 2; `bir_etajera` 800 · 0,35 | — |

#### Cum se construieste compozitia

1. **Randurile.** Modulele se impart pe randuri. Un modul cu `rand` merge pe acel rand. Altfel, un tip `superior` merge sus
   (`upper`), iar restul jos (`lower`). Randurile se pastreaza in ordinea primei aparitii. Fiecare rand acopera singur toata
   lungimea: la bucatarie, suspendatele stau deasupra bazei.
2. **Distribuirea pe rand.** `distributeModules(modules, lengthMm, tol = 0.08)` e portul exact al lui `distribuieModule`,
   verificat pe toata grila 0,6–12 m si pe 400 de seturi generate. Regulile:
   - Se adauga mereu modulul cel mai ramas in urma fata de ponderea lui. Un modul intra doar daca randul nu trece de
     lungime cu mai mult de 8 %. Un modul cu `maxBuc` nu trece de el.
   - Modulul principal (ponderea cea mai mare) exista mereu. Cand nu incape la latimea lui standard, se face la lungimea
     ceruta.
   - Un rest neacoperit de cel putin 200 mm devine un corp la masura din modulul principal.
   - **Abaterea voita (etapa 2a, runda 1; doar in compunerea estimarii, `fillRespectsMax`):** cand modulul principal e deja la
     `maxBuc`, restul nu mai devine inca un principal la masura. In aplicatia veche biroul primea al doilea birou (400 mm la
     4,2 m, 5–16,6 m de la 12 m in sus). Restul se umple cu modulul fara maxim cu ponderea cea mai mare, la latimea lui
     standard, plus un rest la masura; un rest sub 200 mm intra in ultimul corp. Lungimea construita ramane cea veche.
     Azi atinge doar biroul (82 de lungimi din grila 0,6–12 m, pretul lor e altul); `distributeModules` fara optiune ramane
     portul exact.
3. **Corpurile.** Fiecare corp e facut de `newCabinetFromType(tip, id, cameraId)`, ca `newCabinet` din spatiul de lucru
   (`corpNouDinTip` din aplicatia veche): cotele tipului, bucatile implicite (`usi`, `sertare`, `polite`, `bara`,
   `inaltimeUsi`), `latime2` cand tipul o are, `cantitate: 1` si optiunile `DEFAULT_OPTIONS` peste care vin implicitele
   tipului. Corpul nu are materiale si nici nume. Un tip necunoscut da `TypeError`; nu se mai cade pe „custom”.
4. **Id-urile.** Corpurile primesc `est1`, `est2` … in ordine, iar camera primeste id-ul `PER_METER_ROOM_ID` = `estimate`.
   Id-urile sunt ale unui singur apel. Cine insereaza estimarea intr-o ciorna existenta le redenumeste. `uniqueCabinetIds`
   rezolva doar corpurile duble; o camera cu un id deja folosit da `DUPLICATE_ROOM_ID`.

#### Iesiri

`composePerMeter` intoarce:

```ts
| { ok: false; error: 'UNKNOWN_ROOM_TYPE' | 'INVALID_LENGTH' }
| {
    ok: true;
    roomType: PerMeterRoomType;
    requestedMetres: number;                  // lungimea ceruta, neschimbata
    builtMetres: number;                      // randul cel mai lung, in metri (precizie de 1 mm)
    rows: { lower: number; upper: number };   // metrii construiti pe fiecare rand
    room: { id: 'estimate'; tip: PerMeterRoomType; optiuni: Record<string, unknown> };
    cabinets: EstimateCabinet[];              // est1, est2 …
    warnings: PerMeterWarning[];
  }
```

`estimatePerMeterV2` intoarce refuzul `{ ok: false, … }` neschimbat, fara sa atinga motorul. Pentru o intrare valida
intoarce compozitia de mai sus, plus:

```ts
totals: { products: number; net: number; vat: number; final: number; hours: number };
perMetre: { net: number; final: number };
engineWarnings: string[];
costs: { cost: number; materialsRatio: number; targetRatio: number; warnings: string[] };
```

- **Pretul.** Se calculeaza exact ca ciorna din spatiul de lucru (`priceDraftLocal`). Intai `cutListV2`, din care se iau
  placile din nesting pe material (`nestedSheets`). Apoi `priceOfferV2` cu `{ ...options, nestedSheets }`, `ajustari: {}`
  si `extra: []`. Fara ajustari, `net` e egal cu `products`.
- **`totals`.** `products` si `net` sunt rotunjite la ban. `vat`, `final` si `hours` vin asa cum le da motorul.
- **`perMetre`.** Lei pe metru CONSTRUIT, rotunjiti la leu, ca in aplicatia veche (`net / builtMetres`,
  `final / builtMetres`). Daca nu s-a construit nimic, se imparte la metrii ceruti.
- **`engineWarnings`.** Avertizarile camerei si ale corpurilor, fiecare text o singura data, neschimbate (texte in romana
  ale motorului). Estimarea veche le dadea doar pe ale camerei. Acum apar si cele ale corpurilor. Exemplu: dormitorul la
  4,2 m are un dulap de rest de 200 mm care pastreaza cele doua usi ale tipului, deci primeste avertizarea „Usi inguste”.
- **Erorile motorului.** Un `PricingInputError` (de ex. `TODAY_REQUIRED`, `NO_SHEET_MATERIAL`, `TOO_MANY_PIECES`) nu e
  prins aici: trece la apelant.

#### Coduri

| Cod | Fel | Cand |
|---|---|---|
| `UNKNOWN_ROOM_TYPE` | eroare (`ok: false`) | tipul de camera nu e in `PER_METER_ROOM_TYPES`. Include `constructor`, `__proto__` si orice valoare care nu e text. Se verifica inaintea lungimii. |
| `INVALID_LENGTH` | eroare (`ok: false`) | lungimea nu e un numar finit intre 0,6 si 30 m, sau compozitia ar trece de `PER_METER_MAX_CABINETS`. |
| `COVERAGE_DIFFERS` | avertizare `{ code, builtMetres, requestedMetres }` | \|construit − cerut\| / cerut > 8 % (`PER_METER_COVERAGE_TOLERANCE`). Corpurile au latimi fixe, iar pretul e pentru lungimea construita. |
| `NO_MODULES` | avertizare `{ code }` | compozitia nu are niciun modul cu latime si pondere. Cu tabelul de azi nu se poate intampla. |

Erorile nu sunt `PricingInputError`: lista acelor coduri cere o mapare in backend, verificata de un test, si nu s-a
schimbat. In OR-8, backendul traduce `ok: false` in raspunsul lui (de ex. 400 `VALIDATION_ERROR`). Avertizarile sunt
coduri; textul il scrie interfata.

#### Intervalul de lungime si plafoanele

- **Intervalul de lungime.** Intre 0,6 m (minimul aplicatiei vechi) si 30 m. Estimarea e pentru telefon, nu un proiect.
- **Ce inseamna 30 m.** Bucataria, compozitia cea mai densa, are atunci 102 corpuri (cate doua randuri de 30,6 m) si 996
  piese la nesting. Limita nesting-ului e `MAX_NESTED_PIECES` = 5.000. Pretul se calculeaza in sub 0,2 s.
- **`PER_METER_MAX_CABINETS` = 200.** E o plasa de siguranta pentru o compozitie schimbata. Ciorna accepta cel mult 1.000
  de corpuri. Cu tabelul de azi plafonul nu se atinge.
- **Latimea corpurilor.** Toate latimile raman in schema ciornei (> 0 si ≤ 20.000 mm). Un test verifica asta pe toata
  grila si la 30 m.

#### Ce e date de cost

Sub-obiectul `costs` contine doar date de cost:

- `cost`: costul de productie in lei, adica materiale, feronerie si manopera;
- `materialsRatio`: pretul produselor impartit la costul materialelor;
- `targetRatio`: tinta acestui raport, dupa fronturile PAL / MDF;
- `warnings`: avertizarile ofertei, care compara netul cu costul si contin sume.

Pentru un membru fara `QUOTING_COSTS_VIEW`:

1. Se scoate intreg `costs`.
2. Din `engineWarnings` se scot textele cu sume. Unele avertizari ale corpurilor contin „… s-a calculat cu 0 lei”. Se aplica
   aceeasi regula ca `salesOfferView` si `quoting-workspace.view.ts` (`hasMoneyAmount` din `@marketplace/pricing`).
3. `products`, `net`, `vat`, `final` si `perMetre` raman. Sunt preturi de vanzare, nu costuri.
4. Orele sunt vizibile dupa D-OR-18, dar nu sub cheia `hours`. Testele backendului (`quoting-workspace.view.spec.ts`,
   `quoting-workspace.integration.spec.ts`, `quoting.integration.spec.ts`) interzic cheile `hours`, `ore` si `cost.*` in
   raspunsurile angajatului. Raspunsul OR-8 pentru acesti membri muta deci `totals.hours` in `workHours`, ca spatiul de lucru.
   Pachetul pastreaza `totals.hours`, ca totalurile celui care vede costurile.

#### Paritate cu estimarea veche

Conditii: `recipeSet: 'v1'` si aceleasi materiale ca fabrica veche, adica prima placa si primul blat din catalog, date prin
`projectMaterials`.

Rezultat: v2 reproduce la ban `net`, `final`, produsele, orele, pretul pe metru, costul si tinta raportului. S-a verificat:

- pentru bucatarie la 3 m si 4,2 m (plus 1,19 m si 7,77 m);
- pentru celelalte camere la 1,19 m, 3 m si 4,2 m;
- pe catalogul de baza si pe varianta cu taxare pe placi intregi.

Raportul materialelor iese egal pana la 1e-9.

Corpurile compozitiei sunt identice ca tip si latime, in ordine, pe toata grila 0,6–12 m, pentru toate camerele.
`COVERAGE_DIFFERS` apare exact unde estimarea veche scria „Compozitia acopera … ml din … ml”.

Diferente voite fata de estimarea veche:

- intrarea e stricta;
- avertizarile sunt coduri;
- corpurile nu mai au nume si materiale;
- `builtMetres` are precizie de 1 mm, nu e rotunjit la doua zecimale (pretul pe metru se imparte, ca inainte, la valoarea
  nerotunjita);
- avertizarile corpurilor apar in `engineWarnings`;
- avertizarile ofertei (netul fata de cost) stau in `costs.warnings`, nu langa celelalte;
- suprascrierea optiunilor camerei (`opt.optiuniCamera` din estimarea veche) nu s-a preluat: camera primeste doar optiunile
  compozitiei;
- lista de debitare se face mereu, ca la ciorna; nesting-ul conteaza doar la taxarea pe placi intregi.

---

## 11. Invariantele atinse (`docs/02`)

| invarianta | cum o respectam |
|---|---|
| 3.1 preluarea | Nu e atinsa. Trimiterea foloseste `createQuote` / `revise` / `reoffer` / `extra` existente. |
| 3.2 idempotenta | `Idempotency-Key` + `idempotency_keys` pe inghetarea versiunii, trimitere, import din cerere, citire AI, import de catalog. |
| 3.3 timp | `TIMESTAMPTZ` UTC; luna contorului AI si termenul in zile lucratoare, pe calendarul `Europe/Bucharest` al platformei. |
| 3.4 fisiere | Documentele se genereaza pe server, se urca prin `StorageService.putObject` si se dau prin adresa presemnata; pozele cererii sunt referite, nu copiate. |
| 3.5 evenimente | Doar `EventBusService.publish` (de ex. `quoting.ai_read.completed`, pentru progresul pe ecran); notificarile ofertelor raman cele existente. |
| 3.6 starea | TanStack pentru server; Zustand doar pentru interfata (selectie, panou). Calculul pe loc din browser e de afisare; sursa de adevar e calculul pe server la inghetare si trimitere. |
| 3.9 audit | `@Audit` pe: reguli, preturi in catalogul comun, trimitere, migrare, import de catalog. Fara continutul trimis la AI. |
| 3.10 erori | Coduri noi (adaugate in `ERROR_CODES` in OR-3, nu acum): `QUOTING_PROJECT_NOT_FOUND`, `QUOTING_DRAFT_CONFLICT`, `QUOTING_VERSION_IMMUTABLE`, `QUOTING_REQUEST_NOT_CLAIMED`, `QUOTING_SEND_NOT_ALLOWED`, `QUOTING_ROOM_MAPPING_INCOMPLETE`, `PLAN_LIMIT_REACHED`, `CATALOG_ITEM_NOT_FOUND`, `CATALOG_IMPORT_INVALID`, `AI_PROVIDER_UNAVAILABLE`. |
| 3.12 stergere logica | `quoting_projects`: `deleted_at`. Dupa D-OR-37 (18b) proiectul nu are coloane cu date personale, deci nici `anonymized_at`. |

---

## 12. Riscuri si observatii in afara scopului

1. **PDF-ul ofertei arata datele firmei inainte de acceptare.**
   - PDF-ul de azi arata numele firmei, CUI-ul, nr. de la Registrul Comertului si adresa, si pentru client, inainte de acceptare.
   - `docs/03` e1-1 spune ca „înainte de acceptare nu pleacă nimic din datele firmei”.
   - Lamurit de PO pe 2026-12-12 (D-OR-14): datele firmei nu se ascund de client, PDF-ul ramane cum e; regula e1-1 se actualizeaza in PL-2 (D-OR-34).
2. **Ramura BNR necomisa.**
   - OR-3 are nevoie de cursul din platforma: depinde de unirea ramurii `claude/curs-bnr-admin-2026-12-10`, sau foloseste `eur_ron_rate`.
   - `docs/07` (D-E15-*) si `CHANGELOG.md` vor avea conflicte la unire; prefixul `D-OR-*` le evita pe cele de numerotare.
3. **Furnizorul AI primeste date.**
   - Primeste catalogul firmei (date de afaceri) si, la propunerea din cerere, pozele clientului.
   - Politica de confidentialitate trebuie sa-l numeasca inainte de OR-5 (D-OR-13). PO, 2026-12-12: furnizorul e doar Claude (Anthropic); pozele clientului pleaca la AI doar dupa ce adminul porneste functia, dupa actualizarea politicii.
4. **Clientii din afara platformei.**
   - Firma introduce in platforma date personale ale propriilor clienti.
   - Rolul platformei (persoana imputernicita) si retentia = **DECIZIE NECESARA** (D-OR-13).
5. **Facturarea e o plata unica de 30 de zile.**
   - Un abonament expirat taie accesul la unealta in mijlocul lucrului (D-OR-12).
6. **Limita de consum e cod nou in `entitlements`.**
   - `has()` ignora azi limita; `PlanFeatureGuard` nu e folosit pe nicio ruta.
   - Primul utilizator real al garzii e unealta: testele de integrare trebuie sa acopere expirarea si planul fara cheie.
7. **Datele de productie ale aplicatiei vechi** sunt pe volumul ei; migrarea se dimensioneaza doar din export (§8.1).
8. **PDF-urile de azi sunt trimise direct de server.**
   - PDF-urile generate azi (oferta, proforma, factura) se fac la cerere si pleaca direct din Nest (`StreamableFile`, `quotes.controller.ts:43`).
   - Regula backend-ului („fisierele doar prin adrese presemnate”, invarianta 3.4) e scrisa pentru fisierele incarcate.
   - Pentru documentele uneltei, propunerea respecta regula stricta: fisierul se genereaza, se pune in storage si se da prin adresa presemnata.
   - Daca PO prefera precedentul PDF-urilor existente, se schimba doar `QuotingDocumentsService`.

### Probleme cunoscute dupa OR-3

Ramase dupa rundele 3, 4 si 5 ale review-ului (2026-12-11), documentate, nereparate:

1. **`dry-run-holds-company-lock` (rest).**
   - Scenariu: proba migrarii scrie lotul de import (cheie straina spre firma), deci tine `FOR KEY SHARE` pe randul firmei pana la anulare; cat ruleaza, salvarea regulilor de pret, crearea unui sablon, adaugarea in portofoliu, o penalizare pe firma si ridicarea suspendarii din Admin (toate iau `FOR UPDATE` pe randul firmei) asteapta, iar peste 20 s raspund 503 `DATABASE_BUSY`.
   - La fel pe catalogul comun (runda 4, `dry-run-supplier-fk-keyshare-blocks-platform-csv`; runda 5): inainte sa scrie vreo selectie, rularea (proba sau scrierea reala) ia `FOR KEY SHARE` pe toate articolele comune spre care va scrie (selectii, articole implicite, randuri vechi eliberate), in ordinea id-urilor — aceeasi ordine ca editarea din Admin si CSV-ul platformei: articol, apoi selectii (`rename-currency-edit-vs-migration-rerun-deadlock`, `admin-rename-forupdate-vs-migration-deadlock`; test de integrare cu `pg_blocking_pids`). De atunci pana la final asteapta (si pica cu 503 peste 20 s):
     - aplicarea unui CSV al platformei din Admin care atinge unul dintre ele (`FOR UPDATE`);
     - o editare din Admin a unui astfel de articol care trimite furnizorul sau codul, chiar neschimbate (ia `FOR UPDATE` de la inceput) — de aceea interfata de Admin a catalogului (inca neconstruita) trebuie sa trimita doar campurile schimbate;
     - o schimbare de moneda din Admin pe un articol a carui selectie a fost rescrisa de rulare, chiar fara furnizor sau cod (runda 5, `docs19-nonrename-admin-edit-does-wait-on-dry-run`): editarea nu asteapta la articol (`FOR NO KEY UPDATE`), dar marcarea selectiilor inaintea schimbarii de moneda le ia cu `FOR UPDATE` si asteapta selectia pe care rularea a rescris-o. O editare fara moneda schimbata nu atinge selectiile si nu asteapta.
   - Antetul scriptului (`apps/backend/prisma/import-ofertare-rapida.ts`) spune ce asteapta. Fereastra linistita pentru proba: firma nu lucreaza in ofertare (reguli, sabloane, catalog), nu e in curs o actiune de Admin pe firma si nici un import CSV al platformei, o redenumire de articole comune sau o schimbare de moneda din Admin pe articole comune pe care firma le are in catalog.
   - Legat, fara migrare (runda 5, `upsert-selection-waits-on-other-firms-csv-import`): salvarea unei selectii blocheaza articolul comun (`FOR NO KEY UPDATE`, runda 4), iar aplicarea CSV-ului unei firme blocheaza cu `FOR SHARE` toate articolele comune al caror cod apare in fisier (dupa cod, fara filtru pe firma), pana la sfarsitul aplicarii. Deci salvarea selectiei unei firme pe un articol asteapta aplicarea CSV-ului ORICAREI firme care are codul lui in fisier. Limita „o aplicare odata” e pe firma (aplicarile aceleiasi firme sunt serializate, fiecare cel mult 20 s); aplicarile unor firme diferite care au codul in fisier se pot suprapune si se pot inlantui, deci asteptarea nu e marginita la o singura aplicare, ci doar de bugetul de 20 s al salvarii: peste el raspunde 503 `DATABASE_BUSY` (corectat in runda 6, `docs19-cross-firm-csv-wait-bound-overstated`). Nu se scurg date intre firme; e o legatura de disponibilitate. Reparatia, daca devine o problema: `lockTargets` blocheaza doar articolele pe care aplicarea le schimba (nu si randurile cu eroare) sau trece pe `FOR KEY SHARE` acolo unde nu are nevoie de mai mult.
   - Reparatia: blocarile acestor operatii pe randul firmei trec pe `FOR NO KEY UPDATE` (se serializeaza in continuare intre ele si cu `FOR UPDATE` al scrierii reale; `FOR KEY SHARE` nu le mai opreste); pe catalogul comun, CSV-ul platformei poate bloca articolele cu `FOR NO KEY UPDATE` cand nu schimba cheia.
2. **`drawer-bottom-item-lands-in-pal-list`.**
   - Scenariu: un articol cu rolul `DRAWER_BOTTOM` (grupa `SHEET`) ajunge in lista pal: apare ca material de corp / front si nu e folosit niciodata la fundul de sertar (motorul il ia din lista pfl). `PUT role-defaults/DRAWER_BOTTOM` cu un HDF da 400 `ROLE_LIST_MISMATCH`; cu un PAL trece, fara efect pe pret.
   - Nu s-a refuzat rolul in `shapeProblem` / `roleDefaultProblem`: seedul OR-3 il scrie ca rol activ (migratia `20261210120000_ofertare_or3_data`), deci lista de roluri l-ar oferi si scrierea l-ar refuza.
   - Reparatia: pana cand motorul cauta separat fundul de sertar, se opreste rolul in seed (migratie de date noua) si se refuza in `shapeProblem` / `roleDefaultProblem`. Nu se trimite rolul la pfl in `listFor`: un fund de sertar ar putea deveni primul activ din pfl si ar preta si spatele.
3. **Calculul ruleaza in bucla de evenimente — INCHIS in PR-1 (2026-12-14).** Calculul ruleaza acum intr-o piscina `worker_threads` (docs/20 §PR-1); masuratorile de dupa sunt la sfarsitul punctului. Textul de mai jos e starea de dinainte.
   - Scenariu: un calcul (debitare, nesting, pret) e sincron; in acest timp procesul Nest nu raspunde la nicio alta cerere, pentru nicio firma.
   - Fiecare runda de review a gasit inca un drum prin care o ciorna sau catalogul unei firme face calculul sa dureze mult: nestingul (runda 2), numarul de usi / sertare / polite (runda 3), camerele cu acelasi id, tabloul `fronts` al unui corp si retetele firmei (runda 4). Limitele puse camp cu camp nu inchid aceasta clasa: o inchide doar calculul intr-un worker thread, cu un timp maxim pe cerere.
   - Masurat in runda 4 (pachetul construit, un singur fir, PC-ul de dezvoltare):
     - un proiect obisnuit la limita de piese (980 de corpuri de baza, ~4.900 de piese): ~0,76 s;
     - un corp cu 50 de usi si un tablou `fronts` de ~1 MB (330.000 de intrari): ~0,9–0,95 s, fata de 1–3 ms cu 200 de intrari → acum cel mult 200 pe corp (`MAX_CABINET_FRONTS`, schema + motor);
     - retetele firmei, cate 50 de linii pe corp, fara conditie, pe 1.000 de corpuri: 0 coduri 0,17–0,73 s; 26 de coduri 0,34 s; 100 de coduri 0,9 s (corpuri cu un front) pana la 5,9 s (corpuri de baza); 200 de coduri 1,6 s (corpuri cu un front) — creste liniar, ~50 ms pe cod pe un proiect greu → acum cel mult 100 de coduri pe firma, numarate pe ambele seturi (`QUOTING_RECIPES_MAX`; runda 5, `recipe-cap-per-set-v2-loads-both-sets`: limita pe set lasa 200 de coduri unui proiect v2, care incarca retetele v1 si v2), cel mult 50 de linii pe cod (`QUOTING_RECIPE_LINES_MAX`) si cel mult 6.000 de linii rezolvate pe proiect in motor (`MAX_RECIPE_LINES`, cod `TOO_MANY_RECIPE_LINES`);
     - cu limitele de acum, masurat in runda 5 (pachetul construit, un fir, 100 de coduri × 50 de linii, corpuri de baza cu plinta, 9 piese pe corp): 550 de corpuri (~4.950 de piese, sub limita de 5.000) — pret + debitare + necesar ~18–19 s, la fel inainte (18,9 s) si dupa (19,1 s) runda 5; doar pretul, pe 1.000 de corpuri (peste limita de piese, deci un proiect pe care ruta de calcul il refuza): ~9,3 s inainte si dupa;
     - avertizarile retetelor (runda 5, `recipe-cap-warning-amplification-oom`): inainte, o linie cu un rol fara articol sau necunoscut avertiza la fiecare corp, pe fiecare linie si eveniment — 50 de corpuri cu 100 × 50 de linii dadeau 10.000 de avertizari pe corp si ~300 MB, iar 1.000 de corpuri ar fi depasit memoria procesului. Acum: o avertizare pe (cod, rol, motiv) pe corp / camera, cel mult 20 pe corp sau camera (plus un rand „… și încă N”), cel mult 100 pe lista unui corp / unei camere si 500 pe listele ofertei; acelasi scenariu se termina sub `--max-old-space-size=512` (heap masurat dupa fiecare apel: ~35–60 MB), cu 21 de avertizari pe corp si 501 pe listele ofertei. Rolul necunoscut e refuzat si la salvare (400 `UNKNOWN_ROLE`, la firma si in Admin). Runda 6: textul pastrat al unei chei arata totalul cantitatilor tuturor evenimentelor ei (inainte, doar pe al primului), iar coada numara doar cheile de peste primele 20; liniile retetelor camerei se aduna pe (fel, articol, rol) — valoarea liniei unite e suma valorilor rotunjite ale evenimentelor, deci pretul camerei ramane acelasi la ban — si avertizeaza o data pe articol, cel mult 20 pe camera, in timp ce camera se calculeaza (inainte, o linie si o avertizare pe linie × eveniment, taiate abia la sfarsit); listele ofertei au limita pe fiecare sursa (corpurile, apoi camerele / nesting-ul, fiecare cu „… și încă N”), deci liniile camerelor si ale nesting-ului nu mai dispar dupa un bloc mare de corpuri; rolurile de cant (`EDGE_BAND_THIN` / `EDGE_BAND_THICK`) sunt refuzate in retete (cantul se pune in pret din metri liniari, nu din retete), iar un articol care nu e activ in lista rolului lui nu mai ajunge in alta lista (`WARN_EXCLUDE` → avertizare, `ZERO_PRICE` → la corp, linie cu pret 0; intr-o camera doar avertizare, fara linie: camera nu are linii cu pret 0); Admin nu poate duce retetele platformei peste 6.000 − 100 × 50 = 1.000 de linii rezolvate (409 `PLAN_LIMIT_REACHED`, `reason: 'PLATFORM_RECIPE_LINES'`, cu setul `recipeSet`; din runda 7 fiecare set, v1 si v2, se numara separat: e refuzat un set care dupa scriere trece de limita si a crescut; o scriere care nu creste niciun set trece mereu);
     - 50 de camere cu acelasi id inmulteau calculele de ~25 de ori (si adunau costurile camerei de mai multe ori) → acum refuzat (`DUPLICATE_ROOM_ID`, schema + motor).
   - Limitele de cereri: 20 de calcule si 20 de versiuni pe minut pe membru (separat pe ruta), deci un membru poate tine ~24–28 s de CPU pe minut la ~0,7 s pe calcul. Pe IP (garda globala, care ruleaza inaintea autentificarii) limita e cea pe membru × 20 cand `TRUSTED_CLIENT_IP_HEADER` e setat (400 pe minut pe ruta: un birou de ~20 de membri) si × 100 fara el (2.000 pe minut, un singur contor pentru toata platforma: toti vizitatorii au IP-ul proxy-ului) — vezi §5.1 si `quoting-throttle.ts` (OR-4 punctul 1, runda 2; inainte 60 / 300). Un IP cu mai multi membri poate tine deci ~280 s de CPU pe minut pe ruta.
   - Reparatia, inainte de productie: `priceDraft` intr-o piscina `worker_threads` (1–2 workeri), cu coada limitata si un timp maxim pe cerere (calculul oprit peste el); coada plina sau timp depasit → 503. Pana atunci, `TRUSTED_CLIENT_IP_HEADER` setat pe productie desparte clientii intre ei (400 pe minut pe ruta si pe IP), dar nu tine un birou sub ~20 de membri: doar piscina de workeri margineste CPU-ul.
   - **Inchis in PR-1.** Pretul, debitarea (cu nesting), necesarul, geometria si oracolul migrarii ruleaza intr-o piscina `worker_threads` (implicit 2 workeri pe o masina cu cel putin 3 nuclee, coada 16, 8 lucrari pe firma, 30 s pe cerere, 512 MB pe worker; din configuratie, `QUOTING_ENGINE_*`). Peste timp workerul e oprit si repornit: daca a rulat cel putin jumatate din timp, 503 `QUOTING_ENGINE_TIMEOUT` (proiect prea greu; la fel memoria depasita), altfel 503 `QUOTING_ENGINE_BUSY` (`WAITED_TOO_LONG`); coada plina, limita firmei sau un worker cazut → 503 `QUOTING_ENGINE_BUSY` cu `Retry-After`, pe care interfata il reia. Un worker liber ia lucrarea firmei cu cele mai putine lucrari in lucru. Un test de paza pica daca backend-ul cheama motorul direct.
   - Masurat inainte / dupa (2026-12-14, PC-ul de dezvoltare, 6 fire; un client in alt proces trimite o cerere mica la fiecare 50 ms cat ruleaza pretul + debitarea unui proiect, catalogul anonimizat din fixture-uri):
     - 10 corpuri: calcul 28 ms → 16 ms; cea mai lunga asteptare a cererii mici 29 ms → 26 ms; 20 de calcule mici la rand: 6,5 ms in proces fata de 7 ms prin piscina (costul piscinei ~0,5 ms pe calcul; pornirea unui worker ~260 ms, o singura data);
     - 550 de corpuri de baza cu plinta: calcul 957 ms → 1.149 ms; asteptarea cererii mici 958 ms → 26 ms;
     - 550 de corpuri + 100 de retete × 50 de linii: calcul 10.919 ms → 11.162 ms; asteptarea cererii mici 10.920 ms → 29 ms (186 de cereri raspunse cat a rulat calculul);
     - doua proiecte de 550 de corpuri deodata: amandoua in 1,5 s (pe doi workeri), asteptarea cererii mici cel mult 24 ms;
     - totalurile identice cu calculul in proces in toate cazurile.
   - Ce ramane pe firul principal: citirea zod a ciornei (cel mult 1 MB), citirea catalogului din baza, vederea angajatului / `salesOfferView` si serializarea raspunsului — vezi „Probleme cunoscute dupa PR-1”.
4. **Reincercarea unei inghetari peste limita de cereri.**
   - Scenariu: un membru a facut 20 de versiuni intr-un minut; o reincercare a ultimei, cu acelasi `Idempotency-Key`, primeste 429 in loc de raspunsul salvat (limita ruleaza inaintea interceptorului de idempotenta). Dupa minut, aceeasi reincercare primeste raspunsul salvat.
   - Reparatia, daca devine o problema: o reincercare cu o cheie deja folosita nu se numara (verificarea cheii inaintea limitei).

### Probleme cunoscute dupa OR-4, punctul 1
Gasite la revizia punctului 1 (runda 3). Etapa 2a a punctului 2 a reparat 1–4 si o parte din 5; ce ramane e scris la 5.
1. **Reparat in 2a: editarile tinute ale unui proiect parasit in doar citire se salveaza dupa reinnoire** (`held-edits-closed-project-not-resumed-on-full`).
   - Era: instanta proiectului parasit tinea marcajul paginii (`readOnlyByAccess`), iar `resume()` iesea devreme; editarile plecau abia la redeschiderea proiectului.
   - Acum: `resume()` sterge marcajul paginii cand instanta nu are nicio componenta abonata (proiectul nu mai e deschis) si reia salvarea; cu proiectul deschis, iesirea din doar citire ramane a paginii (`setReadOnly(false)`). Nimic nu pleaca cat accesul se citeste doar citire: reluarea vine doar dintr-o citire `FULL` a `/quoting/access` (pe paginile Ofertare: la 60 s si la revenirea in fila).
   - Bannerul („Modificările tale nesalvate sunt păstrate”) spune acum: se salveaza singure dupa reactivare cat fila ramane in Ofertare, si cu proiectul parasit; se pierd la inchiderea filei, la deconectare sau cand altcineva se conecteaza in acest browser. Runda 1: si reinnoirea din lista de proiecte se deschide in alta fila cat sunt editari pastrate, deci plata cu cardul nu paraseste fila. Runda 2: la fel din spatiul de lucru al altui proiect (fara editari ale lui, dar cu ale unui proiect parasit), pe orice pagina Ofertare.
   - Teste: `saver-registry.test.ts` (proiect deschis → nimic; parasit → salvarea pleaca), `quoting-ui.test.tsx` (textul RO si EN).
2. **Reparat in 2a: materialul plintei si al cornisei din `fronts[]` ramane la schimbarea frontului** (`plinth-fronts-entry-cleared-contradicts-keep-rule`). `clearFrontOverrides` lasa neatinse intrarile `fronts[]` cu felul `PLINTH` / `CORNICE` (ca `frontMaterials.PLINTH` / `CORNICE`). Test: `workspace-model.test.ts`.
3. **Reparat in 2a: randul listei arata intai avertizarea care schimba pretul** (`list-row-first-warning-unsorted`). Randul foloseste `sortWarnings` (ca panoul); cand prima avertizare schimba pretul, randul e rosu, are `data-price` si, pentru cititorul de ecran, „Schimbă prețul:” in fata. Test: `quoting-ui.test.tsx`.
4. **Reparat in 2a: bugetul de calcul nu mai pastreaza momente din viitor** (`persisted-budget-future-timestamps-survive-reload`).
   - La incarcare si la fiecare `nextAt` (deci si cu fila deschisa), pornirile de dupa acum + 5 s (`CLOCK_SKEW_TOLERANCE_MS`) se arunca, iar asteptarea dupa 429 se taie la cel mult acum + 120 s (`MAX_BLOCK_MS`).
   - Taiata, nu stearsa: limitele de pe server au fereastra de un minut, deci un `Retry-After` corect nu e atins; un refuz neasteptat mai lung lasa cel mult o cerere la 120 s.
   - Teste: `calculate-scheduler.test.ts` (ceasul cu 15 minute inainte, apoi corectat: cu reincarcare si cu fila deschisa).
   - Runda 1 (`scheduler-retryat-clock-back`): si pauza unei reincercari dupa o eroare trecatoare (retea, 5xx) se taie la `RETRY_MAX_MS` (30 s) cand ceasul e dat inapoi in timpul ei; inainte calculul statea pe loc cat saltul ceasului. Test: `calculate-scheduler.test.ts`.
5. **Sesiunea altui membru (R3-2) — ce ramane dupa 2a.**
   - **Reparat in 2a:** reincercarea dupa refresh din `api()`. La un 401, `api()` reimprospata sesiunea si retrimitea cererea; cookie-urile sunt ale browserului, deci daca intre timp se conectase alt membru (in alta fila), ciorna pleca sub el. Fereastra nu era de milisecunde: tinea cat cererea in zbor plus refresh-ul. Acum `api()` are un al treilea argument optional, `{ beforeRetry }`; salvarea si calculul ofertarii trimit `() => quotingOwnerActive(membru)`, iar daca cheia spune alt membru cererea nu se retrimite (eroarea e 401-ul primei incercari, instantele membrului vechi se uita ca la orice schimbare de membru). Teste: `api.test.ts`, `use-quoting.test.tsx`.
   - **Ramane:** fereastra dintre sosirea raspunsului la login (cookie-ul noului membru e deja pus) si scrierea cheii `mm_local_owner` de catre fila care se conecteaza, in `onSuccess` al `useLogin` (dupa citirea corpului raspunsului). O salvare care porneste exact atunci, in alta fila, pleaca sub noul membru. O inchide doar o verificare pe server (ex. antetul cu membrul asteptat la PUT / calcul, respins daca difera): tine de munca pe autentificare, nu de spatiul de lucru.
   - Presupunerea pe care sta verificarea: doar `POST /auth/login` (din `useLogin`, care scrie cheia) da sesiunea unui alt membru; `change-password` si `refresh` reinnoiesc sesiunea aceluiasi membru. Un drum nou de conectare (ex. invitatie, SSO) trebuie sa scrie cheia ca `useLogin`; altfel fila cu cheia veche ar refuza salvarile membrului nou (si l-ar trimite la login).
   - Expirarea sesiunii fara deconectare nu uita salvarile membrului (se reiau dupa reconectarea lui; conectarea altui membru le uita) — spre deosebire de deconectare, care le uita.
   - Fara `localStorage` (storage blocat) verificarea nu se poate face si nu opreste nimic.
6. **Reparat in 2a: o salvare refuzata cu un 404 care trece nu mai ramane blocata** (`gone-saver-never-recovers-after-transient-404`, revizia rundei 3).
   - Era: orice 404 la salvare facea instanta „pierduta” (fara trimitere, fara „Reîncearcă”, fara intrebare la inchiderea filei), iar doar o reincarcare a paginii o scotea. Un 404 care trece: membrul scos din firma si readaugat (garda firmei raspunde `NOT_FOUND`), sau un 404 al infrastructurii (fara corp JSON).
   - Acum doar `QUOTING_PROJECT_NOT_FOUND` (proiectul sters; nu exista restaurare) face instanta pierduta, la salvare si la iesirea din proiect. Orice alt 404 e o eroare obisnuita fara reincercare singura: editarile raman de salvat (inchiderea filei si deconectarea intreaba), iar „Reîncearcă” sau urmatoarea editare trimite din nou cu revizia stiuta (alt membru intre timp → 409, conflictul obisnuit).
   - Teste: `use-quoting.test.tsx` (PUT cu 404 `NOT_FOUND`, apoi citirea reuseste: editarea tinuta si una noua se salveaza; iesirea dupa alt 404 nu uita instanta).

### Probleme cunoscute dupa OR-4, bucata 2a
Gasite la revizia independenta a rundei 2 de reparatii a bucatii 2a (2026-12-12), confirmate de verificatori sceptici, toate mici. Nicio problema medie sau grava nu a ramas. Raman pentru bucatile urmatoare (2b–2d).
1. **Corpul nou ocoleste camera „general”** (`r2-typed-add-skips-general-room`, din runda 2).
   - Scenariu: o oferta veche importata are doar camera implicita a aplicatiei vechi, `{ tip: 'general', nume: 'General' }` (importul copiaza camerele neschimbate). Fara un corp deschis in ea, „Adaugă” sau o serie de bucatarie face o camera noua `bucatarie`, fara nume, in loc sa foloseasca „General”. Inainte de runda 2 corpul intra in prima camera.
   - Reparatia propusa: in `roomForNewCabinet` (`workspace-model.ts`), cand nu exista nicio camera a tipului, prima camera cu tip din afara listei (aceeasi regula ca `roomAccepts`), inainte de a crea una noua; test pe o ciorna importata cu doar „General”.
2. **Listele de corpuri ale cornisei si LED-ului nu se golesc singure** (`r2-docs19-kept-room-member-list-claims`, documente). Textele (aici, in `workspace-model.ts` si in `series-templates.test.ts`) au fost corectate in OR-4 2b; comportamentul a ramas acelasi.
   - Mai sus (sabloanele, „Camerele golite (runda 2)”) si comentariile din `workspace-model.ts` (`disposableRoom`) si `series-templates.test.ts` spun ca listele `cornisaMembri` / `ledMembri` „se golesc singure cand corpurile pleaca”. Nu e asa: id-urile corpurilor sterse raman in liste, iar corpurile suspendate noi nu se adauga. O cornisa limitata la o lista acopera in continuare doar corpurile din lista.
   - Pentru o camera pastrata cu lista, avertizarea „Cornișa e bifată, dar camera nu are corpuri superioare…” dispare doar cand revine un corp suspendat din lista sau cand lista e scoasa, nu la orice corp suspendat nou.
   - Regula de stergere a camerelor nu e atinsa (o camera stearsa nu mai are corpuri). De corectat textele; o curatare a listelor la stergerea corpurilor ar fi o schimbare de comportament separata.
3. **„Ce intră” se deschide estompat o clipa** (`r2-contents-popover-dims-instantly-on-open`, dinainte de runda 2).
   - Scenariu (proprietar, calcul in browser): scrie o dimensiune si apasa direct pe „Ce intră”, fara Enter. Pretul e vechi cateva zeci de milisecunde, iar fereastra se deschide estompata, cu „se recalculează…”, apoi revine. Panoul nu mai clipeste (regula de 300 ms din runda 1), dar fereastra deschisa atunci nu are tranzitia.
   - Reparatia propusa: aceeasi regula bazata pe timp ca la panou (estompat doar dupa ce pretul e vechi de 300 ms), nu doar o intarziere CSS.
4. **Eroarea veche reapare cand editarea e anulata** (`r2-error-reshown-when-reverting-to-failed-draft`, dinainte de runda 2).
   - Scenariu (drumul serverului): calculul ciornei A esueaza (de ex. 400); utilizatorul editeaza (B), apoi anuleaza editarea si revine la A. Cat cererea noua pentru A asteapta, se arata din nou eroarea veche si „Recalculează”, desi o cerere e deja pe drum. Dispare la raspuns.
   - Reparatia propusa: eroarea se uita cand pleaca o cerere pentru alta ciorna decat ultima ceruta (`use-quoting.ts`, efectul serverului).
5. **Amanate cu motiv de rundele 1–2** (raportul rundei 1, §2):
   - butoanele pentru optiunile unei camere si scoaterea unei camere goale din interfata vin cu pagina sabloanelor / camerelor (livrabilul 5, bucata 2c); pana atunci o camera goala pastrata ramane in ciorna;
   - desenul imediat al unui corp nou din corpul sursa acopera doar copia (Dublează, Ctrl+Enter); corpurile puse de serie, sablon sau estimare asteapta pretul, ca orice corp nou.

### Probleme cunoscute dupa OR-4 2b

Gasite de revizia independenta a bucatii 2b si lasate deliberat (toate mici; cele medii au fost reparate: salvarea ciornei ascunse cand D-OR-26 porneste in timpul editarii, conditiile ofertei, eticheta interna „(de verificat)” pe oferta, recitirea accesului la refuzul QUOTING_COSTS_VIEW).

1. **Necesarul CSV si cantul fara articol**: cand rolul de cant nu are articol ales, linia de cant lipseste din necesar fara avertizare (`cut-list.js` ~191).
2. **Feroneria pe lungimi diferite** (de ex. sine de 450 si 500 mm cu acelasi articol) nu se deosebeste in CSV-ul de comanda: coloana de lungime lipseste.
3. **Necesarul „cu preturi”** are pret doar la feronerie si accesorii; placile, MDF-ul, cantul si blaturile au cantitati fara pret unitar (pretul lor e pe metru patrat / liniar in fotografia de pret, nu pe bucata).
4. **Dialogul documentelor**: eroarea la citirea versiunilor sau a listei nu se afiseaza (contorul arata „0 din 50”); „Descarcă” nu se dezactiveaza in timpul cererii (doua clicuri rapide → doua file); fila goala deschisa la generare ramane in fata cat se randeaza PDF-ul; alegerea versiunii foloseste `role=radio` fara navigare cu sagetile, iar „Descarcă” / „Șterge” au aceeasi eticheta pe fiecare rand.
5. **Antetul din prezentare** se reciteste la 5 minute: dupa schimbarea numelui firmei, o fila deschisa arata numele vechi pana atunci.
6. **Avansul si conditiile** vin din regulile curente la generare (vezi §3.9.1): un document refacut dupa schimbarea avansului are alt avans / rest de plata, cu acelasi total. Daca PO vrea avansul inghetat, intra in fotografia de pret (DECIZIE NECESARA, nu blocanta).

### Probleme cunoscute dupa OR-4 2c

Gasite de revizia independenta a feliei 2c si de verificarea in browser, lasate deliberat (cele medii au fost reparate: cota invalida din editorul de sabloane care se salva in tacere cu valoarea veche, blatul pe placa intreaga aratat ca bifa simpla desi are trei stari — dupa regula / da / nu —, campul invalid uitat la schimbarea filei pe pagina de reguli).

1. **Exportul si importul articolelor fara cod de furnizor (din OR-3, codul de export neatins de 2c)**: exportul firmei include si articolele proprii fara cod (de ex. cele migrate din aplicatia veche), dar cheia importului e furnizor + cod (D-OR-10), deci un fisier exportat si reincarcat neschimbat are cate un rand cu eroare pentru fiecare (16 din 57 in catalogul anonimizat); randurile cu erori se sar, deci fisierul reimportat neschimbat tot nu schimba nimic (§5.1), dar aceste articole nu se pot schimba prin fisier, doar din aplicatie. Repararea cere o cheie pentru aceste randuri (de ex. o coloana cu id-ul articolului) sau scoaterea lor din export: DECIZIE NECESARA (nu blocanta).
2. **Textul erorilor din previzualizarea importului** e cel brut al validarii (de ex. `supplierCode: Required`), nu un text tradus.
3. **Limita de import**: pagina primeste fisiere de pana la 5 MB, dar serverul primeste un CSV de cel mult ~950.000 de caractere (corpul JSON de 1 MB); un fisier intre cele doua limite cade cu o eroare generica, nu cu „fisierul e prea mare”.
4. **Articolul implicit oprit / nepotrivit** apare in fila „Articole implicite” ca „Automat”, desi ramane salvat; ca sa-l stergi alegi alt articol, apoi „Automat”. In pret nu schimba nimic (reteta trece la articolul de rezerva / avertizare).
5. **Tipul discountului implicit**: trecerea din lei in procent taie suma la 100 % (se vede in camp, inainte de salvare); din discount 0, „Sumă (lei)” nu se poate alege inainte de a scrie o valoare.
6. **Doua persoane in aceeasi sectiune de reguli**: salvarea trimite sectiunea intreaga din copia locala, deci o schimbare facuta intre timp de altcineva in aceeasi sectiune se pierde (ultima salvare castiga; sectiunile diferite nu se ating).
7. **„Renunță”** pe pagina de reguli ramane oprit cand singura schimbare e un camp invalid; mesajul unei sectiuni respinse de server arata calea interna din schema, nu eticheta campului. Un camp invalid de pe fila ascunsa opreste salvarea, dar mesajul nu spune pe ce fila e; cand regulile se recitesc din alta fila (fara nimic nesalvat), campurile text ale filei „Avansat” arata textul vechi pana la „Renunță” (si dupa salvare, daca serverul a normalizat valoarea).
8. **Sabloanele**: stergerea tuturor corpurilor cu cornisa / banda LED lasa lista goala (= niciun corp), nu revine la „toate”; un sablon vechi cu id-uri de corp repetate poate muta textul unei cote pe alt rand in editor.
9. **Adaosul general** (`markup.base`) nu se mai arata pe pagina: motorul v2 nu-l foloseste (in aplicatia veche era doar rezerva adaosurilor pe categorii); valoarea ramane salvata neatinsa.
10. **Ramase din 2c**: legatura „Verifică catalogul” din avertizarile proiectului spre pagina catalogului lipseste; formularele paginilor de reguli si sabloane folosesc stare locala + schemele zod din shared, nu React Hook Form (valorile se convertesc: procente ↔ fractii, liste, perechi).

### Probleme cunoscute dupa OR-4

Ce ramane dupa felia 2d, ultima din OR-4 (pe langa listele de mai sus, care raman deschise).

1. **Catalogul comun nu acopera toate rolurile retetelor**: pe baza locala (catalogul comun = catalogul anonimizat, 46 de articole), bucataria exemplu iese cu pret, dar cu avertizarea „Rolul „WOOD_SCREW_4X16” nu are articol ales — … NU au fost incluse în preț” pe fiecare corp: rolurile fara niciun articol in catalogul comun raman fara implicit. Asistentul nu spune cate roluri raman descoperite; firma le vede abia in avertizari. Cat de complet e catalogul comun pe productie e o problema de date (Admin), nu de cod.
2. **Valorile propuse** (TVA 21 %, adaosuri 30 %, 50 lei / ora) sunt alese de coordonator, nu de PO (DECIZIE NECESARA propusa, nu blocanta): `QUOTING_ONBOARDING_PROPOSED` din shared. Aplicatia veche avea adaosul 30 % si TVA 21 %; tariful ei nu s-a folosit (ar putea fi tariful real al unei firme).
3. **Timpul de 15 minute (D-OR-29)** e masurat doar cu un parcurs scriptat (14,7 s de la autentificare la bucataria cu pret, 7 ecrane, 7 clicuri, niciun camp obligatoriu gol); timpul unui om e o estimare (cateva minute), nemasurat cu o firma reala.
4. **Starea „gata” a pasilor** e dedusa din date: pasul 1 e gata dupa un antet salvat sau un logo; procentele dupa orice adaos > 0 (o firma care lucreaza intentionat cu 0 % vede pasul nebifat); tariful dupa orice valoare (si 0).
5. **Logo-ul**: adresa presemnata din prezentare expira dupa 5 minute; antetul se reciteste la 4 minute, iar o imagine care nu se mai incarca se ascunde (fara a doua incercare). Un logo nou apare in ofertele PDF generate dupa el; cele generate inainte raman cum erau.
6. **Ferestrele de 960–1023 px** folosesc asezarea de telefon (lista plina, panoul peste tot ecranul), nu pe cea de PC masurata in 2a la R8.
7. **Bucataria exemplu se pune o singura data**, la prima deschidere a proiectului nou; daca pagina se inchide inainte de salvarea automata, proiectul ramane gol (asistentul arata ultimul proiect, dar nu reface bucataria in el).
8. **Logo-ul, cazuri rare** (gasite de revizie, lasate): doua incarcari abandonate (de ex. reteaua cade dupa presemnare) blocheaza a treia pana la o ora (mesajul o spune); o reconfirmare a unui logo deja verificat poate sterge incarcarea in curs a altui manager din aceeasi firma (acela incearca din nou).
9. **Asistentul, mici ramase dupa revizia restransa**: pe telefon, cat panoul e deschis, doar lista corpurilor e inerta (antetul aplicatiei si bara proiectului, ascunse sub panou, mai pot primi focusul cu Tab); daca citirea regulilor esueaza, pasii 1, 3 si 4 raman fara campuri si fara mesaj (se poate sari peste ei sau reincarca pagina); la pasul 3, nota „valori propuse” apare si cand TVA-ul afisat e deja al firmei.

### Probleme cunoscute dupa PL-1
1. **Scriptul de productie `prisma/pl1-plan-grid.ts`, partea lui proprie, fara test automat**: testul de integrare verifica `alignPlanGridFeatures` (lista, aplicarea, a doua rulare fara schimbari), nu si poarta `--apply`, randul de audit `PLAN_GRID_ALIGNED` si optiunile tranzactiei. Scenariu: cineva scoate verificarea `--apply`, iar rularea „doar lista” ar scrie. Propunere: un test care porneste scriptul pe baza de test cu si fara `--apply` si numara randurile din `audit_logs`. Pana atunci: verificat de mana pe baza locala (lista, aplicare, a doua rulare „Nimic de schimbat”).
2. **Testul „lista nu scrie” verifica un singur rand** (Gold, `AI_3D_CHAT`); daca lista ar scrie pe alt plan, testul pica la numaratoarea de dupa, cu un mesaj mai greu de citit. Propunere: compara toate randurile planurilor inainte si dupa lista.
3. **Doua teste din `plan-grid.integration.spec.ts` depind de ordine**: cel cu scriptul presupune ca testul limitei din Admin a pus Gold inapoi la 10 citiri (o face in `finally`). Propunere: fiecare test cu planurile lui (coduri proprii).
4. **Valorile propuse, nehotarate de PO** (nu blocheaza): `AI_3D_CHAT` 30 (Gold) / 150 (Platinum), unitatea = un raspuns AI; `trial_plan` ramane `GOLD`, deci proba da si Ofertarea cu citirile AI. Ambele se schimba din Admin.

### Probleme cunoscute dupa OR-Z
1. **Limita de 50 pe corp numara o usa fara `doorLeaves` ca o singura foaie**, desi motorul poate pune doua (front peste 600 mm). Scenariu: 26 de compartimente cu usi automate late trec schema, motorul pune pana la 52 de usi. Efect: doar limita de protectie e mai larga (plafonul de 10 × 10 compartimente ramane). Propunere: `doorLeavesFor` cu latimea rezolvata in `checkZoneLimits` si in schema (schema nu stie latimea: atunci 2 foi pe usa automata).
2. **Usile glisante ignora materialul ales pe compartimentul cu usa**: la un dulap glisant, `frontMaterialId` pe o celula `DOOR` nu schimba materialul usilor glisante (ele acopera mai multe compartimente). Propunere: avertizare „materialul din compartiment nu se aplica usilor glisante” sau ascunderea campului pe glisante.
3. **Un corp cu zone ignora tot `fronts[]`**, si materialele panoului de capat / ale completarii / ale soclului (nu doar fronturile care se muta cu zonele); ramane avertizarea „fronturile pe bucăți”. Pornirea zonelor din panou goleste `fronts[]` (din editor nu se ajunge aici); ramane doar pentru corpurile venite prin API sau import. Propunere: pastrarea intrarilor `END_PANEL` / `FILLER` / `PLINTH`.
4. **Glisante + sertare in zone**: usile glisante sunt pe toata inaltimea, iar sertarele din zone au si ele fronturi aplicate, deci aria frontului se numara de doua ori si configuratia nu se poate monta. Propunere: avertizare (sau usile glisante doar deasupra celui mai de sus rand de sertare, ca `inaltimeZonaUsi` de azi).
5. **„Din corpul de azi”, sertarele sub usi**: inaltimea randului de sertare e aproximata (`sertare × 200 − G`), nu calculata ca in motorul de azi (cu 1,5 G); diferenta e de cativa mm si se vede in desen, inainte de pret.
6. **„Din corpul de azi” imparte in coloane la 900 mm fix**, nu la `compartmentMaxMm` din regulile firmei (Catalog → Parametri). O firma cu alt prag primeste alte coloane de pornire decat compartimentele de azi; se vede in editor si se poate schimba. Propunere: pragul trimis din reguli in `zonesFromCabinet`.
7. **„Din corpul de azi” adauga un despartitor orizontal pe coloana** acolo unde motorul de azi nu are (politele deasupra barei, usile doar jos, sertarele sub usi): piesa si manopera ei apar in pret. E piesa reala a corpului cu zone (compartimentele sunt separate), dar pretul de pornire nu e identic cu cel de azi. Propunere: o nota in panou la pornire („pretul vine acum din zone”). Masurat (toate tipurile cu carcasa standard, latimea implicita, 1000, 1600, 2400 mm, catalogul anonimizat): usile, sertarele, politele si barele sunt aceleasi ca azi (in afara cazurilor de la punctele 8–9; testul „pornirea zonelor = piesele de azi” din `zones.test.ts`), iar pretul e identic la majoritatea; diferentele vin din despartitoare (modulul cu bara +12…15 %, comoda TV +10 %, dulapul cu polita si bara +8 %, biblioteca cu usi jos +6…9 %).
8. **Coloanele de bucatarie cu nisa (cuptor, frigider, coloana cu sertar)**: pornirea zonelor scoate nisa (zonele o inlocuiesc), deci si polita fixa a nisei; pretul de pornire e cu 2…11 % diferit. Se vede in editor (compartimentul nisei se poate adauga).
9. **Usi mai putine decat compartimentele** (de exemplu 2 usi pe un corp de 2400 mm cu 3 compartimente azi): o usa nu poate acoperi doua coloane, deci pornirea face 2 coloane si pastreaza totalul de polite si bare, cu un median mai putin (−11 % la `dor_supra` 2400). Comoda TV de 2400 mm: motorul de azi scoate usile (nu au loc sub sertarele pe toata latimea, cu avertizare), zonele le pun in coloane separate. Sertarele sub usi, cand nu se impart egal, merg in primele coloane, nu intr-un rand pe toata latimea ca azi. Cand coloanele scad, barele si politele se pun cel mult 3 / 20 pe coloana (o usa pe un corp de 4000 mm cu bara: 3 bare in loc de 5); un dulap glisant cu 0 sau 1 usa primeste totusi 2 usi glisante in zone (motorul cu zone pune minim 2; azi 1 usa glisanta se pretuieste cu avertizare).

### Probleme cunoscute dupa OR-P
1. **Montajul pe ore al produsului si angajatul fara costuri** (D-OR-15): angajatul fara `QUOTING_COSTS_VIEW` poate bifa montajul si schimba orele pe un produs cumparat; serverul pastreaza neschimbate doar `ajustari.montaj` / `montajActiv` / `montajProcent`. Tariful se poate deduce din diferenta de pret de vanzare, la fel ca la corpuri (expunere deja acceptata in D-OR-18). Propunere: o decizie a PO in `docs/07` daca orele de montaj pe produs raman deschise angajatului.
2. **Avertizarea „preț de completat” din dialogul documentelor urmeaza ciorna, nu versiunea aleasa**: o versiune veche fara produs fara pret e aratata cu avertizarea, si invers (refuzul real al PDF-ului e pe server, pe versiune, deci nimic gresit nu pleaca la client). Propunere: numarul „de completat” pe fiecare versiune in lista versiunilor.
3. **Numele din lista „de completat” e numele tipului in romana** (din motor), si in interfata in engleza.
4. **Fronturile sertarelor patului cu materiale diferite pe bucati** se deseneaza unul peste altul la capatul patului (pretul e corect; doar desenul).
5. **Oglinda foarte mica cu rama** (sub ~100 mm): sticla iese din pret doar cu avertizarea generala „repere ≤ 0 mm”, fara una care sa spuna ca lipseste sticla.
6. **Produs cumparat in EUR**: cursul EUR vechi nu apare la „prețuri neactualizate” (doar data articolului).
7. **Piesele din placi nu primesc cepurile, adezivul si ambalajul** din retetele corpului (evenimentul `CABINET`/`BODY`); pretul lor e mai mic cu acele consumabile. Propunere: retete proprii pentru mobilier daca PO le vrea.
8. **Lista si editarea in bloc ofera Front / Carcasa si la produse** (panoul le ascunde); alegerea nu schimba pretul produsului.
9. **Produsul fara produs ales** apare in lista cu numele tipului (de ex. „Produs: Canapea”), nu cu „neales”; „Ce intră” din panou nu arata linia produsului.
10. **Campurile piesei aratate din ciorna**: o valoare scrisa prin API in afara limitelor (de ex. 12 picioare) apare in panou asa, desi motorul calculeaza cu implicitul.
11. **Raportul pret / materiale si cota MDF** din totaluri cuprind vanzarea produselor revandute (ca liniile extra); azi le citeste doar estimarea pe metru, care nu are produse.
12. **DECIZIE NECESARA — pretul de vanzare al unui produs dezvaluie pretul lui de catalog.** Angajatul fara costuri vede (pe ecran si in raspunsurile calculului / versiunii) vanzarea pe rand, care la un produs e pretul de catalog × (1 + adaosul pe materiale), rotunjit. Daca afla o singura data un pret de catalog (de exemplu de la furnizor), afla adaosul si, din el, pretul de catalog al oricarui produs. La corpuri acelasi lucru e mult mai greu (multe articole intr-un rand). Pretul de catalog insusi e ascuns peste tot (catalogul, vederea corpului, necesarul cu preturi). Optiuni: (a) acceptat, ca D-OR-18 (vanzarea pe rand trebuie vazuta ca sa se poata oferta); (b) angajatul fara costuri vede la produse doar subtotalul camerei. Propunere: (a).
13. **Defalcarea costului unui produs** (pentru cine vede costurile): materiale 0 + feronerie 0 + manopera = mai putin decat totalul; costul produsului nu are rand propriu in panou.
14. **Gruparea dupa front**: o piesa fara fronturi (masa, banca, patul fara sertare) intra in grupa materialului ei de corp, alaturi de fronturile din acelasi material; patul cu sertare schimba grupa cand vine pretul.

### Probleme cunoscute dupa OR-5a
1. **Pretul din pasul 1 pentru o piesa CHANGED** e calculat pe corpurile propuse din nou, cu materialele proiectului, nu cu alegerile firmei de pe corpurile existente (`palId`, `produsId` etc. raman la actualizare); si cuprinde partile sterse de firma, care nu revin. Pretul din proiect dupa „Adaugă” e cel corect.
2. **Piesa cu un produs „de completat”** (canapea fara produs ales) are in pasul 1 `sale` 0 pe piesa (corpul are `null`); antetul piesei arata 0 lei langa „preț de completat”.
3. **Semnul `zonesDontFit` e doar in pasul 1**; dupa adaugare, spatiul de lucru arata avertizarea motorului („interiorul si fronturile NU au fost incluse”), nu semnul importului.
4. **Mobilierul de hol**: polita de sus (`upperShelf`) si sezutul tapitat (`upholsteredSeat`) nu au corp sau semn propriu; piesa are doar semnul `composite`.
5. **`kitchen3d`**: un corp suspendat fara `mountingHeightMm`, un corp cu usi cu `doors: 0` si inaltimea fata de `walls[].heightMm` nu se refuza; suprapunerea corpurilor pe acelasi perete nu se verifica (formatul nu are inca un scriitor; corpurile poarta semnul `kitchenPlan`).
6. **`GET request-sources`** calculeaza starile din camerele cererii si dupa ce preluarea nu mai ocupa locul (raspunsul are doar stari si id-uri, fara nimic din cerere).
7. **Anularea din spatiul de lucru**: editarile facute intre raspunsul anularii si reincarcarea ciornei se pierd (butonul e inactiv cat exista editari nesalvate, deci fereastra e de sub o secunda).
8. **Starea de dinainte se tine pe cel mult 5 niveluri** (`previous_state` e o stiva): anularile succesive refac piesa pas cu pas; dincolo de 5 actualizari, cea mai veche stare se pierde.
9. **Dupa un 409 in dialog** bifele revin la cele implicite (NEW / CHANGED) pe lista noua; alegerile facute inainte se pierd (anuntul spune de ce).
10. **Ordinea loturilor** urmeaza momentul ultimei scrieri a randului; lotul refacut de o anulare isi ia inapoi momentul importului lui (`importedAt` din starea salvata), dar doua importuri ale aceleiasi clipe nu au o ordine garantata.

### Probleme cunoscute dupa OR-5
1. **Schema si promptul nu au fost incercate pe API-ul real** (regula sprintului: niciun apel real). Testele folosesc raspunsuri inregistrate, inventate. Inainte de pornirea pe productie: o citire de proba cu cheia platformei, pe o schita inventata (subsetul schemelor structurate: fara min / max / pattern; limitele le tine zod).
2. **Progresul citirii** nu se trimite pe parcurs; `quoting.ai_read.completed` anunta doar sfarsitul (interfata asteapta raspunsul HTTP, cu „poate dura un minut”).
3. **`GET /quoting/usage`** (catalogul, din PL-1) si **`GET /quoting/ai/usage`** (OR-5) dau acelasi contor in doua forme; cea veche ramane pentru pagina catalogului.
4. **Rezervarea cheii de idempotenta dupa un 5xx** ramane deschisa (regula interceptorului: un 5xx poate urma unui commit). La citiri nu conteaza (interfata trimite o cheie noua la fiecare apasare), dar un client API care reia aceeasi cheie dupa un 503 primeste 409.
5. **Pozele clientului** se iau doar dintre pozele camerelor alese (id-urile din raspunsurile lor), de tip imagine; pozele generale ale cererii nu pleaca; schitele PDF ale clientului nu pleaca (Claude ar primi PDF-ul ca document; ramane pentru cand politica o permite explicit).
6. **Nota proiectului** (descrierea, ipotezele si intrebarile citirii) se scrie in `draft.note`, care inca nu are un loc in interfata (nici in documente); se vede la export. Un ecran pentru nota = sprint viitor.
7. **Un nume sau o adresa scrise liber** de client in raspunsuri nu sunt detectate de mascare (doar telefoanele, e-mailurile, linkurile); pleaca la AI ca text. Formularele camerelor nu cer astfel de date.
8. **O citire noua adauga un set nou**: „Adaugă” sare doar peste corpurile aceleiasi citiri deja adaugate; doua citiri ale aceleiasi schite sau cereri dau doua seturi de corpuri (firma sterge ce nu vrea; „Anulează importul” scoate ultimul lot).
9. **Propunerea se poate pierde la o conexiune cazuta** (revizie, mic): daca fila se inchide sau un proxy taie conexiunea in timpul unei citiri lungi, citirea ramane numarata si propunerea nu ajunge (serverul nu o pastreaza, D-OR-13). Dialogul nu se mai inchide in timpul citirii; apelul la Claude nu se opreste la deconectare (fara AbortSignal).
10. **Coloana cu carcasa proprie** (revizie, mic): cand modelul pune alt material de corp pe o coloana cu usi stivuite, `palFrontId` se scrie din zona coloanelor (capcana `palFrontId` = `palId`), deci usa de sus si cea de jos iau acelasi front.

### Probleme cunoscute dupa OR-6
1. **Inaltimea din descriere / detaliu** e cea a corpului din motor (de ex. 2320 mm), iar desenul arata inaltimea totala, cu soclul / picioarele (2400 mm). Ambele sunt corecte, dar clientul poate vedea doua cifre.
2. **Impartirea pe camere** (`roomPrices`) foloseste ca ponderi doar vanzarea corpurilor legate de camerele cererii; produsele, extra-urile, transportul si montajul se impart proportional cu ele. Previzualizarea de pe ecran scaleaza impartirea din optiuni; serverul rotunjeste la ban si pune restul pe camera cea mai mare (poate diferi cu un ban de ce arata ecranul).
3. **Garantia** nu exista in reguli: la prima oferta campul e gol si se completeaza pe ecran; dupa aceea se precompleteaza din ultima versiune a ofertei.
4. **O versiune se trimite o singura data** (`project_version_id` unic). Pentru alta varianta (alt regim de TVA, alta descriere) se ingheata o versiune noua.
5. **Descrierea editata de om** nu e verificata pentru date de contact (ca formularul obisnuit al ofertei); textele generate sunt mascate.
6. **Desenele** sunt doar frontale 2D (o vedere pe camera sau pe perete, cu cote); colturile si electrocasnicele apar ca dreptunghiuri. Cadrele 3D vin in OR-7a, ca sursa noua.
7. **Detaliul si desenele se randeaza la fiecare incercare de trimitere** (Chrome comun cu documentele); o trimitere refuzata de `QuotesService` sterge atasamentele urcate, dar o cadere a procesului intre urcare si tranzactie poate lasa randuri si obiecte in cosul de atasamente al locului de preluare (nu exista inca o curatare automata a lor).
8. **Liniile de suruburi** nu apar in detaliu cu cantitatea lor: valoarea lor de vanzare e pusa intr-un rand neutru „Accesorii de montaj” pe grupa, ca subtotalurile sa se adune la totalul produselor (revizia OR-6).
9. **Taxa de proiectare** se scrie in moneda aleasa pentru oferta (eticheta arata moneda); numerele cu separator de mii („1.500”) sunt refuzate pe ecran, nu interpretate.
10. **Mici, lasate pentru mai tarziu (revizia OR-6):** testul de integrare pentru TVA ruleaza una din doua ramuri, dupa cotele din baza; motivele QUOTE_CLOSED, REQUEST_CLOSED, CLAIM_CLOSED, PROJECT_ARCHIVED, PRICE_TO_COMPLETE, NOTHING_TO_SEND, READ_ONLY_PLAN si ROOM_SPLIT sunt acoperite de cod si de ecran, dar nu fiecare de un test de integrare separat; validitatea implicita a ofertei (14 zile) nu apare in PDF cand regulile nu au valabilitate; peretii fara nume din Studio dau titlul „peretele -”; previzualizarea pe camere nu e rotunjita la ban; schimbarea caii (PATH_CHANGED) reincarca formularul si pierde descrierea editata; motivul IMAGE nu poate aparea din ecran (limita e si in schema).
11. **Mici, din revizia ingustata OR-6:** pe caile revise / extra / reoffer, un membru fara DELIVERY_TERM vede calea deschisa, dar termenul precompletat din versiunea noua (nu cel al variantei precedente) duce la refuzul FIELDS_NOT_EDITABLE la trimitere (inainte de randare, fara nimic scris); verificarea campurilor fata de varianta precedenta si refuzul din carlig (proiect arhivat / oferta nemaiexpirata intre timp) nu au fiecare un test de integrare separat; mesajul pentru „ce include proiectarea” prea lung spune „completeaza”, nu ca e prea lung.

### Probleme cunoscute dupa PL-2
1. **Fisierele trimise de client in chat in perioada de gratie** ajung la firma cu nume neutre, dar continutul lor (o poza a unei carti de vizita, un PDF cu antet) nu poate fi mascat.
2. **Niciun eveniment de reimprospatare la „Vezi datele acum”**: fisa firmei care a ales se reincarca prin mutatie; ceilalti membri ai firmei si clientul vad schimbarea la urmatoarea citire (sau, pentru firma, la finalul gratiei, cand fisa se reincarca singura).
3. **Titlul cererii e mascat in toate notificarile si e-mailurile construite din evenimente** (nu doar in cele catre firme), pentru ca payload-ul e acelasi; un titlu fara date de contact ramane neschimbat.
4. **Un membru EMPLOYEE_MANAGED neatribuit** vede chatul preluarii (regula veche); in gratie, mesajele clientului ii apar mascate ca oricui din firma. Butonul „Vezi datele acum” nu ii apare (doar OWNER / MANAGER, cel care a preluat sau cel atribuit).
5. **Documentele OR-6 (PDF-ul „Detaliu oferta”)** raman fara telefonul si e-mailul firmei; persoana de contact a firmei ajunge la client prin cardul „Cine vede cererea” (dupa gratie sau „Vezi datele acum”) si, dupa acceptare, prin „Ce urmeaza” (e1-1).
6. **Productia**: `claim_contact_reveal_policy` se schimba din Admin → Setari (seed-ul nu suprascrie o valoare existenta). Daca randul lipseste, se aplica implicitul din cod (`AFTER_GRACE`).
7. **Mici, din revizia PL-2:** fisa se reincarca singura la finalul gratiei o singura data (la momentul serverului + 1 s, sau la 2 s daca momentul a trecut deja dupa ceasul browserului); cu un ceas al browserului inaintea serverului cu mai mult de o secunda, reincarcarea poate veni prea devreme, iar datele apar abia la urmatoarea citire. O valoare necunoscuta in `claim_contact_reveal_policy` (alta decat ON_CLAIM / AFTER_GRACE) se trateaza ca ON_CLAIM, ca inainte; Admin valideaza valoarea. Textele EN pentru firme folosesc „firm”, ca restul ecranelor firmei.

### Probleme cunoscute dupa OR-7a
1. **Cadrele 3D trimise clientului** sunt o vedere axonometrica desenata pe server (SVG → PNG), nu o captura WebGL: serverul nu are placa video. Fara umbre si fara fibra; culorile si piesele sunt aceleasi ca in 3D-ul interactiv.
2. **Textura din catalog** (`textureAttachmentId`) nu e folosita: fibra e cea procedurala a primitivelor showroom, de-a lungul fiecarui panou; `grain` din catalog spune doar daca decorul are fibra (LENGTH si WIDTH arata la fel).
3. **Colturile sunt aproximative**: usile bifold ale corpului de colt depasesc latimea in `layoutFromResult`; camera cu colt e marcata „aproximativ”.
4. **Oglinda si celelalte piese fara corp** stau libere pe podea, in fata corpurilor; peretii de la al patrulea incolo sunt siruri libere.
5. **Imaginile 3D sunt la coada listei** de pe ecranul „Trimite clientului”: preselectia ia primele desene (2D); cadrul 3D se bifeaza de mana.
6. **Versiunile inghetate inainte de OR-7a** nu au aspectul materialelor: 3D-ul lor (si cadrul trimis) foloseste culorile neutre ale categoriilor.
7. **Semnul „aproximativ” dupa inghetare** (revizia OR-7a): o camera fara colt, cu 4+ pereti, e marcata aproximativa pe ciorna, dar nu si in versiunea inghetata (dupa inghetare toate corpurile au locul dat). Doar eticheta; piesele sunt aceleasi.
8. **Grupul „Alte corpuri”** (corpuri cu camera necunoscuta) isi pierde peretele din spate in versiunea inghetata (peretii se scriu doar pe camerele cu id). Doar vizual.
9. **Peste 12 pereti intr-o camera** (`MAX_ROOM_WALLS`): inghetarea scrie primii 12; corpurile de pe ceilalti raman pe locul lor, fara perete desenat.
10. **Numerele corpurilor in 3D** pornesc de la 1 in fiecare camera; desenele 2D si detaliul PDF numeroteaza pe tot proiectul. Legenda cadrului 3D are numele corpurilor, deci se pot potrivi dupa nume.
11. **Scena din fereastra firmei** se reface cand calculul sau catalogul se schimba cat timp fereastra e deschisa (camera revine la vederea aleasa). Rar: fereastra e modala.
12. **Numele de rezerva** („Alte corpuri”, „Corp”, „Cameră”) vin in romana din scena, si in interfata EN.
13. **Taburile camerelor** nu au navigare cu sagetile (modelul ARIA complet pentru tablist).
14. **Cantitati foarte mari**: peste `SCENE_MAX_ITEMS` (1.500) de bucati intr-un proiect, fiecare corp e desenat de cel mult acelasi numar de ori, iar camera e marcata aproximativa (protectie: scena se construieste la inghetare, la ruta clientului si la cadrele trimise).

### Probleme cunoscute dupa OR-7b
1. **Perechile dupa editari din lista**: `perechiVecine` se scrie doar la editarile din 3D. O editare din lista care schimba corpurile camerei (adaugare, stergere, cantitate, tip, dimensiuni) sterge valoarea, iar motorul revine la estimarea lui (`corpuri cu carcasa − 1`) pana la urmatoarea editare din 3D. Perechile reale nu se recalculeaza din lista (ar cere scena calculata a camerei).
2. **Capetele automate** se aplica doar corpurilor cu o singura bucata, cantitatea 1 si fara colt; corpurile de colt si cele cu mai multe bucati pastreaza alegerea manuala din panou.
3. **Pragul de umplere** e constanta 150 mm (implicitul motorului), nu `reguli.fillerMaxMm` al firmei.
4. **Peretii oblici** (din schita) se pastreaza si se deseneaza, dar planificatorul nu muta corpuri pe ei.
5. **Sagetile** muta corpul pe axa lui (de-a lungul peretelui), nu dupa directia ecranului: pe peretele din stanga, „dreapta” inseamna spre colt.
6. **Suspendatele adaugate din lista** intr-o camera deja planificata primesc la asezarea automata inaltimea implicita de montaj (1.450 mm), nu `pozitie.inaltimeMontajMm` din ciorna; se corecteaza din panou (revizia OR-7b, mica).
7. **Ecranul ingust**: dupa inchiderea panoului deschis din 3D, focusul merge pe butonul din lista (ascunsa cat 3D-ul e deschis), nu inapoi pe canvas (revizia OR-7b, mica).
8. **Umplerea unui gol dupa schimbarea ordinii**: golul de 10…150 mm dintre doi corpuri e al corpului care vine primul in lista camerei. Daca ordinea se schimba intre doua editari din 3D (o copie facuta din lista, un corp asezat automat care isi ia apoi locul din lista), vecinul care avea umplerea o poate pastra, iar golul ajunge cu doua umpleri pana cand latura lui se schimba (revizia restransa OR-7b, mica).
9. **Tragerea in timpul unui recalcul**: daca recalculul unei editari facute din lista (stergere / copiere a unui corp de dinainte) soseste in timpul tragerii, corpul tras se poate desena o clipa gresit pana la eliberare; locul salvat e cel corect (revizia restransa OR-7b, mica).
10. **Eliberarea fara miscare dupa un recalcul**: daca recalculul soseste cat mouse-ul e tinut apasat si nemiscat, eliberarea nu salveaza mutarea (corpul revine); o miscare inainte de eliberare o salveaza (revizia restransa OR-7b, mica).

### Probleme cunoscute dupa OR-7c
1. **Mai multe moduri de pozitie intr-o singura operatie**: daca modelul completeaza mai multe moduri la MUTA / ADAUGA (de ex. `deplasareMm` si `distantaDeLaStangaMm: 0` in loc de -1), serverul alege dupa o ordine fixa (`langaCorpId` > `distantaDeLaStangaMm` > `deplasareMm` > `pereteId`) in loc sa refuze; `latura` goala langa `langaCorpId` inseamna dreapta. Regula 3 din instructiuni si descrierea schemei cer un singur mod (revizia OR-7c, mica).
2. **Raspunsul aplicat cand proiectul devine doar citire**: daca accesul se schimba in doua citiri cat asteapta raspunsul, editarea e ignorata de spatiul de lucru, dar chatul afiseaza tot „Am aplicat…” (revizia OR-7c, mica).
3. **Iesirea din 3D cat asteapta raspunsul**: raspunsul (numarat) nu mai apare in chat daca firma inchide planificatorul inainte sa soseasca; consumul afisat se actualizeaza (revizia OR-7c, mica).
4. **Consumul care nu se poate citi**: chatul arata textul „Asistentul AI nu răspunde acum…” si se reincearca la urmatoarea deschidere, fara buton de reincercare.
5. **Chatul nu are memorie**: fiecare mesaj pleaca singur (cu proiectul de acum), iar istoricul din fereastra se pierde la iesirea din 3D; nimic nu se salveaza pe server in afara evenimentului de consum (doar id-uri).
6. **Doar peretele, pe un perete plin cu doua capete libere**: cand peretele nu mai are loc, corpul trece dupa capatul liber cu coordonata mai mica, nu neaparat dupa capatul stang privit din camera (revizia restransa OR-7c, mica).
7. **Coloana mai ingusta decat frontul ei prins**: redimensionarea e refuzata cu „suprapunere” (frontul frigiderului e un corp separat, cu latimea lui); se ingusteaza intai frontul, apoi coloana (revizia restransa OR-7c, mica).
8. **Adancimea unui corp de colt** schimbata din chat intr-o camera planificata nu muta coltul ca spatele sa ramana pe perete (regula „spatele ramane pe perete” se aplica doar corpurilor obisnuite); se corecteaza din planificator (revizia restransa OR-7c, mica).

### Probleme cunoscute dupa PR-1

1. **Ce ramane pe firul principal**: citirea zod a ciornei (cel mult 1 MB), citirea catalogului si a regulilor din baza, vederea angajatului / `salesOfferView`, serializarea raspunsului si, la inghetare, amprenta ciornei + datelor motorului (`JSON.stringify` pe catalog, de doua ori pe incercare). Sunt milisecunde pe proiectele masurate, dar nu sunt marginite de piscina; de masurat daca un catalog de firma devine foarte mare.
2. **Inghetarea cand ceva se schimba in timpul primului calcul** (ciorna, catalogul, regulile, cursul, ziua): a doua incercare calculeaza sub blocare, ca inainte de PR-1, deci tine randul proiectului si o conexiune cat asteapta piscina (cel mult 15 s); in acest timp, salvarile aceluiasi proiect asteapta.
3. **Reincercarea la 503 `QUOTING_ENGINE_BUSY`**: planificatorul calculului reia dupa 2, 4, 8… s (cel mult 5 incercari) si nu tine cont de `Retry-After` / `details.retryAfterSec` (5 s), folosit doar la 429 (revizia PR-1, mica).
4. **Restituirea consumului chatului 3D** se face la orice 503 al piscinei dupa raspunsul AI, si cand cauza e chiar firma (limita ei de lucrari plina, ciorna la limita de timp); costul tokenilor ramane al platformei. Calea de restituire si 503-ul de dinainte de consum nu au test de integrare (doar testul aplicarii, cu `isUnavailable`) (revizia PR-1, mica).
5. **Stiva erorilor neasteptate ale motorului**: workerul trimite doar numele si mesajul; in jurnal cadrul erorii e `engine-pool.ts`, nu functia din motor (raspunsul ramane 500, ca inainte) (revizia PR-1, mica).
6. **Testul de paza** recunoaste `import { … } from`, `export { … } from`, `import * as` si `require(…)`; nu prinde `import P, { … } from`, `await import(…)` sau `import x = require(…)`. Azi nu exista astfel de importuri (revizia PR-1, mica).
7. **Memoria unui worker (512 MB)**: proiectul de 550 de corpuri cu 100 de retete × 50 de linii (cel mai greu masurat) se calculeaza sub limita; proiectele de la limita de piese nu au fost masurate separat pentru pret + debitare + necesar. Peste limita, raspunsul e 503 `QUOTING_ENGINE_TIMEOUT` (`MEMORY`), iar `QUOTING_ENGINE_MAX_HEAP_MB` se poate ridica din configuratie (revizia PR-1, mica).
8. **Echitatea intre firme** e pe lucrarile in lucru: o firma care asteapta porneste la primul worker eliberat, dar asteapta pana se termina un calcul al altei firme (cel mult cat timpul maxim, 30 s). Nu exista prioritati (de ex. pretul pe loc inaintea documentelor).
9. **Calculul sub blocare la inghetare** (a doua incercare) are 15 s, numarati de la intrarea in coada, dar nu tine cont de cat a asteptat deja tranzactia pe randul proiectului; doua inghetari concurente ale aceluiasi proiect, ambele cu nepotrivire, pot depasi cele 20 s ale tranzactiei (503 `DATABASE_BUSY`; lucrarea din worker se termina degeaba). Un proiect al carui pret dureaza peste 15 s poate primi `QUOTING_ENGINE_TIMEOUT` doar pe aceasta cale (revizia restransa PR-1, mica).
10. **Ordinea randurilor la rezolvarea catalogului**: citirile din `catalog-resolver.service.ts` nu au `orderBy`; daca Postgres intoarce alta ordine intre cele doua citiri ale inghetarii, amprenta difera si se calculeaza inca o data, sub blocare (doar cost, nu pret gresit) (revizia restransa PR-1, mica).
11. **Restituirea chatului 3D care pica de doua ori** pe calea piscinei nu se scrie in jurnal: mesajul ramane numarat, clientul primeste 503-ul piscinei (revizia restransa PR-1, mica).
12. **O cadere nativa neexplicata**: o singura rulare a `quoting.integration.spec.ts` (pe baza de proba, intre doua rulari reusite) s-a oprit cu „Segmentation fault”, fara nicio linie in jurnal, deci nu se stie in ce moment. Nu s-a reprodus: rularea imediat urmatoare a trecut, iar `engine-pool.spec.ts` (worker oprit, cazut, fara memorie, inchidere) a trecut de 12 ori la rand, si sub incarcare. De urmarit daca reapare, mai ales in jurul `worker.terminate()`.
13. **Momentul de start dupa pornirea workerului** (`online`): timpul de pornire a firului nu se numara la pragul „jumatate din timp”; nu are test propriu (testul lucrarii pornite tarziu incalzeste workerul inainte).

### Probleme cunoscute dupa OR-8a

1. **Randul de sus la bucatariile L / U** pierde zona coltului pe ambele laturi (se copiaza spatiul liber dupa colturi) si nu primeste un suspendat de colt: metrii de sus, fronturile si orele ies putin sub realitate la L / U cu suspendate (de ex. L 2,4 / 1,8 m → 2,4 m sus in loc de ~3,9 m). Nu atinge banii; de reglat inainte de pragurile 8b (revizia OR-8a, mica).
2. **Modulele de jos pot depasi peretele cu pana la 8 %**: `fillRow` foloseste toleranta implicita a `distributeModules`, iar un rest de 200–299 mm primeste un modul de 300 mm (bucataria dreapta de 1,95 m → 2,0 m jos). In import (D-OR-33) ultimul corp poate iesi peste capatul peretelui; firma il vede si il ajusteaza (revizia OR-8a, mica).
3. **Bucataria v1 (versiunea veche a chestionarului)** se citeste dupa cheile v2+: `cabinetZones` fara `WALL_UNITS` nu scoate randul de sus, iar `frontMaterial` / `openingSystems` nu se folosesc (fronturile cad pe implicitul firmei, fara semn). Afecteaza doar cererile vechi pe v1 (revizia OR-8a, mica).
4. **Cheia celulei de pe fisa de lucru** e (preluare, amprenta catalogului), fara versiunea cererii, cu 5 minute de prospetime: dupa o editare a clientului, celula poate arata pana la 5 minute intervalul vechi; fiecare reincarcare numara in contorul membrului chiar daca serverul raspunde din memorie (revizia OR-8a, mica).
5. **Volumul stocat nu se recalculeaza la o schimbare a catalogului de referinta sau a motorului**: randul se cauta doar dupa (cerere, versiune, mapare). Orice schimbare a `reference-catalog.ts` sau a orelor din motor cere o versiune noua a maparii (`ESTIMATE_MAPPING_VERSION`), altfel raportul amesteca ore din versiuni diferite (revizia OR-8a, mica).
6. **Raportul din Admin ia aceleasi cereri ca previzualizarea punctelor** (`published_at` nenul, inclusiv cele sterse sau anulate), ca scorul sa se reproduca exact; ele intra si in medianele pe S/M/L. De filtrat (`deleted_at`, statusurile) cand PO alege pragurile 8b, daca pe productie sunt multe cereri de test (revizia OR-8a, mica).
7. **Explicatia increderii** („intervalul e largit cu 10 / 25 %”) e doar in atributul `title` al insignei: pe telefon si pe tastatura nu se vede (revizia OR-8a, mica).
8. **Editarea in timpul citirii**: versiunea cererii se citeste inainte si dupa camere (cel mult trei incercari); daca tot difera, volumul se calculeaza dar nu se scrie si intervalul nu se memoreaza. Fereastra ramasa (o editare exact intre ultima citire a camerelor si a versiunii, de trei ori la rand) e neglijabila.

### Probleme cunoscute dupa OR-8b

1. **Punctul 1 de dupa OR-8a e inchis** in OR-8b: randul de sus la L / U ajunge in colt (versiunea maparii `or8b-1`).
2. **Cu comutatorul pornit, publicarea asteapta estimarea** (cel mult 5 s, prin piscina, cheia `platform:publish`); la depasire, eroare, estimare PARTIAL / FAILED sau valoare lipsa, cererea ramane pe punctaj (`sizing_source = SCORE`). Oprit, publicarea nu atinge piscina. Abatere fata de checklistul 8b („publicarea nu devine mai lenta”), aleasa ca sa nu se rescrie niciodata `credit_cost` dupa publicare.
3. **Pe cererile demo locale, ~1 / 3 din cereri nu au estimare** (camere cu ajutor la proiectare, raspunsuri vechi sau camere fara masuri): ele raman pe punctaj si cu comutatorul pornit. PO vede proportia reala in raportul din Admin.
4. **„1 credit ≈ 1.000 lei” se pastreaza, pe alta baza**: cu comutatorul pornit, costul vine din valoarea estimata pe catalogul comun (`credit_value_ron` lei pe credit), nu din bugetul minim din punctaj. Valoarea depinde de preturile de lista ale catalogului comun de pe productie: cu catalogul sintetic anonimizat din teste, valorile ies de ~3–4 ori sub punctaj (media 4,9 credite fata de 18,2 pe cererile demo), deci PO trebuie sa verifice valorile pe productie inainte de pornire. O firma poate deduce valoarea estimata din costul in credite (credite × 1.000 lei) — e acceptat de regula PO. Propunerea de text noua e in docs/20 §OR-8 (8b), de verificat cu avocatul.
5. **Tabelul „Preluari” si „Estimare initiala” din spatiul de lucru** nu arata inca volumul (docs/20 §OR-8 punctul 4); firma il vede pe card, pe detaliul cererii si, dupa preluare, pe fisa de lucru (OR-8a).
6. **Coada `request-size-estimate` nu apare in Admin → Lucrari** (`/admin/jobs`); un esec ramane in Redis (cel mult 1.000) si in jurnal.
7. **„Orele de montaj” = orele de atelier de referinta — decizia PO din 2026-12-14 („a, mergi pe orele de atelier”).** Motorul nu are ore de montaj la client pentru corpuri (montajul se calculeaza in lei: procent, pe corp, pe metru); marimea S / M / L vine din orele de atelier pe tip de corp plus adaosuri, pe catalogul de referinta — aceleasi pentru orice material, cum a cerut PO. Un montaj la client separat ar cere o regula noua (ore de montaj pe corp / pe metru), data de PO.
8. **Raportul din Admin nu arata inca creditele din valoare** (doar scorul si volumul cu orele); PO vede marimea propusa din ore, dar creditele din valoare pe productie se vad abia pe cererile publicate cu comutatorul pornit. Urmare: o coloana „credite din valoare” in raport (cu limita pe piscina).
9. **Intervalul live in formular** (ideea PO din 2026-12-14: marja aratata in timp ce clientul completeaza, dupa alegerea materialului) nu e in 8b: cere o ruta noua care calculeaza raspunsuri nesalvate prin piscina (proprietarul ciornei, limita pe minut, debounce in formular, randul in maturatoarea de costuri), cu aceeasi baza si acelasi comutator ca intervalul de pe pagina cererii. Urmare pentru un sprint separat.
10. **Revizia OR-8b — reparate cu test:** (a) dupa cele 5 s ale publicarii, calculele ramase tineau locurile cheii `platform:publish` si workerii pana la 30 s: acum acelasi timp merge si in piscina (se numara de la intrarea in coada; lucrarile ramase sunt scoase sau oprite); (b) volumul lipsea de pe „Cereri disponibile” pentru cererile publicate inainte de OR-8b, pentru o coada cazuta la publicare sau o lucrare esuata: acum lista si detaliul pietei pun in coada volumul lipsa (o lucrare pe cerere, `jobId` fix, cel mult 50 pe citire; una esuata se sterge, ca sa poata fi pusa din nou). Ramane: o publicare cu estimarea pornita face 4 calcule pe cheia `platform:publish` (limita pe cheie 8), deci la mai mult de doua publicari simultane, a treia ramane pe punctaj; creditele unei cereri depind astfel si de incarcare in momentul publicarii (nu se rescriu dupa).
11. **Minore din revizia OR-8b (neschimbate):** (a) pagina publica a Regulilor pentru firme arata zilele din Admin cand estimarea e pornita, dar cererile ramase pe punctaj (sau publicate inainte) folosesc tot `SLA_DAYS`; cu zilele implicite 3 / 3 / 5 cele doua coincid; (b) Admin poate porni `ESTIMATE` si cand catalogul comun nu are preturile necesare: fiecare publicare calculeaza degeaba si ramane pe punctaj (fara semnal in Admin, doar in jurnal); (c) pragurile de ore din formularul Admin se verifica doar pe server (> 0, ≤ 10.000, L > M), nu si in formular; (d) testul „coloana frigiderului langa colt” din `request-to-draft.spec.ts` are o margine prea larga ca sa prinda randul de sus intins peste coloana; (e) cu catalogul comun neincarcat in memorie (o data pe minut), cele 4 citiri din baza intra in cele 5 s ale publicarii, dar nu si in timpul din piscina: calculele valorii pot tine locurile cheii cu cel mult durata acelor citiri dupa ce publicarea a renuntat; (f) cat timp pe piata sunt cereri fara volum, fiecare citire a listei trimite o comanda `addBulk` (cel mult 50 de lucrari, deduplicate) la Redis.


### Probleme cunoscute dupa 18b (D-OR-37)

1. **Textul liber si schitele firmei raman posibile purtatoare de date ale clientului.** Titlul proiectului, numele camerelor / corpurilor / liniilor extra, nota pentru AI, mesajele chatului 3D si schitele incarcate sunt scrise de firma; platforma nu le poate verifica sigur (un nume de persoana nu se deosebeste automat de un nume de camera). Ce exista: avertismentul „Nu scrie aici datele clientului (nume, telefon, e-mail, adresă)” sub titlul proiectului nou, la nota pentru AI si sub campul chatului 3D, si „Nu încărca datele clientului: acoperă sau taie de pe schiță numele, telefonul, e-mailul și adresa lui” langa incarcarea schitei (RO + EN); mascarea existenta a telefoanelor / e-mailurilor in textele trimise la AI (`maskFreeText`). Ce lipseste: regula din Termenii pentru firme (`docs/21` §4 randul 2, la avocat). Varianta posibila mai tarziu, de hotarat de PO: mascarea automata (`maskFreeText`) si la salvarea titlului / numelor, cu riscul de a strica nume legitime care contin cifre.
2. **Importul atelierului pastreaza numele camerelor, corpurilor si liniilor extra din ofertele vechi** (si cheile corpurilor pe care motorul le citeste). In aplicatia veche acestea sunt de regula tipuri de mobila, dar pot contine un nume. Raportul **nu** le listeaza; PO le verifica **in fisierul de export, inainte de scriere** (`oferte[].camere[].nume`, `oferte[].corpuri[].nume`, `oferte[].extra[].nume`) si corecteaza acolo un nume de persoana. Dupa scriere, **stergerea din aplicatie nu ajunge**: e logica (`deleted_at`), versiunea 1 ramane in baza (trigger fara UPDATE), iar importul reluat gaseste proiectul sters si nu-l mai scrie (acelasi numar). Singura cale e o stergere definitiva in baza, facuta de PO: intai se sterg din aplicatie PDF-urile proiectului, daca exista (stergerea unui document sterge si fisierul din storage; dupa `DELETE` nu se mai poate), apoi `DELETE` pe randul din `quoting_projects` (sterge in cascada versiunile si randurile documentelor); apoi importul se reia pentru oferta corectata.
3. **Date ramase in mediile de dezvoltare (nu pe productie, unde `QUOTING_TOOL` nu a fost pornit si importul nu a rulat).** PDF-urile de oferta generate inainte de 18b pot avea randul „Client:” in storage: dispar la stergerea documentului din aplicatie sau la regenerarea aceleiasi versiuni; nicio stergere a proiectului (logica sau definitiva) nu sterge fisierele din storage. Proiectele aduse de importul de dinainte de 18b primesc din migratie titlul „Oferta veche <numar>” si ciorna fara `note`, dar ciorna lor pastreaza textul liber de pe corpuri si camere (observatii, `materialHint`, note), iar versiunile inghetate pastreaza tot. La fel sabloanele importate inainte de 18b (textul liber al corpurilor; reimportul sare sablonul cu acelasi nume). Reparatia: in mediile de dezvoltare se sterg documentele, apoi proiectele importate inainte de 18b definitiv (ca la punctul 2) si sabloanele importate, sau baza se reface.

### Probleme cunoscute dupa PL-3

1. **Preluarea cererii directe — varianta (a), confirmata de PO („A”).** Firma tinta preia normal, la 0 credite; termenul de raspuns, cele 30 de minute de retragere gratuita si responsabilul pornesc de la preluare, iar penalizarile de termen si de retragere se aplica la fel ca la o preluare platita.
2. **Punctul 10 („Trimite în marketplace”) — confirmat de PO**: doar la alegerea clientului, niciodata automat. Clientul trimite cererea directa la toate firmele cat timp firma nu o are preluata (`IN_MARKETPLACE` fara loc ocupat sau `EXPIRED`); pe ciorna, inainte de publicare, din banda formularului.
3. **Retragerea unei preluari gratuite** apare in istoricul firmei cu „nerambursat” (nu exista credite de rambursat; decontarea sare peste mutare cu `SKIPPED_NO_RESERVE`, fara avertisment in jurnal).
4. **Evenimentele doar pe e-mail** (`inspiration.portfolio_used`, `request.direct_received`) nu apar in clopotel; firma tinta vede cererea directa in „Cereri disponibile”, cu eticheta „Cerere directă, gratuită”.
5. **Republicarea unei cereri directe expirate** (repost) o pastreaza directa si nu trimite din nou e-mailul catre firma (cheia `request.direct_received:<cerere>` e deja folosita). Clientul o poate trimite in schimb la toate firmele.
6. **Ciorna legata de firma se pierde la un token mort**: daca ciorna din browser e stearsa pe alt dispozitiv (404 la citire), formularul porneste o ciorna noua, nelegata de firma; clientul redeschide linkul firmei. „Incepe una noua” pastreaza legatura.
7. **Textele „firmele din zona” de pe pasul Sumar** (avertismentul de acoperire si nota de publicare) raman cele obisnuite si pentru o cerere directa; banda „Cererea merge doar la …” sta deasupra pasilor. Pagina cererii si e-mailul de publicare numesc firma tinta.
8. **Pagina publica a formularului nu are o previzualizare in Admin**: adminul / firma deschid linkul (butonul „Deschide” apare doar cand formularul e activ).
9. **Linkul fara limba (`/f/<slug>`) dadea 404** — gasit la verificarea in browser, reparat cu test (`lib/locale-routing.ts`): middleware-ul trimite acum `/f/<slug>` prin next-intl, care redirectioneaza spre `/ro/f/<slug>`. Pagina se deschide mereu in romana; clientul schimba limba din antet.
10. **Revizia PL-3** (Workflow, 3 zone + 3 sceptici; 1 medie, 7 minore, nicio grava, toate confirmate de sceptici):
    - **reparata cu test (medie):** adminul aproba / respingea dupa starea citita la clic, nu dupa varianta vazuta pe card — o modificare a firmei facuta cat timp cardul era deschis putea fi publicata nevazuta. Acum aprobarea si respingerea trimit `submittedAt` vazut pe card (rescris la orice modificare a firmei); alta versiune → 409 `CONCURRENT_MODIFICATION`, pagina Admin arata „Firma a modificat fotografia între timp” si reincarca lista;
    - **reparate cu test (minore):** cererea directa catre o firma fara nicio locatie aparea la „1 km / sub 5 km” (acum fara km, banda „peste 30 km”); e-mailul „un client s-a inspirat” pleca si pentru o poza respinsa / din nou la verificare (acum doar pentru pozele aprobate si publice); `INSPIRATION_COMPANY_PHOTO_LOCKED` nu avea text in Admin; panoul de preluare al cererii directe arata „costul vine din bugetul minim” langa 0 credite; dupa o poza noua sau un proiect sters, starea din Caiet ramanea veche in browser pana la reincarcare;
    - **dupa revizie, la verificarea finala (reparat cu test):** e-mailurile catre client la renuntarea firmei si la expirarea unei cereri directe spuneau „cererea e din nou disponibila pentru alte firme” / „a stat la dispozitia firmelor din zona”. Acum, pentru o cerere directa, ii ofera clientului trimiterea la toate firmele din pagina cererii, cu „nu o trimitem automat” (decizia PO). Revizia restransa a reparatiilor (Workflow, 2 zone + sceptici: nicio medie / grava dupa sceptici, 4 minore) a adus, tot cu test: clopotelul clientului are acelasi text pentru cererea directa; cand firma tinta rateaza termenul unei cereri directe (cererea nu mai e vazuta de nimeni), clientul primeste acum imediat oferta de a o trimite la toate firmele (inainte afla abia la expirare, peste 5 zile lucratoare); e-mailul de expirare al cererii directe spune „a expirat fara o oferta” (nu „nu a preluat-o la timp”); dialogul de respingere din Admin trimite versiunea vazuta la deschidere;
    - **ramase (minore):** (a) „Trimite la toate firmele” anunta firma si pentru o poza aprobata a unei firme iesite intre timp din Platinum (e-mailul nu are date de client); (b) stergerea unui proiect in acelasi timp cu trimiterea lui in Caiet poate lasa o poza in asteptare fara imagine (fara lacatul pe proiect la stergere; rar, nimic nu se scurge, firma o poate retrage); (c) „Începe una nouă” pe o ciorna legata de firma: daca legarea esueaza (retea, 429, formular oprit intre timp), ciorna noua ramane nelegata fara mesaj; (d) dialogul de respingere din Admin se inchide si sterge motivul inainte de raspunsul serverului (la eroare, motivul se scrie din nou); (e) adminul care corecteaza etichetele unei poze de firma (dialogul „Editează etichetele”) poate suprascrie etichetele retrimise intre timp de firma, fara semnal (nu ocoleste verificarea: adminul vede ce aproba); (f) cand clientul refuza oferta firmei tinte, cererea directa sta nevazuta pana la expirare (5 zile lucratoare), fara anunt; butonul „Trimite la toate firmele” e pe pagina cererii.

---

## 13. Presupuneri
- Firma care foloseste unealta e o firma aprobata in platforma (`CompanyApprovedGuard`), cu abonament activ.
- Moneda de calcul e RON; EUR doar la conversia articolelor si, optional, la trimitere.
- Un singur TVA pe firma (PLAN §4).
- Calculul din browser si cel de pe server folosesc aceeasi versiune a pachetului; versiunea e scrisa in fiecare versiune de proiect.
- Unealta nu schimba nimic in fluxul clientului inainte de OR-6.
