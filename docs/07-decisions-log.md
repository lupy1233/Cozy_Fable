<!-- Product Bible Master v6 — Decisions Log — deciziile sunt FINALE. Sursa de adevar. Ierarhie la conflict: invariante (02) > decisions log (07) > reguli business (03). Nu ghici: marcheaza DECIZIE NECESARA si opreste-te. -->

# 8. Decisions Log complet

*Pentru tine peste 6 luni: de ce s-a ales fiecare lucru. Deciziile sunt FINALE.*

## 8.1 Decizii tehnice (din v4)

### 1. Concurrency pe claim

**Decizie: **SELECT FOR UPDATE pe requests în tranzacție Serializable.

**Rationale: **FOR UPDATE e suficient sub 100 RPS și ușor de debug. Advisory locks/optimistic locking adaugă complexitate fără valoare la scala MVP.

### 2. Geocoding

**Decizie: **Nominatim (OSM), write-time, cache 90 zile, Haversine în SQL.

**Rationale: **Listă fixă de localități ar limita filtrul de rază în km. Nominatim public e gratis (rate limit 1 req/s); Google Places rămâne post-MVP.

### 3. Frontend state

**Decizie: **TanStack pentru server state, Zustand doar UI; STATE_CONVENTIONS.md în Sprint 0.

**Rationale: **Duplicarea server state în două store-uri e cea mai comună sursă de bug-uri React/TS.

### 4. Employee managed

**Decizie: **Claim al firmei; claimed_by + assigned_to (nullable); regula 1-claim pe assigned_to.

**Rationale: **Entitate separată de assignment ar fi over-engineering; două coloane acoperă reasignare, recuperare, tracking.

### 5. Ofertă max 3 versiuni

**Decizie: **v1 → modif #1 → v2 → modif #2 → v3; REJECTED nu consumă slot.

**Rationale: **Interpretarea naturală a regulilor; predictibilă și ușor de UX-uit.

_Completata la 2026-11-13 de D-E4-8 (variantele raman toate vizibile, fiecare cu moneda ei; cererile de modificare raman vizibile dupa raspuns) si de D-E4-1 (clientul poate refuza oferta)._

### 6. Holidays

**Decizie: **Hibrid: npm date-holidays (fixe) + business_calendar_holidays (Paște + override admin).

**Rationale: **Paștele Ortodox e calculat diferit și nu toate bibliotecile îl au corect.

### 7. Plată mock

**Decizie: **Admin button + webhook HMAC, ambele prin PaymentsService.confirm.

**Rationale: **Webhook + HMAC + Idempotency-Key face integrarea reală ulterioară un simplu schimb de endpoint.

### 8. Storage MinIO

**Decizie: **MinIO în Docker de la Sprint 1, @aws-sdk/client-s3, presigned URLs.

**Rationale: **Local filesystem nu permite deploy multi-user; salvează 1-2 zile de refactor în Sprint 8.

### 9. Seed scenarii numite

**Decizie: **5 clienți + 8 firme + 15 cereri, nume umane, audit preexistent.

**Rationale: **Un demo cu „Test Firma 1” nu convinge; scenariile numite permit demonstrarea fluxurilor specifice.

### 10. Idempotență

**Decizie: **Idempotency-Key pe POST critice, cache 24h.

**Rationale: **Double-submit e cea mai comună sursă de bug-uri financiare; pattern standard (Stripe/AWS).

## 8.2 Decizii business (D1–D6)

### D1. Mărime proiect

**Decizie: **Scoring configurabil; snapshot la claim; seed în Sprint 0.

**Rationale: **Permite ajustare fără deploy; snapshot-ul protejează firmele care au dat claim înainte de un edit.

**Impact: **project_sizing_config + project_size_thresholds + snapshot pe claim_slots.

### D2. Cap manager + atribuire 1h

**Decizie: **Claim-uri neatribuite ≤ angajați liberi; +1h sau auto-cancel + refund.

**Rationale: **Previne acapararea de cereri fără capacitate reală de a le onora.

**Impact: **BullMQ delayed job; warning +30 min; ASSIGNED_USER_HAS_ACTIVE_CLAIM.

### D3. Limită 3 versiuni + consultanță

**Decizie: **După v3: a 4-a voluntară / invitație la sediu / închei online.

**Rationale: **Oferă firmei ieșiri clare fără negociere infinită online.

**Impact: **physical_consultation_invites; quotes.extra_versions_count; chat_threads.negotiation_ended_by_company.

### D4. Reofertare 2 butoane

**Decizie: **A = extinde valid_until (max 2×14 zile); B = versiune nouă.

**Rationale: **Separă reînnoirea simplă de modificarea reală.

**Impact: **quote_validity_extensions.

### D5. Anulare claim

**Decizie: **Auto-aprobare pe listă cu validare; custom → admin (48h).

**Rationale: **Reduce munca adminului pentru cazuri clare, păstrând control pe cele ambigue.

**Impact: **claim_withdrawals cu reason_type + validări automate.

### D6. Clarificări v4

**Decizie: **employee_managed pe assigned_to; max 3 versiuni înlănțuite.

**Rationale: **Reiterare confirmată, fără ambiguitate.

## 8.3 Răspunsuri refinement (Î1–Î20)

### Î1. Self-assign manager

**Decizie: **A — consumă slot personal (1 claim activ fără ofertă).

**Rationale: **Regula e deja pe assigned_to; la self-assign managerul devine assigned_to, zero caz special.

**Impact: **Managerul se numără ca worker disponibil; claim self-assigned e imediat assigned.

### Î2. Gating delay

**Decizie: **A — Platinum +0 / Gold +30 / Silver +60 min, configurabil.

**Rationale: **Spread moderat; un marketplace early-stage e supply-constrained.

**Impact: **subscription_plans.marketplace_gating_delay_minutes.

_Înlocuită la 2026-11-13 de D-E1-2 (PO a1-2): fără întârziere pe plan, 0 la toate planurile. La 2026-12-11 (D-E15-4) mecanismul a fost șters de tot._

### Î3. Transparență gating

**Decizie: **C — doar „publicată acum X”, fără mențiuni despre planuri.

**Rationale: **Onest, creează FOMO fără a frustra firmele Silver plătitoare.

_Rămasă fără obiect la 2026-11-13 prin D-E1-2 (nu mai există întârziere de explicat)._

### Î4. Ceas 180 zile

**Decizie: **A — fiecare penalty_event expiră individual la 180 zile de la applied_at.

**Rationale: **Fereastră rolling, indexabilă, fără batch de reset.

**Impact: **expires_at = applied_at + 180d; prag = SUM(points) cu expires_at > now().

### Î5. Permisiuni câmpuri ofertă

**Decizie: **C — matrice configurabilă per firmă, cu default seed.

**Rationale: **Flexibil; default sensibil (trusted tot mai puțin preț, managed read-only).

**Impact: **company_offer_field_permissions; verificare la edit ofertă.

_Completata la 2026-11-13 de D-E4-3 … D-E4-6: rubricile noi intra sub cheile existente (TVA, bife, moneda, proiectare → PRICE; termen → DELIVERY_TERM; garantie → WARRANTY); o varianta noua cere acum si DELIVERY_TERM si WARRANTY._

### Î6. Audit preț

**Decizie: **A — versiune nouă + audit log standard, fără aprobare suplimentară.

**Rationale: **Prețul e deja protejat la nivel de rol prin matrice; aprobarea ar fi dublă protecție.

### Î7. Pricing planuri

**Decizie: **B — Silver 149 / Gold 399 / Platinum 899 RON (15/50/120 credite), configurabil.

**Rationale: **Per-credit descrescător = stimulent de upgrade; validare reală post-MVP.

### Î8. Top-up credite

**Decizie: **A — 10/100, 50/400, 100/700 RON (discount progresiv).

**Rationale: **Pattern SaaS; gaming exclus de SubscriptionActiveGuard (fără plan nu poți da claim).

### Î9. Trial firme

**Decizie: **A — 1 lună Gold + 10 credite la admin approve, toggleable.

**Rationale: **Onboarding ușor pentru supply; abuz limitat (doar post-approval + toggle).

### Î10. 2FA

**Decizie: **C — dezactivat în MVP, arhitectural pregătit, activat în V1.

**Rationale: **Demo MVP: 2FA obligatoriu ar face fiecare login o ceremonie TOTP.

**Impact: **users.two_factor_*; TwoFactorGuard no-op cât flag e off.

### Î11. Refresh rotation

**Decizie: **C — rotation cu grace period 30s.

**Rationale: **Consistent cu filozofia „construiește-o corect o dată”; rotation atinge core-ul auth.

**Impact: **refresh_tokens cu family_id + replaced_at; reuse după grace → revocă familia.

### Î12. Sesiuni

**Decizie: **B — o singură sesiune activă; alt device deconectat la login nou.

**Rationale: **Cel mai simplu și sigur; se coordonează cu rotation.

**Impact: **La login: revocă refresh_tokens active, emite familie nouă; socket vechi → auth_expired.

_Inlocuita la 2026-11-13 de hotararea PO f3-1 (D-E5-10, implementata in etapa 5): cel mult 5 sesiuni active pe cont; a sasea autentificare o revoca pe cea mai veche, iar `auth_expired` ajunge doar la sesiunile revocate; deconectarea inchide doar sesiunea curenta; schimbarea / resetarea parolei si blocarea contului revoca tot. Invarianta 02 §3.13 adusa la zi. Textul de mai sus ramane doar istoricul deciziei initiale._

### Î13. Limbi

**Decizie: **B — RO + EN complet, switcher, emails/PDF per preferință.

**Rationale: **Acoperire bilingvă din MVP.

**Impact: **users.language_preference; ro.json + en.json.

### Î14. Factură

**Decizie: **D — structură conformă RO; seller configurabil; TVA 21% config; numerotare SERIE-NUMĂR.

**Rationale: **Seller = platforma; date fiscale configurabile pentru go-live fără deploy.

**Impact: **mock_billing_orders.invoice_series/number/vat_rate/seller_snapshot.

### Î15. Audit append-only

**Decizie: **C — hybrid: trigger DB pe audit_logs, app-level restul.

**Rationale: **Respectă invariantul v4 fără complicații de roluri PostgreSQL multiple (incomode cu Prisma).

**Impact: **Trigger BEFORE UPDATE OR DELETE ON audit_logs → RAISE EXCEPTION.

### Î16. Matrice seed

**Decizie: **A — agentul alege, totaluri 15, entitățile numite rămân obligatorii.

**Rationale: **Flexibilitate pe maparea tip↔status în limita acoperirii cerute.

### Î17. Client șterge cererea

**Decizie: **A — soft delete, claim-uri → CANCELLED_BY_CLIENT, refund automat.

**Rationale: **Clientul are dreptul să anuleze; firmele rămân întregi financiar; recuperabil/auditabil.

### Î18. Retragere claim voluntar

**Decizie: **A cu grație 30 min — apoi fără refund + slot eliberat + 2 puncte.

**Rationale: **Protejează sloturile (max 3); grația acoperă misclick/răzgândire rapidă.

**Impact: **reason_type VOLUNTARY_NO_REASON; verifică now() - created_at < 30 min.

### Î19. Chat după acceptare

**Decizie: **A — câștigătoare activ pentru execuție, nealese read-only imediat.

**Rationale: **Fluxul v4; COMPLETED se atinge prin confirmarea de livrare a clientului.

### Î20. Toate 3 ratează SLA

**Decizie: **D — revine în marketplace + client notificat + 3 puncte fiecare firmă.

**Rationale: **Echilibrat: penalizezi firmele, nu clientul; re-publicarea nu consumă repost-ul; firmele ratate excluse de la re-claim.

**Impact: **request_company_exclusions; worker la SLA breach total.

## 8.4 Decizii finale v6 (D-v6-1 … D-v6-14)

*Cele 14 decizii din ultimul refinement, confirmate de utilizator. Toate sunt integrate în Secțiunile 1–7.*

### D-v6-1. Opțiuni partajare contact

**Istoric, inlocuit la 2026-07-15:** [decizia PO r6 W1](archive/16-feedback-po-r6-sprints.md#w1--context-post-claim-complet-backend) stabileste acces la contactele furnizate doar pentru claim ocupant (`ACTIVE`, `OFFER_SENT`, `COMPLETED`), eliminat la retragere/anulare. Regula curenta este in 03, sectiunea 4.2. Textul urmator ramane doar istoricul deciziei initiale.

**Decizie: **Confirmate cele 5 opțiuni din 4.2 exact cum sunt scrise.

**Rationale: **Acoperă tot spectrul de la anonim total la partajare imediată; nu mai e [PROPUNERE].

### D-v6-2. Câmpuri formular cerere

**Decizie: **Agentul finalizează câmpurile exacte în Sprint 0, împreună cu seed-ul de scoring; utilizatorul revizuiește.

**Rationale: **Câmpurile depind direct de categoriile de scoring; o singură revizuire la Sprint 0 le aliniază pe ambele.

### D-v6-3. Lista MVP exclus

**Decizie: **Confirmată lista din 1.5 exact cum e scrisă.

**Rationale: **Nicio funcționalitate exclusă nu blochează demo-ul; toate au mock sau sunt post-MVP.

### D-v6-4. Mapare SLA

**Decizie: **SMALL = 3 zile, MEDIUM = 3 zile, LARGE = 5 zile lucrătoare.

**Rationale: **Mapare simplă, consistentă cu „3 normal / 5 mari” din v3; MEDIUM nu justifică un al treilea prag în MVP.

**Impact: **claim_slots.sla_deadline_at calculat per project_size_snapshot.

### D-v6-5. Cost claim per mărime

**Decizie: **Seed: SMALL = 1, MEDIUM = 2, LARGE = 4 credite, configurabil din Admin.

**Rationale: **Proporțional cu valoarea cererii; LARGE dublu față de MEDIUM creează economie sănătoasă de credite.

**Impact: **project_size_thresholds.claim_cost_credits.

### D-v6-6. Penalizări — praguri și angajat

**Decizie: **MVP doar cele 3 abateri definite; restul prin penalty_rules din Admin. Angajat la 9 puncte active → blocat 3 luni de la claim/atribuire. Firmă la 12 → SUSPENDED 6 luni.

**Rationale: **Pragul angajatului previne ca un singur angajat neperformant să fie rotit la infinit; pragul e sub cel al firmei, deci angajatul e oprit înainte ca firma să fie suspendată.

**Impact: **penalty_rules; system_settings; eroare ASSIGNED_USER_PENALTY_BLOCKED.

### D-v6-7. Valabilitate default ofertă

**Decizie: **valid_until = trimitere + 14 zile calendaristice (default, configurabil).

**Rationale: **Aliniat cu pasul de extensie de 14 zile din D4; suficient pentru decizia clientului fără a bloca firma.

**Impact: **quote_versions.valid_until; system_settings.quote_validity_default_days.

### D-v6-8. Expirare invitație consultanță

**Decizie: **EXPIRED dacă clientul nu răspunde în 7 zile calendaristice.

**Rationale: **Fără expirare, invitațiile ar rămâne PENDING_CLIENT la infinit și ar bloca UX-ul firmei.

**Impact: **physical_consultation_invites.expires_at; BullMQ job; consultation_invite_expiry_days=7.

### D-v6-9. Ceasuri calendaristice

**Decizie: **Toate ceasurile scurte (30 min, 1h, 12h, 48h) sunt wall-clock; doar SLA ofertă și expirare cerere folosesc zile lucrătoare.

**Rationale: **Ceasurile operaționale scurte trebuie să fie predictibile și simple; doar termenele de business justifică calendar lucrător.

**Impact: **Clarificare integrată în 3.3.

### D-v6-10. Arie de acoperire firmă

**Decizie: **coverage_radius_km pe fiecare company_location (default 50); cererea e eligibilă dacă e în raza a cel puțin unei locații.

**Rationale: **Per-locație (nu per-firmă) acoperă firmele cu mai multe ateliere; Haversine în SQL conform 3.8.

**Impact: **company_locations.coverage_radius_km; filtru în query-ul de marketplace + validare la claim.

### D-v6-11. Proiectare contra cost

**Decizie: **Flag pe cerere + linie design_fee în ofertă; FĂRĂ flux de plată separat în MVP.

**Rationale: **Plata trece prin acceptarea ofertei; un flux separat ar dubla complexitatea de plată mock fără valoare demo.

**Impact: **requests.includes_paid_design; quote_versions.design_fee.

_Inlocuita la 2026-11-13 de D-E2-1 (PO g0-8): proiectarea nu mai e o bifa pe cerere, ci consecinta ajutorului cerut pe cel putin o camera; linia `design_fee` din oferta ramane._

_Completata la 2026-11-13 de D-E4-6 (PO g0-11): la cererile cu proiectare, pretul proiectarii si „ce include” sunt obligatorii in oferta, pretul mobilierului ramane ca estimare; D-E4-5 (a3-3) pastreaza regula ca firma nu cere tarif de proiectare la celelalte cereri._

### D-v6-12. Moneda ofertei

**Decizie: **Firma alege RON sau EUR; clientul vede ambele prin cursul fix configurabil (1 EUR = 5.2 RON).

**Rationale: **Mulți furnizori de mobilier calculează în EUR; dubla afișare elimină confuzia clientului fără FX real.

**Impact: **quotes.currency; conversie informativă în UI + PDF.

_Completata la 2026-11-13 de D-E4-8: moneda e a variantei (`quote_versions.currency`), aleasa de firma la fiecare varianta; `quotes.currency` = moneda ultimei variante. Cursul ramane `eur_ron_rate`, fara data (D-E4-12)._

_Completata la 2026-12-10 de D-E15-1: cursul se citeste zilnic de la BNR si se afiseaza cu data lui; conversia ramane informativa._

### D-v6-13. Ceas nou la re-publicare

**Decizie: **Cererea revenită în marketplace după ratare SLA în masă primește un nou ceas de 5 zile lucrătoare.

**Rationale: **Fără ceas nou, cererea ar putea reveni deja „expirată”; clientul nu trebuie penalizat pentru eșecul firmelor.

**Impact: **Worker-ul de SLA breach total resetează expirarea; nu consumă repost-ul.

_Completata la 2026-11-13 de D-E4-18: acelasi ceas nou de 5 zile lucratoare cand cererea ramane fara niciun loc ocupat dupa refuzul unei oferte._

### D-v6-14. Monorepo

**Decizie: **Un singur monorepo: apps/backend + apps/frontend + packages/shared, separabil ulterior. Actualizează strategia „2 repo-uri” din v4/v5.

**Rationale: **Implementarea de către un agent AI e mult mai eficientă într-un workspace unic: migrații, tipuri partajate și testare end-to-end fără sincronizare cross-repo.

**Impact: **Secțiunea 2.1; Docker Compose în rădăcină; Sprint 1 actualizat.

### D-L0-1. Plati reale prin Stripe (2026-08-19, PO)

**Decizie: **Creditele si abonamentele se platesc online prin Stripe Checkout (pagina hosted, RON) + webhook semnat `POST /webhooks/stripe`. Calea A din 3.7 (confirmare manuala de admin) RAMANE ca fallback pentru transfer bancar; calea B mock (HMAC `PAYMENT_WEBHOOK_SECRET`) este inlocuita de webhook-ul Stripe. Facturile raman generate de platforma (serie + numar, TVA), cu datele fiscale reale din Admin → Setari.

**Rationale: **Lansare publica cu bani reali; mock-ul lasa comenzile PENDING la infinit si firmele blocate.

**Impact: **Invarianta 3.7 (webhook) si 4.17 (facturare) — actualizate prin aceasta decizie; `STRIPE_SECRET_KEY`/`STRIPE_WEBHOOK_SECRET` in env; lipsa lor = plata online dezactivata (doar transfer + confirmare admin).

### D-L0-2. Abonamentul dupa trial (2026-08-19, PO)

**Decizie: **Firma isi cumpara/prelungeste abonamentul din portofel (acelasi flux Stripe) si adminul poate acorda/prelungi manual (`POST /admin/subscriptions/grant`, auditat). Cumpararea in timpul unui abonament activ PRELUNGESTE (zilele ramase nu se pierd). Avertizare in UI cu 7 zile inainte de expirare.

**Rationale: **Dupa 30 de zile de trial firma ramanea blocata definitiv (nu exista nicio cale de reinnoire).

### D-L0-3. Claim-uri active fara oferta la acceptarea altei oferte (2026-08-19, PO)

**Decizie: **La `acceptQuote`, sloturile ACTIVE (fara oferta) ale celorlalte firme se inchid cu REFUND al creditelor rezervate si chat read-only; firmele care au ofertat si au pierdut raman pe pay-to-play (consum, D anterioara). Jobul de SLA nu mai penalizeaza sloturi ale unei cereri deja ACCEPTED.

**Rationale: **Firma care nu a apucat sa oferteze nu a avut sansa; penalizarea SLA + consumul pe o cerere deja atribuita erau nedrepte.

_Completata la 2026-11-13 de D-E4-1 (PO a4-1): si oferta refuzata de client consuma creditele rezervate (pay-to-play), motiv `OFFER_DECLINED`._

### D-L0-4. Date demo pe productie (2026-08-19, PO)

**Decizie: **Se sterg toate datele demo de pe prod (useri `@demo.ro` inclusiv `admin@demo.ro`, firmele si cererile lor, facturile mock) — `prisma/cleanup-demo.ts` cu backup inainte; se pastreaza firma reala Mobila Unicat (CUI/RegCom de completat), galeria de inspiratie si config-ul din `seed.ts`. Adminul real se creeaza cu `prisma/seed-admin.ts` din env. `seed-demo.ts` refuza sa ruleze in productie fara `ALLOW_DEMO_SEED=1` si nu mai are parola implicita.

_Completata la 2026-11-13 de D-E2-6 (PO k1-1): pana la lansare firmele demo sunt doar ascunse din lista publica de parteneri; stergerea ramane pas al lansarii._

### D-L0-5. Retrageri cu motiv "client" fara dovada (2026-08-19)

**Decizie: **`CLIENT_CONTACT_INVALID` si `CLIENT_REQUESTED_CANCELLATION` nu se mai auto-aproba (nu exista bounce-log / confirmare in chat) → PENDING_ADMIN_REVIEW ca motivele CUSTOM, pana la implementarea validarii automate din 4.15.

### D-L1-1. Livrare neconfirmata → auto-COMPLETED la 14 zile (2026-08-23, PO)

**Decizie: **Daca clientul nu confirma livrarea in 14 zile CALENDARISTICE de la momentul in care firma a marcat-o (`requests.delivered_at`), cererea trece automat in COMPLETED: creditele castigatorului se consuma, recenzia devine posibila, clientul si firma sunt notificati (delivery.autocompleted / delivery.confirmed cu autoCompleted). Worker `delivery-autocomplete` + plasa de reconciliere orara.

**Rationale: **DELIVERED_BY_COMPANY era fundatura (audit 2026-08-23, F1): fara actiunea clientului creditele ramaneau RESERVED pe veci si firma nu putea primi recenzie.

_Completata la 2026-11-13 de D-E1-5 (PO e2-1): un caz de proiect OPEN opreste finalizarea automata._

### D-L1-2. Blocarea conturilor de catre admin (2026-08-23, PO)

**Decizie: **Blocarea = camp nou `users.blocked_at` (reversibil). La blocare: sesiunile se revoca imediat, userul primeste email explicativ (transactional, ignora opt-out-ul de notificari), iar login/refresh/me refuza cu `ACCOUNT_BLOCKED`. Adminii nu pot fi blocati. UI: /admin/users (cautare + filtru rol + blocare/deblocare cu confirmare), actiuni auditate (USER_BLOCKED/USER_UNBLOCKED).

### D-L1-3. Disputa DISMISSED sterge recenzia (2026-08-23, PO)

**Decizie: **La solutionarea unei dispute: RESOLVED = recenzia ramane inregistrata; DISMISSED = recenzia se STERGE (randul din reviews dispare, disputa dispare in cascada; trail-ul ramane in audit_logs). Partile sunt notificate (`dispute.decided`). Consecinta asumata: dupa stergere clientul poate lasa o recenzie noua (unicitatea e per cerere).

### D-E1-1. Cererea ramane deschisa pana la 3 locuri, si dupa prima oferta (2026-11-13, PO a1-1)

**Decizie: **O cerere poate fi preluata si dupa prima oferta (OFFERS_RECEIVED, NEGOTIATION — deci si dupa o cerere de modificare), pana se ocupa cele 3 locuri sau clientul accepta o oferta. Firma care preia tarziu si nu a apucat sa oferteze cand clientul accepta primeste creditele inapoi (D-L0-3). Implicitul `claims_open_after_first_offer` devine `true` (cod + seed); comutatorul din Admin ramane si poate reveni la regula veche.

**Rationale: **Clientul are sansa la trei oferte, cum promite prima pagina („Trei firme. Trei oferte.”); riscul firmei care preia tarziu e spus in dialogul de preluare si in regulile publice.

**Impact: **Amendeaza invarianta 3.1 (lista starilor preluabile) si completeaza nota E-admin-platform-10 din docs/04; docs/03 4.8. Cod nou 409 `REQUEST_NO_LONGER_CLAIMABLE` cu motivul inchiderii pentru firma care acopera cererea pe raza; acelasi motiv pe cardul „Cine vede cererea” al clientului. Pe productie setarea se porneste din Admin (randul existent ramane `false`).

### D-E1-2. Fara intarziere pe plan (2026-11-13, PO a1-2)

**Decizie: **Toate planurile vad cererile imediat ce apar („vreau sa nu mai existe acest gatekeep de minute, toate tier-urile sa primeasca ofertele imediat cum apar.”). Intarzierea pe plan e 0 la toate planurile; coloana `subscription_plans.marketplace_gating_delay_minutes` si setarea din Admin raman, daca se vrea vreodata inapoi.

**Impact: **Inlocuieste Î2; Î3 ramane fara obiect. docs/03 4.10. Seed: 0 la SILVER/GOLD/PLATINUM. Pe productie valorile se pun la 0 din Admin la lansare (dupa ce se noteaza cele gasite).

_Completata la 2026-12-11 de D-E15-4: coloana, setarea din Admin si codul `GATING_NOT_OPEN` au fost sterse de tot._

### D-E1-3. Responsabilul implicit e cel care preia (2026-11-13, PO a5-1)

**Decizie: **La preluare, cel care preia devine responsabil (fara ceasul de atribuire de 1h). Proprietarul si managerul pot alege in dialog un coleg sau „Atribui mai tarziu” (atunci ramane regula de atribuire in 1h, D2). Angajatul cu acces complet preia mereu pentru el. Regula „o preluare fara oferta de persoana” ramane; dialogul o spune inainte de confirmare.

**Rationale: **Cazul obisnuit merge dintr-un clic; conducerea poate inca prelua pentru echipa.

**Impact: **docs/03 4.9. API: lipsa `assignToUserId` inseamna in continuare „fara responsabil” pentru proprietar/manager (asa e implementat „Atribui mai tarziu”); interfata trimite implicit id-ul celui care preia; pentru EMPLOYEE_TRUSTED backendul pune singur responsabilul = el.

### D-E1-4. Permisiunea de firma CLAIMS_CREATE (2026-11-13, etapa 1 — a5)

**Decizie: **Permisiune noua `CLAIMS_CREATE` in matricea din `packages/shared/src/company-permissions.ts`: OWNER, MANAGER, EMPLOYEE_TRUSTED (EMPLOYEE_MANAGED nu poate prelua). Fara `CLAIMS_ASSIGN` (doar OWNER/MANAGER) preluarea se face doar pentru sine.

**Rationale: **Echivalent cu verificarea veche „EMPLOYEE_MANAGED nu poate prelua”, scrisa acum in matrice, ca regula de la D-E1-3 sa aiba un loc unic.

**Impact: **Apare si in `CompanyDto.permissions`. Frontend-ul nu depinde de ea (foloseste doar `CLAIMS_ASSIGN`), deci un slot blue/green vechi nu se strica.

### D-E1-5. Raportul de problema in starea livrata opreste finalizarea automata (2026-11-13, PO e2-1)

**Decizie: **Clientul poate deschide raportul de proiect („Am o problema”) si in DELIVERED_BY_COMPANY (firma nu). Cat timp proiectul are un caz OPEN (inclusiv unul deschis inainte de livrare), finalizarea automata de la 14 zile nu ruleaza, pana cand echipa Cozy Home inchide cazul. Clientul poate confirma oricand manual livrarea, si cu raport deschis.

**Rationale: **Clientul e protejat; firma nu-si consuma creditele pe un proiect cu problema nerezolvata. Adminul trebuie sa raspunda la rapoarte.

**Impact: **Completeaza D-L1-1. Alegere de implementare (nu e in raspunsul PO, se poate schimba): dupa inchiderea cazului, termenul de 14 zile reporneste de la `resolved_at` (job nou `auto-complete-<id>-<resolvedAt>`; sweep-ul de reconciliere ramane plasa de siguranta). Cat e un raport deschis, panoul clientului nu mai arata termenul de confirmare automata.

### D-E1-6. Raportarea unei probleme dupa finalizare, in garantie (2026-11-13, PO e2-2 + g0-13)

**Decizie: **Dupa finalizare clientul are butonul „Raporteaza o problema” cat tine garantia scrisa in oferta acceptata, dar cel putin 24 de luni de la finalizare (g0-13; 24 de luni = garantia legala de conformitate). Raportul devine caz de proiect la admin; nu schimba starea proiectului si nici creditele; firma e notificata.

**Rationale: **Pana acum singura cale dupa finalizare era o recenzie sub 3 stele (disputa automata). Fiecare comanda are termenul ei.

**Impact: **Regula noua in docs/03 4.18. Implementare: valoare noua `project_case_reason.WARRANTY_CLAIM` (nu coloana noua; foloseste indexul „un singur caz OPEN per cerere”), coloana `requests.completed_at` (migrarea `20261113120000_project_case_warranty`, aditiva), rute `GET/POST /requests/:id/project-case/warranty`, cod 409 `WARRANTY_REPORT_WINDOW_CLOSED`. Garantia se citeste din textul liber al ofertei („24 luni”, „2 ani”, „5 years”…; mai multe durate → cea mai lunga; plafon 600 luni); daca nu se poate citi, 24 de luni. La cererile finalizate inainte de migrare baza ferestrei e `delivered_at`. Adminul inchide reclamatia cu „Inchide cazul fara anulare” (DISMISSED); firma nu poate raspunde „confirm anularea / contest” la ea. DISPUTED e tratat ca finalizat pentru garantie.

### D-E1-7. Firma cu abonament expirat isi termina preluarile in curs (2026-11-13, PO h2-1)

**Decizie: **Fara abonament activ firma vede lista preluarilor, atribuie, trimite oferte, scrie in conversatie si livreaza. Doar preluarea unei cereri noi (si lista/detaliul din marketplace) cere abonament activ.

**Rationale: **Clientii care asteapta nu sunt afectati de abonamentul firmei.

**Impact: **`SubscriptionActiveGuard` doar pe `POST /claims` (nu pe `GET /claims/mine` si `POST /claims/:id/assign`). `SUBSCRIPTION_INACTIVE.details.lastExpired` + `EntitlementsDto.lastExpired`; un singur mesaj de stare pe paginile firmei.

### D-E1-8. Creditele raman in cont fara termen (2026-11-13, PO h2-2)

**Decizie: **Creditele nu expira dupa abonament; se folosesc dupa reactivare. Regula „valabile 3 luni” se scoate din docs/03 4.16.

**Rationale: **Asa functioneaza deja codul; textul spune adevarul.

**Impact: **Inchide DECIZIA NECESARA din nota E-company-21 (docs/03 4.16).

### D-E1-9. Fara pachete de credite fara abonament activ (2026-11-13, PO h2-3)

**Decizie: **Fara abonament activ pachetele de credite sunt dezactivate, cu butonul „Reactiveaza abonamentul” alaturi; serverul refuza cu 403 `CREDITS_REQUIRE_ACTIVE_SUBSCRIPTION` (si „Continua plata” pe o comanda de credite).

**Rationale: **Fara plati fara folos si fara cereri de rambursare.

**Impact: **Abonamentul se cumpara in continuare; comenzile prin transfer deja plasate se pot confirma de admin. Verificarea foloseste predicatul „abonament activ”, nu si functia `MARKETPLACE_ACCESS` a planului.

### D-E1-10. Blatul: fara „Optional” si fara „Recomandat” (2026-11-13, PO c6-1 / c6-2 — partea de text)

**Decizie: **Acum, fara versiune noua de flux: subtitlul blatului de la bucatarie nu mai spune „Optional” (intrebarea ramane obligatorie, c6-1), iar pasii de blat `materialCountertop` (laundry.v2) si `materialWorktop` (balcony.v2) nu mai primesc eticheta „Recomandat” (doar afisare, ca regula din docs/12 §4).

**Impact: **„Nu stiu — decide firma” la blat (c6-1) si setul de blaturi la spalatorie / balcon (c6-2: PAL postformat, HPL, HPL compact, cuart, lemn masiv, decide firma) vin cu versiunea noua a formularului, in etapa 6.

### D-E1-11. Dimensiune peste limita in 3D: refuz cu mesaj (2026-11-13, alegere marunta b1, fara PO)

**Decizie: **In configuratorul 3D o valoare in afara intervalului piesei e refuzata cu mesaj langa camp („Valoarea trebuie sa fie intre …. Am pastrat valoarea de dinainte.”) si ramane valoarea veche; nu se mai taie pe tacute la limita. La fel numarul de sertare/polite (zecimala sau peste maxim → refuz cu mesaj) si 0 la dimensiunile cu lacat.

**Rationale: **Clientul vede limita si corecteaza singur; nicio valoare nu se schimba fara stirea lui.

**Impact: **Se poate schimba (varianta: ajustare la limita cu mesaj vizibil). docs/03 4.1.

_Inlocuita partial la 2026-11-14 de D-E5-21 (etapa 5, b7): la campurile de dimensiune din 3D valoarea se corecteaza la limita, cu mesaj („Minimul e 60 cm — am pus 60”); numarul de sertare / polite ramane refuzat cu mesaj, ca mai sus._

### D-E2-1. Ajutorul la proiectare se cere pe camera (2026-11-13, PO g0-8 + b8-1)

**Decizie: **Fiecare camera din cos are bifa „La camera asta am nevoie de ajutor”. Camera bifata sare intrebarile. Cererea e „cu proiectare” cand macar o camera e bifata; bifa „Include proiectare cu plata” de la Date generale dispare. „Am nevoie de ajutor” de la pornire le bifeaza pe toate. In „Am deja un proiect” bifa nu exista (serverul refuza proiect propriu + camera bifata: 400 `VALIDATION_ERROR`, `validation.designHelpWithOwnProject`).

**Rationale: **PO b8-1: „o sa existe cazuri in care clientul stie in mare ce doreste dar pentru o singura camera are nevoie de ajutor din partea firmelor”.

**Impact: **Inlocuieste D-v6-11 ca bifa pe cerere. Coloana noua `request_rooms.needs_design_help` (migrarea `20261113140000_request_room_needs_design_help`); `requests.includes_paid_design` devine derivat de server (docs/04). Serverul relaxeaza verificarea doar pentru camerele bifate (optiunea `designBrief` ramane doar la estimare). Costul in credite neschimbat: camera bifata conteaza ca o camera fara raspunsuri (schimbarea costului — etapa 3). docs/03 4.1.

_Completata la 2026-11-13 de D-E3-4 (PO d1-1): camera bifata nu mai primeste piese puse din oficiu, deci costa mai putin._

### D-E2-2. O singura sursa pentru mod: „Mod: … · Schimba” in cos (2026-11-13, PO b8-2)

**Decizie: **Bifa „Am deja un proiect pentru toata locuinta” din cos se scoate; in cos ramane linia „Mod: … · Schimba”. Modul se schimba doar intr-un loc; alegerea lui seteaza impreuna „am proiect” si bifele camerelor.

**Rationale: **Clientul vede mereu ce a ales; cele doua alegeri nu se mai pot contrazice.

**Impact: **La editare modul se citeste din cerere (`hasOwnProject` + `rooms[].needsDesignHelp`), fara coloana `requests.start_mode`. Sumarul are un singur rand „Cum ai pornit cererea”. Fazele deja trecute din bara de sus sunt butoane.

### D-E2-3. Raspunsurile unei camere bifate nu pleaca la firme (2026-11-13, PO b8-3)

**Decizie: **Cand clientul trece pe ajutor (pe toata cererea sau pe o camera) dupa ce a raspuns, raspunsurile nu pleaca; raman in ciorna daca revine in „Stiu ce vreau”. Clientul e avertizat la schimbare (dialog). Camera bifata pleaca doar cu tipul, schitele ei si mesajul.

**Rationale: **Firma primeste un brief curat.

**Impact: **Serverul pastreaza dintr-o camera bifata doar fisierele pasilor de incarcare vizibili (schitele); `snapshot3d` se arunca, iar fisierele aruncate se sterg de pe cerere dupa publicare / editare (best-effort). Pe cardul camerei firma vede „Clientul cere ajutor la proiectare pentru aceasta camera”.

### D-E2-4. Problema 18 facuta prima in etapa 2 (2026-11-13, PO g0-4)

**Decizie: **Problema 18 (editarea unei cereri publicate strica ciorna) se face inaintea problemelor 9, 10 si 11.

**Rationale: **Memoria ciornei se desparte o singura data de cea a editarii; restul se construiesc peste ea.

**Impact: **Editarea are memoria ei in sessionStorage, pe cheie per cerere (invarianta 3.6, docs/02).

### D-E2-5. Doar un cont de client publica o cerere (2026-11-13, etapa 2 — f2)

**Decizie: **Publicarea dintr-un cont de firma sau de admin e refuzata cu 403 `REQUEST_PUBLISH_CLIENT_ONLY`; o ciorna anonima se leaga doar de un cont de client (`createDraft`, `patchDraft`). Firma / adminul vede pe `/requests/new` si in Sumar nota „Cererile se publica dintr-un cont de client.” cu „Iesi din cont”.

**Rationale: **O firma isi putea publica singura o cerere si o putea prelua.

**Impact: **Invarianta 3.13 (docs/02). Testele de publicare se fac cu un cont de client. Datele dinaintea reparatiei (ciorne legate de firme, eventuale cereri publicate de alte conturi decat clienti) raman: interogarea doar citire se ruleaza pe productie la lansare.

### D-E2-6. Firmele demo: ascunse acum, sterse la lansare (2026-11-13, PO k1-1)

**Decizie: **Firmele demo se ascund acum de pe paginile publice si se sterg la lansare. Firma demo = macar un membru cu e-mail @demo.ro, cu exceptia „Mobila Unicat” (aceeasi regula ca `prisma/cleanup-demo.ts`; constanta comuna in `apps/backend/src/modules/companies/demo-companies.ts`).

**Rationale: **Vizitatorii nu le mai vad; verificarile cu conturile demo merg in continuare; stergerea ramane un pas al lansarii.

**Impact: **Completeaza D-L0-4. Filtrul e doar pe lista publica `/companies/partners` (pagina „Firme partenere” si caruselul de pe prima pagina); login, piata si preluarile merg normal. Risc acceptat: o firma reala cu un membru @demo.ro pus din greseala ar fi ascunsa (si stearsa de script).

### D-E2-7. `safeRedirect` pentru adresa de intoarcere (2026-11-13, etapa 2 — f1)

**Decizie: **Parametrul `?redirect=` se citeste doar prin `safeRedirect` (`apps/frontend/src/lib/safe-redirect.ts`): doar cai interne cu un singur „/” (fara `//`, `\`, `.` / `..` in cale, inclusiv in formele decodate; fara scheme, adrese absolute, caractere de control; maximum 512 caractere), altfel `/dashboard`. Formularele de cont au `method="post"` si butonul dezactivat pana la incarcare.

**Rationale: **Parola putea ajunge in adresa paginii, iar dupa login se accepta si „//alt-site” (redirect deschis).

**Impact: **Invarianta 3.13 (docs/02). Folosit la login, inregistrare si confirmarea e-mailului.

### D-E2-8. Intoarcerea la ciorna dupa confirmarea e-mailului (2026-11-13, etapa 2 — b4)

**Decizie: **La inregistrare se trimite `returnTo`; serverul il pune in linkul de confirmare doar daca e exact in lista permisa `VERIFY_EMAIL_RETURN_PATHS`, altfel il ignora fara eroare. Lista permisa = doar `/requests/new` (aleasa de coordonator, de confirmat de PO; `/studio` si `/inspiration` se pot adauga in `auth.constants.ts`). Rezerva pe acelasi dispozitiv: ciorna nepublicata din browser (pagina de confirmare + cardul de pe Panou).

**Rationale: **Clientul nou ajungea pe un Panou gol dupa confirmare.

**Impact: **Retrimiterea e-mailului de confirmare nu poarta intoarcerea (ramane rezerva de pe acelasi dispozitiv). Ciorna pe alt dispozitiv — problema 32.

### D-E2-9. Confirmare la scoaterea unei camere cu raspunsuri (2026-11-13, etapa 2 — b6)

**Decizie: **Camera cu raspunsuri sau schite se scoate doar dupa confirmare („Pastreaza” implicit); camera goala se scoate pe loc; „−” scoate intai o camera goala. Schitele camerei scoase se sterg de pe ciorna (la editare, dupa „Salveaza modificarile”).

**Rationale: **O camera completata disparea la un clic, iar schitele ei plecau la firme ca fisiere ale proiectului.

**Impact: **docs/03 4.1.

### D-E2-10. Editarea unei cereri vechi „cu proiectare” fara camere bifate (2026-11-13, alesa de coordonator, de confirmat de PO)

**Decizie: **O cerere existenta cu `includes_paid_design = true` si nicio camera cu `needs_design_help` isi pastreaza proiectarea la editare pana cand clientul bifeaza o camera; daca editarea bifeaza macar o camera, se aplica derivarea normala.

**Rationale: **Varianta fara pierderi: altfel prima editare (de ex. adresa) ar scoate pe tacute proiectarea, scorul `PAID_DESIGN` si posibilitatea firmelor de a pune `design_fee`.

**Impact: **Exceptie de la regula „derivat = macar o camera bifata” (D-E2-1). Inainte de lansare, numaratoarea doar citire a acestor cereri pe productie.

### D-E2-11. Formular deschis dinainte de lansare (interfata veche) (2026-11-13, aleasa de coordonator, de confirmat de PO)

**Decizie: **Cand nicio camera nu trimite `needsDesignHelp`, vine `includesPaidDesign: true` si cererea nu are proiect propriu, se bifeaza doar camerele care nu trec validarea stricta; camerele complete raman nebifate, cu raspunsurile lor, iar `includesPaidDesign` ramane `true`. Cu proiect propriu, bifa veche e ignorata.

**Rationale: **Interfata veche nu trebuie sa piarda raspunsurile complete ale clientului si nici sa primeasca eroarea pentru proiect propriu + ajutor.

**Impact: **Cat timp ruleaza slotul vechi in lansarea blue/green.

### D-E2-12. Piesele din Studio 3D nu cer ajutor la proiectare (2026-11-13, aleasa de coordonator, de confirmat de PO)

**Decizie: **O piesa adusa din Studio 3D nu poate fi bifata „am nevoie de ajutor”; o cerere cu astfel de piese nu poate fi in modul „Am nevoie de ajutor”. Serverul refuza piesa din Studio bifata cu 400 `VALIDATION_ERROR` (`validation.designHelpWithStudioPiece`, `details[].roomIndex`).

**Rationale: **Piesa e deja configurata, iar configuratia ei pleaca oricum la firme prin scena Studio.

**Impact: **„Din Studio” = `sourceLocalId`-ul camerei apare in `requestEntryIds` al unei scene; in compatibilitatea cu interfata veche o piesa din Studio nu se bifeaza niciodata.

### D-E2-13. Backfill-ul nu bifeaza camerele formularului vechi (2026-11-13, ales de coordonator, de confirmat de PO)

**Decizie: **Backfill-ul migrarii `20261113140000` nu bifeaza camerele cu `answers` SQL NULL (cererile facute cu formularul vechi, cu articole).

**Rationale: **Firma ar vedea „cere ajutor” langa articolele scrise de client.

**Impact: **Sunt bifate doar camerele din cereri cu proiectare care au `answers` JSON `null` sau doar chei de fisiere (`sketch` / `snapshot3d`).

### D-E2-14. Galeria publica de inspiratie nu se filtreaza dupa firmele demo (2026-11-13, aleasa de coordonator, de confirmat de PO)

**Decizie: **Filtrul pentru firmele demo (D-E2-6) nu se aplica si galeriei publice de inspiratie.

**Rationale: **Pe productie galeria are doar poze ale firmei reale (verificat fara cont pe 2026-11-13: 70 de poze, toate „Mobila Unicat”; lista publica de parteneri avea atunci 5 firme demo + firma reala).

**Impact: **Daca apar poze atribuite firmelor demo inainte de stergere, se aplica acelasi `NOT: demoCompanyWhere` si in `inspiration.service.ts`.

### D-E3-1. Bugetul il alege clientul: o suma sau „Prefer sa nu spun” (2026-11-13, PO b11-1 + g0-9)

**Decizie: **Formularul nu mai pune nicio suma din oficiu (nici minimul estimarii, nici „Sub 5.000” in modul „Am nevoie de ajutor”). Glisorul porneste fara cursor („Alege suma”); „Continua la sumar” cere o suma sau „Prefer sa nu spun”. Firma nu mai vede o suma pe care clientul n-a ales-o: „Bugetul declarat de client” doar cand a ales-o, „Buget nedeclarat” altfel (inclusiv cererile de dinainte, vezi D-E3-8). Estimarea de azi ramane doar reper (pe glisor si, la firma, „Estimare din raspunsuri”).

**Rationale: **PO b11-1: estimarea se va face „bazat pe dimesniuni si materiale … cu ajutorul aplicatiei de ofertare pe care o sa o implementam ulterior”; PO g0-9: pana atunci se repara partea mica (recomandarea).

**Impact: **Coloana noua `requests.budget_declared` (migrarea `20261113160000_request_budget_declared`, docs/04). Ciornele vechi cu buget pus de formular cer alegerea din nou. Estimarea adevarata (aplicatia de ofertare) e in afara planului de reparatii. docs/03 4.1.

### D-E3-2. Glisorul coboara pana la o treime din estimare, cu avertisment (2026-11-13, PO b11-2)

**Decizie: **Scara glisorului merge de la o treime din estimarea minima (rotunjit la 500 lei) pana la plafonul estimarii (de 3 ori minimul). Sub estimare clientul vede nota: „Suma aleasa e sub estimarea din raspunsurile tale. Sunt sanse mici ca mobilierul sa se incadreze in acest buget, iar firmele vor ocoli mai probabil cererea.” Firma vede pe detaliul din piata „Sub estimarea din raspunsuri”.

**Rationale: **Clientul isi spune bugetul real; firma vede ca e sub estimare. Precizarea PO: pe baza estimarii realiste „o sa si anuntam clientul ca sunt sanse mici pentru a ne incadra in bugetul dat de catre client si firmele sun mai probabil sa nu accepte acea cerere”.

**Impact: **Functiile `budgetSliderBounds` / `isBudgetBelowEstimate` in shared (`request.schemas.ts`). docs/03 4.1.

### D-E3-3. Fara trepte de buget pe ecrane; firmele filtreaza cu un glisor de suma (2026-11-13, PO b11-3)

**Decizie: **Sumarul, pagina cererii, lista si detaliul din piata si fisa de lucru arata suma in lei sau „Buget nedeclarat”, niciodata treapta. Firmele filtreaza piata cu glisorul „Buget minim” (filtrat pe server, `GET /marketplace/requests?minBudgetRon=`).

**Rationale: **PO b11-3: „nu punem trepte ci lasam firmele sa aleaga dintr-un slider suma”.

**Impact: **`budget_range` ramane doar intern, pentru punctaj (treapta folosita la marime: D-E3-13); punctajul si costul in credite nu se schimba (acoperit de teste). Treptele raman vizibile doar in Admin → Marime proiect (ponderi). Scara glisorului firmei: D-E3-7. docs/03 4.1, 4.5; docs/04.

### D-E3-4. Camerele cu „am nevoie de ajutor” nu primesc piese din oficiu; costul scade (2026-11-13, PO d1-1)

**Decizie: **O camera cu `needs_design_help` pleaca la firme fara piese, materiale si dimensiuni (zero `request_items`, dimensiuni 0); firma vede „Detaliile se stabilesc cu firma.”. Din punctaj dispar punctele pieselor puse din oficiu, deci costul de preluare scade (exemplul din docs/03 4.1: doua camere bifate 19 → 14 credite; una din doua 25 → 21; fara bife 32 neschimbat).

**Rationale: **PO a ales „Costul scade” (altfel decat recomandarea „Costul ramane ca azi”): cererile de proiectare devin mai ieftine de preluat; costul reflecta doar ce a spus clientul.

**Impact: **Completeaza D-E2-1. Previzualizarea costurilor din Admin → Marime proiect aplica aceeasi regula. Ce puncte pastreaza camera bifata: D-E3-11. Cererile deja publicate nu se recalculeaza.

### D-E3-5. Textele pieselor pentru firma raman in romana si in interfata in engleza (2026-11-13, alegere marunta d1, fara PO)

**Decizie: **Numele si descrierile pieselor generate pentru firma sunt in romana corecta (diacritice, „×” la dimensiuni, fara coduri interne) si raman in romana si cand firma foloseste interfata in engleza.

**Rationale: **Repararea diacriticelor si a codurilor intra in etapa; traducerea textelor generate ar fi o lucrare separata.

**Impact: **Se poate schimba. Textele se scriu la publicare in `request_items`, deci cererile deja publicate isi pastreaza textul vechi. Antetul camerei (traductibil) arata „Mobilier: ~X m liniari” / „Tavan: Y m”, nu „L × l × H”; exceptie: camerele din formularul manual (`answers` NULL) pastreaza „L × l × H m” cu dimensiunile scrise de client (revizuirea, m4).

### D-E3-6. Scara glisorului fara estimare: 1.000–100.000 lei, pas 500 (2026-11-13, aleasa de agenti / coordonator, de confirmat de PO)

**Decizie: **Cand nu exista estimare (modul „Am nevoie de ajutor”, scor 0), glisorul clientului are scara fixa 1.000–100.000 lei, pas 500 (`BUDGET_SLIDER_FALLBACK` in shared).

**Rationale: **Planul nu spunea ce scara are glisorul fara estimare.

**Impact: **O constanta in shared; se schimba fara migrare.

### D-E3-7. Glisorul „Buget minim” al firmei: 0–200.000 lei, pas 1.000 (2026-11-13, ales de agenti / coordonator, de confirmat de PO)

**Decizie: **Glisorul firmei merge de la 0 („Oricare”) la 200.000 lei, pas 1.000 (`MARKETPLACE_MIN_BUDGET_MAX_RON`, `MARKETPLACE_MIN_BUDGET_STEP_RON`). Cu un minim ales, cererile fara suma declarata („Buget nedeclarat”, inclusiv cererile de dinainte — D-E3-8) nu mai apar in lista.

**Rationale: **PO a cerut glisorul (D-E3-3), fara scara; o cerere fara suma nu se poate compara cu minimul.

**Impact: **Firma vede sub glisor „Cu un minim ales, cererile fara buget declarat nu mai apar.”

### D-E3-8. Cererile publicate inainte de etapa 3: firma vede „Buget nedeclarat” (2026-11-13, hotarat de coordonator dupa revizuire, in spiritul g0-9; de confirmat de PO)

**Decizie: **Firma nu vede nicio suma nealeasa de client. Pentru cererile cu `budget_declared = false` (toate cele dinaintea lansarii, fara backfill) serverul nu trimite suma: firma vede „Buget nedeclarat”, fara estimare si fara „Sub estimarea din raspunsuri”, iar filtrul „Buget minim” ia in calcul doar sumele declarate. La fel si cererile vechi doar cu treapta, fara suma. Clientul isi vede in continuare suma salvata pe pagina propriei cereri (eticheta neutra „Buget”).

**Rationale: **Inainte de etapa 3 formularul punea singur minimul estimarii, deci la majoritatea cererilor vechi suma nu e a clientului (revizuirea, M2); criteriul etapei: „Bugetul apare la firma doar daca l-a ales clientul”. Inlocuieste varianta initiala „Buget orientativ: X lei”, scoasa dupa revizuire. Treapta fara suma era de regula pusa automat (in formularul de dinainte de F5 o alegea clientul — revizuirea, m5).

**Impact: **La editare, o cerere veche (`budget_declared = false`) pierde suma si cere alegerea din nou; „Prefer sa nu spun” ramane. Adminul nu are azi un afisaj al bugetului. Cererile din piata expira in 5 zile lucratoare, deci efectul la firma e trecator.

### D-E3-9. Estimarea se arata firmei doar pe detaliul din piata (2026-11-13, aleasa de agenti / coordonator, de confirmat de PO)

**Decizie: **„Estimare din raspunsuri” si „Sub estimarea din raspunsuri” apar doar pe detaliul din piata, doar langa o suma declarata; estimarea se calculeaza la citire (formula clientului, ponderile de azi) si nu se salveaza. Nu apare in lista si nici pe fisa de lucru.

**Rationale: **Fara a doua coloana noua neaprobata.

**Impact: **Daca PO o vrea si in lista / pe fisa de lucru, varianta curata e o coloana `budget_estimate_min_ron` scrisa la publicare.

### D-E3-10. „lei” si in interfata in engleza (2026-11-13, aleasa de agenti / coordonator, de confirmat de PO)

**Decizie: **Sumele de buget se scriu cu „lei” si in engleza („12,000 lei”); textele treptelor din Admin → Marime proiect au si ele „lei” in loc de „RON”.

**Rationale: **Acelasi format al sumei peste tot (b11 pasul 3).

**Impact: **Doar texte (`ro.json` / `en.json`).

### D-E3-11. Camera cu ajutor pastreaza punctele de camera (2026-11-13, aleasa de agenti / coordonator, de confirmat de PO)

**Decizie: **O camera bifata pastreaza cele trei intrari de camera din punctaj: tipul, marimea („sub 2 m”, 1 punct) si cantitatea („1”, 0 puncte); dispar doar punctele pieselor puse din oficiu.

**Rationale: **D-E3-4 cere sa dispara piesele inventate; planul nu spunea nimic despre punctele de camera.

**Impact: **Daca PO vrea sa dispara si punctul de marime (nicio dimensiune data), e o linie in `collectScoreEntries`: inca −1 credit pe camera bifata.

### D-E3-12. Piesele poarta numele din chestionar (2026-11-13, aleasa de agenti / coordonator, de confirmat de PO)

**Decizie: **Piesele generate pentru firma au fost redenumite dupa etichetele din chestionar: „Insula” (fost „Insula bucatarie”), „Banca cu lada” (fost „Banca cu depozitare”), „Corp cu cuva” (fost „Corp cuva tehnica”), „Dulap de hol”, „Bancuta cu lada”, „Cu canal pentru cabluri” (fost „Cu management de cabluri”). In configuratorul 3D zona deschisa = „compartiment deschis (fara usa)”; la lavoar si la pantofarul de hol = „polite deschise (fara usi)”.

**Rationale: **Firma vede aceleasi cuvinte ca clientul; nu s-au inventat denumiri noi.

**Impact: **Doar textele noi pentru firma (in romana, cu diacritice in aplicatie); interfata clientului nu e atinsa; punctajul neschimbat (instantaneu pe 336 de combinatii).

### D-E3-13. Marimea proiectului nu scade cand bugetul declarat e sub estimare (2026-11-13, aleasa de coordonator dupa revizuire, de confirmat de PO)

**Decizie: **Treapta folosita la marimea proiectului (si salvata in `budget_range`) se deriva din max(suma declarata, minimul estimarii din raspunsuri = scorul de baza × 1.000 lei). „Prefer sa nu spun” ramane UNDISCLOSED; fara suma (interfata veche) ramane treapta trimisa. Suma clientului ramane in `budget_estimate_ron`. Costul in credite neschimbat (scorul de baza).

**Rationale: **Revizuirea (M3): marimea (S/M/L → termenul firmei, filtrul de marime) include ponderea treptei; cu glisorul care coboara la o treime din estimare (D-E3-2), clientul ar fi putut micsora marimea alegand suma minima. Inainte treapta venea din minimul estimarii, pus din oficiu.

**Impact: **`sizingBudgetRange` (shared) si `sizeWithBudgetFloor` (`publish-rules.ts`), la publicare si la editare; a doua trecere prin calculul marimii doar cand treapta se schimba. Salvarea treptei folosite la marime tine marimea identica si la recalcularile care citesc `budget_range` (previzualizarea din Admin → Marime proiect). docs/03 4.5; docs/04.

### D-E4-1. Clientul poate refuza o oferta: refuz definitiv, creditele se consuma (2026-11-13, PO a4-1)

**Decizie: **Clientul poate refuza o oferta trimisa (SENT). Refuzul e definitiv: oferta devine `DECLINED`, locul firmei se inchide, creditele rezervate se consuma, conversatia devine doar-citire, firma e anuntata (clopotel + e-mail). Locul liber poate fi preluat de alta firma cat cererea ramane deschisa (D-E1-1).

**Rationale: **PO: la fel ca „clientul a ales alta firma”; regula coerenta cu restul (pay-to-play, D-L0-3). Pana acum firma ramanea cu locul si creditele blocate pana expira oferta.

**Impact: **Ruta `POST /client/quotes/:id/decline` (Idempotency-Key, FOR UPDATE pe cerere ca la acceptare, decontare unica prin `ClaimSettlementService`, motiv in registru `OFFER_DECLINED`), cod 409 `QUOTE_NOT_DECLINABLE`, eveniment outbox `quote.declined`, mesaj de sistem `QUOTE_DECLINED` in conversatie. Migrarea `20261113180000_quote_decline_structured_versions` (docs/04). docs/03 4.8, 4.13.

### D-E4-2. Motivul refuzului: optional, din lista scurta + text; firma il vede (2026-11-13, PO a4-2)

**Decizie: **Motivul e optional: pret / termen / alta firma / renunt (`PRICE`, `DELIVERY_TERM`, `OTHER_COMPANY`, `GAVE_UP`) plus un text liber optional (max 500 de caractere). Firma le vede pe oferta, in conversatie si in e-mail.

**Rationale: **Clientul refuza dintr-un clic; firmele primesc semnal util cand e dat.

**Impact: **`quotes.decline_reason` / `decline_note` / `declined_at`. Textul ajunge la firma cu datele de contact mascate (`maskFreeText`, locul ei nu mai e ocupant); clientul il vede neschimbat.

### D-E4-3. Rubrica de TVA obligatorie, cu trei variante (2026-11-13, PO a3-1)

**Decizie: **Fiecare varianta noua de oferta spune obligatoriu: pretul include TVA / nu include TVA / firma nu e platitoare de TVA.

**Rationale: **Tabelul calculeaza „Total cu TVA” corect pentru toate; firma mai bifeaza o rubrica.

**Impact: **`quote_versions.vat_mode`; serverul calculeaza `priceWithVat` / `totalWithVat` cu cota `system_settings.vat_rate` (aceeasi sursa ca facturile). Indemnul „intreaba firma daca pretul include TVA” ramane doar pe ofertele vechi.

### D-E4-4. Termenul si garantia devin obligatorii, structurate (2026-11-13, PO a3-2)

**Decizie: **Termenul (numar + unitate: saptamani sau zile lucratoare) si garantia (in luni) sunt obligatorii la orice varianta noua.

**Rationale: **Tabelul e mereu complet; firma nu mai poate trimite o oferta fara termen.

**Impact: **`quote_versions.delivery_term_value` / `delivery_term_unit` / `warranty_months`; textele `delivery_term` / `warranty` se scriu de server din rubrici. Ofertele vechi raman cu textul liber (variante imuabile). Orice varianta noua cere acum si permisiunile DELIVERY_TERM si WARRANTY din matrice (Î5).

### D-E4-5. Doar bifele „inclus in pret: transport / montaj” (2026-11-13, PO a3-3)

**Decizie: **Oferta are doua bife obligatorii (da / nu): transport inclus in pret, montaj inclus in pret. Fara sume separate si fara tarif de proiectare cerut oricand; proiectarea ceruta de firma la o cerere fara proiectare ramane in descriere.

**Rationale: **Recomandarea PO; decizia D-v6-11 ramane neschimbata pentru proiectare (completata doar de D-E4-6).

**Impact: **`quote_versions.includes_transport` / `includes_assembly`; randurile Transport si Montaj in tabel, pe card si in PDF.

### D-E4-6. Proiectarea cu plata: pretul si „ce include” obligatorii in oferta (2026-11-13, PO g0-11)

**Decizie: **La cererile cu proiectare cu plata, pretul proiectarii si „ce include proiectarea” sunt obligatorii in oferta; pretul mobilierului ramane in aceeasi oferta, ca estimare. La celelalte cereri ambele sunt interzise. Drumul in doi pasi (intai oferta doar pentru proiectare) nu se construieste acum.

**Rationale: **Clientul compara firmele dupa proiectare, iar textele spun drumul descris de PO.

**Impact: **Completeaza D-v6-11. `quote_versions.design_includes` (text, 1–1000); 400 `VALIDATION_ERROR` cu `details.fields` cand lipsesc / sunt trimise unde nu au voie. In formular pretul de sus devine „Pret mobilier (estimare)”; pe card „Mobilier (estimare)” + proiectarea separat.

### D-E4-7. Problema 29 (tabelul de comparare) facuta impreuna cu 19 (refuzul si variantele) (2026-11-13, PO g0-5)

**Decizie: **Problemele 19 (`a4`) si 29 (`a3`) se fac impreuna, in etapa 4.

**Rationale: **O singura schimbare a bazei de date (`quote_versions`) si un singur formular nou de oferta pentru firme.

**Impact: **O singura migrare (`20261113180000_quote_decline_structured_versions`).

### D-E4-8. Moneda pe varianta; toate variantele si cererile de modificare raman vizibile (2026-11-13, pasii planului etapei 4 — a4)

**Decizie: **Moneda devine a variantei (`quote_versions.currency`, backfill din oferta); firma o alege la fiecare varianta, iar varianta noua porneste precompletata din ultima. Clientul si firma vad toate variantele, cu diferentele, iar cererile de modificare raman vizibile dupa raspuns (varianta pe care s-au cerut si varianta care le-a raspuns). Cererea de modificare apare ca mesaj de sistem in conversatie si se trimite pe e-mail firmei; o varianta noua se trimite pe e-mail clientului.

**Rationale: **Pana acum varianta 1 disparea cand venea varianta 2, cererea de modificare nu se mai vedea dupa raspuns, iar formularul variantei noi pornea gol, cu moneda fixata pe toata oferta.

**Impact: **Completeaza D-v6-12 si D-v6-11. `quote_change_requests.answered_by_version_id`; `QuoteDto.changeRequests` (`requestedOnVersion`, `answeredByVersion`); `quote.updated` cu `kind` (`CHANGE_REQUESTED` / `NEW_VERSION`).

### D-E4-9. Firma refuzata nu mai poate prelua aceeasi cerere (2026-11-13, aleasa de agenti, de confirmat de PO)

**Decizie: **La refuz se scrie un rand `request_company_exclusions` cu motivul `QUOTE_DECLINED`; firma refuzata primeste 403 `COMPANY_EXCLUDED_FROM_REQUEST` la o noua preluare, iar cererea nu-i mai apare in piata.

**Rationale: **Agentul de server a citit „refuz definitiv” (a4-1) asa; altfel firma ar putea prelua din nou (platind iar) si retrimite aceeasi oferta.

**Impact: **Reversibil (stergerea randurilor). Daca PO vrea ca firma sa poata prelua din nou, se scoate scrierea excluderii din `declineQuote`. Textele interfetei nu promit firmei o oferta noua.

### D-E4-10. Starea noua a locului: `OFFER_DECLINED` (2026-11-13, aleasa de agenti, de confirmat de PO)

**Decizie: **Locul firmei refuzate trece in starea noua `OFFER_DECLINED` (terminala, nu ocupa loc). Interfata decide „oferta refuzata” doar dupa `quote.status === 'DECLINED'`.

**Rationale: **Starile existente inseamna altceva: `CANCELLED_BY_CLIENT` = cerere stearsa de client, credite returnate; `CANCELLED_REQUEST_ACCEPTED` = clientul a ales alta firma.

**Impact: **Valoare noua in `claim_slot_status` (nu se poate sterge din Postgres). Toate caile de inchidere a locului pleaca doar din ACTIVE / OFFER_SENT, deci un loc refuzat nu se mai deconteaza a doua oara (`ledger-check` consistent). In Admin apare starea bruta si motivul `OFFER_DECLINED` in registru.

### D-E4-11. Campul calculat `totalWithVat` (2026-11-13, adaugat de agenti peste contract, de confirmat de PO)

**Decizie: **Pe fiecare varianta serverul intoarce, pe langa `priceWithVat` (pe pret), si `totalWithVat` = totalul (pret + proiectare) cu aceeasi regula de TVA. Tabelul si cardul folosesc `totalWithVat`, deci arata aceeasi suma.

**Rationale: **La cererile cu proiectare, „Total cu TVA” trebuie sa includa proiectarea; contractul prevedea doar `priceWithVat`.

**Impact: **Fara coloana (calculat la citire); `null` pe variantele vechi.

### D-E4-12. Cursul EUR e setarea `eur_ron_rate`, fara data (2026-11-13, constatare a agentilor, de confirmat de PO)

**Decizie: **Tabelul afiseaza doar cursul folosit („Curs folosit: 1 EUR = … lei.”), fara data cursului ceruta de plan.

**Rationale: **Cursul e o setare fixa din Admin, fara istoric; nu s-a inventat o coloana noua.

**Impact: **Daca PO vrea data, varianta propusa de agentul de server: expunerea `system_settings.updated_at` pentru cheia `eur_ron_rate` pe `QuoteDto`.

_Inlocuita la 2026-12-10 de D-E15-1: cursul vine zilnic de la BNR si are data lui (`eur_ron_rate_date`)._

### D-E4-13. Insigna „cel mai mic” langa o oferta veche: regula prudenta (2026-11-13, aleasa de agenti, de confirmat de PO)

**Decizie: **O oferta veche (fara rubrica de TVA) nu primeste insigna si o blocheaza pe a celorlalte, daca nu se poate dovedi ca e mai scumpa: castigatorul trebuie sa fie strict sub totalul ei scris, adus in lei (totalul scris e o margine de jos a totalului ei cu TVA). Exemplu: 15.000 vechi langa 18.500 nou → nicio insigna; 20.000 vechi langa 18.500 nou → insigna pe 18.500.

**Rationale: **Fara TVA cunoscut nu se poate compara sigur; insigna nu are voie sa minta.

**Impact: **`lib/offer-compare.ts` (`pickLowest`).

### D-E4-14. „Cel mai rapid” pe zile lucratoare (2026-11-13, aleasa de agenti, de confirmat de PO)

**Decizie: **„Cel mai rapid” se calculeaza pe termenul adus la zile lucratoare (o saptamana = 5 zile, `deliveryWorkingDays`); fara insigna la egalitate (6 saptamani = 30 de zile lucratoare) sau cand o oferta vie are doar termen scris liber. Inlocuieste regula veche pe data livrarii.

**Rationale: **Termenul liber nu se poate compara; o egalitate nu are castigator.

**Impact: **`lib/offer-compare.ts` (`pickFastest`).

### D-E4-15. Bifele transport / montaj pornesc nebifate (2026-11-13, aleasa de agenti, de confirmat de PO)

**Decizie: **In formular bifele pornesc nebifate si se trimit mereu explicit `true` / `false`; nu se cere o alegere activa „da / nu” pentru fiecare.

**Rationale: **Planul nu spunea cum arata alegerea in formular.

**Impact: **O firma care nu bifeaza trimite „nu e inclus”. Se schimba doar in interfata.

### D-E4-16. Varianta noua dintr-o varianta veche nu ghiceste termenul si garantia (2026-11-13, aleasa de agenti, de confirmat de PO)

**Decizie: **Cand varianta precedenta e veche (fara rubrici), formularul variantei noi nu incearca sa citeasca termenul sau garantia din textul liber: rubricile raman goale si trebuie completate.

**Rationale: **O ghicire gresita ar intra intr-o oferta contractuala.

**Impact: **Doar interfata (precompletarea din `offer-builder.tsx`).

### D-E4-17. Tabelul arata lei intregi, cardul sume cu bani (2026-11-13, aleasa de agenti, de confirmat de PO)

**Decizie: **Tabelul de comparare arata lei intregi („11.500 lei”, ca `formatLei` din etapa 3); cardul ofertei si dialogul de acceptare arata sumele exacte, cu 2 zecimale („11.500,00 lei”), „lei” in ambele limbi.

**Rationale: **Cardul arata sumele contractului; tabelul e pentru comparatie.

**Impact: **Unificarea formatului ramane la problema 54 (`c12`).

### D-E4-18. Fara niciun loc ocupat dupa refuz, cererea revine in piata cu ceas nou (2026-11-13, aleasa de agenti, de confirmat de PO)

**Decizie: **Dupa refuz statusul cererii se recalculeaza: daca nu mai ramane niciun loc ocupat (de ex. a fost refuzata singura oferta), cererea revine IN_MARKETPLACE cu ceas nou de expirare de 5 zile lucratoare (ca D-v6-13, fara a consuma repost-ul); daca raman locuri ocupate fara oferta vie, coboara la CLAIMED_PARTIAL / CLAIMED_FULL; altfel ramane in OFFERS_RECEIVED / NEGOTIATION.

**Rationale: **Fara ceas nou cererea ar putea reveni deja expirata; acelasi tipar ca la retragere si la inchiderea ofertelor expirate (`recomputeRequestStatusAfterClaimChange` cu `republishExpiresAt`).

**Impact: **Jobul de expirare se programeaza dupa commit; firmele refuzate nu o mai vad (D-E4-9).

### D-E4-19. Ofertele din datele demo raman „vechi” (2026-11-13, aleasa de agenti, de confirmat de PO)

**Decizie: **Seed-urile demo nu au fost aduse la rubricile noi: ofertele demo apar ca variante vechi (text liber, „—” la calcul, fara insigne calculate pe ele).

**Rationale: **Etapa nu atinge datele demo; ofertele vechi trebuie oricum sa se afiseze corect.

**Impact: **Pe local, pentru a vedea rubricile noi trebuie trimisa o oferta noua.

### D-E4-20. Cota de TVA se ingheata pe varianta (2026-11-14, dupa revizuirea de cod — M1 server)

**Decizie: **La trimiterea fiecarei variante noi se salveaza cota de TVA de atunci (`system_settings.vat_rate`) in `quote_versions.vat_rate_percent`; `vatRatePercent`, `priceWithVat`, `totalWithVat` si PDF-ul o folosesc. Variantele dinainte (coloana NULL) folosesc cota curenta.

**Rationale: **„Totalul cu TVA” al unei oferte trimise nu are voie sa se schimbe cand adminul schimba cota.

**Impact: **Migrarea separata `20261113181000_quote_version_vat_rate` (aditiva, fara backfill). Completeaza D-E4-3 si D-E4-11.

### D-E4-21. Refuzul doar pe o oferta in valabilitate (2026-11-14, dupa revizuirea de cod — M3 server; de confirmat de PO)

**Decizie: **Refuzul unei oferte cu `valid_until` depasit raspunde 409 `QUOTE_EXPIRED`, ca acceptarea, fara scrieri si fara credite; verificat inainte de tranzactie si sub blocare.

**Rationale: **Inainte, acelasi refuz consuma sau nu creditele dupa cat intarzia jobul de valabilitate; acum rezultatul nu mai depinde de job.

**Impact: **Oferta expirata ramane pe drumul ei existent (prelungire / reofertare / inchidere automata). Butonul „Refuz oferta” apare oricum doar pe SENT; dialogul arata „Oferta a expirat.”.

### D-E4-22. La o varianta noua, un camp neschimbat nu cere permisiunea lui (2026-11-14, dupa revizuirea de cod — M1 interfata; de confirmat de PO)

**Decizie: **La revizie / varianta peste limita / reofertare, data livrarii, termenul si garantia se socotesc atinse doar daca difera de ultima varianta; PRICE si DESCRIPTION raman mereu cerute. La v1 nimic nu se schimba, deci un membru fara drept pe termen sau garantie nu poate trimite prima varianta (rubricile sunt obligatorii).

**Rationale: **Formularul precompleteaza data livrarii din varianta veche; un angajat fara drept pe „Data livrarii” nu mai putea raspunde clientului.

**Impact: **Completeaza Î5 si D-E4-4. Eroarea `OFFER_FIELD_NOT_EDITABLE` numeste campurile (`details.fields`), iar interfata le arata.

### D-E4-23. Textele clientului se mascheaza pentru firma si in cererile de modificare (2026-11-14, dupa revizuirea de cod — M2 server)

**Decizie: **Nota de refuz si textele cererilor de modificare (`changeRequests[].requestedText`, `versions[].changeRequest.requestedText`) ajung la firma cu contactele mascate pe toate caile firmei (oferta, lista, fisa de lucru in toate vederile, chitantele actiunilor firmei, inclusiv reluarea idempotenta). Clientul vede textele neschimbate.

**Rationale: **Nota de refuz era mascata, dar cererile de modificare ajungeau nemascate, inclusiv dupa refuz.

**Impact: **Aceeasi regula ca D-E4-2; fara schimbare de schema.

### D-E4-24. Invitatiile la consultanta se inchid la refuz (2026-11-14, dupa revizuirea de cod — M3 interfata)

**Decizie: **La refuz, invitatiile `PENDING_CLIENT` ale ofertei trec in `EXPIRED`; butoanele „Accept / Refuz” ale invitatiilor apar doar pe o oferta SENT in valabilitate.

**Rationale: **Dupa refuz clientul mai vedea butoanele, iar clicul esua fara mesaj.

**Impact: **Stare existenta, fara migrare. Cererile de modificare PENDING raman PENDING (enum-ul nu are o stare potrivita; interfata le arata „Fara raspuns — oferta s-a inchis.”); retragerea aflata la admin ramane in coada — ambele de confirmat de PO.

### D-E4-25. Statistica firmei aduna ofertele in lei (2026-11-14, dupa revizuirea de cod — m8 server; de confirmat de PO)

**Decizie: **Valoarea ofertelor din panoul firmei converteste preturile variantelor in EUR cu `eur_ron_rate` inainte de adunare; totalul e in lei.

**Rationale: **Cu moneda pe varianta, o firma poate amesteca RON si EUR; suma bruta amesteca monede.

**Impact: **`companies.service.ts` (`dashboardStats`); cursul fara data (D-E4-12).

### D-E5-1. „Alta piesa”: dimensiunile vor fi optionale (2026-11-13, PO c10-1)

**Decizie: **La „Alta piesa” dimensiunile (latime, inaltime, adancime in cm) sunt optionale; clientul completeaza ce stie, firma le vede in descrierea piesei. Acum (etapa 5, fara versiune noua de formular) intra doar campul „Detalii” pe fiecare rand (descrierea care exista deja, max 2000) si limita vizibila de 150 la nume; dimensiunile vin in etapa 6, cu versiunea noua a fluxului.

**Rationale: **Fara dimensiuni firma nu poate da pret; obligatorii, l-ar bloca pe clientul care nu a masurat.

**Impact: **`step-renderer.tsx` (`PieceRows`); fara schimbare de date. Dimensiunile ajung la firma ca text in descriere, nu ca numere.

### D-E5-2. Cardurile din cos spun doar ce se poate alege azi (2026-11-13, PO c10-2)

**Decizie: **Descrierile comodei TV, bibliotecii, biroului si pantofarului din cos si subtitlul 3D al pantofarului se rescriu dupa ce ofera configuratorul 3D (fara birou pe colt, perete media, vitrine, pantofar rabatabil cu banca). Listele de pe randul „Alta piesa” arata doar materialele (PAL, MDF infoliat, MDF vopsit, MDF furniruit, Lemn masiv, Altul) si deschiderile (Maner / Push / Usi glisante) oferite azi; validarea accepta in continuare valorile vechi.

**Rationale: **O zi de lucru; clientul nu mai e dezamagit. Readucerea optiunilor ar fi munca in 3D (problema 44).

**Impact: **Doar texte (ro/en) si listele din interfata.

### D-E5-3. Ponderile provizorii ale celor 7 piese noi (2026-11-13, PO d3-1 + g0-10)

**Decizie: **Pana vine estimarea din aplicatia de ofertare, pondere de tip (`ROOM_TYPE`): canapea `PIECE_SOFA` 3, bufet `PIECE_SIDEBOARD` 2, mobilier de baie `PIECE_BATHROOM_VANITY` 2, mobilier de hol `PIECE_ENTRYWAY` 2, corp suspendat `PIECE_WALL_CABINET` 1, fotoliu `PIECE_ARMCHAIR` 1, taburet `PIECE_OTTOMAN` 1. Se schimba oricand din Admin → Marime proiect, fara lansare. Cererile deja publicate nu se recalculeaza.

**Rationale: **Azi valorau 0: o canapea de 3 locuri iesea 4 credite, o pereche de noptiere 5 (acum canapeaua 7). La d3-1 PO a trimis la calculul din aplicatia de ofertare; la g0-10 a ales valorile propuse ca provizorii.

**Impact: **`seed.ts` + migrarea `20261114100000_piece_weights_room_approx_length` (`ON CONFLICT (key, option) DO NOTHING`, pentru ca adminul poate doar edita randuri existente). docs/03 4.5.

### D-E5-4. „Lungime aproximativa” cu proiect propriu (2026-11-13, PO d3-2)

**Decizie: **Cu „Am deja un proiect” ramane un camp optional „lungime aproximativa” (m) pe camera; daca e gol, camera conteaza „sub 2 m”, ca azi.

**Rationale: **O bucatarie in U de 8 m cu proiect tehnic era mai ieftina de preluat decat aceeasi bucatarie descrisa prin formular (recomandarea era „2–4 m” implicit; PO a ales campul).

**Impact: **`request_rooms.approx_length_m NUMERIC(5,2) NULL`; intrarea `approxLengthM` pe camera (publicare, editare, estimare), permisa doar cu `hasOwnProject` (altfel 400 `VALIDATION_ERROR`, `validation.approxLengthWithoutOwnProject`); intra la `ROOM_SIZE` doar cand lungimea derivata din dimensiuni e 0 (`roomSizeLengthM` in shared). Detaliile alese de agenti: D-E5-22.

### D-E5-5. Costul preluarii: minim 1 credit, fara maxim (2026-11-13, PO d3-3)

**Decizie: **Costul unei preluari urmeaza doar punctajul: minim 1 credit, fara maxim (`claim_cost_min = 1`, `claim_cost_max = 0`). Propunerea 3..25 credite nu se aplica.

**Rationale: **Alegerea PO (altfel decat recomandarea 3..25). Risc acceptat: proiectele foarte mari pot costa mai mult decat vor firmele sa plateasca.

**Impact: **Fara cod; inchide DECIZIE NECESARA despre plafon din docs/03 4.5 si 4.8 si docs/04 5.4. Setarile raman editabile din Admin → Setari.

### D-E5-6. Clientul primeste datele persoanei responsabile dupa acceptare (2026-11-13, PO e1-1)

**Decizie: **Dupa acceptare clientul primeste numele, e-mailul si telefonul (daca e completat) persoanei responsabile de cerere, plus numele, CUI-ul si adresa firmei — doar pentru firma cu oferta acceptata.

**Rationale: **Fara schimbari in baza de date (firma nu are telefon / e-mail propriu); clientul vorbeste cu omul care lucreaza la proiect.

**Impact: **`GET /requests/:id/fulfillment` (`ClientFulfillmentDto`), verificare pe server: `company` / `contact` = `null` inainte de acceptare si niciodata pentru alta firma. Regula de alegere a persoanei: D-E5-14. docs/03 4.18.

### D-E5-7. Etape informative dupa acceptare (2026-11-13, PO e1-2)

**Decizie: **Firma castigatoare bifeaza etapele Masuratori, Contract, Productie, Montaj; clientul le vede. Etapele nu blocheaza livrarea si nu schimba starea cererii.

**Rationale: **Clientul vede progresul (recomandarea era „nu acum”; PO a ales etapele).

**Impact: **Enum `ExecutionStage`, tabel `request_execution_stages` (un rand = etapa bifata; debifarea sterge randul); `PUT /company/requests/:id/stages/:stage`, 409 `EXECUTION_STAGE_NOT_EDITABLE` in afara ACCEPTED / IN_EXECUTION / DELIVERED_BY_COMPANY; eveniment `execution.stage_updated`. Migrarea `20261114110000_execution_stages_delivery_min_days`.

### D-E5-8. „Livrat” doar dupa un numar minim de zile de la acceptare (2026-11-13, PO e1-3)

**Decizie: **Firma poate marca proiectul livrat doar dupa `delivery_min_days_after_accept` zile de la acceptarea ofertei (implicit 7; 0 = fara limita; se schimba din Admin → Setari).

**Rationale: **Firma putea apasa „livrat” la un minut dupa acceptare (recomandarea era doar un dialog clar; PO a ales pragul). O firma care livreaza repede trebuie sa astepte.

**Impact: **Setare noua (0–365); `POST /company/requests/:id/deliver` → 409 `DELIVERY_TOO_EARLY` cu `details.earliestDeliveryAt`, verificat sub blocarea cererii; `CompanyCompletionDto.earliestDeliveryAt`. Pragul se socoteste de la `quotes.accepted_at`.

### D-E5-9. Usile dulapului se intreaba o singura data (2026-11-13, PO c3-1)

**Decizie: **„Ce usi are dulapul?” ramane, iar maner / push se intreaba doar la usi batante. Acum (etapa 5, fara versiune noua) intra doar redenumirea optiunii comune „Glisante” in „Uși glisante (culisante)” si scoaterea sertarelor din descrierea ei; intrebarea unica vine in etapa 6.

**Rationale: **Clientul putea raspunde „Batante” si apoi „Glisante”; un ecran mai putin la usile glisante, iar costul tine cont de ele.

**Impact: **Cheia `common.systems.GLISANTE` (toate fluxurile, fisa firmei, Sumar, inspiratie, Admin → Marime proiect). D-E5-20.

_Adusa la zi 2026-11-14 de D-E6-14: intrebarea unica despre usi e in versiunile noi (dulapul din dormitor si, ca intrebare noua, dulapul de hol)._

### D-E5-10. Pana la 5 dispozitive pe cont (2026-11-13, PO f3-1)

**Decizie: **Un cont poate fi folosit in acelasi timp pe pana la 5 dispozitive; al saselea il scoate pe cel mai vechi.

**Rationale: **Telefon si laptop merg impreuna. Inlocuieste Î12 (decizia B, o singura sesiune) si invarianta 02 §3.13 in forma veche.

**Impact: **`MAX_ACTIVE_SESSIONS = 5`; login peste limita revoca cea mai veche familie si trimite `auth_expired` doar ei; logout = doar sesiunea curenta (D-E5-16); schimbarea / resetarea parolei si blocarea contului revoca tot. Partea „paginile care tac” se repara oricum: semnal global → login cu intoarcere (D-E5-17).

### D-E5-11. Clientului i se spune doar cand nu e nicio firma in zona (2026-11-13, PO a6-1)

**Decizie: **Fara numar de firme: doar un avertisment cand nu exista nicio firma care acopera zona cererii.

**Rationale: **Clientul nu e mintit; nu dezvaluim cat de putine firme avem in alte zone.

**Impact: **`RequestVisibilityDto.coverage` (`COVERED` / `NONE` / `UNKNOWN`); `POST /requests/drafts/:token/coverage` pentru Sumar. „Firma care acopera” = aprobata (sau cu suspendarea expirata), abonament activ cu `MARKETPLACE_ACCESS`, o locatie cu raza peste punctul aproximat — aceeasi formula ca piata, fara excluderi. docs/03 4.2.

### D-E5-12. Publicarea fara firma in zona merge, iar echipa e anuntata (2026-11-13, PO a6-2)

**Decizie: **Clientul poate publica si fara nicio firma in zona, cu avertisment; echipa Cozy Home e anuntata sa caute o firma.

**Rationale: **Clientul nu pierde cererea; echipa poate recruta firme acolo unde e cerere.

**Impact: **Eveniment `request.no_coverage` catre administratori (clopotel + e-mail), prin outbox, in tranzactia publicarii. D-E5-19.

### D-E5-13. Cine poate bifa etapele (2026-11-13, aleasa de agenti, de confirmat de PO — nepotrivire server / interfata)

**Decizie: **Serverul foloseste regula existenta a fisei de lucru (`resolveClaimContextAccess`): OWNER, MANAGER si EMPLOYEE_TRUSTED pe orice proiect castigat; EMPLOYEE_MANAGED doar pe preluarea luata de el sau atribuita lui (altfel 403). Interfata arata bifele active doar pentru OWNER / MANAGER si persoana atribuita; ceilalti le vad doar de citit.

**Rationale: **Contractul etapei spunea „OWNER / MANAGER sau angajatul atribuit”; agentul de server a refolosit regula fisei de lucru in loc sa faca una noua. Diferenta (angajatul de incredere neatribuit) ramane de hotarat.

**Impact: **De ales o singura regula si aliniat fie `fulfillment.service.ts` (`setExecutionStage`), fie `marketplace/claims/[claimSlotId]/page.tsx` (`canEditStages`).

_Adusa la zi 2026-11-14, dupa revizuirea de cod: interfata urmeaza acum regula serverului — bifele sunt active cand fisa de lucru e vizibila complet (`FULL`) si preluarea nu e „neatribuita tie” (`canEditExecutionStages`), deci si angajatul de incredere neatribuit si cel care a preluat. Ramane de confirmat de PO doar regula in sine._

### D-E5-14. Contactul aratat clientului si cat timp (2026-11-13, aleasa de agenti, de confirmat de PO)

**Decizie: **Persoana de contact = cea atribuita preluarii castigatoare; daca lipseste sau contul ei nu mai e activ → cel care a preluat; daca nici el → proprietarul firmei. „Activ” = nesters, neblocat, neanonimizat si inca membru al firmei castigatoare; daca nimeni nu e activ, `contact = null`. Panoul clientului cu contactul si firma apare doar in ACCEPTED / IN_EXECUTION / DELIVERED_BY_COMPANY (dupa finalizare nu mai apare, desi serverul trimite in continuare datele). Pe fisa firmei etapele apar doar cat se pot bifa.

**Rationale: **Ordinea de rezerva vine din contract; restul = cea mai mica varianta, se poate extinde.

**Impact: **`getFulfillmentForClient`, `client-fulfillment.tsx`, `claim-completion-card.tsx`.

_Adusa la zi 2026-11-14, dupa revizuirea de cod: contactul si datele firmei NU se mai ascund dupa finalizare. Serverul trimite `company` / `contact` / `stages` doar in ACCEPTED, IN_EXECUTION, DELIVERED_BY_COMPANY, COMPLETED si DISPUTED (`CLIENT_CONTACT_STATUSES`), iar in CANCELLED sau alta stare `null` / `[]` (`acceptedAt` ramane); panoul clientului le arata ori de cate ori serverul le trimite (etapele doar de citit). Ordinea de alegere a persoanei si etapele firmei afisate doar cat se pot bifa raman ca mai sus._

### D-E5-15. Bifarea unei etape trimite clopotel clientului (2026-11-13, hotararea coordonatorului, de confirmat de PO)

**Decizie: **La bifare clientul primeste clopotel (fara e-mail); debifarea nu anunta nimic; o etapa debifata si bifata din nou anunta din nou; bifarea dubla a aceleiasi etape nu trimite a doua notificare.

**Rationale: **Clientul afla de progres fara e-mailuri in plus.

**Impact: **`execution.stage_updated` (cheie outbox cu momentul bifarii); nu e in lista de e-mailuri; legatura din clopotel duce clientul la `/requests/:id/offers`.

_Adusa la zi 2026-11-14 de D-E5-26: clientul e anuntat doar la prima bifare a unei etape; re-bifarea dupa debifare nu mai anunta._

### D-E5-16. Deconectarea inchide doar dispozitivul curent (2026-11-13, aleasa de agenti, de confirmat de PO)

**Decizie: **„Deconectare” revoca doar sesiunea curenta si deconecteaza doar socketurile ei. Nu exista buton „deconecteaza-ma de peste tot”; ca sa inchizi toate sesiunile, schimbi parola.

**Rationale: **Urmeaza din f3-1: cu mai multe dispozitive, iesirea de pe telefon nu trebuie sa scoata laptopul (inainte logout-ul deconecta socketurile tuturor dispozitivelor).

**Impact: **`revokeByRawToken` intoarce `{ userId, familyId }`; `emitAuthExpired(userId, [familyId])`.

### D-E5-17. Redirect la login doar de pe paginile cu cont (2026-11-13, aleasa de agenti, de confirmat de PO)

**Decizie: **La sesiune pierduta, redirectul la `/login?redirect=…&reason=expired` se face doar de pe paginile cu cont, dintr-o lista fixa in cod (`ACCOUNT_PREFIXES`, `lib/session-lost.ts`); pe paginile publice si de autentificare doar se goleste starea contului. „A avut sesiune” = „cine sunt eu” era in cache sau `/auth/me` a raspuns 401. Semnalul se emite cel mult o data la 5 s.

**Rationale: **Fara bucla pe login si fara redirect al vizitatorilor; `PUBLIC_PATHS` din `metadata.ts` nu se poate importa in client.

**Impact: **O pagina noua cu cont trebuie adaugata in `ACCOUNT_PREFIXES`.

### D-E5-18. Limita la verificarea zonei din Sumar (2026-11-13, aleasa de agenti, de confirmat de PO)

**Decizie: **`POST /requests/drafts/:token/coverage` primeste cel mult 10 apeluri pe minut (geocodarea e un apel extern); la esecul geocodarii raspunsul e `UNKNOWN`, iar Sumarul nu arata niciun avertisment.

**Rationale: **Valoare mica, usor de schimbat.

**Impact: **`@Throttle` pe ruta; peste limita → 429 `RATE_LIMITED`.

_Adusa la zi 2026-11-14 de D-E5-27: limita de 10/min se tine pe ciorna (peste ea `UNKNOWN`, fara geocodare), iar limita pe IP a rutei e 60/min._

### D-E5-19. Anuntul catre admini doar la publicare (2026-11-13, aleasa de agenti, de confirmat de PO)

**Decizie: **`request.no_coverage` se scrie o singura data pe cerere, la publicare; republicarea (repost) si schimbarea adresei la editare nu il retrimit. Acoperirea se calculeaza pentru orice cerere cu coordonate, dar avertismentul se arata clientului doar cat cererea e in piata. In Sumar textul spune ca echipa „va fi anuntata”, pe card ca „a fost anuntata”.

**Rationale: **Sarcina cerea evenimentul doar la publicare.

**Impact: **Cheia outbox `request.no_coverage:<requestId>`.

_Adusa la zi 2026-12-28 (D-E16-1): cardul clientului si e-mailul catre administratori nu mai spun ca echipa „a fost anuntata” sau ca „ii cauta o firma”: anuntul pleaca o singura data, la publicare, deci dupa o schimbare a adresei sau dupa ce singura firma din zona isi pierde abonamentul propozitia nu era adevarata. Anuntul catre administratori ramane neschimbat._

### D-E5-20. „Sliding doors” si valorile vechi din liste (2026-11-13, aleasa de agenti, de confirmat de PO)

**Decizie: **In engleza „Uși glisante (culisante)” devine „Sliding doors” (fara dublet). Explicatia optiunii (titlu + text) nu mai pomeneste sertarele. Pe randul „Alta piesa”, o valoare veche deja salvata (MDF, BUTON_PRESIUNE, GOLA, AVENTOS) ramane afisata si bifata; odata debifata sau schimbata, nu mai poate fi aleasa din nou. Descrierea living-ului („…vitrine”) ramane, pentru ca living-ul are inca vitrina.

**Rationale: **„Doar optiunile de azi” (c10-2), fara sa stricam piesele salvate.

**Impact: **Fragmentele i18n `e5-form`; `PIECE_ROW_MATERIALS` / `PIECE_ROW_SYSTEMS` in `step-renderer.tsx` (copiate local, nu exportate din shared).

### D-E5-21. Campurile de dimensiune din 3D: corectare cu mesaj si citire in metri (2026-11-14, alegere din planul etapei 5 + agenti, de confirmat de PO)

**Decizie: **La latime / inaltime / adancime, latime coloana si inaltime rand (si la piesele din catalog si la mobilier), o valoare in afara limitelor se corecteaza la limita cu mesaj („Minimul e 60 cm — am pus 60”), campul golit pastreaza valoarea veche cu „Am pastrat valoarea anterioara”, iar o valoare sub 10 scrisa cu virgula sau punct se citeste in metri („1,2” → 120 cm, „Am inteles 120 cm”). Ce scoate o regula geometrica revine cand regula nu mai e incalcata, doar in aceeasi sesiune a pasului (se pierde la reincarcare); motivul se afiseaza (inclusiv pentru polite, minim 10 cm intre ele; bara de haine doar la piesele care o pot avea).

**Rationale: **Pasii 1 si 5 ai planului b7 si alegerea marunta din plan („1,2” → 120 cm). Inlocuieste, pentru campurile de dimensiune, refuzul din D-E1-11.

**Impact: **`explainPieceCleanup`, `columnStepperLimits`, `DESK_TWO_PEDESTALS_MIN_W` (shared); `use-dimension-field.ts`. Numarul de sertare / polite ramane refuzat cu mesaj (D-E1-11). docs/03 4.1.

_Adusa la zi 2026-11-14, dupa revizuirea de cod: citirea in metri se face doar cand valoarea × 100 intra in limitele campului („8,5” la inaltimea randului ramane 8,5 cm si e corectat la minim; inaltimea randului are ca maxim inaltimea interioara a coloanei); pragurile din mesaje vin din constantele reale ale regulilor (de ex. a doua casetiera de la 127,1 cm); numerele de bare / polite / sertare micsorate de geometrie au si ele explicatie („Am lasat 2 sertare: …”); mesajele sunt anuntate cititoarelor de ecran. Fara buton „nu mai pastra” pentru intentie (de confirmat de PO)._

### D-E5-22. Detaliile lungimii aproximative (2026-11-13, aleasa de agenti, de confirmat de PO)

**Decizie: **Intre 0,1 si 50 m, cel mult doua zecimale. Campul apare pe ultimul ecran al camerei, doar cand fluxul are un pas de dimensiuni in metri liniari ascuns de proiectul propriu (piesele cu 3D nu il au). Valoarea se salveaza asa cum a dat-o clientul chiar daca exista si dimensiuni (atunci nu conteaza la cost).

**Rationale: **Limitele din sarcina; nu se pierde ce a scris clientul.

**Impact: **`APPROX_LENGTH_MIN_M` / `APPROX_LENGTH_MAX_M` (shared `mapping.ts`); DTO `@Min` / `@Max` / `maxDecimalPlaces: 2`.

_Inlocuita partial la 2026-11-14, dupa revizuirea de cod (constatarea mare M1 configurator): valoarea NU se mai pastreaza cand nu se aplica. Regula `approxLengthApplies(roomType, answers, version)` (shared `engine.ts`) = fluxul camerei are, cu raspunsurile de acum, un pas de dimensiuni in metri liniari SI lungimea derivata din dimensiuni e 0; altfel campul nu apare, formularul goleste valoarea (la schimbarea raspunsurilor, la copierea camerei, la incarcarea ciornei), interfata nu o trimite, serverul nu o salveaza si nu o pune in punctaj (si in previzualizarea din Admin, si in estimarea din piata). Campul nu apare nici cand dimensiunile ramase ascunse de „Am deja un proiect” dau deja o lungime (alegerea agentului, m10). Cel mult 2 zecimale: `APPROX_LENGTH_DECIMALS = 2` + `hasAtMostDecimals` (shared), mesaj `validation.approxLengthTooManyDecimals`, fara rotunjire pe tacute._

### D-E5-23. Cazuri de margine la livrare si etape (2026-11-13, aleasa de agenti, de confirmat de PO)

**Decizie: **O oferta acceptata fara `accepted_at` (date vechi) nu are prag (`earliestDeliveryAt = null`). `PUT .../stages/:stage` de la o firma fara oferta acceptata → 409 `EXECUTION_STAGE_NOT_EDITABLE` (nu 404). `autoCompleteAt = null` si cat un caz deschis opreste ceasul. Data finalizarii automate din dialogul de livrare = azi + zilele de finalizare automata (14), pentru ca serverul nu o are inainte de livrare. Insigna „Livrata” e scurtata la „Livrata — asteapta clientul”; textul complet e in celula de termen.

**Rationale: **Varianta cea mai putin restrictiva pentru date vechi; literal din contract la 409.

**Impact: **`fulfillment.service.ts`, `claim-completion-card.tsx`.

### D-E5-24. Bifarea etapelor nu intra in jurnalul de audit (2026-11-13, aleasa de agenti, de confirmat de PO)

**Decizie: **Fara `@Audit` pe `PUT .../stages/:stage`; randul pastreaza cine (`completed_by_user_id`) si cand (`completed_at`) a bifat; la debifare randul se sterge, deci istoricul debifarilor nu se pastreaza.

**Rationale: **Etapele sunt informative si nu misca bani sau stari.

**Impact: **`request_execution_stages`.

_Inlocuita la 2026-11-14 de D-E5-26: bifarea etapelor intra acum in jurnalul de audit._

### D-E5-25. Tinta comuna la login dupa o sesiune pierduta (2026-11-14, dupa revizuirea de cod — M1/M2 interfata cu cont; textul de confirmat de PO)

**Decizie: **Toate cele 20 de garzi ale paginilor cu cont si ascultatorul global folosesc aceeasi tinta (`useLoginRedirect`, `lib/use-login-redirect.ts`): `/login?redirect=<pagina curenta>` plus `&reason=expired` doar daca omul chiar avea o sesiune (ascultatorul a actionat sau pagina a pornit cu indiciul de sesiune). Fereastra de 5 s porneste doar dupa un redirect efectiv; un 401 primit dupa o reimprospatare reusita semnaleaza si el sesiunea pierduta. Pagina cererii la client si detaliul din piata au si plasa „401 + `me.isError` → login”. Textul de pe login ramane „Te-ai autentificat pe alt dispozitiv sau sesiunea a expirat. Intra din nou.” — presupune cauza (serverul nu o spune).

**Rationale: **Revizuirea: doua pagini puteau ramane pe „se incarca” la nesfarsit, iar garda veche ducea la login fara mesaj si fara intoarcere. Vizitatorului fara cont nu i se spune ca „sesiunea a expirat”.

**Impact: **Completeaza D-E5-17. `session-lost.ts` (`loginTarget`, `sessionLostTarget`, `wasSessionLost`), `use-auth.ts` (fanionul se goleste la login / logout).

### D-E5-26. O notificare pe etapa; bifarea in audit si cu limita (2026-11-14, dupa revizuirea de cod — m2/m3 server, m3 interfata)

**Decizie: **Cheia evenimentului e fixa, `execution.stage_updated:<requestId>:<stage>`, deci clientul primeste cel mult o notificare pe etapa (prima bifare; debifarea si re-bifarea nu anunta). Payload-ul are si `companyId` (numele firmei se pune la livrare), iar clopotelul arata „<Firma> a bifat etapa: <etapa>”. Ruta `PUT /company/requests/:id/stages/:stage` are `@Audit('EXECUTION_STAGE_UPDATED', 'request')` (jurnalul retine etapa, nu nume sau texte) si `@Throttle` 30 de apeluri pe minut.

**Rationale: **Bifari / debifari repetate trimiteau clientului notificari in serie; bifarea e o actiune a firmei vizibila clientului, deci intra in audit.

**Impact: **Inlocuieste D-E5-24 si completeaza D-E5-15. `fulfillment.service.ts`, `fulfillment.controller.ts`, `audit-snapshot.ts` (`stage` in `CODES`), `notification-bell.tsx` (`executionStageTitle`).

### D-E5-27. Verificarea zonei nu poate opri publicarea; limita pe ciorna (2026-11-14, dupa revizuirea de cod — m1/m5/m6 server; contorul si enumerarea de confirmat de PO)

**Decizie: **La publicare, acoperirea si lista adminilor se citesc inaintea tranzactiei; o eroare inseamna „nu se trimite nimic”, iar publicarea merge. Anuntul `request.no_coverage` merge doar la adminii activi (nestersi, neblocati, neanonimizati). Limita de 10 verificari pe minut din Sumar se tine pe ciorna (contor in memoria serverului, fereastra fixa de 60 s; peste ea `UNKNOWN`, fara geocodare); limita pe IP a rutei e 60/min, ca frana larga. O eroare a interogarii de acoperire da tot `UNKNOWN`. Ramane posibil sa afli daca o zona e acoperita intreband adrese diferite (urmare a a6-1).

**Rationale: **Pe productie `TRUSTED_CLIENT_IP_HEADER` nu e setat, deci limitele pe IP sunt comune tuturor; throttler-ul proiectului nu poate da o limita pe ciorna diferita de cea pe IP. Geocodarea foloseste deja `geocoding_cache`, deci aceeasi adresa nu se geocodeaza de doua ori.

**Impact: **Completeaza D-E5-12, D-E5-18, D-E5-19. Contorul se goleste la repornire si nu e comun intre instante (azi un singur slot activ).

### D-E5-28. Eticheta comuna „Uși glisante (culisante)” ramane (2026-11-14, constatarea mare M2 configurator, lasata PO)

**Decizie: **Cheia comuna `common.systems.GLISANTE` ramane redenumita, desi eticheta apare si la piese fara usi si pe cererile deja publicate; pretul din explicatie e cel de la dulap (+800–2.000 lei).

**Rationale: **Planul (c3, partea fara versiune noua) cerea redenumirea textului comun; rezolvarea completa (regula unica de deschidere, fara „Glisante” in lista comuna) vine la problema 27 (`c2`).

**Impact: **De confirmat de PO pana la problema 27. Completeaza D-E5-9, D-E5-20.

_Adusa la zi 2026-11-14 de D-E6-2 (etapa 6, problema 27): in versiunile noi ale formularului „Glisante” nu mai e in nicio lista de deschidere (usile glisante sunt tip de usi). Eticheta comuna ramane doar pe cererile si ciornele de pe versiunile vechi._

### D-E6-1. Deschiderea se intreaba doar la piesele cu usi sau sertare (2026-11-13, PO c2-1)

**Decizie: **Pasul de deschidere exista doar la piesele cu fronturi. Fiecare piesa are semnul „are fronturi”: da (pas obligatoriu), nu (fara pas: rafturi, cuier, rafturi de perete, masuta, oglinda, blat, pat fara sertare) sau poate (pas cu optiunea exclusiva „Fara usi sau sertare”: birou, biblioteca, masa de toaleta, banca de hol, banca de balcon, „alta piesa” din living, „Alta piesa”). Patul din dormitor are deschidere doar la depozitare cu sertare; dulapul doar la usi batante. Baia (lavoar, dulap cu oglinda, dulap inalt) si dressingul cu usi batante primesc pasul. La piesele ghidate cu 3D deschiderea vine doar din 3D (ecranul separat de la comoda TV, biblioteca si comoda dispare).

**Rationale: **Azi era obligatorie si la piese fara usi; clientul bifa ceva fals, iar firma platea credite pentru un sistem care nu exista.

**Impact: **Doar in versiunile noi (D-E6-15). Constructorul `flows/piece-finish.ts` (`FinishPieceDef.fronts` / `frontsIf`), `NO_FRONTS` in `flows/finish-sets.ts`; `piece3d/config.ts` `configHasFronts`. docs/03 4.1.

### D-E6-2. Lista unica de deschidere; usile glisante sunt tip de usi (2026-11-13, PO c2-2)

**Decizie: **Peste tot: Maner / Push (fara maner) / Nu stiu — vreau recomandarea firmei. La bucatarie in plus Gola (baza, suspendate, insula) si Aventos (suspendate). Precizarea PO (usi pe pistoane, in sus sau in jos, la anumite corpuri): optiunea „Rabatabila, pe pistoane (in sus sau in jos)” la corpurile suspendate ale bucatariei si la comoda TV din living si dormitor; la piesele ghidate (comoda TV, bufet, corp suspendat) e o bifa pe ecranul materialului (D-E6-17). „Glisante” iese din deschidere si devine tip de usi (dulap dormitor, dulap hol, dressing, dulap 3D).

**Rationale: **Patru liste diferite; „Glisante” amesteca usile culisante cu sertarele pe glisiere.

**Impact: **`openingOptions(kind, { pistons, noFronts })` cu `OpeningSetKind` = `GENERAL` / `KITCHEN_BASE` / `KITCHEN_WALL` / `KITCHEN_ISLAND`. Completeaza D-E5-9 si inchide D-E5-28 pentru versiunile noi. docs/03 4.1.

### D-E6-3. Mai multe feluri de deschidere pe o piesa (2026-11-13, PO c2-3)

**Decizie: **Clientul poate bifa mai multe feluri de deschidere (de ex. maner si push), ca azi; costul ia varianta cea mai scumpa. „Fara usi sau sertare” si „Nu stiu…” se aleg singure.

**Rationale: **Alegerea PO (altfel decat recomandarea „unul singur”): mai flexibil.

**Impact: **`SYSTEM` cu `pick: 'max'` neschimbat; capabilitate noua `ChoiceOption.exclusive` (D-E6-15). docs/03 4.5.

### D-E6-4. „Material pentru fronturi”; corpul e PAL standard (2026-11-13, PO c1-1)

**Decizie: **La corpuri o singura intrebare, „Material pentru fronturi (usi si sertare)”; subtitlul spune ca corpul e din PAL standard, iar firma vede in descrierea piesei „Corp: PAL standard”. Cine vrea alt corp scrie la „Altul” sau in detalii. Precizarea PO (cazuri rare in bai sau pe balcoane, integral din MDF): optiunea „Integral din MDF (corp si fronturi)” la piesele din baie, la banca si dulapul de balcon si la mobilierul de baie din catalog; se puncteaza ca MDF-ul de azi (D-E6-19).

**Rationale: **Firma nu stia daca „MDF vopsit” inseamna fronturi, corp sau tot; zero intrebari in plus.

**Impact: **Setul `BODY` din `materialSetOptions`; nota `BODY_NOTE`; `MDF_INTEGRAL` → `MDF` + `INTEGRAL_MDF_NOTE`. O singura coloana de material pe piesa (fara schimbare de schema). docs/03 4.1, docs/04 5.5.

### D-E6-5. Tapitatele nu mai au intrebare de material (2026-11-13, PO c1-2)

**Decizie: **Canapea, fotoliu, taburet: nicio intrebare de material; cadrul il decide firma. Piesa se salveaza cu `ALTUL` si nota „Cadru: îl alege firma”; pe fisa apare „Recomandarea firmei”.

**Rationale: **Un ecran mai putin; tapiteria se alege deja in 3D; costul ia punctaj mediu, ca la „Altul”.

**Impact: **`guided-pieces/catalog-v2.ts`. Cost +1 fata de PAL (D-E6-34). docs/03 4.5.

### D-E6-6. Seturi proprii la oglinda, masa si pat (2026-11-13, PO c1-3)

**Decizie: **Oglinda: rama (Fara rama / Rama din lemn / Rama din MDF vopsit / Rama metalica / Nu stiu…). Masa si patul: setul de lemn (D-E6-20). Fara pret pe metru liniar.

**Rationale: **Pretul „lei/ml” si lista de fronturi nu au sens la o rama sau la o masa.

**Impact: **Seturile `MIRROR` si `WOOD`; valorile se salveaza pe enum-ul `Material` existent (docs/04 5.5).

### D-E6-7. „Nu stiu — vreau recomandarea firmei” la material, deschidere si blat (2026-11-13, PO c7-1)

**Decizie: **Optiune comuna, fara text obligatoriu, in toate listele de material, de deschidere si la blat. Restul intrebarilor raman cum sunt. Fisa firmei arata „Recomandarea firmei” in locul etichetei „Altul” si „Deschidere: recomandarea firmei” (marcaj recalculat din raspunsuri, nu din text).

**Rationale: **Singura iesire de acest fel era la televizorul comodei TV; clientul alegea la intamplare.

**Impact: **Valoarea `FIRM_DECIDES` in raspunsuri; material → `ALTUL` + `FIRM_MATERIAL_NOTE` (oglinda / blat: nota lor), deschidere → `[]` + `FIRM_OPENING_NOTE`. `firmRecommendations(roomType, answers, version)` (shared) folosita de `room-spec-card.tsx`; `DerivedRoom.firmRecommendations` nu se salveaza.

### D-E6-8. Cat costa „decide firma” (2026-11-13, PO c7-2)

**Decizie: **La material ca „Altul” (2 puncte), la deschidere 0. La blatul bucatariei 0 (ca toate blaturile).

**Rationale: **Nu incurajeaza trisatul si nu pedepseste firma; nu cere setari noi.

**Impact: **Fara randuri noi la material / deschidere; un rand nou `KITCHEN_COUNTERTOP:FIRM_DECIDES` (D-E6-12). docs/03 4.5.

### D-E6-9. Materialul si deschiderea aceleiasi piese pe un singur ecran (2026-11-13, PO c14-1)

**Decizie: **Fiecare piesa are un ecran cu materialul si deschiderea (si, unde e cazul, intrebarea care o precede: tipul usilor la dulap, depozitarea la pat, cate noptiere), cel mult 3 intrebari pe ecran.

**Rationale: **Dormitorul cu toate piesele ajungea la 20 de ecrane; acum 10 (sau 8 cu raspunsul comun).

**Impact: **INLOCUIESTE hotararea PO din 2026-07-13 (material si deschidere pe ecrane separate, `docs/archive/12-feedback-po-formulare-sprints.md` S2) si inchide DECIZIE NECESARA nr. 1 din `docs/implementation/form-redesign-2026-11-10.md`, pentru versiunile noi; versiunile vechi raman cu doua ecrane pe piesa. Grupul de ecran `piece:<VALUE>` (acelasi id de intrebare, alt grup).

### D-E6-10. Intrebarea „Acelasi material si aceeasi deschidere pentru toate piesele?” (2026-11-13, PO c14-2)

**Decizie: **In camerele cu cel putin doua corpuri cu fronturi bifate, pe ecranul listei de piese, fara raspuns preselectat. „Da” → un singur ecran comun la final (material + deschidere), copiat pe fiecare piesa la salvare; „Nu” → cate un ecran pe piesa.

**Rationale: **La bucatarie exista deja o astfel de bifa; in celelalte camere fiecare piesa se intreba separat.

**Impact: **Pasii `sameFinishAll`, `materialAll`, `materialAllOther`, `systemsAll` (grupul `piece:ALL`); `buildFinishItems` copiaza raspunsul comun. Ce piese cuprinde: D-E6-26; debaraua fara: D-E6-32. Afisarea cu doua cartonase Da / Nu: D-E6-42.

### D-E6-11. „Am deja un proiect”: materialul si deschiderea raman obligatorii (2026-11-13, PO c14-3)

**Decizie: **In modul „Am deja un proiect” materialul si deschiderea raman obligatorii, cu „decide firma” printre optiuni. Regula din 2026-07-31 (doar dimensiunile si schitele se sar, CHANGELOG OWN_PROJECT) ramane valabila.

**Rationale: **Alegerea PO (altfel decat recomandarea „optionale”): firma primeste mereu un raspuns pe fisa.

**Impact: **Fara schimbare in `validateRoomAnswers`.

### D-E6-12. Blatul: „decide firma” la bucatarie, setul de blaturi la spalatorie si balcon (2026-11-13, PO c6-1 / c6-2 — partea cu versiune noua)

**Decizie: **Blatul bucatariei ramane obligatoriu si primeste „Nu stiu — vreau recomandarea firmei” (0 puncte). La spalatorie si balcon blatul are setul de blaturi: PAL postformat, HPL, HPL compact (rezistent la apa), cuart, lemn masiv, decide firma; fara „Recomandat”, fara deschidere.

**Rationale: **Clientul care nu stie are o iesire; la spalatorie / balcon setul de fronturi era nepotrivit pentru umezeala.

**Impact: **`kitchenCountertopOptionsV4()`, setul `WORKTOP`; rand nou `project_sizing_config` `KITCHEN_COUNTERTOP` / `FIRM_DECIDES` = 0 in `seed.ts` si in migrarea `20261114120000_kitchen_countertop_firm_decides` (`ON CONFLICT DO NOTHING`). Completeaza D-E1-10.

### D-E6-13. „Alta piesa”: dimensiuni in cm si listele dupa regula unica (2026-11-13, PO c10-1 — partea cu versiune noua)

**Decizie: **Fiecare rand are Latime / Inaltime / Adancime optionale, in cm; firma le vede in descrierea piesei. Materialul are „Nu stiu…”; deschiderea urmeaza regula unica (D-E6-29).

**Rationale: **Fara dimensiuni firma nu poate da pret (D-E5-1).

**Impact: **`PiecesStep.rowVersion: 2`, `pieceRowV2Schema` si `derivePieceRowsV2` (`questionnaire/pieces-row.ts`), `pieces.v2.ts`; `request_items` fara coloane noi. Completeaza D-E5-1.

### D-E6-14. Usile dulapului o singura data, si la hol (2026-11-13, PO c3-1 — partea cu versiune noua)

**Decizie: **La dulapul din dormitor „Ce usi are dulapul?” sta pe ecranul dulapului; deschiderea apare doar la batante; glisantele se salveaza direct GLISANTE. Aceeasi regula, ca intrebare noua, la dulapul de hol.

**Rationale: **D-E5-9.

**Impact: **`wardrobeDoorType` + `fixedSystems` in `bedroom.v3.ts` si `hallway.v2.ts` (chei noi `flows.HALLWAY.wardrobeDoorType.*`); un raspuns `systemsWardrobe` la glisante e refuzat (`validation.unknownAnswer`). Completeaza D-E5-9.

### D-E6-15. Versiune noua pentru toate cele 28 de fluxuri; cererile vechi raman pe a lor (2026-11-13, presupunerea planului etapei 6)

**Decizie: **Toate cele 28 de fluxuri au versiune noua (fiecare are o intrebare de material care primeste „decide firma”). Cererile publicate si ciornele in curs raman pe versiunea lor (se rezuma, se editeaza si costa la fel); doar camerele adaugate dupa lansare primesc versiunea noua (si intr-o cerere veche editata: cereri mixte, fiecare camera validata pe versiunea ei). Studio 3D pastreaza versiunea unei piese deja aduse. Nicio schimbare de schema; nicio valoare noua de enum.

**Rationale: **O optiune noua inseamna alta validare, deci alta versiune; versiunile vechi trebuie sa o refuze.

**Impact: **`FLOW_REGISTRY` cu versiunile vechi si noi; `CURRENT_FLOW_VERSION` comutat pe `ETAPA6_FLOW_VERSION` intr-un commit separat (D-E6-36); `FLOW_VERSIONS_BEFORE_ETAPA6` pentru testele de invarianta (instantaneele vechi byte-identice). Capabilitati noi in motor, toate optionale: `Condition` `{ not }` si `in` cu `atLeast`, `ChoiceOption.exclusive` (`validation.exclusiveOption`), `PiecesStep.rowVersion: 2`, `DerivedRoom.firmRecommendations`. `evalCondition` mutat in `questionnaire/condition.ts` (re-exportat din `engine.ts`, ca sa evite un import circular). Costul se schimba doar pentru cererile noi; firmele trebuie anuntate (docs/03 4.5). docs/04 5.5.

### D-E6-16. „Pe pistoane” se salveaza ca Aventos (2026-11-14, N1, aleasa de coordonator, de confirmat de PO)

**Decizie: **Optiunea „Rabatabila, pe pistoane” (`PISTONS`) se salveaza ca `AVENTOS` (3 puncte) cu nota „Uși rabatabile pe pistoane (în sus sau în jos)” in descriere; fisa arata „Aventos” langa nota.

**Rationale: **Acelasi fel de mecanism de ridicare; fara valoare noua de enum. Alternativa `BUTON_PRESIUNE` (1 punct) nu are sens.

**Impact: **`resolveOpening(values, { pistons })`, `PISTONS_NOTE`.

### D-E6-17. Pistoanele la piesele 3D sunt o bifa, nu o optiune in 3D (2026-11-14, N2, de confirmat de PO)

**Decizie: **Comoda TV ghidata, bufetul si corpul suspendat de catalog au pe ecranul materialului bifa „Unele usi se deschid in sus sau in jos, pe pistoane” (`liftUpDoors`) → AVENTOS + nota. Maner / push raman alegerea din 3D.

**Rationale: **Configuratorul 3D are doar Push / Maner; o valoare noua in 3D ar fi munca in 3D.

**Impact: **`liftUpDoorsStep()` in `guided-pieces/v4.ts`, folosit si de `catalog-v2.ts`.

### D-E6-18. Fara „decide firma” la deschiderea pieselor 3D (2026-11-14, N3, de confirmat de PO)

**Decizie: **La piesele ghidate cu 3D deschiderea vine doar din 3D (lista e acolo), fara „decide firma”. 3D fara maner ales = fara sistem, ca la versiunea veche (problema 43 `d2` „Push implicit” ramane a ei).

**Rationale: **O singura sursa (PO c2, pasul 5).

**Impact: **`frontStyleSystemsV4` in `guided-pieces/v4.ts`.

### D-E6-19. „Integral din MDF” se taxeaza ca MDF (2026-11-14, N4, de confirmat de PO)

**Decizie: **`MDF_INTEGRAL` se salveaza ca `MDF` (randul `MATERIAL:MDF` = 2 puncte) cu nota „Corp și fronturi din MDF”, fara nota „Corp: PAL standard”.

**Rationale: **PO: „se puncteaza ca MDF-ul de azi”; alternativa `MDF_VOPSIT` (3) ar fi mai scumpa.

**Impact: **Valoarea legacy `MDF` revine in date prin aceasta optiune (docs/04 5.5).

### D-E6-20. Continutul setului de lemn (2026-11-14, N5, de confirmat de PO)

**Decizie: **Masa si patul: Lemn masiv (`LEMN_MASIV`) / Furnir de lemn natural (`MDF_FURNIR`) / PAL cu decor lemn (`PAL`) / Nu stiu…; fara „Altul” (cine vrea altceva scrie in detalii / schita).

**Rationale: **Varianta mica; tine ecranul patului la cel mult 3 intrebari.

**Impact: **Setul `WOOD` (`WOOD_OPTION_VALUES`).

### D-E6-21. Pretul pe metru liniar ramane la piesele din placi (2026-11-14, N6, de confirmat de PO)

**Decizie: **Rafturile, cuierul, rafturile de perete, banca ghidata si rafturile debaralei au lista de placi (setul `PANEL`: ca la corpuri, fara „Integral din MDF”, fara nota de corp), cu pret pe metru liniar. Pretul dispare doar la lemn, oglinda si blat.

**Rationale: **Sunt tot mobilier din placi.

**Impact: **Pretul vine din optiuni (`priceHintKey`), fara steag nou pe pas.

### D-E6-22. Lista pieselor cu pistoane (2026-11-14, N7, de confirmat de PO)

**Decizie: **Exact lista PO: bucataria (suspendate), corpul suspendat, bufetul, comoda TV (din living, din dormitor si ghidata). Dulapul cu oglinda din baie nu are pistoane (candidat de intrebat).

**Rationale: **PO: „spune daca lista e alta”.

**Impact: **`pistons: true` in `living.v4.ts`, `bedroom.v3.ts`; `liftUpDoors` in `guided-pieces/v4.ts` (comoda TV) si `catalog-v2.ts` (bufet, corp suspendat).

### D-E6-23. Pistoanele la bucatarie doar la suspendate (2026-11-14, N8, de confirmat de PO)

**Decizie: **„Rabatabila, pe pistoane” apare doar la corpurile suspendate (unde e si Aventos), nu la baza si insula.

**Rationale: **Acolo se folosesc mecanismele de ridicare.

**Impact: **`KITCHEN_WALL` in `openingOptions`; `resolveOpening(v, { pistons: true })` doar pe suspendate in `kitchen.v4.ts`.

### D-E6-24. Dressingul deschis nu are intrebare de deschidere (2026-11-14, N9, de confirmat de PO)

**Decizie: **Dressing cu usi glisante → GLISANTE fara intrebare; cu usi batante → deschiderea pe ecranul materialului (fara „Fara usi sau sertare”); fara usi → fara sisteme si fara intrebare, chiar daca are sertare.

**Rationale: **Planul spune „dressingul cu usi batante”.

**Impact: **`dressing.v4.ts` (`openingSystems` pe `materialScreen`, `visibleIf` `doorType = HINGED`).

### D-E6-25. Patul din 3D nu are intrebare de deschidere (2026-11-14, N10, de confirmat de PO)

**Decizie: **Patul ghidat (3D) nu are deschidere, ca azi (3D-ul patului nu are manere); regula „doar la sertare” se aplica patului din dormitor.

**Rationale: **Varianta mica.

**Impact: **`guided-pieces/furniture-v4.ts` (`systems` mereu `[]` la pat, masa, banca).

### D-E6-26. Ce cuprinde intrebarea comuna (2026-11-14, N11, de confirmat de PO)

**Decizie: **Doar corpurile cu fronturi (setul `BODY`, fronturi da / poate). Patul, masuta, oglinda, rafturile, blatul isi pastreaza ecranul. Ecranul comun nu are pistoane (cine vrea pistoane la comoda TV raspunde „Nu”). „Fara usi sau sertare” apare pe ecranul comun doar daca exista o piesa comuna „poate” si nicio piesa „da” bifata (inclusiv dulapul, chiar daca usile lui sunt glisante). Intrebarea apare doar in fluxurile cu intrebare comuna si doar cu cel putin doua piese comune bifate.

**Rationale: **Seturile si regulile difera la celelalte piese.

**Impact: **`isCommonFinishPiece`, `pieceFinishSteps` (`systemsAll`).

### D-E6-27. Campul „Altul” nu se numara la „cel mult 3 intrebari” (2026-11-14, N12, de confirmat de PO)

**Decizie: **Campul text „Altul” (`*Other`) e completarea intrebarii de material: nu primeste numar in contorul ecranului si nu se numara la limita de 3.

**Rationale: **Fara asta dormitorul nu coboara sub 10 ecrane.

**Impact: **`room-flow-runner.tsx` (calculul numerotarii).

### D-E6-28. Bucataria ramane cu ecranul „Fronturi” pe zone (2026-11-14, N16, de confirmat de PO)

**Decizie: **Ecranul „Fronturi” al bucatariei ramane unul singur, cu pana la 9 intrebari, impartit vizual in zone: „Corpuri de baza / Corpuri suspendate / Insula” (aceleasi nume ca piesele de pe fisa firmei). Fara „materiale diferite”, materialul comun si bifa stau sus, iar zonele au doar deschiderea; cu bifa, ea ramane in zona „Corpuri de baza”, sub materialul de baza. Bucataria nu are intrebarea comuna (are deja bifa „materiale diferite pe zone”).

**Rationale: **Impartirea in 3 ecrane ar fi o alta versiune si mai multe ecrane. Zonele se fac din interfata (problema 53, pasul 1), pe id-uri de pas, deci merg pe v3 si pe v4.

**Impact: **`kitchen-front-zones.ts`, `room-flow-runner.tsx`; chei `flows.KITCHEN.v3.zones.{base,wall,island}`.

### D-E6-29. „Alta piesa”: deschiderea obligatorie, fara „Usi glisante” (2026-11-14, N13, de confirmat de PO)

**Decizie: **Pe randul v2 deschiderea e obligatorie: Maner / Push sau una dintre iesirile exclusive „Nu stiu — vreau recomandarea firmei” / „Fara usi sau sertare”. „Usi glisante” iese (regula unica); clientul o scrie in „Detalii”.

**Rationale: **Regula unica de deschidere, cu iesiri.

**Impact: **`pieceRowV2Schema` (`openingChoice`, `PIECE_ROW_V2_SYSTEMS`); mesaje `validation.minOneOption` / `optionInvalid` / `exclusiveOption`. Randurile v1 neschimbate.

### D-E6-30. „Alta piesa”: limitele dimensiunilor si costul (2026-11-14, N14, de confirmat de PO)

**Decizie: **Latime / inaltime / adancime: intregi 1–600 cm, doar in descrierea piesei („Dimensiuni: 120 × 80 × 40 cm (lățime × înălțime × adâncime)” sau doar cele date). Lungimea pentru cost ramane euristica v1 (1 m pe bucata, minim 0,5 m). „Detalii” are limita 1800 (loc pentru note in limita de 2000 a descrierii).

**Rationale: **Schimbarea costului tine de `d3` / `c5`.

**Impact: **`PIECE_ROW_DIM_MIN_CM`, `PIECE_ROW_DIM_MAX_CM`, `PIECE_ROW_DESCRIPTION_MAX`; `validation.dimensionOutOfRange`.

### D-E6-31. Materialul lipsa = „Altul” in versiunile noi (2026-11-14, N15, de confirmat de PO)

**Decizie: **Cand raspunsul de material lipseste (doar in previzualizarea ciornelor; la publicare pasul e obligatoriu), piesa e `ALTUL` peste tot in versiunile noi (inainte: „Altul” la piesele de catalog, PAL la celelalte, CP-30). Debaraua fara stil de depozitare ales are piesa de rezerva „Rafturi debara” cu `ALTUL` (inainte PAL).

**Rationale: **Un singur implicit.

**Impact: **`DEFAULT_MATERIAL_WHEN_MISSING = 'ALTUL'`.

### D-E6-32. Debaraua fara intrebarea comuna (2026-11-14, N17, de confirmat de PO)

**Decizie: **Debaraua are doar doua zone cu seturi diferite (rafturi = placi, fara deschidere; dulapuri = corpuri cu deschidere), deci nu are intrebarea comuna. Materialul si deschiderea dulapurilor stau pe ecranul lor (`piece:CABINETS`).

**Rationale: **Varianta mica.

**Impact: **`pantry.v3.ts` (`common: false`).

### D-E6-33. Insigna „Recomandarea firmei” se potriveste dupa numele piesei (2026-11-14, N18, de confirmat de PO)

**Decizie: **Fisa recalculeaza `firmRecommendations` din raspunsuri si pune insigna pe piesele cu acelasi nume (piesele din baza de date nu au ordine garantata). Doua piese cu acelasi nume in aceeasi camera o primesc amandoua. Insigna e ambra; „Fara usi sau sertare” nu primeste insigna (nu e o recomandare a firmei; nota e deja in descriere). Daca recalcularea esueaza, fisa arata ca azi.

**Rationale: **Fara coloana noua; acceptabil.

**Impact: **`room-spec-card.tsx`; chei `roomSpec.firmRecommendation`, `roomSpec.firmRecommendationOpening`.

### D-E6-34. Tapitatele costa cu 1 punct mai mult (2026-11-14, N19, de confirmat de PO)

**Decizie: **Canapea, fotoliu, taburet: `ALTUL` (2 puncte) + „Cadru: îl alege firma” + insigna „Recomandarea firmei”, deci +1 fata de PAL de azi.

**Rationale: **PO c1-2: „costul ia punctaj mediu, ca azi la „Altul””.

**Impact: **docs/03 4.5 (exemplul E: 7 → 8).

### D-E6-35. Holul: textul intrebarii despre usi (2026-11-14, N20, de confirmat de PO)

**Decizie: **Copie a textului din dormitor, cu chei proprii `flows.HALLWAY.wardrobeDoorType.*`; explicatia usilor glisante e adaptata la hol („alegerea fireasca intr-un hol ingust”).

**Rationale: **Varianta mica.

**Impact: **Doar texte; ilustratiile = pozele usilor de la dormitor.

### D-E6-36. Comutarea pe versiunile noi intr-un commit separat; lansarea = PO (2026-11-14, N21, de confirmat de PO)

**Decizie: **`CURRENT_FLOW_VERSION` trece pe versiunile noi intr-un commit separat al coordonatorului; lansarea pe productie o face PO, cu anunt catre firme (costul se schimba la cererile noi; doua cereri asemanatoare pot costa diferit o vreme).

**Rationale: **Comutarea e reversibila dintr-o linie pe tip de camera; fluxurile noi raman in registru.

**Impact: **`flows/index.ts`. La intoarcerea pe codul dinainte de etapa 6, camerele salvate pe versiunile noi nu se mai pot publica / edita (`CONFIGURATOR_FLOW_VERSION_UNSUPPORTED`).

_Facuta 2026-11-14 (valul 3): `CURRENT_FLOW_VERSION` e pe versiunile noi pentru toate cele 28 de tipuri; instantanee noi `score-v6.json` / `firm-text-v6.json`, cele vechi byte-identice; testul de cost `apps/backend/src/modules/sizing/score-v6.spec.ts` confirma exemplele A–E. Lansarea ramane la PO._

### D-E6-37. Titlurile pe piesa (2026-11-14, aleasa de agenti, de confirmat de PO)

**Decizie: **Fiecare piesa are titlul ei (altfel rezumatul ar repeta acelasi titlu): „Material pentru fronturi — <piesa>” la corpuri, „Material — <piesa>” la lemn, placi si blat, „Rama oglinzii” la oglinda. La bucatarie titlul nou „Material pentru fronturi (usi si sertare)” e doar pe corpurile de baza; suspendatele si insula isi pastreaza titlul pe zona (toate trei primesc subtitlul comun). Deschiderea are titlu nou doar la baie si la dressing („Cum se deschid usile dressingului?”); in rest cheile existente („Deschidere pentru …”). Dressingul are subtitlu propriu: „Corpul se face din PAL standard. La dressingul fara usi, materialul ales e pentru tot dressingul.” Titlurile pieselor ghidate spun „Material pentru fronturile …” si la biblioteca / birou, care pot ramane fara fronturi.

**Rationale: **Abaterile A1, A2 (e6-kd), titlurile alese de e6-rooms-a / e6-rooms-b, P4 (e6-guided).

**Impact: **Chei `flows.<ROOM>.v<N>.<materialStepId>.title`, `flows.BATHROOM.v3.systems*.title`, `flows.DRESSING.v4.material.{title,subtitle}`, `flows.DRESSING.v4.openingSystems.title`, `flows.PIECE_*.v4.material.title`, `flows.PIECE_*.v2.material.title`.

_Adusa la zi 2026-11-14 de D-E6-45: titlul dressingului e acum neutru, „Material — dressing”, iar subtitlul: „Cu uși: materialul e pentru uși și sertare, corpul se face din PAL standard. Fără uși: materialul e pentru tot dressingul.”_

### D-E6-38. Cand apare nota „Corp: PAL standard” (2026-11-14, aleasa de agenti, de confirmat de PO)

**Decizie: **Nota apare la corpurile cu fronturi (da sau poate), si la „Altul” (inaintea notei „Material dorit: …”). Nu apare la „Integral din MDF”, la „decide firma”, cand lipseste raspunsul, la „Alta piesa” (randul v2) si la piesele 3D fara fronturi (biblioteca deschisa, hol cu pantofar deschis — acolo materialul e al intregii piese). La dressing apare doar la usi glisante sau batante; in descrierea dressingului notele vin dupa textul existent (interior, LED).

**Rationale: **Abaterile D5 (e6-found), A3, A4 (e6-kd), P1 (e6-guided); proiectul era ambiguu la „Altul”.

**Impact: **`buildFinishItems`, `kitchen.v4.ts`, `dressing.v4.ts`, `guided-pieces/v4.ts`.

_Adusa la zi 2026-11-14 de D-E6-41: nota nu mai apare nici la o piesa aleasa „Fara usi sau sertare” (pe ecranul piesei sau pe cel comun)._

### D-E6-39. Pistoane si maner la piesele 3D fara fronturi (2026-11-14, aleasa de agenti, de confirmat de PO — al doilea punct de reparat sau de acceptat)

**Decizie: **Bifa de pistoane da AVENTOS chiar daca piesa 3D nu are fronturi (proiectul, literal). La bufetul / corpul suspendat de catalog manerul din 3D (`frontStyle`) se ia ca la versiunea veche, fara verificarea `configHasFronts`, deci un bufet complet deschis poate primi Maner; corpurile ghidate (v4) verifica fronturile.

**Rationale: **Abaterile P2, P3 (e6-guided): „ca la v1”. Neconcordanta intre corpurile ghidate si catalog.

**Impact: **`guided-pieces/v4.ts`, `catalog-v2.ts`. De semnalat si: `describePieceConfig` (piece3d, inghetat) scrie „fronturi cu maner” si la piese fara fronturi.

_Inlocuita la 2026-11-14, dupa revizuirea de cod (m2 / m3 fluxuri): o piesa 3D fara fronturi (`configHasFronts` fals) nu primeste nici maner / push din `frontStyle`, nici AVENTOS si nota de pistoane din bifa `liftUpDoors` — atat corpurile ghidate v4 (comoda TV), cat si bufetul / corpul suspendat de catalog v2 (`finishPieceItem`, `catalog-v2.ts`). Bufetul complet deschis ramane cu `systems: []`, fara puncte de sistem. Textul „fronturi cu maner” din descrierea 3D ramane (D-E6-46)._

### D-E6-40. Alegeri marunte ale agentilor (2026-11-14, de confirmat de PO)

**Decizie: **(1) La pat, masa si banca ghidate fluxul vechi primeste raspunsurile fara material, ca „Material dorit” sa nu apara de doua ori. (2) Un pas care precede piesa (tipul usilor, depozitarea, cate noptiere) fara conditie proprie apare doar cand piesa e bifata. (3) Randul „Alta piesa” v2: un camp de dimensiune golit dispare din raspuns; cel mult 4 cifre; valorile din afara 1–600 raman in raspuns ca sa le refuze validarea. (4) Pe „Alta piesa” v1 randul nu e strict: chei in plus (de ex. `widthCm`) trec validarea si raman in raspunsurile salvate, dar sunt ignorate la derivare (asa era si inainte).

**Rationale: **Rapoartele e6-guided (P5), e6-found (D7, D8), e6-ui, e6-kd / e6-seed.

**Impact: **Fara efect pe cost.

_Punctul (3) inlocuit la 2026-11-14 de D-E6-43: valorile cu zecimale sau litere raman in camp si blocheaza pasul._

### D-E6-41. Fara „Corp: PAL standard” la piesele alese „Fara usi sau sertare” (2026-11-14, dupa revizuirea de cod — M1 fluxuri; de confirmat de PO)

**Decizie: **Cand deschiderea unei piese se rezolva la „Fara usi sau sertare” (pe ecranul piesei sau pe ecranul comun), descrierea nu mai primeste „Corp: PAL standard”; ramane doar „Fără uși sau sertare” (plus „Material dorit: …” la „Altul”). Materialul ales ramane cel salvat si punctat.

**Rationale: **Firma citea „corp din PAL, fara fronturi, material MDF vopsit” si nu intelegea pe ce se pune materialul. Acum regula e aceeasi ca la piesele 3D fara fronturi (D-E6-38). Schimba randul „banca Fara usi sau sertare” din tabelul proiectului (§6.1).

**Impact: **`flows/piece-finish.ts` (`buildFinishItems`: nota corpului doar fara `NO_FRONTS_NOTE`); teste in `piece-finish.test.ts`, `rooms-a.v6.test.ts`, `rooms-b.v6.test.ts`. Completeaza D-E6-38.

### D-E6-42. Intrebarile da / nu obligatorii de pe un ecran cu alte intrebari au doua cartonase (2026-11-14, dupa revizuirea de cod — M1 interfata; de confirmat de PO)

**Decizie: **O intrebare da / nu obligatorie aflata pe acelasi ecran cu alte intrebari se arata ca doua cartonase, „Da” si „Nu”, fara nimic ales; „Nu” se poate alege direct. Se aplica la „Acelasi material si aceeasi deschidere pentru toate piesele?” (cele 7 fluxuri cu intrebare comuna) si la „Pat tapitat?” din dormitorul nou. Bifele optionale de pe acelasi ecran (insula, LED, pistoane) raman un singur cartonas.

**Rationale: **Inainte aparea doar cartonasul „Da”; „Nu” se obtinea doar apasand de doua ori, iar starea „Nu” arata ca „neatins” (PO c14-2 cerea Da / Nu fara raspuns preselectat).

**Impact: **`step-renderer.tsx` (grup cu `aria-label` = titlul intrebarii, `aria-pressed`); nicio versiune veche nu are o asemenea intrebare. Completeaza D-E6-10.

### D-E6-43. „Alta piesa”: dimensiunile cu zecimale sau litere blocheaza pasul (2026-11-14, dupa revizuirea de cod — m1 interfata; hotararea coordonatorului, de confirmat de PO)

**Decizie: **Campurile in cm accepta doar numere intregi. Un text ca „12,5”, „60.5” sau cu litere ramane in camp, cu eroarea „Scrie un număr întreg de centimetri.”, si blocheaza „Continua”; nu se rotunjeste si nu se lipesc cifrele. Un intreg se salveaza ca numar; campul golit scoate dimensiunea.

**Rationale: **Inainte virgula disparea pe tacute („12,5” devenea 125 cm in descrierea pentru firma).

**Impact: **`step-renderer.tsx` (textul gresit se salveaza ca text, pe care `pieceRowV2Schema` il respinge cu `validation.dimensionOutOfRange`; serverul il respinge la fel); cheia `Configurator.pieces.errors.wholeCm`. Inlocuieste punctul (3) din D-E6-40.

### D-E6-44. „Alta piesa”: erorile langa camp, tinte de atingere mai mari (2026-11-14, dupa revizuirea de cod — m2 / m6 interfata)

**Decizie: **Dupa un „Continua” respins, fiecare rand gresit are chenar rosu si eroarea langa campul ei (nume, deschidere sub „Cum se deschide”, dimensiune, material, cantitate, detalii); eroarea generala de sus apare doar pentru erori de pas. Un rand nou nu arata erori inainte de „Continua”. Etichetele bifelor au cel putin 44 px inaltime, iar „Sterge” e scos din grupul „Cum se deschide”.

**Rationale: **Deschiderea a devenit obligatorie pe rand (D-E6-29), deci eroarea apare mai des; clientul nu stia ce rand sa repare.

**Impact: **`step-renderer.tsx` (`PieceRowsV2`, erorile din `pieceRowV2Schema`); chei `Configurator.pieces.errors.{name,opening,wholeCm}`.

### D-E6-45. Texte aliniate dupa revizuire (2026-11-14, dupa revizuirea de cod — m4 interfata, m3 interfata)

**Decizie: **(1) La piesele cu „Integral din MDF” (si pe ecranul comun cand o piesa comuna il are) subtitlul de material nu mai spune ca piesa e din PAL: „Pentru uși și sertare. De obicei corpul se face din PAL standard; dacă vrei și corpul din MDF, alege „Integral din MDF”.” (2) Descrierea optiunii „Fara usi sau sertare”: „Piesa nu are nici uși, nici sertare.” (3) Titlul dressingului: „Material — dressing” (D-E6-37). (4) Titlurile de zona ale bucatariei apar doar pe ecranul unic „Fronturi” (v3 / v4), nu si pe ecranul de deschidere al bucatariei v2.

**Rationale: **Textele contraziceau optiunile de pe acelasi ecran; zona aparea pe o versiune veche, nedeclarat.

**Impact: **Cheia noua `common.finish.frontMaterial.subtitleIntegral` (`frontMaterialSubtitleKey`, `finish-sets.ts`; folosita de constructor si de lavoarul de catalog); `common.finish.opening.NO_FRONTS.description`; `flows.DRESSING.v4.material.title`; `kitchen-front-zones.ts` (`isKitchenFrontsScreen` cere si `separateFrontMaterials`).

### D-E6-46. Lasate asa dupa revizuire (2026-11-14, constatari ale revizuirii de cod; de confirmat de PO)

**Decizie: **(1) Descrierea din 3D scrie „fronturi cu maner” si la o piesa fara fronturi (`describePieceConfig`, cod inghetat, comun cu versiunile vechi; sistemele si costul sunt corecte). (2) Pe ecranul comun o banca (sau alta piesa „poate”) nu poate fi „Fara usi sau sertare” cand e bifat si un corp care are sigur usi: primeste deschiderea celorlalte (de ex. Maner, +1 punct); iesirea e raspunsul „Nu”. (3) Daca dupa „Da” lista scade sub 2 piese comune, raspunsul comun dispare si clientul raspunde din nou pe piesa ramasa (nimic gresit nu se salveaza).

**Rationale: **(1) Fisierul e inghetat; filtrul ar trebui pus separat in fluxurile noi. (2) E regula D-E6-26. (3) Impact mic; ar cere copierea raspunsului in interfata.

**Impact: **Constatarile m4, m6, m1 ale revizorului de fluxuri. Completeaza D-E6-26, D-E6-39.

### D-E7-1. Firma vede suma estimata de client inainte de preluare (2026-11-13, PO a7-1)

**Decizie: **Da, firma vede suma estimata (nu e data de contact) inainte sa plateasca preluarea; panoul de preluare spune de unde vine costul: „Costul vine din bugetul minim estimat de client (X lei; 1 credit = Y lei)”.

**Rationale: **Firma decide mai bine daca merita creditele; clientul nu pierde nimic personal. Costul in credite se calculeaza chiar din aceasta suma (4.8).

**Impact: **Suma era deja livrata la b11 (etapa 3). Randul nou: `claim-panel-notes.tsx`; `FirmRulesDto…claimCost.creditValueRon` (shared `legal.ts`, `LegalService`). docs/03 4.8.

### D-E7-2. Lista de tari a adresei ramane (2026-11-13, PO b12-1)

**Decizie: **Adresa de montaj poate fi in oricare din cele 23 de tari de azi; nu se reduce la Romania. Cum ajunge la firme o cerere din alta tara se hotaraste la intrebarea g0-12 (deschisa, neinceputa in etapa 7).

**Rationale: **Raspunsul PO: „exista firme care lucreaza cu clienti si din alte tari, si invers clienti care cauta firme romanesti pentru un montaj in afara tarii”.

**Impact: **`details-step.tsx` neschimbat la lista; tara apare la afisare doar cand nu e Romania (`formatDisplayAddress`). docs/04 `requests.country`.

### D-E7-3. Fila „Ciorne” in „Cererile mele” (2026-11-13, PO d5-1)

**Decizie: **„Cererile mele” are o fila „Ciorne” cu „Continua” si „Sterge”, doar pentru ciornele legate de cont.

**Rationale: **Clientul isi reia ciorna de pe orice dispozitiv; pana acum singurul loc era dialogul „Ai o cerere inceputa” din acelasi browser.

**Impact: **`GET /requests/my-drafts`, `POST /requests/:id/draft-token` (docs/04); `my-drafts-list.tsx`, `use-requests.ts` (`useMyDrafts`, `useContinueDraft`). Detalii: D-E7-11, D-E7-12.

### D-E7-4. Imaginea 3D a piesei e vizibila clientului (2026-11-13, PO d4-1)

**Decizie: **Clientul vede imaginea 3D a piesei ca miniatura in Sumar si pe pagina cererii — exact ce primesc firmele. Inlocuieste partea „invizibil pentru client” din D-3D-4 (`archive/10-tylko-3d-configurator-sprints.md`); imaginea ramane automata.

**Rationale: **Clientul vede ce primesc firmele; imaginea nu se mai pierde in tacere (urca pe ciorna, nu la publicare).

**Impact: **`review-room-card.tsx`, `snapshot3d-sync.tsx`, `piece3d/snapshot3d-renderer.tsx`, `stores/snapshot3d.ts`, `configurator-store.ts`; pagina cererii foloseste `RoomSpecCard` cu atasamentele (audience `client`). Detalii: D-E7-14. docs/03 4.17 (nota imaginii 3D).

### D-E7-5. Clientul e anuntat cand o firma renunta (2026-11-13, alegere marunta din plan, fara PO — se poate schimba)

**Decizie: **Cand o firma renunta la preluare (voluntar, motiv validat automat sau retragere aprobata de admin), clientul primeste clopotel + e-mail „O firma a renuntat; cererea e din nou disponibila pentru alte firme”, o singura data pe preluare, fara numele firmei. Inchiderile automate (termen depasit, neatribuire) nu trimit mesajul.

**Rationale: **Clientul afla imediat ca cererea e din nou deschisa; fara mesaje in rafala la expirari.

**Impact: **Eveniment nou `request.company_withdrew` (cheie outbox pe slot), `withdrawals.service.ts` (`notifyClientCompanyWithdrew`), `notification-emails.service.ts`, `notification-bell.tsx` (link spre pagina cererii), `use-socket.ts`. docs/02 3.5, docs/03 4.15.

### D-E7-6. Cod propriu pentru preluarea interzisa rolului (2026-11-14, pasii planului etapei 7 — a7)

**Decizie: **Angajatul fara acces complet (`EMPLOYEE_MANAGED`, fara `CLAIMS_CREATE`) primeste 403 `CLAIM_ROLE_NOT_ALLOWED` la preluare, nu `FORBIDDEN`; in interfata butonul e dezactivat, cu „Preluarea o face proprietarul, un manager sau un angajat cu acces complet”. Permisiunea `CLAIMS_CREATE` exista deja (OWNER, MANAGER, EMPLOYEE_TRUSTED — D-E1-4).

**Rationale: **`FORBIDDEN` ajungea la om ca mesajul despre atribuire („Doar proprietarul sau un manager poate atribui preluarea.”).

**Impact: **`claims.service.ts`, shared `error-codes.ts`, `marketplace/[id]/page.tsx`, texte RO/EN. docs/ERROR_CODES.md.

### D-E7-7. Garda comuna `useRequireAuth(rol)`; rol gresit = ecran, nu redirect tacut (2026-11-14, pasii planului f4 + agent; butonul „Intra cu alt cont” de confirmat de PO)

**Decizie: **Toate paginile cu cont folosesc `useRequireAuth(rol?)` (`lib/require-auth.tsx`; stari `loading` / `ok` / `wrongRole`): fara sesiune → `/login?redirect=<cale + query>` (prin `safeRedirect`, D-E2-7; cu `reason=expired` la sesiunea pierduta, D-E5-25); rol gresit → `RoleOnlyScreen` „Pagina e doar pentru clienti / firme / administratori”, cu „Mergi la Panou” si „Intra cu alt cont” (deconectare, apoi login cu intoarcere pe aceeasi pagina). Pe detaliu 403/404 → „Cererea nu exista sau nu e a ta” / „Preluarea nu exista sau nu e a firmei tale”; alta eroare → „Reincearca”.

**Rationale: **Fiecare pagina isi facea singura verificarea, fara adresa de intoarcere; unele nu verificau deloc si aratau „Nu am putut incarca datele”. Butonul „Intra cu alt cont” a fost adaugat de agent (planul cerea doar butonul spre Panou).

**Impact: **Paginile `marketplace`, `marketplace/claims`, `marketplace/claims/[claimSlotId]`, `marketplace/[id]`, `requests/[id]`, `requests/[id]/offers`, `admin/{page, companies, disputes, inspiration, payments, requests, requests/[id], withdrawals}`, `marketplace/{messages, wallet}`, `company`. Regulile mai fine decat rolul raman (cumpararea din portofel `BILLING_MANAGE`, contoarele adminului, conversatia echipei). docs/02 3.6.

### D-E7-8. „Cine sunt eu” nu se reia singur dupa o eroare; pagina cu cont nu monteaza componente cu cont cat el nu e gata (2026-11-14, reparatia defectului D1 din verificarea etapelor 4–6)

**Decizie: **`useMe` are `retryOnMount: false`: dupa un `/auth/me` esuat, interogarea se reface doar explicit (login, logout, semnalul de sesiune pierduta, socketul, refetch). O pagina cu cont arata scheletul cat „cine sunt eu” e in incarcare SAU in eroare (pana la redirect) si nu monteaza componente care cer cont (de ex. `SubscriptionStatusNotice`). Ascultatorul de sesiune pierduta (`resetQueries`) ramane: reia o singura data interogarile active, pentru formularul public.

**Rationale: **Pe „Piata” si „Preluari”, montarea mesajului de abonament relua `/auth/me` → „pending” → scheletul il demonta → eroare → il monta iar: mii de cereri, garda de login rechemata la fiecare ciclu. `resetQueries` nu era cauza.

**Impact: **`hooks/use-auth.ts`, `marketplace/page.tsx`, `marketplace/claims/page.tsx`; test `session-lost-loop.test.tsx`. docs/02 3.6.

### D-E7-9. Blocul si apartamentul intr-un camp separat (2026-11-14, aleasa de agent, de confirmat de PO)

**Decizie: **„Bloc, scara, apartament” se salveaza in coloana proprie `requests.address_details` (max 100), nu lipit la `address_text`; pasul planului „se adauga la adresa salvata” se aplica la afisare. Regula de acces e a strazii (doar cu acces la contacte). Nu se trimite la geocodare si nu intra in audit.

**Rationale: **Asa supravietuieste editarii si alegerii unei sugestii, iar geocodarea primeste adresa curata. Planul nu prevedea coloana; migrarea a fost planificata in contractul etapei.

**Impact: **Migrarea `20261114140000_request_address_details`; DTO-uri, `requests.service.ts`, `quotes.service.ts` (fisa de lucru), shared `request.schemas.ts` / `quote.schemas.ts`, `address-autocomplete.tsx`, `details-step.tsx`, `review-step.tsx`, `configurator-wizard.tsx`. docs/04, docs/03 4.2, docs/02 3.8.

### D-E7-10. Mutarea fragmentelor de adresa si regula dublurilor la afisare (2026-11-14, aleasa de agent, de confirmat de PO)

**Decizie: **(1) Fragmentele „bl. / sc. / ap. / et. / interfon” tastate in adresa trec singure in campul nou la alegerea unei sugestii, doar daca acesta e gol. (2) La afisare (`formatDisplayAddress`) orasul se sare doar cand e egal cu judetul sau apare in adresa ca segment intreg intre virgule („Strada Cluj 3, Cluj” ramane intreg); tara apare doar cand nu e Romania, cu numele ei in limba aplicatiei. (3) „Completeaza orasul.” (`cityRequired`) doar la oras; judetul si adresa goale raman la b9.

**Rationale: **Sa nu se suprascrie ce a scris clientul; sa nu se taie nume de strazi care contin numele orasului.

**Impact: **`address-autocomplete.tsx`, shared `address-format.ts`, `use-display-address.ts`.

### D-E7-11. „Continua” pe o ciorna emite un acces nou (2026-11-14, aleasa de agent, de confirmat de PO)

**Decizie: **„Continua” din fila „Ciorne” cere `POST /requests/:id/draft-token`, care emite un token nou (tokenul ciornei e pastrat doar ca hash, deci cel vechi nu se poate reda). Browserul vechi nu mai deschide ciorna din tokenul lui: acolo formularul porneste o ciorna noua, iar ciorna ramane in lista contului.

**Rationale: **Singurul mod de a deschide ciorna pe alt dispozitiv fara a pastra tokenul in clar.

**Impact: **`requests.service.ts` (`reissueDraftTokenForClient`, scriere conditionata pe DRAFT; altfel 400 `REQUEST_NOT_EDITABLE`), `requests.controller.ts`.

_Adusa la zi 2026-11-14 de D-E7-26: browserul vechi nu mai porneste o ciorna noua; arata „Ciorna a fost continuata pe alt dispozitiv…” si opreste salvarile._

### D-E7-12. Fila „Ciorne” ascunde ciornele fara nicio camera (2026-11-14, aleasa de agent, de confirmat de PO)

**Decizie: **Lista arata doar ciornele legate de cont care au macar o camera in starea formularului; ciornele create din oficiu la deschiderea formularului nu apar.

**Rationale: **N-au nimic de continuat; ar umple lista.

**Impact: **`requests.service.ts` (`listDraftsForClient`), `draft-list.ts` (`draftRoomTypes`, `draftCity`).

### D-E7-13. Istoricul „O firma a avut acces la datele tale pana pe …” (2026-11-14, aleasa de agent, de confirmat de PO)

**Decizie: **Cardul „Cine vede cererea” arata, fara numele firmei, fiecare preluare inchisa in care firma vedea deja contactele in clipa inchiderii (inclusiv firmele neselectate dupa acceptare), evaluata cu aceeasi functie ca fisa de lucru si cu politica de dezvaluire de azi; data = `claim_slots.withdrawn_at`, altfel `updated_at` (dupa revizuire, m2 server).

_Limitare lasata PO dupa revizuire (m1 server): daca adminul schimba `claim_contact_reveal_policy` (`ON_CLAIM` ↔ `AFTER_GRACE`), istoricul preluarilor inchise inainte poate fi inexact (o firma care a vazut datele lipseste, sau una care nu le-a vazut apare). Reparatia sigura = o coloana noua pe slot cu momentul din care firma a putut vedea datele — DECIZIE NECESARA PO._

**Rationale: **Clientul afla ca o firma i-a vazut datele, chiar daca acum nu le mai are; inainte vedea „Nicio firma inca”.

**Impact: **`RequestVisibilityDto.pastContactAccess`, `requests.service.ts` (`getVisibilityForClient`), `request-visibility-card.tsx`.

### D-E7-14. Cand urca imaginea 3D si cand pleaca (2026-11-14, aleasa de agent, de confirmat de PO)

**Decizie: **(1) Imaginea urca pe ciorna la iesirea de pe ecranul 3D si la ~2,5 s dupa ultima schimbare, prin incarcarea existenta de atasamente (presign → confirm), fara server nou; fisierul vechi se sterge la inlocuire (daca stergerea esueaza, se sterge inainte de publicare). (2) `roomInstances[].snapshot3dKey` tine minte configuratia; o imagine cu alta cheie e „mai veche” si nu pleaca la publicare (se scoate din raspunsuri, fisierul se sterge). (3) La Sumar, imaginea lipsa / veche se deseneaza ascuns, piesa cu piesa (1,5 s + incercari la 0,5 s, cel mult ~7 s; peste 15 s = esec); un PNG sub ~8.000 de caractere = „doar fundal” = esec; esecul se spune pe card, publicarea merge. (4) La editarea unei cereri publicate nimic nu urca inainte de „Salveaza” (abatere mica de la pasul 1, doar la editare); imaginea veche se sterge dupa salvare.

**Rationale: **Imaginea nu se mai pierde la reincarcare; firmele nu vad un fisier nou pe o cerere nesalvata; o imagine veche nu mai pleaca dupa o publicare esuata.

**Impact: **Fara migrare (camp optional in starea ciornei). Ramane nereparat (bug mai vechi): `copyRoomAnswers` pierde referintele la fisierele camerei tinta.

### D-E7-15. Limitele conversatiei aratate pe ecran (2026-11-14, pasii planului g3 + agent; contorul de confirmat de PO)

**Decizie: **Contorul „n / 5.000” apare de la 4.000 de caractere (80% din limita), nu tot timpul; limita se numara pe textul fara spatiile de la capete (ca pe server); campul nu are `maxLength` (un text lipit nu se taie, primeste explicatia). `MESSAGE_MAX_LENGTH = 5000` e o constanta locala in `chat-panel.tsx`, fixata de un test pe server (`@MaxLength(5000)`). Selectorul de fisiere foloseste `ATTACHMENT_ACCEPT` si `checkAttachmentFile` din formularul de cerere.

**Rationale: **Contorul tot timpul ar fi zgomot; taierea in tacere ar pierde text.

**Impact: **`chat-panel.tsx`, `chat/dto/chat.dto.spec.ts`. docs/03 4.14.

### D-E7-16. Comanda tine minte cand proforma a plecat pe e-mail (2026-11-14, ceruta de pasul 3 al g4; migrarea aprobata de coordonator, de confirmat de PO)

**Decizie: **Coloana noua `mock_billing_orders.proforma_emailed_at` (TIMESTAMPTZ, NULL) se scrie o singura data, dupa ce un e-mail de transfer a plecat cu proforma atasata. Portofelul spune „ti-am trimis proforma” doar cand e completata; altfel „Factura proforma o poti descarca oricand de aici.” (text schimbat dupa revizuire, m11 interfata: nu mai pomeneste e-mailul, deci e corect si la comenzile vechi). Marcajul doar pentru e-mailul catre OWNER / MANAGER: D-E7-23. Un esec la scrierea marcajului nu retrimite e-mailul.

**Rationale: **E-mailul pleaca si fara proforma (randare esuata, comanda de test, date fiscale neconfigurate), iar textul o promitea mereu. Agentul s-a oprit la migrare (contractul etapei); coordonatorul a aprobat-o.

**Impact: **Migrarea `20261114150000_billing_order_proforma_emailed_at`; `billing-documents.service.ts` (`markProformaEmailed`), `notification-emails.service.ts`, `payments.service.ts`, `BillingOrderDto.proformaEmailedAt`, `bank-transfer-panel.tsx`.

### D-E7-17. PDF-urile: eroare clara, alerta adminilor, browser local doar in dezvoltare (2026-11-14, pasii planului g4 + agent)

**Decizie: **(1) Rutele PDF ale ofertei pun tipul si numele fisierului doar pe raspunsul reusit (`quotePdfFile`, ca la factura); orice randare esuata (oferta, proforma, factura) raspunde 503 `DOCUMENT_RENDER_FAILED` (JSON). (2) „Descarca PDF” la oferta descarca prin aplicatie si arata mesajul la eroare. (3) Randarea esuata scrie un avertisment in jurnal si clopotelul `documents.pdf_failed` catre adminii activi, o data pe zi (cheia are data zilei, Europe/Bucharest), fara e-mail. (4) Daca Chrome-ul versiunii puppeteer lipseste, doar in afara productiei si fara `PUPPETEER_EXECUTABLE_PATH` se foloseste un Chrome / Edge instalat; pe productie nu se ghiceste nimic (`Dockerfile.app` neschimbat).

**Rationale: **Cauza locala: puppeteer 25.1.0 cauta Chrome 149.0.7827.22, iar in `~/.cache/puppeteer` era doar 156.0.8078.47 — orice PDF dadea 500, iar ruta ofertei trimitea eroarea ca „PDF” stricat.

**Impact: **Nou `billing/pdf-browser.ts`; `quote-pdf.service.ts`, `invoice-pdf.service.ts`, `quotes.controller.ts`, `offer-pdf-button.tsx`, `notification-bell.tsx`, `use-socket.ts`. Pe productie: cele doua butoane de apasat o data dupa lansare (presupunerea etapei).

### D-E7-18. Dialogul de retragere a ofertei: termenul de pe fisa, penalizarea la conditional (2026-11-14, pasii planului a7; detaliul cu regulile neincarcate ales de agent)

**Decizie: **Dialogul arata termenul de pe fisa (fara cele 12 ore de gratie), gratia pe un rand separat („termenul e 17 nov., 23:59; mai ai 12 ore de gratie”), iar pierderea preluarii si penalizarea la conditional („daca nu trimiti o oferta noua pana atunci”). Datele de pe cardul firmei sunt in ora Romaniei. Dupa revizuire (m6 interfata): termenul vine din `slaDeadlineAt` al preluarii (aceeasi sursa ca fisa), iar orele de gratie = momentul ratarii minus termen, ambele de la server — nu se mai calculeaza din regulile de azi (`withdrawSlaDeadline` scos). Confirmarea de preluare e o notificare pornita inainte de navigare (pagina fisei neschimbata).

**Rationale: **Dialogul arata termenul plus gratia, iar fisa termenul fara gratie; penalizarea era spusa ca sigura.

**Impact: **`offer-card.tsx`, `marketplace/[id]/page.tsx`; test `offer-card-withdraw.test.tsx`.

### D-E7-19. Reparatiile din verificarea in browser a etapelor 4–6 (2026-11-14, hotararea coordonatorului)

**Decizie: **(1) Cardul „Acordul vostru”: datele in limba aplicatiei si in ora Romaniei, sumele cu „lei”, moneda variantei confirmate, „azi” in ora Romaniei. (2) `/requests/<id>/edit` pe o cerere needitabila nu deschide editorul (aceeasi regula ca butonul „Editeaza”, `request-editability.ts`; serverul refuza oricum salvarea). (3) In randul „Alta piesa” v2 optiunea de material are eticheta scurta „Decide firma” (`pieces.firmDecidesShort`), cu textul lung sub lista cand e aleasa. (4) „Băncuță” cu diacritice in textele holului. (5) Bucla de la sesiunea pierduta: D-E7-8.

**Rationale: **Defectele D1 / D2 ale verificatorului A (oferte / cont, 9 din 10 puncte trecute) si D1 / D2 / D3 ale verificatorului B (formularul nou, 9 din 9 puncte trecute).

**Impact: **`agreement-card.tsx`, `requests/[id]/edit/page.tsx`, `step-renderer.tsx`, `ro.json` / `en.json` (prin fragmente). Fara efect pe cost sau pe date.

### D-E7-20. Blocul se ascunde la afisare doar cand e deja intocmai in strada; mutarea automata prinde formele lipite (2026-11-14, dupa revizuirea de cod — M1 server, m10 interfata; de confirmat de PO)

**Decizie: **`formatDisplayAddress` sare „Bloc, scara, apartament” doar cand fiecare bucata a lui (intre virgule) e un segment intreg al strazii, identic dupa normalizare (cu numere): „4” langa „Str. Lalelelor 14” / „… 14, 077190 Voluntari” si „B” langa „Strada București 5” raman afisate; „Str. X 10, bl. A2, ap. 14” + „bl. A2, ap. 14” nu se repeta. O adresa veche cu blocul lipit in strada fara virgula („Str. X 10 bl. A2”) il poate arata de doua ori — lasat asa. Mutarea automata (regex cu `u`, fara litera / cifra inainte) recunoaste „bl12”, „blA2”, „sc2”, „ap3”, „et4” si „bl. Ă2”, fara sa atinga „Aprodul”, „Blaj”, „Școlii”, „Scării”, „Apeductului”, „Etajului”.

**Rationale: **Comparatia pe subsir ascundea apartamentul (salvat corect) din Sumar, de pe pagina cererii si de pe fisa firmei. Un bloc afisat de doua ori e mai putin grav decat un apartament pierdut.

**Impact: **shared `address-format.ts`, `address-autocomplete.tsx`; teste `address-format.test.ts`, `address-autocomplete.test.tsx`. Completeaza D-E7-10.

### D-E7-21. „Cine sunt eu” se verifica o data la revenirea in tab, doar cat e in eroare (2026-11-14, dupa revizuirea de cod — M1 interfata)

**Decizie: **`useMe` are, pe langa `retryOnMount: false` (D-E7-8), `refetchOnWindowFocus: (query) => query.state.status === 'error'`: un tab ramas „vizitator” reface `/auth/me` la revenirea in tab, o singura cerere (`retry: false`). Cu sesiunea buna revenirea nu cere nimic; restul aplicatiei ramane cu `refetchOnWindowFocus: false` (`providers.tsx`). `/requests` („Cererile mele”) trece si ea pe `useRequireAuth('CLIENT')` + `RoleOnlyScreen` (m8 interfata).

**Rationale: **Dupa reparatia buclei, un tab deschis ca vizitator nu afla de login-ul facut in alt tab (cazul tipic: confirmarea e-mailului, b4) si paginile cu cont il trimiteau la login.

**Impact: **`hooks/use-auth.ts`, `requests/page.tsx`; `session-lost-loop.test.tsx` (+4 cazuri; cu `refetchOnWindowFocus: false` cazurile noi pica). docs/02 3.6. Completeaza D-E7-7, D-E7-8.

### D-E7-22. La editare, cel mult o imagine 3D pe piesa (2026-11-14, dupa revizuirea de cod — M2, m1, m2, m3 interfata; de confirmat de PO)

**Decizie: **(1) Editarea unei cereri publicate tine minte, pe cerere, in localStorage (`stores/edit-snapshot-files.ts`), fisierele 3D urcate si nesalvate (`uploads`) si imaginile salvate pe care le-a inlocuit (`replaced`). Dupa o salvare reusita se sterg toate cele nefolosite de cererea salvata (si cele de la o incercare esuata de dinainte); la aruncarea editarii (abandon, fereastra expirata) se sterg cele urcate; la urmatoarea intrare in editare construita din cerere se sterge tot ce cererea salvata nu foloseste. (2) „Publica” / „Salveaza” asteapta desenarea ascunsa in curs (cel mult 15 s; dupa limita piesa e marcata esuata si publicarea merge) si stergerile imaginilor inlocuite de pe ciorna (cel mult 10 s; esecul ajunge in `discardedFiles`). (3) Verificarea WebGL se face o data pe pagina, cu contextul de proba inchis imediat; desenarea ascunsa ruleaza cate una si elibereaza contextul (`WEBGL_lose_context`) dupa fiecare piesa.

**Rationale: **O salvare esuata urmata de una reusita lasa imaginea veche pe cerere, iar o editare abandonata o lasa pe cea noua — fisiere nelegate de nicio camera, aratate la „Atasamente” si trimise firmelor.

**Impact: **`snapshot3d-sync.tsx`, `review-step.tsx`, nou `stores/edit-snapshot-files.ts`. Completeaza D-E7-14.

### D-E7-23. Proforma e „trimisa” doar cand e-mailul a ajuns la proprietar sau manager (2026-11-14, dupa revizuirea de cod — m5 server)

**Decizie: **`markProformaEmailed` se cheama doar din `sendForEvent` (e-mailul catre OWNER / MANAGER); copia catre adresa de facturare a firmei (contabil) nu mai marcheaza `proforma_emailed_at`.

**Rationale: **Cand toti OWNER / MANAGER au e-mailurile oprite, portofelul ii spunea proprietarului „ti-am trimis proforma”, desi o primise doar contabilul.

**Impact: **`notification-emails.service.ts` (+ test). Completeaza D-E7-16.

### D-E7-24. PDF-ul ofertei se salveaza cu nume propriu; alerta si browserul de PDF mai cuminti (2026-11-14, dupa revizuirea de cod — m7 interfata, m6 / m7 server; numele de confirmat de PO)

**Decizie: **(1) „Descarca PDF” salveaza fisierul ca `oferta-<firma>-v<versiune>.pdf` (`offerPdfFileName`: fara diacritice si caractere nepermise, firma cel mult 40 de caractere; acelasi nume si in engleza). (2) Alerta `documents.pdf_failed` incearca cel mult o data pe zi pe proces (frana in memorie), deci un GET ratat nu mai deschide o tranzactie la fiecare cerere; pe slotul standby (`DEPLOYMENT_MODE=standby`) doar jurnal, nicio scriere in baza. (3) `PdfBrowserHolder` (in `pdf-browser.ts`, folosit de `quote-pdf` si `invoice-pdf`): o singura pornire comuna la cereri simultane, o pornire ratata nu ramane tinuta minte, iar dupa o randare ratata browserul se inchide si se uita.

**Rationale: **Trei oferte descarcate deveneau `oferta.pdf`, `oferta (1).pdf`…; Chromium cazut pe productie insemna o scriere la fiecare descarcare (si pe standby); un Chrome agatat dar „conectat” dadea 503 pana la repornire, iar doua cereri la pornire lansau doua procese.

**Impact: **`offer-pdf-button.tsx`, `pdf-browser.ts`, `quote-pdf.service.ts`, `invoice-pdf.service.ts` (+ teste). Completeaza D-E7-17.

### D-E7-25. Lista de ciorne: cel mult 20, filtrata in SQL (2026-11-14, dupa revizuirea de cod — m4 server; limita de confirmat de PO)

**Decizie: **`GET /requests/my-drafts` face o singura interogare SQL cu `LIMIT 20` (cele mai recente dupa `updated_at`); ciornele fara camere se filtreaza in SQL (cu `CASE`, ca sa nu crape pe un JSON care nu e lista); din `configurator_state` se citesc doar tipurile de camera (cel mult 20) si orasul.

**Rationale: **Un cont cu multe ciorne create din oficiu citea la fiecare deschidere a filei toate JSON-urile intregi.

**Impact: **`requests.service.ts` (`listDraftsForClient`), `draft-list.ts`; integrare scrisa `requests.drafts-list.integration.spec.ts`. Completeaza D-E7-12.

### D-E7-26. „Continua” intreaba inainte sa inlocuiasca; celalalt dispozitiv afla (2026-11-14, dupa revizuirea de cod — m4 / m9 interfata, m3 server; de confirmat de PO)

**Decizie: **(1) Daca browserul are o cerere inceputa (`hasUnpublishedLocalDraft`), „Continua” din lista intreaba o singura data; fara acord nu se goleste nimic. Dupa „Continua”, un semn in sessionStorage (`draft-continue.ts`) face formularul sa sara o data peste „Continui sau incepi din nou?” (altfel „Incepe una noua” ar fi sters chiar ciorna aleasa). (2) Pe celalalt dispozitiv, o salvare care primeste 404 (`DRAFT_TOKEN_INVALID`, tokenul a fost inlocuit) opreste salvarile automate si reincercarile si arata „Ciorna a fost continuata pe alt dispozitiv… Deschide-o din «Cererile mele» → «Ciorne»”; ce e pe ecran ramane, nu se porneste alta ciorna. (3) Butoanele „Continua” / „Sterge” au nume accesibile distincte (de ex. „Continua ciorna: Bucatarie, Baie · salvata acum 1 ora”).

**Rationale: **Modificarile netrimise din browser se pierdeau fara avertisment; pe celalalt dispozitiv un 404 arata „Ciorna salvata doar pe acest dispozitiv” si se reincerca la fiecare schimbare; cititorul de ecran auzea „Continua, Sterge, Continua…”.

**Impact: **`my-drafts-list.tsx`, nou `components/configurator/draft-continue.ts`, `configurator-wizard.tsx` (`sendDraft`); cheile `Requests.drafts.*`, `Configurator.draft.continuedElsewhere` / `openMyDrafts`. Completeaza D-E7-11.

### D-E8-1. Comutatorul m / cm / mm ramane; clientul vede unitatea lui, firma mereu centimetri (2026-11-13, PO c4-1)

**Decizie: **Comutatorul m / cm / mm din campurile camerelor ramane. Formularul, Fisa cererii, Sumarul si pagina cererii ii arata clientului unitatea aleasa de el; firma (piata, detaliul, fisa de lucru) vede mereu centimetri. Un singur formatator: `apps/frontend/src/lib/dimension-format.ts` (`formatDimension`, `formatDimensions`, `formatDimensionRange`; intrare in metri, virgula in romana, punct in engleza, „×” intre valori, fara zecimale inutile, `NaN` → „—”; precizia: D-E8-35).

**Rationale: **Raspunsul PO (altfel decat recomandarea „doar centimetri”): clientul vede unitatea aleasa peste tot; firma vede tot cm, ca sa compare cererile usor. Valorile se salvau deja in metri, deci e doar afisare.

**Impact: **`room-answer-summary.tsx`, `review-rail.tsx`, `room-spec-card.tsx` (`audience` → `'cm'` la firma), `step-renderer.tsx` (legenda, valorile de pe schita, intervalul), `piece3d/config-chips.ts`. Cererile vechi se afiseaza corect fara migrare. Detalii: D-E8-9, D-E8-10. docs/03 4.1.

### D-E8-2. Un singur nume: „Proiectare cu plata”, cu drumul descris de PO (2026-11-13, PO i1-1)

**Decizie: **Numele ramane „Proiectare cu plata” / „Paid design” (fara „Proiectare platita”, „Proiectare cu plata inclusa”, „Include proiectare cu plata”, „Ajutor la proiectare”, „contra cost”); textele spun drumul: „Firmele iti trimit intai pretul proiectarii si ce include; apoi alegi firma cu care proiectezi piesele.” „cu proiectantul” → „cu firma”.

**Rationale: **Raspunsul PO: „fiecare firma o sa vina mai intai cu un raspuns legat de pretul proiectarii si ce include dupa care clientul alege cu ce firma merge mai departe”. Textul trebuie sa fie adevarat azi (D-E8-16).

**Impact: **`Configurator.start.DESIGN_HELP.*`, `cart.designHelp*`, `review.designHelp*`, `review.facts.helpRooms`, `sheet.withDesigner`, `Requests.designHelpIncluded*`, `Marketplace.includesPaidDesign` (fragmentul `e8-words`). `docs/glosar.md`.

### D-E8-3. Ecranul firmei se numeste „Cereri disponibile” (2026-11-13, PO i1-2)

**Decizie: **Firmele: „Cereri disponibile” / „Available requests” (meniu, titlul paginii, e-mailuri — CTA „Vezi cererile disponibile”); clientul: „cererea ajunge la firmele din zona” (nu „trimiti cererea in marketplace”). Adresa `/marketplace` si cheile raman.

**Rationale: **Raspunsul PO (recomandarea): fara englezisme; meniul firmei se schimba.

**Impact: **`Nav.marketplace`, `Marketplace.title`, `Configurator.review.subtitle`, `review.loginToPublishHint`, `notification-emails.service.ts`. Eticheta starii: D-E8-17.

### D-E8-4. „Cerere” pana la acceptare, „comanda” dupa; „plata” la platile firmei (2026-11-13, PO i1-3)

**Decizie: **„cerere” / „request” pana la acceptarea unei oferte (niciodata „comanda” inainte); „comanda” / „order” dupa acceptare (in locul lui „lucrare” / „proiect” pentru acelasi lucru — de ex. „Comanda livrata”, starea `CANCELLED` afisata „Comanda anulata”); in portofel si facturare „plata” / „payment” in locul lui „comanda” („Plati si facturi”, butonul „Primeste datele de transfer”, e-mailul „Plata {ref}…”).

**Rationale: **Raspunsul PO (recomandarea): clar pentru client — a acceptat, deci a comandat; la platile firmei „comanda” ar fi amestecat doua lucruri.

**Impact: **`Fulfillment.*`, `Lifecycle.*`, `Requests.statusValue.*`, `Billing.*`, `Marketplace.wallet.*`, e-mailurile de livrare si de transfer. Exceptie: D-E8-14 (referinta „Comanda {ref}”), D-E8-22.

### D-E8-5. Firma vede „Dimensiuni orientative” cand clientul n-a schimbat dimensiunile 3D (2026-11-13, PO d2-1)

**Decizie: **Clientul nu are pas in plus. Pe fisa firmei, langa pilulele piesei 3D, insigna „Dimensiuni orientative — clientul nu le-a modificat” (`config3d.dimsOrientative`), doar pentru firma (`audience="company"`). Cum se calculeaza: D-E8-11.

**Rationale: **Raspunsul PO (recomandarea „marcam orientativ la firma”): firma nu mai ia dulapul de 240 × 240 × 60 cm de pornire drept alegerea clientului.

**Impact: **`piece3d/config-chips.ts` (`config3dDimsUntouched`), `room-spec-card.tsx` (`data-config3d-dims-orientative`).

### D-E8-6. Dulapul porneste cu usi, comoda TV cu sertare (2026-11-13, PO d2-2)

**Decizie: **Piesele noi (si „De la capat”) pornesc dintr-o configuratie noua, `initialPieceConfig(kind)` (shared `piece3d/config.ts`): dulapul cu usi batante pe toate zonele, comoda TV cu un rand de sertare; „Push” scris cand piesa are fronturi. `defaultPieceConfig` ramane neschimbat (il folosesc fixturile si instantaneele). Interpretarea exacta: D-E8-12.

**Rationale: **Raspunsul PO (recomandarea): ce vede clientul corespunde cu ce ajunge la firma (inainte dulapul pornea fara nicio usa, dar cu „Batante” aprins; comoda TV doar cu zone deschise).

**Impact: **`configurator3d-step.tsx` (montarea fara raspuns si `config3d.reset`), test nou `piece3d/initial-config.test.ts` (curatarea nu scoate nimic, `defaultPieceConfig` neschimbat). Ciornele existente isi pastreaza configuratia.

### D-E8-7. „Push” lasat pe implicit se salveaza si se puncteaza (2026-11-13, PO d2-3)

**Decizie: **O piesa 3D cu fronturi (usi sau sertare) pentru care clientul n-a ales deschiderea primeste in configuratia salvata `frontStyle: 'PUSH'`; firma vede „deschidere push” si sistemul PUSH, care intra in costul in credite (2 puncte de sistem, adica pana la 2 credite in plus). O piesa fara fronturi nu salveaza nicio deschidere. Cum se aplica ciornelor: D-E8-13.

**Rationale: **Raspunsul PO (recomandarea): ce vede firma si ce plateste se potrivesc; piesele cu fronturi devin cu 1–2 credite mai scumpe.

**Impact: **Nou `piece3d/front-style.ts` (`withFrontStyleRule`), aplicat dupa `normalizePieceConfig` in `configurator3d-step.tsx`. Codul de derivare din fluxuri (v3, v4, catalog) NEATINS: derivau deja PUSH din `frontStyle: 'PUSH'`. docs/03 4.1, docs/04.

### D-E8-8. Pe telefon, „Publica cererea” sta in bara lipita jos (2026-11-13, alegere marunta din plan, fara PO — se poate schimba)

**Decizie: **Pe telefon, in Sumar, butonul „Publica cererea” sta intr-o bara lipita jos, nu urca cardul de publicare inaintea raspunsurilor. Aceeasi bara (`StickyActionBar`, sub `lg`; de la `lg` ca inainte) si pe ecranele de intrebari, in cos, la fisiere si la Date generale.

**Rationale: **Butonul e mereu la indemana, iar clientul vede raspunsurile inainte sa publice. Bara e `sticky`, nu `fixed` (cardul e intr-un container cu `transform`), si nu acopera finalul paginii.

**Impact: **Nou `components/configurator/sticky-action-bar.tsx` (atributul `data-sticky-action-bar`); `room-flow-runner.tsx`, `room-cart-step.tsx`, `uploads-step.tsx`, `details-step.tsx`, `review-step.tsx`. Felul in care se randeaza un singur buton: D-E8-23.

### D-E8-9. Unitatea clientului pe pagina cererii vine din browser (2026-11-14, D1 din proiectul etapei, aprobata de coordonator; de confirmat de PO)

**Decizie: **Unitatea nu se salveaza pe cerere. Preferinta sta in `localStorage['cozy.dimensionUnit']` (`lib/dimension-unit.ts`: `useDimensionUnitPreference`, `rememberDimensionUnit`; implicit `'cm'`, tot `'cm'` pe server si la hidratare); comutatorul o scrie si in store, si in browser; dupa revizuire si unitatea din formular (inclusiv cea tinuta in ciorna) se scrie ca preferinta (D-E8-36). Pe alt dispozitiv clientul vede cm.

**Rationale: **Varianta mica; varianta mare (coloana pe cerere) cere migrare si nu era in plan.

**Impact: **`RoomSpecCard audience="client"` pe pagina cererii. docs/04 (fara coloana noua).

### D-E8-10. Ce ramane in metri; 3D-ul ramane in centimetri (2026-11-14, D2 din proiectul etapei; de confirmat de PO)

**Decizie: **(a) Metrii liniari de mobilier (`roomSpec.furnitureLinear`), lungimea aproximativa (`approxLength.*`, scrisa in m in formular) si preturile „lei pe metru liniar” raman in metri, si la firma — sunt lungimi de mobilier, nu dimensiuni. (b) Pasul 3D ramane mereu in cm (intervalele si pasii lui sunt in cm), nu urmeaza comutatorul.

**Rationale: **Schimbarea lor ar schimba numerele pe care firmele le folosesc la pret si ar cere alte intervale in 3D.

**Impact: **`room-spec-card.tsx`, `piece3d/dimension-control.tsx`. Completeaza D-E8-1.

### D-E8-11. „Dimensiuni orientative” calculat la afisare, fara coloana noua (2026-11-14, D3 din proiectul etapei; de confirmat de PO)

**Decizie: **Insigna apare cand latimea, inaltimea si adancimea piesei sunt exact cele de pornire — fie din `initialPieceConfig`, fie din `defaultPieceConfig` (ca sa prinda si cererile vechi). Nimic nu se salveaza; serverul nu se schimba.

**Rationale: **Varianta mica. Cost: un client care alege intentionat exact dimensiunile de pornire e marcat „orientativ”. Varianta cu marcaj salvat cere camp nou in payload si o nota in `request_items.description` — doar daca PO o vrea.

**Impact: **`config3dDimsUntouched(kind, config)` in `piece3d/config-chips.ts`. Completeaza D-E8-5.

### D-E8-12. Pornirea dulapului si a comodei TV — interpretare (2026-11-14, D4 din proiectul etapei; de confirmat de PO)

**Decizie: **Dulap: zonele `OPEN` devin `DOOR` cu aceeasi umplutura; sertarele raman. Comoda TV: fiecare coloana `[{ type: 'DRAWERS', count: 1 }]`. Doar pentru piesele noi, nu pentru ciorne. (b) „Batante” apare ales doar cand piesa are cel putin o usa (`configHasDoors`); fara usi, niciuna din „Batante / Glisante” nu e aleasa.

**Rationale: **Cea mai mica schimbare care face piesa sa arate ce i se spune clientului, fara sa piarda interiorul ales.

**Impact: **`initialPieceConfig` (shared), `piece3d/front-style.ts` (`configHasDoors`), `configurator3d-step.tsx`. Completeaza D-E8-6; abaterea la butonul „Batante”: D-E8-25. Studio 3D NU foloseste `initialPieceConfig` (D-E8-40).

### D-E8-13. „Push” scris de interfata, si la ciornele redeschise (2026-11-14, D5 din proiectul etapei; de confirmat de PO)

**Decizie: **Regula din D-E8-7 se aplica la fiecare schimbare facuta de om in pasul 3D si, pe CIORNE, la deschiderea pasului pe o configuratie salvata care o incalca (ciornele vechi, toate versiunile) — costul acestor ciorne urca cu 1–2 credite. La editarea unei cereri publicate corectia automata la deschidere NU ruleaza (D-E8-34). Alegerea clientului („Cu maner”) se pastreaza in intentia pasului si revine cand fronturile revin. Cererile PUBLICATE nu se recalculeaza; la ele doar Sumarul / pagina cererii / fisa afiseaza „Push” cand lipseste si piesa are fronturi.

**Rationale: **Fara sa atingem fluxurile inghetate, singurul loc sigur e configuratia scrisa de interfata; recalcularea cererilor publicate ar schimba costul unor preluari deja platite.

**Impact: **`withFrontStyleRule(kind, cleaned, intent)`; `config3dChipItems` (lipsa = Push la afisare). Completeaza D-E8-7. Efect cunoscut, lasat asa dupa revizuire (de confirmat de PO): pe cererile publicate inainte de etapa 8, firma vede pe pilule „Deschidere: Push”, dar descrierea salvata a piesei nu pomeneste deschiderea, iar costul n-a inclus sistemul PUSH.

### D-E8-14. Referinta de plata „Comanda {ref}” ramane (2026-11-14, D6 din proiectul etapei; de confirmat de PO)

**Decizie: **Referinta din datele de transfer bancar (`Billing.bankTransfer.referenceValue` = „Comanda {ref}” / „Order {ref}”, si in e-mail) ramane neschimbata; restul textelor de plata spun „plata”.

**Rationale: **Adminul o cauta in extrasul bancii; firmele care au platit deja au folosit-o.

**Impact: **Exceptie in `glossary.test.ts`. Completeaza D-E8-4. Nefacut dupa revizuire (de confirmat de PO): pe panoul de transfer „Plata #{ref}” sta langa „Comanda {ref}”; o nota scurta langa referinta („scrie exact acest text in ordinul de plata”) ar lamuri, dar cere o cheie noua si cod.

### D-E8-15. Ecranele de administrare raman in afara glosarului (2026-11-14, D7 din proiectul etapei; de confirmat de PO)

**Decizie: **Textele `Admin*` nu au trecut prin glosar („SLA” si celelalte raman acolo); anglicismele de la admin sunt la problema 55 (`i2`).

**Rationale: **Texte interne, citite doar de admin; problema 42 era despre client si firma.

**Impact: **Exceptie in `glossary.test.ts`; `docs/glosar.md`.

### D-E8-16. Textul proiectarii cu plata spune doar ce e adevarat azi (2026-11-14, D8 din proiectul etapei; de confirmat de PO)

**Decizie: **Textele spun: oferta firmei are pretul proiectarii si ce include (pe randuri separate), iar clientul alege firma. Nu promit un pas separat in care firmele raspund doar cu pretul proiectarii inainte de oferta — acest pas nu exista azi; cat din drumul PO se construieste ramane intrebare deschisa.

**Rationale: **Un text care promite un pas inexistent ar insela clientul.

**Impact: **Cheile din D-E8-2.

### D-E8-17. Eticheta starii `IN_MARKETPLACE`: „Disponibila firmelor” (2026-11-14, D9 din proiectul etapei; de confirmat de PO)

**Decizie: **`Requests.statusValue.IN_MARKETPLACE` se afiseaza „Disponibila firmelor” / „Open to companies” (inainte „In marketplace”). Doar eticheta; valoarea din date (`requests.status`) ramane `IN_MARKETPLACE`.

**Rationale: **Alegere mica, aliniata cu D-E8-3.

**Impact: **`ro.json` / `en.json`. docs/03 4.20.

### D-E8-18. „lei” si in engleza (2026-11-14, D10 din proiectul etapei; de confirmat de PO)

**Decizie: **In texte se scrie „lei”, si in interfata in engleza (aliniat cu `formatLei`); „RON” ramane doar in codurile de moneda. Daca PO prefera „RON” in engleza, se schimba doar EN.

**Rationale: **O singura forma; sumele afisate cu `formatLei` scriau deja „lei” in engleza (etapa 3).

**Impact: **~36 de chei EN schimbate (`e8-words`, numarate aproximativ de agent). Dupa revizuire `LandingV2.materialsScaleMax` = „{max} lei/m liniar” / „{max} lei/linear m” (inainte „lei/ml” / „RON/lm”).

### D-E8-19. Plafoanele afisate sunt cele existente (2026-11-14, D11 din proiectul etapei; de confirmat de PO)

**Decizie: **„Alta piesa”: cantitatea ≤ 999 (limita din `requestItemSchema`; „Cel mult 999 de bucati.”, plural ICU dupa revizuire), cel mult 10 piese (`maxPieces`; „Adauga piesa” dezactivat, „Cel mult 10 piese.”); „Mesaj pentru firme” ≤ 5.000 (`maxLength` pe camp + contor). Nicio limita noua; doar se arata cele care existau.

**Rationale: **Clientul afla limita inainte sa fie refuzat.

**Impact: **`step-renderer.tsx` (`PieceRows`, `PieceRowsV2`), `details-step.tsx`; chei `Configurator.pieces.maxReached`, `pieces.quantityMax`, `Requests.messageCounter`, `Requests.messageHint`.

### D-E8-20. Lista scurta din Sumar (2026-11-14, D12 din proiectul etapei; de confirmat de PO)

**Decizie: **Cardul camerei din Sumar arata scurt: piesele, materialele, deschiderile, configuratia 3D, dimensiunile si pasii primului ecran (`importance: 'main'` in `buildSummaryRows`); „Vezi toate raspunsurile” adauga doar restul (`'extra'`) si nu apare cand n-ar ascunde nimic. Lista exacta de pasi „main”: D-E8-29.

**Rationale: **Inainte lista extinsa repeta tot ce era deasupra, iar materialele si deschiderile apareau doar in lista completa. Daca PO vrea dimensiunile doar in lista completa, se muta dintr-o lista.

**Impact: **`summary-rows.ts`, `review-room-card.tsx` (`data-review-room-more`), `room-answer-summary.tsx` (prop `only`).

### D-E8-21. „Piese individuale” vs „Alta piesa” — neliniate (2026-11-14, R5 din proiectul etapei; de confirmat de PO)

**Decizie: **Tipul de camera `Requests.roomType.PIECES` („Piese individuale”) si „Alta piesa” din configurator raman cu nume diferite; alinierea la „Alta piesa” nu s-a facut (nu era in plan si n-a fost confirmata de coordonator).

**Rationale: **Titlul generat pe server foloseste numele; schimbarea doar in interfata ar fi partiala.

**Impact: **Niciunul in etapa 8. De hotarat de PO.

### D-E8-22. Exceptiile glosarului; textele juridice `Legal.*` neschimbate (2026-11-14, aleasa de agentul glosarului, de confirmat de PO)

**Decizie: **Raman neschimbate: (1) textele juridice `Legal.*` (Termeni — „Cozy Home este un marketplace…”, „detaliile proiectului”; Reguli pentru firme — „revine in marketplace”; EN „slot”); (2) „la comanda” cu sensul „facut pe masura” („Mobilier la comanda”); (3) cheile si codurile (`IN_MARKETPLACE`, `SLA_*`, `/marketplace`); (4) „lucrare” cu alt sens (`Quotes.workSubtotal` — subtotalul manoperei; „montajul e o lucrare in sine”); (5) EN „in this order” (`Configurator.cart.basketNext`); (6) „proiect” unde inseamna continutul cererii („Camerele proiectului”) sau proiectul tehnic („Am deja un proiect”); (7) textele generate in `packages/shared` pentru firma (inghetate; nu contin termenii interzisi).

**Rationale: **Textele juridice sunt versionate si acceptate de utilizatori; o schimbare cere o versiune noua a documentelor si o noua acceptare — hotararea de a le schimba la versiunea urmatoare e a PO.

**Impact: **Lista de exceptii pe chei in `apps/frontend/src/messages/glossary.test.ts`; `docs/glosar.md` (sectiunea „Exceptii”).

### D-E8-23. Un singur buton „Publica” si un singur fel de comparare, alese dupa latimea ecranului (2026-11-14, abatere a agentului de la proiectul etapei, aprobata de coordonator; de confirmat de PO)

**Decizie: **In loc de doua butoane „Publica cererea” (unul ascuns cu CSS pe telefon, altul pe desktop) si de tabel + carduri amandoua in pagina, se randeaza UN singur element, ales cu `useMediaQuery` (`components/ui/use-media-query.ts`: `BELOW_LG` = `(max-width: 1023.98px)` pentru Sumar, `BELOW_SM` = `(max-width: 639.98px)` pentru comparare; pe server si la hidratare = desktop).

**Rationale: **Doua elemente cu acelasi nume in pagina strica testele (`getByRole` / `getByText`, in jsdom ambele sunt „vizibile”) si e2e-urile care cauta `exact`. Pretul: la prima incarcare pe telefon apare o clipa asezarea de desktop.

**Impact: **`review-step.tsx`, `app/[locale]/_components/offers-comparison.tsx` (`data-compare-rubric`). Completeaza D-E8-8.

### D-E8-24. Pe telefon, in Sumar, si „Inapoi” sta in bara (2026-11-14, aleasa de agent, de confirmat de PO)

**Decizie: **Pe telefon „Inapoi” se muta din coloana din stanga in bara lipita, langa „Publica cererea”. Un cont de firma sau de admin (care nu poate publica) are in bara doar „Inapoi”; nota „Cererile se publica dintr-un cont de client” ramane in card. La fisiere cu proiect propriu, „Nu am proiectul la indemana” sta pe primul rand al barei, pe toata latimea. In `Tabs` cu `scrollable`, fila aleasa e adusa in vedere doar pe orizontala.

**Rationale: **Pe telefon coloana din stanga vine dupa toate camerele; „Inapoi” ar fi fost la capatul paginii.

**Impact: **`review-step.tsx`, `uploads-step.tsx`, `components/ui/tabs.tsx`.

### D-E8-25. „Batante” apasat pe un dulap fara usi pune usi (2026-11-14, aleasa de agent, de confirmat de PO)

**Decizie: **Daca piesa nu are nicio usa, apasarea pe „Batante” transforma zonele deschise in usi batante, cu acelasi interior (`withHingedDoors`), ca la pornirea dulapului.

**Rationale: **Altfel butonul n-ar face nimic vizibil (doar ar schimba felul usilor, fara usi).

**Impact: **`piece3d/front-style.ts`, `configurator3d-step.tsx`. Completeaza D-E8-12.

### D-E8-26. Totalul de ecrane apare doar cand e sigur (2026-11-14, aleasa de agent, de confirmat de PO)

**Decizie: **Antetul arata „Ecranul {current} din {total}” (`nav.screenOf`) doar cand totalul nu se mai poate schimba, altfel „Ecranul {current}” (`nav.screenOnly`) si fara bara de progres. Regula (`screenTotalKnown` in `dimension-check.ts`): o intrebare fara raspuns conteaza doar daca poate adauga sau scoate un ECRAN; un pas dependent care sta in acelasi ecran (`screenGroup`) cu un pas vizibil, neconditionat de intrebari fara raspuns, nu conteaza. Raspuns „gol” = `undefined`, `''` sau `[]`. Efect: bucataria si dulapul au totalul de la inceput, dormitorul dupa ecranul pieselor.

**Rationale: **Regula din proiect luata literal („orice pas de care depind altii are raspuns”) facea ca si „Altul” → campul text sa ascunda totalul de la inceput, contrar rezultatului cerut. Numaratoarea nu mai sare („07/20” → „07/22”).

**Impact: **`room-flow-runner.tsx` (`data-screen-counter`). In Fisa se numara altceva, cu eticheta: „{done} din {total} raspunsuri obligatorii” (`sheet.progress`); camera pliata „cateva intrebari” (`sheet.someQuestions`, si in cos); cheile `sheet.sections`, `sheet.progressLabel` scoase.

### D-E8-27. „Adresa montajului” ca titlu de sectiune si ca eticheta de camp (2026-11-14, aleasa de agentul glosarului — INLOCUITA dupa revizuire de D-E8-37)

**Decizie: **`Requests.sectionAddress` si `Requests.field.addressText` sunt ambele „Adresa montajului” / „Installation address”; in Date generale acelasi text apare de doua ori (titlul sectiunii si eticheta campului).

**Rationale: **Asa cere glosarul (un nume pentru un lucru); e2e-urile cauta campul dupa eticheta, care ramane unica intre campuri.

**Impact: **`ro.json` / `en.json`. Dupa revizuire campul din formular are eticheta proprie „Strada si numar” (D-E8-37); `Requests.field.addressText` = „Adresa montajului” ramane pe pagina cererii.

### D-E8-28. Mesajele de validare: cazurile nescrise in plan (2026-11-14, alese de agenti, de confirmat de PO)

**Decizie: **(1) Mesajul de raspuns lipsa dupa tip (`requiredMessageKey` in `room-screens.ts`): alegere / da-nu → `validation.chooseOne`, mai multe → `validation.minOneOption`, piese → `validation.minPieces`, text si NUMAR → `validation.fillThisField`, dimensiuni → `validation.dimensionsMissing` (cu `{count}`; pe fiecare camp `validation.fillField` cu `{field}` — dupa revizuire „Completează câmpul „{field}”.”, ca sa nu iasa dezacordat), 3D / fisiere → `validation.answerRequired` (ramane). (2) Doar valori in afara intervalului → rezumatul de jos e textul existent `validation.dimensionOutOfRange`. (3) In lista problemelor de la Sumar (`roomIssue`), o camera fara dimensiuni spune `validation.dimensionRequired`, fara numar. (4) „Alta piesa” v1: mesajele fara prefix ale randului devin `validation.pieceRow.{name|quantity|dimension}` cu `{row}` (inainte „Raspunsul nu are formatul asteptat”). (5) Date generale: email / telefon gol (schema da `contactEmailInvalid` / `contactPhoneInvalid`) → `Requests.validation.contactRequired`; adresa / judetul goale → `addressRequired` / `countyRequired`; orasul gol foloseste cheia existenta `cityRequired` (etapa 7). (6) Sesiunea expirata la publicare: `UNAUTHORIZED`, `SESSION_SUPERSEDED` sau 401 → `review.sessionExpired` + „Intra in cont” spre `/login?redirect=<pagina>&reason=expired`.

**Rationale: **Planul numea doar cazurile principale; fiecare caz ramas avea nevoie de un text care spune ce lipseste.

**Impact: **`room-screens.ts` (`validateStepIssue`, `StepIssue`), `step-renderer.tsx`, `details-step.tsx`, `review-step.tsx`. docs/ERROR_CODES.md.

### D-E8-29. Ce pasi intra in lista scurta din Sumar (2026-11-14, aleasa de agent, de confirmat de PO)

**Decizie: **„main” = `pieces`, `configurator-3d`, `dimension-group`, pasii primului ecran al camerei si id-urile `material*`, `frontMaterial*`, `separateFrontMaterials`, `openingSystems*`, `systems*`, `sameFinish*`, `liftUp*`, `doorType`, `wardrobeDoorType`; pasii de fisiere intra la „extra”. Etichetele scurte au ca rezerva titlul intrebarii; cheile `common.finish.*.summaryLabel` si `common.otherMaterial.summaryLabel` stau sub `common.*`.

**Rationale: **Materialul si deschiderea sunt ce cauta firma intai; testul pe tot `FLOW_REGISTRY` verifica `main ∪ extra` = tot, disjuncte, si etichete ≤ 40 de caractere.

**Impact: **`summary-rows.ts` (+`.test.ts`). Completeaza D-E8-20.

### D-E8-30. Mobilierul 3D nu primeste regula „Push” (2026-11-14, aleasa de agent, de confirmat de PO)

**Decizie: **Patul, masa, canapeaua, lavoarul si mobilierul de hol din 3D (`isFurnitureKind`) nu primesc si nu pierd `frontStyle`: au deschiderea lor sau deloc.

**Rationale: **Regula „are fronturi → Push” e definita pentru corpuri (zone cu usi / sertare).

**Impact: **`withFrontStyleRule` (iesire timpurie). Completeaza D-E8-7.

### D-E8-31. Unitatea clientului si pe antetul vechi; fisierele numarate fara imaginile 3D (2026-11-14, alese de agent, de confirmat de PO)

**Decizie: **(1) Pe pagina cererii, unitatea clientului se aplica si antetului vechi „L × l × H” (camerele din formularul manual) si tavanului (`roomSpec.ceiling` = „Tavan: {value}”, in locul lui `roomSpec.ceilingHeight`). (2) Randul „Fisiere” din Fisa numara fisierele cererii fara imaginile 3D generate; la 0: „optional” fara proiect propriu, „obligatoriu” cu proiect propriu.

**Rationale: **Aceeasi regula ca restul dimensiunilor clientului; imaginile 3D nu sunt fisiere urcate de client.

**Impact: **`room-spec-card.tsx`, `review-rail.tsx` (prop `filesCount`, `data-sheet-files`), `configurator-wizard.tsx`.

### D-E8-32. Imaginea 3D o singura data pe pagina cererii (2026-11-14, reparatia observatiei O4 din verificarea in browser a etapei 7)

**Decizie: **Pe pagina cererii (client), imaginea 3D a piesei apare doar in cardul piesei, nu si ca miniatura in „Atasamente” — aceeasi regula ca in cardul din Sumar, mutata in `room-snapshot.ts`. Fisierul ramane unul singur pe cerere.

**Rationale: **Verificarea a vazut acelasi fisier de doua ori; „o singura imagine pe piesa” (D-E7-22) inseamna si ce vede omul.

**Impact: **Nou `components/configurator/room-snapshot.ts`; `app/[locale]/requests/[id]/page.tsx` (+test).

### D-E8-33. Motorul spune „Completeaza toate dimensiunile” pentru un slot lipsa (2026-11-14, pasii planului b9 + proiectul etapei)

**Decizie: **In `engine.ts` (`stepAnswerSchema`, cazul `dimension-group`) slotul lipsa da `validation.dimensionRequired` („Completează toate dimensiunile.”); tipul gresit / `NaN` si valorile in afara intervalului dau, ca inainte, `validation.dimensionOutOfRange`. Singura schimbare in motor; scorul si textele pentru firma nu depind de ea (instantaneele neschimbate).

**Rationale: **Un camp gol primea acelasi mesaj ca o valoare prea mare.

**Impact: **Ajunge si in `CONFIGURATOR_ANSWERS_INVALID.details[].messageKey` la publicare / editare. Verificarea separata din `configurator.service.ts` (camera cu dimensiune derivata 0) ramane `validation.dimensionOutOfRange`. docs/ERROR_CODES.md.

### D-E8-34. „Push” automat doar pe ciorne; la editare doar cand omul schimba piesa (2026-11-14, dupa revizuirea de cod — M1 cod)

**Decizie: **Corectia automata de la deschiderea pasului 3D (`withFrontStyleRule` la montare) ruleaza doar pe ciorne. La editarea unei cereri publicate configuratia ramane cea publicata; „Push” se scrie abia cand omul schimba ceva la piesa (prin `apply`). Semnul vine din store (`isInEditSession()`), fara prop nou.

**Rationale: **Editarea reface calculul de marime la salvare: o cerere publicata cu un bufet lasat pe implicit, editata doar la material, ar fi urcat 1–2 credite (si si-ar fi refacut imaginea 3D si descrierea), chiar si la editarea de dupa preluare, cand firma platise deja dupa costul vechi.

**Impact: **`piece3d/configurator3d-step.tsx` (`fixSavedConfig`); test nou `configurator3d-step-edit.test.tsx` (editare fara atingere: `onChange` neapelat, imaginea „fresh”; editare cu schimbare: Push aplicat; ciorna: imaginea devine „stale” si se reface). Schimba D-E8-13. docs/03 4.1.

### D-E8-35. Precizia afisarii = precizia campului din formular (2026-11-14, dupa revizuirea de cod — m1 cod)

**Decizie: **`DIMENSION_DECIMALS` = `{ m: 4, cm: 4, mm: 4 }` (cat accepta campul, `useDecimalField`), zerourile de la coada taiate: „45,55 cm” arata la fel in camp, in Fisa, in Sumar si la firma; o valoare peste limita se vede exacta („600,04 cm — de corectat”); „1234,5 mm” ramane. 3D-ul lucreaza la 0,1 cm si pilulele lui raman cu o zecimala.

**Rationale: **Cu o zecimala, „600,04 cm” aparea „600 cm — de corectat”, desi intervalul spunea „…–600 cm”.

**Impact: **`lib/dimension-format.ts` (+ test). Doar afisare; nimic rotunjit nu se scrie inapoi. Completeaza D-E8-1.

### D-E8-36. Unitatea din formular e si preferinta pentru pagina cererii (2026-11-14, dupa revizuirea de cod — m2 cod)

**Decizie: **Runner-ul scrie unitatea din store (inclusiv cea tinuta in ciorna sau aleasa inainte de etapa 8) ca preferinta (`rememberDimensionUnit`), doar cand difera de `readDimensionUnit()`. Pagina cererii arata aceeasi unitate ca Fisa si Sumarul.

**Rationale: **Cheia `cozy.dimensionUnit` se scria doar la clic pe comutator; un client care alesese „m” in iulie vedea „m” in formular si „cm” pe pagina cererii.

**Impact: **`room-flow-runner.tsx` (+2 teste). Completeaza D-E8-9.

### D-E8-37. Campul de adresa se numeste „Strada si numar” (2026-11-14, dupa revizuirea textelor — m2 texte)

**Decizie: **In Date generale campul de adresa are eticheta „Stradă și număr” / „Street and number” (cheie noua `Requests.field.street`); titlul sectiunii ramane „Adresa montajului” (`Requests.sectionAddress`), iar `Requests.field.addressText` = „Adresa montajului” ramane eticheta adresei intregi pe pagina cererii.

**Rationale: **Titlul sectiunii si campul de imediat sub el aveau acelasi text.

**Impact: **`address-autocomplete.tsx` (`label={t('field.street')}`); de adus la zi e2e-urile care cauta campul dupa `field.addressText` cu `exact: true` (`helpers/guided-request.ts`, `etapa7.spec.ts`). Inlocuieste D-E8-27.

### D-E8-38. La editare ultimul pas se numeste „Verifica si salveaza” (2026-11-14, dupa revizuirea textelor — m5 texte)

**Decizie: **In modul de editare, in bara de pasi (wizard si Fisa), pasul `review` se numeste „Verifică și salvează” / „Review and save” (cheie noua `Configurator.edit.phaseReview`); la o cerere noua ramane „Verifică și publică”. `edit.saveHint` = „Nimic nu se schimbă până nu apeși „Salvează modificările”, la ultimul pas.”

**Rationale: **La editare nu se publica nimic; butonul de acolo salveaza.

**Impact: **`configurator-wizard.tsx`, `review-rail.tsx` (`isInEditSession()`). `docs/glosar.md`.

### D-E8-39. „Proiectare cu plata” si in dialoguri, validari si bifa din cos; exceptia titlului de pornire (2026-11-14, dupa revizuirea textelor — M1 texte)

**Decizie: **Variantele „ajutor” ramase pentru proiectarea cu plata sunt inlocuite: dialogul de comutare (`designHelpSwitch.{titleAll,titleRoom,confirm,kept,body}` — „Da, cer proiectare cu plată”, iar corpul spune si drumul platit), `validation.designHelpWithOwnProject` / `designHelpWithStudioPiece`, `cart.legacyPaidDesign`, bifa din cos `cart.designHelpRoom` = „Proiectare cu plată pentru camera asta”. Exceptie: titlul cartonasului de pornire `Configurator.start.DESIGN_HELP.title` („Nu știu exact ce vreau — am nevoie de ajutor”) ramane — descrie situatia clientului, iar insigna de sub el spune „Proiectare cu plată”. Testul glosarului prinde acum si tiparele RO `cer(i) ajutor`, „bifa de ajutor”, „debifezi ajutorul” si EN „ask for help”, „help box”, „untick the help”, plus „proiect / project” in cheile de dupa acceptare (de ex. `Marketplace.apiErrors.PROJECT_*` → „comandă”).

**Rationale: **Clientul putea confirma „Da, cer ajutor” fara sa vada ca serviciul e platit (PO i1-1: un singur nume).

**Impact: **Fragmentul `e8-words`, `glossary.test.ts`, `docs/glosar.md`. Completeaza D-E8-2, D-E8-4, D-E8-22.

### D-E8-40. Studio 3D porneste in continuare piesele din configuratia veche (2026-11-14, constatare a revizuirii de cod — m4; lasata asa, de confirmat de PO)

**Decizie: **Studio (`components/studio/studio-page.tsx`) foloseste in continuare `defaultPieceConfig`: un dulap adaugat din Studio porneste cu zone deschise (fara usi, „Batante” neales), comoda TV fara sertare — spre deosebire de configurator (D-E8-6). „Push” se scrie totusi la montarea pasului 3D, deci costul ramane coerent cu ce se vede.

**Rationale: **Studio nu era in lista de fisiere a etapei 8; schimbarea (`initialPieceConfig` la alegerea tipului) e mica, dar ramane hotararea PO.

**Impact: **Niciunul in etapa 8. Completeaza D-E8-12.

### D-E9-1. Frontul de sertar are cel mult 50 cm; zona mai inalta se strange (2026-11-13, PO l1-1)

**Decizie: **In configuratorul 3D un front de sertar are cel mult 50 cm (`DRAWER_FRONT_H_MAX = 0.5`, shared `questionnaire/piece3d/edit-rules.ts`). O zona de sertare mai inalta se blocheaza la n × 50 cm, iar restul inaltimii trece la zonele vecine fara sertare; coloana care are doar sertare primeste mai multe sertare, pana cand frontul incape. Minimul de 15 cm ramane. Dulapul nou porneste cu randul de sertare blocat la 100 cm (2 × 50). Motivul afisat: `DRAWER_FRONT_MAX`.

**Rationale: **Raspunsul PO (altfel decat variantele propuse, maxim 30 cm): „maxim 50 de cm zona se strange”. Azi dulapul de 280 cm iesea cu sertare de ~67 cm, care nu exista in realitate.

**Impact: **`edit-rules.ts`, `cleanup-notes.ts`, `config.ts` (`initialPieceConfig`), `configurator3d-step.tsx`. Se aplica doar la creare / editare / redeschiderea ciornelor (D-E9-12). docs/03 4.1.

### D-E9-2. Biblioteca: coloana de cel mult 80 cm; comoda TV: cel putin 35 cm (2026-11-13, PO l1-2)

**Decizie: **Coloana de biblioteca are cel mult 80 cm (`BOOKCASE_COLUMN_W_MAX = 0.8`; se adauga coloane, blocajele coboara, „−” la coloane urmeaza noua limita, campul are maximul 80). Comoda TV are cel putin 35 cm inaltime (`TV_UNIT_HEIGHT_MIN = 0.35`; minimul campului e 35). Ajustarea se explica prin mecanismul de motiv de la etapa 5 (`BOOKCASE_COLUMN_WIDTH`, `TV_UNIT_HEIGHT`) si e reversibila prin „intentie”. Ciornele in afara limitelor se ajusteaza la redeschidere, cu mesaj.

**Rationale: **Raspunsul PO (recomandarea): clientul nu mai poate cere piese greu de facut (polita de PAL se curbeaza peste ~80 cm; la 25 cm abia incape un sertar).

**Impact: **`edit-rules.ts`, `model.ts` (`canRemoveColumn` cu `columnWidthMaxFor`), `cleanup-notes.ts`. Cererile publicate cu coloane de 100 cm raman valide (D-E9-12). docs/03 4.1.

### D-E9-3. „Extensibila” e o bifa separata, doar la masa dreptunghiulara de dining; se salveaza tot ca forma `EXTENDABLE` (2026-11-13, PO l1-3; salvarea — alegerea agentului, de confirmat de PO)

**Decizie: **Interfata arata doua forme (Dreptunghiulara / Rotunda) si bifa „Extensibila” doar la masa dreptunghiulara de dining. Nu exista camp nou: bifa scrie `table.shape = 'EXTENDABLE'` / `'RECTANGULAR'`, iar `shape ∈ {RECTANGULAR, EXTENDABLE}` se afiseaza ca „Dreptunghiulara” + bifa. Fluxul v4 puncteaza in continuare `TABLE_EXTENDABLE` si scrie „extensibila” in textul pentru firma.

**Rationale: **Raspunsul PO (recomandarea): extensibil devine optiune pentru masa dreptunghiulara de dining, formele raman doua, cererile vechi raman valide. Un camp separat ar fi cerut o versiune noua de flux (fluxurile sunt inghetate).

**Impact: **`furniture-controls.tsx`, `edit-rules.ts`; `TABLE_SHAPES` ramane cu `EXTENDABLE`. E2e `furniture-quality.spec.ts` de adus la zi (bifa „Extendable”).

### D-E9-4. Tipurile de zona se afiseaza mereu in ordinea Deschis · Sertare · Usa (2026-11-13, pas din plan)

**Decizie: **Butoanele de tip de zona apar la toate piesele in ordinea Deschis · Sertare · Usa (`PIECE3D_ZONE_TYPE_ORDER`, `zoneTypesInDisplayOrder`). Tipul implicit al zonei noi ramane separat, ca azi (`PIECE3D_RULES[kind].zoneTypes[0]`).

**Rationale: **Planul (problema 44, pasul 3): ordinea diferea intre piese pentru ca lista servea si ca tip implicit.

**Impact: **`edit-rules.ts`, `configurator3d-step.tsx`. Nimic schimbat in ce se salveaza.

### D-E9-5. E-mailul unei preluari merge la responsabil + proprietar si manageri (2026-11-13, PO g1-1)

**Decizie: **La evenimentele unei preluari — mesaj de la client (`message.created`), oferta acceptata, cererea de modificare (`quote.updated` cu `CHANGE_REQUESTED`), refuzul ofertei, `clarification.answered`, `request.edited_after_claim`, finalizarea (`delivery.confirmed`), recenzia (`review.created`) — din firma primesc e-mail responsabilul preluarii (`claim_slots.assigned_to_user_id`) + OWNER / MANAGER (conturi nesterse, neblocate); fara responsabil, doar OWNER / MANAGER. Ceilalti membri primesc doar clopotelul. Un singur ajutator: `claimCompanyEmailRecipients` (`notifications/notification-rules.ts`); payload-urile vechi fara `claimSlotId` cad pe ultima preluare a firmei pe cerere.

**Rationale: **Raspunsul PO (recomandarea): mai putine e-mailuri inutile; conducerea vede tot.

**Impact: **`notification-rules.ts` (`CLAIM_COMPANY_EMAIL_EVENTS`), `notifications.processor.ts`, `notification-emails.service.ts`; `claimSlotId` / `companyId` adaugate in payload la mesaj, finalizare, recenzie. Finalizarea si recenzia trimit acum si e-mail firmei. docs/03 4.14.

### D-E9-6. Cererea noua in zona: clopotel cand devine vizibila + rezumat zilnic pe e-mail (2026-11-13, PO g1-2)

**Decizie: **Firmele afla de o cerere noua prin clopotelul `request.new_in_area` („Cerere noua in zona ta”), trimis cand cererea le devine vizibila dupa regula listei din piata (intarzierea planului, raza, excluderile, locurile libere — chiar `MarketplaceService.list`, nerescrisa), plus un rezumat zilnic pe e-mail. Fara e-mail pe fiecare cerere. Parametrii alesi de agent: D-E9-19 … D-E9-22.

**Rationale: **Raspunsul PO (recomandarea): reactie rapida in aplicatie fara sa inunde e-mailul.

**Impact: **Noi `notifications/new-requests.service.ts` + `new-requests.processor.ts` (coada `new-requests`, in `/admin/jobs`), `marketplace.module.ts` (`exports: [MarketplaceService]`), coloana `companies.new_requests_digest_until` (migrarea `20261114190000_notification_events`). docs/03 4.10, 4.14; docs/04.

### D-E9-7. Ciornele neatinse se sterg: vizitatori dupa 7 zile, clienti cu cont dupa 90 (2026-11-13, PO f6-1)

**Decizie: **Un job zilnic la 03:30, ora Romaniei (coada `draft-cleanup`, jobul `cleanup.drafts`), sterge ciornele `DRAFT` neatinse (dupa `updated_at`): fara cont (`client_user_id IS NULL`) dupa `guest_draft_retention_days` (implicit 7), cu cont dupa `client_draft_retention_days` (implicit 90), impreuna cu fisierele lor din storage si randurile din `attachments`. Acelasi job curata ciornele deja marcate sterse si fisierele lor ramase. Valorile se schimba din Admin → Setari.

**Rationale: **Raspunsul PO (altfel decat recomandarea, 30 de zile pentru toate): mai putine date straine pastrate, mai mult timp pentru clientii reali.

**Impact: **Noi `requests/draft-cleanup.service.ts` / `.processor.ts`; migrarea `20261114170000_draft_retention`; `setting-defaults.ts`, `admin.service.ts` (`SETTING_VALUE_RULES`), `audit-snapshot.ts`, `seed.ts`, `setting-catalog.ts`. Detalii: D-E9-32, D-E9-33, D-E9-36. docs/03 4.1, 4.21; docs/02 3.4.

### D-E9-8. Republicarea cu modificari e un pas separat, nu consuma editari (2026-11-13, PO f6-2)

**Decizie: **Cererea expirata se poate republica o singura data, identic (ca pana acum) sau „cu modificari”: `POST /requests/:id/repost-with-changes` aplica formularul si republica in aceeasi tranzactie, cu termen nou, cu aceeasi garda `REPOST_ALREADY_USED`. Nu consuma din cele 3 editari inainte de preluare si nici din editarea de dupa preluare.

**Rationale: **Raspunsul PO (recomandarea): clientul poate ajusta liber bugetul, termenul si mesajul o data, apoi are tot 3 editari.

**Impact: **`requests.service.ts` (`repostWithChangesForClient`), `requests.controller.ts`, interfata (`use-repost-with-changes.ts`, pagina cererii, pagina de editare, `review-step.tsx`, `configurator-wizard.tsx`). Detalii: D-E9-35. docs/03 4.4.

### D-E9-9. Ciornele „[TEST AUDIT]” de pe productie se sterg acum, cu copie si dupa „da”-ul PO (2026-11-13, PO f6-3)

**Decizie: **Scriptul `apps/backend/scripts/cleanup-test-audit-drafts.cjs` ia doar ciornele `DRAFT` cu „[TEST AUDIT]” in mesaj. Implicit doar listeaza si scrie o copie JSON; sterge (cu fisierele) doar cu `--delete --yes`, plafon 200 (`--max`). Se ruleaza pe productie doar dupa ce PO vede lista si spune „da”.

**Rationale: **Raspunsul PO (altfel decat recomandarea, „le lasa jobul la termen”): stergere acum, cu copie de rezerva inainte.

**Impact: **Scriptul nou; NErulat. Comenzile: CHANGELOG, etapa 9, „La lansare”. Detalii: D-E9-37.

### D-E9-10. Valoarea ofertelor pe panoul firmei: „X lei + Y EUR”, fara conversie (2026-11-13, alegere marunta din plan)

**Decizie: **`CompanyDashboardStatsDto.quotesTotals: { RON, EUR }` (GROUP BY pe moneda variantei, fara curs) inlocuieste `quotesTotalRon` (care convertea euro cu `eur_ron_rate`). Panoul afiseaza „X lei + Y EUR”; o moneda cu total 0 nu apare; fara oferte „0,00 lei”.

**Rationale: **Alegere marunta din plan (se poate schimba): exact, fara curs; putin mai lung pe ecran. Panoul aduna inainte lei si euro in aceeasi suma.

**Impact: **`companies.service.ts` (`quoteTotalsByCurrency`), `company.schemas.ts`, `dashboard/page.tsx` + `format-quote-totals.ts`. Inlocuieste, doar pentru panou, conversia din etapa 4.

### D-E9-11. Reincadrarea camerei 3D: prag 20%, iesirea din cadru la schimbarea gabaritului, butonul „Reincadreaza” (2026-11-14, alegerea agentului `e9-3d`, de confirmat de PO)

**Decizie: **Camera se reincadreaza singura cand diagonala gabaritului creste cu peste 20% fata de ultima incadrare (`REFRAME_GROWTH = 1.2`, `piece3d/camera-reframe.ts`) sau cand, dupa o schimbare de gabarit, piesa iese din cadru; un zoom apropiat al omului e respectat; altfel orbita omului ramane. Iesirea din cadru se verifica doar la schimbarea dimensiunilor, nu la redimensionarea ferestrei. Butonul „Reincadreaza” (44 px pe telefon, `data-testid="reframe-3d"`) revine la incadrarea initiala. Pe desktop scena are `min(640px, 100dvh − 7rem)`, cel putin 500 px; coloana de comenzi ramane 330 px.

**Rationale: **Planul cerea reincadrare „cand piesa nu mai incape sau creste peste ~20%”; pragul exact si cazul ferestrei nu erau fixate.

**Impact: **`stable-orbit-camera.tsx`, `piece-canvas.tsx`, `configurator3d-step.tsx`.

### D-E9-12. Regulile 3D noi se aplica doar la creare, editare si redeschiderea ciornelor (2026-11-14, alegerea agentului `e9-3d` dupa contract, de confirmat de PO)

**Decizie: **Pasul 3D salveaza mereu `editPieceConfig(kind, intent)` = curatarea veche + `applyPieceEditRules` (pura, idempotenta). Schema `pieceConfig3dSchema` si `normalizePieceConfig` raman permisive (le foloseste si Studio), deci cererile publicate trec validarea neschimbate si costa la fel. Ciornele in afara limitelor se ajusteaza o data, la redeschidere, cu motiv (ciornele vechi de dulap cu sertare inalte isi strang zona); dupa revizuire (m1 3D) motivul apare doar la redeschidere, iar la editarile urmatoare `DRAWER_FRONT_MAX` se arata doar cand randul chiar s-a schimbat fata de configuratia salvata. Masa din ciorne: D-E9-38. Cererile publicate se ajusteaza doar cand omul schimba ceva la piesa. Validarea mesei rotunde accepta de la min(70, minimul tipului) pana la 180 cm.

**Rationale: **Contractul etapei: o regula noua de geometrie nu are voie sa schimbe ce s-a salvat sau costul cererilor publicate (ca la etapele 5 si 8).

**Impact: **`edit-rules.ts`, `furniture-config.ts`, `furniture-controls.tsx`, `configurator3d-step.tsx`. Instantaneele fluxurilor neatinse. docs/02 3.6.

### D-E9-13. Cand e „pus de regula” blocajul unui rand de sertare (2026-11-14, alegerea agentului `e9-3d`; corectata dupa revizuirea de cod — M1 3D)

**Decizie: **Un blocaj de rand de sertare e socotit pus de regula DOAR daca e egal cu numarul de sertare × 50 cm in configuratia salvata anterior SI are aceeasi valoare in intentie (omul nu l-a schimbat) — `releaseRuleDrawerLocks(intent, previous)`. Eliberarea se face numai cand editarea porneste de la ce e salvat (redeschidere sau prima editare: `editPieceConfig(kind, intent, previous)`); `applyPieceEditRules` nu mai elibereaza nimic, doar coboara la plafon ce e peste el. Valoarea scrisa sau pusa cu lacatul (inclusiv 50 / 100 / 150 cm) ramane; un blocaj de om de pe o cerere veche nu se pierde cand se schimba alt lucru. Un blocaj al omului peste maxim coboara la maxim, cu motiv.

**Rationale: **Prima varianta („orice multiplu de 50 cm = pus de regula”) stergea pe loc valoarea tastata de om (50 / 100 / 150 cm, exact cele mai firesti), uneori cu un motiv fals. Revizorul a gasit-o; reparata inainte de comit.

**Impact: **`edit-rules.ts`, `configurator3d-step.tsx`; teste noi in `edit-rules.test.ts` (blocaj de om la 50 / 100 / 150 cm cu 1–3 sertare) si `configurator3d-step-edit-rules.test.tsx` (scrii 50 in „Inaltime rand” si ramane 50).

### D-E9-14. Diametrul mesei rotunde pe tip: dining 80–160, cafea 50–100, consola 60–100 cm (2026-11-14, alegerea agentului `e9-3d`, de confirmat de PO)

**Decizie: **`TABLE_ROUND_DIAMETER` (shared `furniture-config.ts`): DINING 0,8–1,6 m, COFFEE 0,5–1,0 m, CONSOLE 0,6–1,0 m, aplicat la creare / editare cu mesajul „La tipul ales, masa rotunda are intre {min} si {max} cm…”. Validarea cererilor ramane 70–180 cm, largita in jos la 50 / 60 cm pentru cafea / consola.

**Rationale: **Planul cerea „interval de diametru pe tip”, fara valori; inainte 70–180 cm la orice tip (inclusiv masuta de cafea).

**Impact: **`furniture-config.ts`, `edit-rules.ts`, `furniture-controls.tsx`. E2e `furniture-quality.spec.ts` de adus la zi.

### D-E9-15. Pragurile de persoane la masa: doar avertisment (2026-11-14, alegerea agentului `e9-3d`, de confirmat de PO)

**Decizie: **`TABLE_SEATS_MIN_LENGTH`: dreptunghi 4 → 120, 6 → 160, 8+ → 200 cm; rotund 4 → 90, 6 → 120, 8+ → 150 cm. Sub prag apare avertismentul „Pentru {n} persoane recomandam cel putin {cm} cm…”; nu se corecteaza nimic. Doar la masa de dining; la extensibila se compara lungimea inchisa.

**Rationale: **Planul cerea avertisment cand persoanele nu incap; pragurile nu erau date.

**Impact: **`edit-rules.ts` (`tableSeatsShortfall`), `furniture-controls.tsx`.

### D-E9-16. De la rotund inapoi la dreptunghi, adancimea nu mai sare pe maxim (2026-11-14, alegerea agentului `e9-3d`, de confirmat de PO)

**Decizie: **La trecerea de la rotund la dreptunghi, adancimea revine la cea de dinainte; cand nu se stie, ia implicitul tipului (`TABLE_RECT_DEPTH_DEFAULT`: dining 90, cafea 60, consola 40 cm).

**Rationale: **Planul: trecerea la rotund / extensibil nu mai muta tacit adancimea pe maxim (inainte lua diametrul, deci de obicei 120 cm).

**Impact: **`edit-rules.ts`, `furniture-controls.tsx`.

### D-E9-17. E-mailul „Cererea ta e publicata” fara clopotel; pleaca si la republicare (2026-11-14, alegerea din contractul etapei, de confirmat de PO)

**Decizie: **`request.published` (payload `{ requestId, requestTitle, clientUserId, expiresAt }`) se scrie prin outbox la publicare (cheie `request.published:<id>:client`) si la ambele republicari (`request.published:<id>:repost`). Clientul primeste doar e-mail, cu legatura spre cerere si data expirarii (ora Romaniei, limba lui). Randul din `notifications` exista (ca e-mailul sa plece exact o data), dar e ascuns din clopotel si din numarul de necitite (`EMAIL_ONLY_EVENTS`).

**Rationale: **Clientul a publicat chiar el cererea; clopotelul ar repeta o actiune proprie (problema 45). Republicarea e tot o publicare.

**Impact: **`notification-rules.ts`, `notification-emails.service.ts`, `notifications.service.ts`, `requests.service.ts`.

### D-E9-18. Cine face actiunea nu primeste clopotel sau e-mail; semnalul pe socket ramane (2026-11-14, contractul etapei + alegerea agentului `e9-notif`, de confirmat de PO)

**Decizie: **`actorUserId` in payload (mesaj, acceptare, refuz, cererea de modificare, finalizare, recenzie, cele trei evenimente de clarificare / editare si — dupa revizuire, m5 notificari — oferta trimisa `quote.created` si variantele noi `quote.updated` NEW_VERSION) scoate autorul din destinatari, intr-un singur loc (`withoutActor`, procesorul cozii de notificari), si pentru clopotel, si pentru e-mail. Deci nici membrul firmei care trimite oferta nu mai primeste clopotel pentru propria oferta. Autorul primeste in continuare evenimentul pe socket (doar invalidare de cache, utila pentru celelalte file deschise ale lui).

**Rationale: **Problema 45: clientul primea in clopotel propriul mesaj si propria acceptare; revizorul a gasit acelasi lucru la ofertare (pasul 1 din plan e general).

**Impact: **`notification-rules.ts`, `notifications.processor.ts`; `chat.service.ts`, `quotes.service.ts` (`recordQuoteEvent`, `reviseQuote`, `extraVersion`, `reofferModify`), `fulfillment.service.ts` (doar campuri adaugate).

### D-E9-19. Anuntul „cerere noua”: scanare la un minut, doar perechile care tocmai au devenit vizibile, toti membrii firmei (2026-11-14, alegerea din contractul etapei si a agentului `e9-notif`; corectata dupa revizuirea de cod — M1 notificari; de confirmat de PO)

**Decizie: **Jobul `scan.new-in-area` (coada `new-requests`, repetat la 60 s) ia doar cererile in stare care se poate prelua, publicate in fereastra = intarzierea maxima a planurilor (citita din planuri, cel putin 60 min) + 20 min de recuperare (`SCAN_CATCH_UP_MS`) + 30 s (`VISIBILITY_SETTLE_MS`), adica implicit 80,5 min (nu 3 ore). O pereche (cerere, firma) e „scadenta” cand publicarea + intarzierea planului firmei cade in (acum − 20 min − 30 s, acum − 30 s]; lista din piata (`MarketplaceService.list`, regula de vizibilitate nerescrisa) se cere pentru o firma DOAR daca are o pereche scadenta neverificata inca. Perechile deja anuntate se afla dintr-o singura interogare pe cheile outbox; o pereche verificata (vizibila sau nu) e tinuta minte in memoria instantei pana iese din fereastra. Firmele eligibile (nesterse, aprobate sau cu suspendarea expirata, abonament activ + `MARKETPLACE_ACCESS`, aceleasi predicate ca garda) se citesc dintr-o singura interogare, tinuta in memorie 5 minute, si doar cand exista cereri recente. Fiecare pereche vizibila primeste un eveniment `request.new_in_area` (payload `{ requestId, requestTitle, companyId }`, cheie `request.new_in_area:<cerere>:<firma>`) catre toti membrii activi ai firmei (clopotel, fara e-mail), la cel mult ~1 minut dupa ce cererea devine vizibila.

**Rationale: **Prima varianta (fereastra de 3 ore, lista din piata ceruta pentru fiecare firma la fiecare minut) costa ~250 de interogari pe minut la 50 de firme, toata ziua. Acum: 1 interogare pe rulare cand nu e nimic nou; o cerere care devine vizibila costa o singura data (~38 de interogari la 25 de firme). Azi intarzierea e 0 la toate planurile (PO a1-2).

**Impact: **`new-requests.service.ts`, `new-requests.processor.ts`, `notification-bell.tsx` (legatura `/marketplace/<id>`); test de integrare nou `new-requests.integration.spec.ts`. Limita de recuperare: D-E9-41.

### D-E9-20. Rezumatul zilnic: 08:00, proprietar + manageri, cel mult 20 de cereri, fara dubluri (2026-11-14, alegerea agentului `e9-notif`, de confirmat de PO)

**Decizie: **Jobul `digest.new-requests` (cron `0 8 * * *`, `Europe/Bucharest`) trimite fiecarei firme eligibile un singur e-mail, catre OWNER / MANAGER, cu cererile anuntate in intervalul (max(`companies.new_requests_digest_until`, acum − 24 h), acum] care sunt inca vizibile. Cel mult 20 in e-mail, restul „Si inca N…”; nimic daca nu sunt cereri; respecta dezabonarea existenta. Ordinea (dupa revizuire, m1 notificari): lista din piata → revendicarea marcajului (`updateMany where new_requests_digest_until = valoarea citita`) imediat inainte de trimitere → trimiterea. O eroare a listei nu muta marcajul, deci reluarea jobului trimite rezumatul; doua rulari suprapuse nu trimit de doua ori; daca nicio cerere nu mai e vizibila, nici marcaj, nici e-mail. Daca SMTP-ul pica la toti destinatarii dupa marcaj, ramane un avertisment in jurnal cu id-ul firmei, fara retrimitere (fara dubluri). In subiect „de” urmeaza regula romaneasca (20, 100, 120 „de cereri”; 101–119 „cereri”).

**Rationale: **PO g1-2 a ales rezumatul zilnic; ora si plafonul nu erau date. Prima varianta muta marcajul inainte de lista, deci o eroare pierdea rezumatul zilei.

**Impact: **`new-requests.service.ts`, `notification-emails.service.ts` (`DIGEST_MAX_ITEMS = 20`), coloana `companies.new_requests_digest_until`.

### D-E9-21. La republicare, anuntul „cerere noua” nu se repeta pentru firmele care l-au primit (2026-11-14, alegerea agentului `e9-notif`, de confirmat de PO)

**Decizie: **Cheia outbox e per (cerere, firma), pe viata: o firma care a primit deja anuntul pentru o cerere nu-l mai primeste la republicare; una care nu l-a primit (abonament nou, raza noua) il primeste, pentru ca scanarea porneste de la `published_at`, pus pe „acum” la republicare. Rezumatul urmeaza randurile outbox, deci nici el nu repeta cererea.

**Rationale: **Varianta mai mica, aceeasi pentru ambele republicari, fara cod in plus in `requests.service.ts`.

**Impact: **`new-requests.service.ts`.

### D-E9-22. Anuntul si rezumatul au doar titlul mascat si localitatea (2026-11-14, regula din sarcina, aplicata de agentul `e9-notif`)

**Decizie: **`request.new_in_area` si rezumatul contin doar titlul mascat (`maskFreeText`, ca in piata) si localitatea / judetul; niciun contact, adresa exacta sau numele clientului. Titlul se mascheaza si in `EventBusService.publish`, pentru ca outbox-ul il rehidrateaza brut.

**Rationale: **Firma nu a preluat inca cererea (4.2).

**Impact: **`event-bus.service.ts`, `new-requests.service.ts`, `notification-emails.service.ts`.

### D-E9-23. Butonul se numeste „Anuleaza plata”, nu „Anuleaza comanda” (2026-11-14, alegerea agentului `e9-wallet` dupa glosar, de confirmat de PO)

**Decizie: **In portofel: „Anuleaza plata” / „Cancel payment”, dialogul „Anulezi plata?”, „Da, anuleaza plata” / „Nu, pastrez plata”. Ruta ramane `POST /billing/orders/:id/cancel`.

**Rationale: **Glosarul (etapa 8, D-E8-4) interzice „comanda” pentru platile firmei; planul scria „Anuleaza comanda”.

**Impact: **`orders-section.tsx`, `cancel-order-dialog.tsx`, fragmentul `e9-wallet`.

### D-E9-24. Firma isi anuleaza plata in asteptare: si cele Stripe, fara e-mail; adminul neschimbat (2026-11-14, alegerea agentului `e9-wallet`, de confirmat de PO)

**Decizie: **`POST /billing/orders/:id/cancel` (`CompanyManagerGuard` — OWNER / MANAGER; `@Audit('PAYMENT_CANCELLED', 'mock_billing_order')`) refoloseste `PaymentsService.cancel` cu `source: 'company'`: doar plata proprie (altfel 404 `PAYMENT_NOT_FOUND`), `PENDING` (altfel 409 `PAYMENT_ALREADY_CONFIRMED`), nemarcata „Am platit” (409 `PAYMENT_REPORTED_PAID`, verificat inainte si sub acelasi `FOR UPDATE`; `updateMany` cu `paymentClaimedAt: null`); deja anulata → acelasi raspuns (idempotent si la doua apeluri simultane). Si platile Stripe: sesiunea se expira intai, ca la admin. Nu pleaca niciun e-mail. Adminul poate anula in continuare si o plata marcata „Am platit”.

**Rationale: **Sarcina nu excludea Stripe; acelasi drum ca anularea de admin. Firma care a trimis deja banii nu trebuie sa-si poata anula plata (dialogul ii spune sa apese „Am platit”).

**Impact: **`payments.controller.ts` (`cancelOrder`), `payments.service.ts`, `error-codes.ts`, `critical-audit-metadata.spec.ts`. docs/03 4.17; docs/ERROR_CODES.md.

### D-E9-25. „Istoric credite”: cine il vede si cum arata suma (2026-11-14, alegerea agentului `e9-wallet`, de confirmat de PO)

**Decizie: **`GET /billing/credit-history?cursor=&limit=` are rolurile soldului (orice membru al unei firme aprobate); 20 de randuri implicit, cel mult 50; cursorul = id-ul ultimei miscari vazute, comparat doar in firma proprie; doar citire. Suma cu semn = schimbarea creditelor DISPONIBILE; la `CONSUME` apare „0 disponibile” si „−n rezervate”. „Dupa” = soldul dupa miscare, calculat in SQL cu o fereastra pe (`created_at`, `id`), deci nu depinde de pagina; doua miscari din aceeasi tranzactie se ordoneaza dupa id (ordinea dintre ele e arbitrara, soldul de la capat e corect). Motivele vechi scrise liber sau necunoscute → „Alta miscare” (`OTHER`). Cererea legata apare doar daca preluarea e a firmei proprii.

**Rationale: **Soldul mare din portofel e „Disponibile”; registrul exista, lipsea doar citirea.

**Impact: **Nou `billing/credit-history.service.ts`, `billing.controller.ts`, `billing.schemas.ts`, `credit-history-section.tsx`, `use-billing.ts`. Fara migrare (indexul pe `company_id` exista).

### D-E9-26. Soldul initial demo intra in registru; portofelele demo de pe productie — decizia PO (2026-11-14, alegerea agentului `e9-wallet`; DECIZIE NECESARA PO)

**Decizie: **`prisma/seed-demo.ts` scrie, dupa crearea fiecarui portofel demo, o miscare `GRANT` cu motivul `OPENING_BALANCE` egala cu soldul initial (portofelele demo se creeaza acolo, nu in `seed.ts`). Pe productie, portofelele primite prin scriptul „200 de credite demo” au sold fara miscare: istoricul lor nu ajunge la sold. NU s-a scris migrare de date. Remediul posibil: cate un `GRANT` / `OPENING_BALANCE` egal cu `balance − (GRANT − RESERVE + REFUND)` pe fiecare portofel deviat (diferenta o arata `LedgerCheckService`).

**Rationale: **Planul cerea ca istoricul demo sa ajunga la sold; o scriere pe productie o hotaraste PO.

**Impact: **`seed-demo.ts`; `OPENING_BALANCE` in `credit_transactions.reason` (docs/04).

### D-E9-27. „Valabila pana pe …” langa plata in asteptare (2026-11-14, pas din plan, aplicat de agentul `e9-wallet`)

**Decizie: **Langa suma platii in asteptare apare „Valabila pana pe {data}; dupa aceea se anuleaza automat.”, din `transferExpiresAt` (setarea `bank_transfer_expiry_days`), doar daca setarea e pornita si plata nu e marcata „Am platit”.

**Rationale: **Planul (problema 46, pasul 4).

**Impact: **`orders-section.tsx`; DTO neschimbat.

### D-E9-28. „Preluare activa” la editarea dupa preluare = `ACTIVE` sau `OFFER_SENT` (2026-11-14, alegerea agentului `e9-trace`, de confirmat de PO)

**Decizie: **`request.edited_after_claim` se scrie cate unul pe fiecare preluare `ACTIVE` / `OFFER_SENT` (`OPEN_CLAIM_STATUSES`), catre membrii firmei, cheie `request.edited_after_claim:<claimSlotId>:<nr. editarii dupa preluare>`. In practica e de obicei doar `ACTIVE`, pentru ca editarea dupa preluare e permisa doar inainte de prima oferta.

**Rationale: **Planul spunea „firmele cu preluare activa”, fara lista de stari.

**Impact: **`requests.service.ts` (ramura de editare, nu republicare).

### D-E9-29. „Ce s-a schimbat”: ce se compara si cum se potrivesc camerele (2026-11-14, alegerea agentului `e9-trace`, de confirmat de PO)

**Decizie: **`GET /claims/:id/request-changes` → `{ edit: null | { editedAt, comparable, fields[], rooms[] } }`, din ultimele doua copii `request_versions`. Se spune doar CE s-a schimbat, fara valori: bugetul, termenul, mesajul pentru firme, localitatea, proiectarea cu plata, „Am deja un proiect”, pozele de inspiratie, camerele adaugate / scoase / modificate. Strada, blocul si contactele nu se compara. Camerele se potrivesc in trei treceri (dupa revizuire, m3 notificari): (1) dupa `sourceLocalId`, (2) camerele cu continut identic, (3) restul dupa tip, in ordine — deci „scot primul din doua dulapuri” da corect „Camera scoasa: Dulap 1”. Limita ramasa: daca la prima editare clientul scoate o camera SI o modifica pe alta de acelasi tip, trecerea (3) poate inversa perechea (fara id-uri stabile nu se poate deosebi). `snapshot3d` si scenele din Studio se ignora (ar da diferente false); la fel fisierele generale ale cererii si pozele de inspiratie pe copiile vechi (`inspirationPhotoIds`). Versiuni de chestionar diferite → se compara copia bruta a camerei (tipul, raspunsurile fara `snapshot3d`, proiectarea cu plata, lungimea aproximativa); identica → camera nu apare, altfel doar „Camera X a fost modificata”; format necomparabil → mesaj fara detalii. Caseta apare doar pe preluare deschisa si doar daca ultima copie e mai noua decat preluarea firmei.

**Rationale: **Riscul din plan: diferente false intre versiuni de flux.

**Impact: **Nou `requests/request-version-diff.ts`, `clarifications.service.ts` (`editChangesForClaim`), `lifecycle.controller.ts`, `request-changes-notice.tsx`. Tipurile sunt dublate backend / frontend (de mutat in shared, optional).

### D-E9-30. Clarificarile: evenimente, destinatari si istoricul la client (2026-11-14, pas din plan + contractul etapei)

**Decizie: **`clarification.asked` (catre client: clopotel + e-mail, legatura spre cerere) si `clarification.answered` (catre membrii firmei: clopotel; e-mail doar la responsabil + conducere, D-E9-5), prin outbox in aceeasi tranzactie, chei `clarification.asked:<id>` / `clarification.answered:<id>`; payload `{ requestId, requestTitle, claimSlotId, companyId, companyName, clientUserId, actorUserId }`. Refuzul nu scrie eveniment. Clientul vede si „Intrebari la care ai raspuns” (firma, data intrebarii, intrebarea, „Raspunsul tau:”, data raspunsului); endpointul clientului intoarce si `companyName`.

**Rationale: **Planul (problema 47, pasii 1–2): intrebarea si raspunsul nu lasau nicio urma.

**Impact: **`clarifications.service.ts`, `client-clarifications.tsx`, `notification-emails.service.ts`, `notification-bell.tsx`, `use-socket.ts`. docs/03 4.11.

### D-E9-31. Confirmarea la editarea dupa preluare: dialog in aplicatie, starea din cache (2026-11-14, alegerea agentului `e9-trace`, de confirmat de PO)

**Decizie: **La salvarea editarii unei cereri `CLAIMED_PARTIAL` / `CLAIMED_FULL` apare dialogul „Salvezi modificarile?” (nu `window.confirm`), cu efectul asupra firmelor si „Dupa preluare, cererea se poate modifica doar o data.”; „Nu acum” nu salveaza. Starea se ia din cache-ul `['request', id]` incarcat de formular; daca lipseste, salvarea pleaca direct, ca inainte (serverul decide). La republicarea cu modificari dialogul nu apare.

**Rationale: **Planul (problema 47, pasul 5).

**Impact: **Nou `components/configurator/post-claim-edit-confirm.tsx`, `review-step.tsx`.

### D-E9-32. Numele si limitele setarilor de pastrare a ciornelor (2026-11-14, alegerea agentului `e9-drafts`, de confirmat de PO)

**Decizie: **Cheile `guest_draft_retention_days` (7) si `client_draft_retention_days` (90), in grupul Admin „Date de contact si firme”, intregi 1–3650 (0 ar sterge orice ciorna, deci e refuzat la salvare). O valoare sub 1 sau stricata in baza cade pe implicit pe server.

**Rationale: **Planul lasa numele si limitele la alegere.

**Impact: **`setting-defaults.ts`, `admin.service.ts`, `audit-snapshot.ts` (`NUMERIC_SETTINGS`), `setting-catalog.ts`, `draft-cleanup.service.ts`.

### D-E9-33. Jobul de curatare: „atinsa” = `updated_at`, loturi, ordinea stergerii (2026-11-14, alegerea agentului `e9-drafts`, de confirmat de PO)

**Decizie: **„Atinsa” = `requests.updated_at` (Prisma `@updatedAt`): salvarea automata a formularului si „Continua” o muta; simpla deschidere fara schimbare nu. Listarea candidatilor (dupa revizuire, M1 ciorne) se face cu SQL brut (`listCandidates`, `$queryRaw`), ca sa vada si randurile marcate sterse (filtrul Prisma de stergere logica `softDeleteReads` le ascundea): `status = 'DRAFT'` si (`deleted_at` pus de peste 30 de minute — D-E9-43 — sau pragul 7 / 90 de zile pe `updated_at`), sortat dupa `id`, loturi de 50, cel mult 1.000 de ciorne pe rulare. Pe fiecare ciorna: marcare `deleted_at` sub `FOR UPDATE` (reverificand starea si pragul), apoi stergerea fisierelor din storage (un fisier folosit si de alt rand se pastreaza), apoi randurile `attachments` — doar pe perechile (`id`, `storage_key`) sterse la pasul anterior — si ciorna, sub o a doua blocare. Un rand a carui cheie s-a schimbat intre timp ramane, ciorna e sarita si se reia la rularea urmatoare; la fel un esec S3. Reincercari: 3, cu asteptare exponentiala.

**Rationale: **Riscul din plan: un job gresit filtrat poate sterge ciorne la care omul lucreaza sau fisierele cererilor publicate. Prima varianta (listare prin Prisma) nu ar fi curatat niciodata ciornele aruncate si nici o ciorna ramasa dupa un esec de storage; testele nu prindeau, pentru ca simulau listarea. Testul de integrare ruleaza acum `run()` cu filtrul de stergere logica activ.

**Impact: **`draft-cleanup.service.ts`, `draft-cleanup.processor.ts`. docs/02 3.4.

### D-E9-34. Limita de ciorne noi: 10 pe minut pe IP sigur, altfel 120 pe minut (2026-11-14, pas din plan; corectata dupa revizuirea de cod — M2 ciorne; de confirmat de PO)

**Decizie: **Pe `POST /requests/drafts` limita se decide pe fiecare cerere (`draftCreateLimit`): 10 pe minut (`DRAFT_CREATE_LIMIT_PER_CLIENT_IP`) doar cand IP-ul vine din antetul de incredere (`clientIpSource = 'header'`: `TRUSTED_CLIENT_IP_HEADER` configurat si antetul prezent); altfel 120 pe minut (`DRAFT_CREATE_LIMIT_SHARED_IP`). Limita globala de 100 pe minut si celelalte nu se schimba. La 429 formularul arata „Prea multe cereri incepute intr-un timp scurt. Incearca din nou peste un minut.” (`Configurator.bootstrap.rateLimited`), iar „Incearca din nou” ramane dezactivat 60 de secunde, fara reincercare automata. `TRUSTED_CLIENT_IP_HEADER` ramane de setat pe productie, dar nu mai blocheaza lansarea.

**Rationale: **Prima varianta (10 pe minut fix) putea bloca formularul pentru toti vizitatorii in spatele gateway-ului, unde toti au acelasi IP: al 11-lea om dintr-un minut primea 429. Cu 120 pe minut pentru IP-ul comun, riscul ramane doar la trafic foarte mare (peste 120 de ciorne noi pe minut, la un loc).

**Impact: **`requests.controller.ts`, `configurator-wizard.tsx`, fragmentul `e9-drafts`. Local si in e2e sursa e `socket`, deci limita e 120 pe minut.

### D-E9-35. Republicarea cu modificari: fara `last_edit_at`, fisierele pe cererea expirata (2026-11-14, alegerea agentului `e9-drafts`, de confirmat de PO)

**Decizie: **Republicarea cu modificari nu scrie `last_edit_at` (nu e editare) si nu schimba contoarele de editare; verificarea contactelor din texte se inregistreaza cu `trigger = EDIT`. Emite aceleasi evenimente ca republicarea identica (`request.status_changed` cu cheia `request.reposted:<id>` si `request.published`). Pe o cerere expirata se pot urca / scoate fisiere (schite, imaginea 3D) doar cat republicarea nu a fost folosita. Un fisier scos din formular la „Republica cu modificari” se sterge imediat, chiar daca omul renunta apoi la republicare: modificarea fisierelor nu e legata de republicare (la fel ca la editarea cererii aflate in piata; lasat asa dupa revizuire, m6 ciorne). Pe cererea expirata (si pe ciorna) cardul de stergere nu mai spune „Preluarile active ale firmelor vor fi anulate”; randurile din dialog despre oferte, conversatii si credite raman.

**Rationale: **PO f6-2: pas separat de editari.

**Impact: **`requests.service.ts`, `requests/[id]/page.tsx`, `request-editability.ts`.

### D-E9-36. Publicarea reverifica ciorna sub blocare; cursa ramasa la 03:30 (2026-11-14, alegerea agentului `e9-drafts`, de confirmat de PO)

**Decizie: **Publicarea citeste ciorna cu `FOR UPDATE`; o ciorna marcata stearsa de job chiar atunci primeste `DRAFT_TOKEN_INVALID`, in loc sa fie publicata pe jumatate. La fel salvarea automata (D-E9-44): primeste 404, iar formularul porneste o ciorna noua si pastreaza progresul din browser. Ramane un caz foarte ingust: ciorna de pe server a unui om care revine exact cand o marcheaza jobul (dupa 7 / 90 de zile de pauza) se sterge; fisierele unei cereri publicate nu se pierd.

**Rationale: **Invarianta: jobul nu are voie sa stearga fisierele cererilor publicate.

**Impact: **`requests.service.ts` (publicarea), `draft-cleanup.service.ts`. docs/02 3.4.

### D-E9-37. Scriptul „[TEST AUDIT]”: ce ia si cum se ruleaza (2026-11-14, alegerea agentului `e9-drafts`, de confirmat de PO)

**Decizie (corectata dupa revizuirea de cod — m3, m4 ciorne): **Scriptul cauta fragmentul `[test audit` fara deosebire de majuscule (prinde si „[TEST AUDIT SD-01]”) in titlu, in mesaj, in toata starea formularului (`configurator_state`) si in camerele / piesele materializate (`request_rooms.answers`, `request_items.name` / `description`), doar pe `DRAFT` (inclusiv cele deja marcate sterse), cu reverificare sub `FOR UPDATE` in ambele tranzactii; lista are coloanele `account` si `marker` (unde s-a gasit marcajul). `--backup-dir` e obligatoriu si un folder din repo e refuzat. Fara `--delete --yes` doar listeaza si scrie copia JSON (cu `contactDetections`), fara nicio scriere in baza sau storage. La `--delete`, inaintea oricarei stergeri, descarca fisierele fiecarei ciorne in `<backup-dir>/files-<data>/<id>/`; o descarcare esuata → ciorna nu se sterge (`backupFailed`); un obiect deja lipsa din storage apare la `filesMissingInStorage`. Plafon 200 (`--max`). Adresa bazei trebuie pusa explicit in mediu (`DATABASE_URL`, altfel `DATABASE_PUBLIC_URL`), citita inainte de Prisma; fara ea scriptul refuza (altfel Prisma ar fi incarcat singur `apps/backend/.env`, adica baza locala). Se scrie doar numele variabilei, niciodata adresa. Copia contine date de contact ale conturilor de test: se pastreaza in afara repo-ului si se sterge dupa confirmare.

**Rationale: **PO f6-3: intai lista si copia, stergerea doar dupa „da”. Revizorul a aratat ca marcajul apare si in numele pieselor si in texte de camera (lista ar fi iesit incompleta), ca `railway run` da adresa interna a bazei si ca o copie in repo se putea comite din greseala. La verificarea refuzurilor, scriptul a rulat o data, doar cu SELECT, pe baza LOCALA de lucru (0 ciorne, nimic scris); productia nu a fost atinsa — de aici regula adresei puse explicit.

**Impact: **`apps/backend/scripts/cleanup-test-audit-drafts.cjs`; NErulat pe productie. Comenzile: CHANGELOG, etapa 9, „La lansare”.

### D-E9-38. Masa din ciorne se ajusteaza o data, la redeschidere (2026-11-14, dupa revizuirea de cod — m5 3D; de confirmat de PO)

**Decizie: **O ciorna de masa (nu si o cerere publicata) cu diametrul in afara noilor intervale pe tip (D-E9-14) se ajusteaza o data, la redeschiderea pasului, cu motiv — la fel ca biblioteca si comoda TV. O cerere publicata ramane neatinsa pana la prima schimbare facuta de om, apoi se ajusteaza cu motiv.

**Rationale: **Inainte o ciorna cu masa de cafea rotunda de 180 cm s-ar fi publicat asa (validarea accepta pana la 180 cm), spre deosebire de celelalte limite noi.

**Impact: **`furniture-controls.tsx`; teste in `furniture-controls-table.test.tsx`.

### D-E9-39. Bifa „Extensibila” e tinuta minte la ocolul prin alt tip sau forma (2026-11-14, dupa revizuirea de cod — m6 3D)

**Decizie: **La ocolul Dining → Cafea → Dining si Dreptunghi → Rotund → Dreptunghi, bifa „Extensibila” revine bifata. Dupa ce omul o debifeaza, nu mai revine. Se salveaza tot `shape: 'EXTENDABLE'` (D-E9-3); pe tipurile / formele fara extensie nu ramane nicio valoare fara sens.

**Rationale: **Inainte bifa se pierdea pe tacute la ocol.

**Impact: **`furniture-controls.tsx`.

### D-E9-40. Regula sertarelor nu elibereaza blocajele omului; „−” dezactivat la minimul de sertare (2026-11-14, dupa revizuirea de cod — m2, m3, m7, m8 3D)

**Decizie: **Cand un rand de sertare trebuie strans si nu exista o vecina libera fara sertare, regula NU mai elibereaza blocajul pus de om pe o vecina: cresc sertarele (cu motiv), ca in coloana doar cu sertare. Minimul de sertare pentru ca frontul sa incapa in 50 cm se calculeaza (`drawerCountMinFor`): in modul 3D „−” e dezactivat la minim, cu motivul `config3d.drawersMinForFront`; in modul cu campuri valorile sub minim sunt refuzate cu mesajul „intre {min} si {max}”. Texte: `drawerFrontMax` foloseste doar „rand” („…am micsorat randul de sertare (restul a trecut la randurile vecine) sau am pus mai multe sertare.”); `BOOKCASE_COLUMN_WIDTH` spune ajustarea („O coloana de biblioteca are cel mult {max} cm latime — am pus {max} cm.”, cheia `config3d.bookcaseColumnLowered`).

**Rationale: **Revizorul: omul pierdea fara motiv o nisa blocata; „−” parea activ, dar sertarele reveneau.

**Impact: **`edit-rules.ts`, `configurator3d-step.tsx`, fragmentul `e9-3d`. Verificat pe 135 de combinatii (dulap 180 / 220 / 280 cm, 4 zone) ca nicio zona de sertare nu urca peste 160 cm si regula e idempotenta.

### D-E9-41. Anunturile „cerere noua” pierdute daca notificarile stau oprite peste 20 de minute; firmele eligibile tinute 5 minute in memorie (2026-11-14, dupa revizuirea de cod — M1 notificari; de confirmat de PO)

**Decizie: **O rulare sarita sau intarziata, o repornire sau o coada blocata pana la 20 de minute nu pierde anuntul (perechea ramane scadenta 20 de minute, iar cheia outbox opreste dublura). Peste 20 de minute de oprire, anunturile perechilor devenite vizibile in pauza NU mai pleaca (si nu apar nici in rezumat); cererile raman in lista firmei. Lista firmelor eligibile e tinuta in memorie 5 minute, deci un abonament nou sau expirat se vede in anunturi cu cel mult 5 minute intarziere.

**Rationale: **Pretul ferestrei scurte care face scanarea ieftina (D-E9-19).

**Impact: **`new-requests.service.ts` (`SCAN_CATCH_UP_MS`, `ELIGIBLE_CACHE_MS`); limita e scrisa intr-un test.

### D-E9-42. E-mailul de recenzie sub 3 stele nu mai promite ascunderea publica (2026-11-14, dupa revizuirea de cod — m4 notificari)

**Decizie: **Propozitia din e-mailul `review.created` catre firma devine „Pentru ca nota e sub 3 stele, echipa Cozy Home analizeaza recenzia.” / „Because the rating is below 3 stars, the Cozy Home team is reviewing it.” (fara „inainte sa apara public”).

**Rationale: **Recenziile nu sunt afisate public nicaieri azi (verificat in cod), deci promisiunea nu era adevarata.

**Impact: **`notification-emails.service.ts`; test RO + EN.

### D-E9-43. Pauza de 30 de minute inainte de curatarea unei ciorne aruncate (2026-11-14, dupa revizuirea de cod — M1 / m1 ciorne; de confirmat de PO)

**Decizie: **O ciorna marcata stearsa („Incepe o cerere noua”, stergerea din cont) e luata de jobul de curatare abia dupa 30 de minute de la `deleted_at` (`DRAFT_CLEANUP_DELETED_GRACE_MS`). Ciornele neatinse 7 / 90 de zile nu au aceasta pauza.

**Rationale: **O urcare de fisier sau o sigilare pornita chiar inainte de „Incepe o cerere noua” are timp sa se termine, ca sa nu ramana fisiere fara rand in storage.

**Impact: **`draft-cleanup.service.ts`. docs/02 3.4.

### D-E9-44. Salvarea automata refuza ciorna marcata stearsa (2026-11-14, dupa revizuirea de cod — m2 ciorne)

**Decizie: **`patchDraft` scrie cu `updateMany` conditionat pe `status = 'DRAFT'` si `deleted_at IS NULL`; daca nu atinge niciun rand → 404 `DRAFT_TOKEN_INVALID`, iar contactele nu se mai scriu. Formularul trateaza deja 404: porneste o ciorna noua si pastreaza progresul local.

**Rationale: **Inainte o salvare in curs putea scrie intr-o ciorna tocmai marcata de job si primea 200, desi ciorna se stergea.

**Impact: **`requests.service.ts` (`patchDraft`).

### D-E9-45. Limita de o editare dupa preluare e verificata in tranzactie, sub blocarea cererii (2026-11-14, dupa revizuirea de cod — m2 notificari / clarificari)

**Decizie: **In tranzactia editarii: `SELECT … FOR UPDATE` pe cerere, limitele de editare (`assertEditableAndCount`) reverificate pe valorile blocate, apoi contoarele scrise pe acelasi rand. A doua salvare simultana vede contorul crescut si primeste `EDIT_LIMIT_POST_CLAIM_REACHED`. Verificarea de dinaintea tranzactiei ramane, ca refuz rapid. In interfata, al doilea clic pe „Da, salveaza” e ignorat (inclusiv in animatia de inchidere), iar „Salveaza modificarile” e blocat cat salvarea e in curs.

**Rationale: **Un dublu clic putea trece de limita si scria doua versiuni aproape identice, iar firma vedea apoi „nu s-a schimbat nimic” in caseta.

**Impact: **`requests.service.ts`, `post-claim-edit-confirm.tsx`, `review-step.tsx`; test de integrare cu doua editari pornite deodata (trecut, rulat de `e9-drafts`). docs/02 3.4.

### D-E9-46. Titlul cererii e mascat in „Istoric credite” (2026-11-14, dupa revizuirea de cod — m5 portofel)

**Decizie: **Titlul cererii legate din istoricul creditelor trece prin `maskFreeText`, ca in piata si in vederea limitata a fisei; titlul gol ramane `null` („Cerere fara titlu”). Legatura spre fisa ramane pe toate randurile: fisa se deschide pentru orice preluare a firmei proprii (vederea limitata, fara contacte, la preluarile inchise si cererile sterse).

**Rationale: **Un titlu vechi cu telefon sau e-mail s-ar fi vazut de orice membru al firmei, inclusiv pe preluarile retrase sau pe cererile sterse.

**Impact: **`credit-history.service.ts`; 2 teste noi.

### D-E10-1. Intra doar intrebarile care schimba pretul (2026-11-13, PO c9-1)

**Decizie: **Din cele sase grupe de intrebari lipsa gasite de audit intra doar cele care schimba pretul: bucatarie (fara corpuri suspendate, chiuveta, frigider), dormitor (stofa patului tapitat, interiorul dulapului, marimile saltelei), baie (lavoarul), spalatorie (incarcarea masinii), canapea (extensibila, lada), pat 3D („Alta marime”), masa 3D (extensibila — lungimea deschisa). Agentii nu adauga nimic in plus (D-E10-27).

**Rationale: **Formularul se lungeste cat mai putin; firma primeste exact ce ii schimba oferta.

**Impact: **Versiunile noi din D-E10-7; docs/03 4.1.

### D-E10-2. Intrebarile noi sunt optionale, cu „Nu stiu — vreau recomandarea firmei” (2026-11-13, PO c9-2)

**Decizie: **Fiecare intrebare noua de tip alegere e `optional: true` si are ca ultima optiune valoarea comuna `FIRM_DECIDES` (eticheta comuna `common.finish.firmDecides.label`; exceptie de eticheta doar la hol, D-E10-22). La alegerea multipla (interiorul dulapului) „Nu stiu” e exclusiva. Lipsa raspunsului = nimic in descriere (firma nu primeste nimic inventat); `FIRM_DECIDES` = nota „…: clientul vrea recomandarea firmei” in descrierea piesei.

**Rationale: **Clientul obisnuit nu stie tipul de chiuveta sau de lavoar; o intrebare obligatorie il face sa aleaga la intamplare.

**Impact: **`optionalChoiceStep`, `noteFor`, `FIRM_DECIDES_NOTE_TEXT` (shared `flows/measure-sets.ts`).

### D-E10-3. Costul se schimba doar la „fara corpuri suspendate” si la canapea (2026-11-13, PO c9-3)

**Decizie: **„Fara corpuri suspendate” scade costul (piesa „Corpuri suspendate” nu se mai creeaza, deci dispar punctele ei de material, sistem si adesea de cantitate); canapeaua extensibila creste (`SOFA_SLEEPER:YES`, D-E10-23). Toate celelalte valori noi au randuri de scor cu 0 puncte, pe care adminul le poate regla. Ponderile sunt 0..100, deci nu exista puncte negative.

**Rationale: **Costul se schimba doar unde munca se schimba clar.

**Impact: **45 de randuri in `project_sizing_config` (migrarea `20261115100000_form_v7_scores` + `seed.ts`); docs/03 4.5; testul `score-v7.spec.ts`.

### D-E10-4. Tavanul se cere doar cand exista o piesa inalta (2026-11-13, PO c5-1)

**Decizie: **In camerele cu piese, pe versiunile noi, inaltimea tavanului apare (si e obligatorie) doar daca e bifata o piesa inalta (lista pe camera in D-E10-20). Bucataria si dressingul isi pastreaza tavanul, respectiv inaltimea dulapului, obligatorii.

**Rationale: **Mai putine campuri pentru client; firma primeste tavanul exact unde conteaza.

**Impact: **`ceilingIfTall(selected, tall)` in shared `flows/measure-sets.ts` (regula holului, generalizata). Tavanul nu intra in punctaj, deci costul nu se schimba din cauza lui.

### D-E10-5. Latimea obligatorie, inaltimea optionala la piesele inalte (2026-11-13, PO c5-2)

**Decizie: **Pe fiecare piesa aleasa latimea ramane obligatorie. Inaltimea se cere doar la piesele inalte si e optionala, cu o valoare tipica afisata ca indiciu (D-E10-8). Aceeasi regula peste tot (si la hol, D-E10-20).

**Rationale: **Clientul care nu stie inaltimea o lasa goala si o stabileste cu firma.

**Impact: **`pieceWidthSlot`, `optionalHeightSlot`; docs/03 4.1.

### D-E10-6. La balcon, spalatorie si debara marimea vine din latimea pieselor (2026-11-13, PO c5-3)

**Decizie: **Se cere latimea fiecarei piese (sau zone de rafturi / dulapuri la debara); suma lor da lungimea camerei pentru punctaj. Lungimea peretelui / balconului ramane de completat, doar pentru context (D-E10-21).

**Rationale: **Un raft mic pe un balcon lung nu mai costa cat un balcon mobilat.

**Impact: **`informativeSlot` (fara `countsTowardLinear`); `lengthM` = suma latimilor pieselor in `balcony.v4.ts`, `laundry.v4.ts`, `pantry.v4.ts`, plafonata la perete dupa revizuirea de cod (D-E10-46). Exemple in CHANGELOG (balcon 6 m cu un raft de 1 m: 8 → 4 credite). Cererile vechi nu se recalculeaza.

### D-E10-7. Formularul v7: 14 versiuni noi, comutate printr-o singura constanta (2026-11-14, proiectul etapei; E10-N25, E10-N26)

**Decizie: **Versiuni noi doar unde se schimba ceva: KITCHEN 5, DRESSING 5, LIVING 5, OFFICE 4, BEDROOM 4, BATHROOM 4, PANTRY 4, LAUNDRY 4, BALCONY 4, HALLWAY 3, PIECE_BED 5, PIECE_TABLE 5, PIECE_BENCH 5, PIECE_SOFA 3. Raman neatinse: PIECES v2, cele 7 piese ghidate cu corpuri v4, celelalte 6 piese de catalog v2. Toate versiunile vechi raman in `FLOW_REGISTRY`; cererile publicate si ciornele in curs raman pe versiunea lor (cerere mixta acceptata, ca la D-E6-15). Comutarea = `CURRENT_FLOW_VERSION` din `flows/index.ts`, intr-un commit separat. `ETAPA6_FLOW_VERSION` devine o lista de valori literale (nu mai e calculat ca „versiunea maxima”), iar `FLOW_VERSIONS_BEFORE_ETAPA10` si `ETAPA10_FLOW_VERSION` sunt noi. Instantaneele noi au sufixul `-v7` (`score-v7.json`, `firm-text-v7.json`), filtrul fixture-urilor se numeste `'etapa10'`.

**Rationale: **O optiune noua inseamna alta validare, deci alta versiune; versiunile vechi trebuie sa o refuze. Calculat ca maxim, `ETAPA6_FLOW_VERSION` s-ar fi mutat singur pe versiunile noi si ar fi stricat testele etapei 6.

**Impact: **Instantaneele vechi (`score-invariance.json`, `firm-text.json`, `score-v6.json`, `firm-text-v6.json`) raman byte-identice. docs/04, docs/02 3.6.

### D-E10-8. Slot de dimensiune optional, cu valoare tipica (2026-11-14, c5 pasul 2; E10-N16)

**Decizie: **`DimensionSlot` primeste doua campuri optionale: `optional` (slotul poate ramane gol la publicare) si `typicalM` (valoarea tipica in metri, doar indiciu: nu se salveaza, nu intra in calcul). Golul = cheia lipsa din raspuns (interfata nu scrie 0 sau NaN; `null` doar pentru un text nevalid, care trebuie refuzat — D-E10-48). O valoare data se valideaza pe interval ca azi; slotul obligatoriu gol da tot `validation.dimensionRequired`. Rezumatul pune sloturile optionale goale in `missing` (cu `typicalM`). Valorile tipice: tabelul 5.0 din proiect (de ex. dulap 2,4 m, biblioteca 2,0 m, dulap cu oglinda 0,7 m).

**Rationale: **Formularul nu avea deloc campuri de dimensiune optionale; „inaltime optionala” cerea o mica schimbare in motorul comun.

**Impact: **`types.ts`, `engine.ts`; niciun flux vechi nu pune `optional` / `typicalM`, deci schema si rezumatul lor raman identice (test pe toate versiunile × 4 variante).

### D-E10-9. Campurile 3D noi sunt primite doar de pasii care le declara (2026-11-14, E10-N1)

**Decizie: **Pasul 3D primeste `features` (lista de campuri optionale acceptate: `SOFA_SLEEPER`, `SOFA_STORAGE`, `BED_CUSTOM_SIZE`, `TABLE_OPEN_LENGTH`, `TABLE_CUSTOM_HEIGHT`, `BENCH_CUSTOM_HEIGHT`). Motorul refuza cu `validation.unknownAnswer` o configuratie care foloseste un camp nedeclarat (`piece3dFeaturesUsed`). Interfata arata comenzile noi doar cand pasul le declara. Pe versiunile vechi comportamentul e cel de azi; singura diferenta vizibila: refuzul vine acum cu `validation.unknownAnswer`, nu cu mesajul brut al schemei.

**Rationale: **Fara ea, o ciorna veche deschisa cu interfata noua ar fi salvat „extensibila”, pe care derivarea veche o ignora (firma nu o vedea, costul nu o includea).

**Impact: **shared `piece3d/features.ts`, `engine.ts`; `step-renderer.tsx` → `configurator3d-step.tsx` → `furniture-controls.tsx` / `catalog-controls.tsx` (prop-ul `features`).

### D-E10-10. Ecran de detalii dupa ecranul piesei (2026-11-14, proiectul etapei §4.4)

**Decizie: **`FinishPieceDef.detailSteps` (optional) pune intrebarile de detaliu imediat dupa ecranul piesei, pe ecranul propriu `piece:<VALUE>:details`, vizibile doar cu piesa bifata si independente de intrebarea comuna „Acelasi material…”. Folosit la dulapul din dormitor (interiorul) si la lavoar (tipul + cine il aduce).

**Rationale: **Ecranul piesei are deja pana la 3 intrebari (D-E6-9); detaliile nu mai incap acolo.

**Impact: **`piece-finish.ts` (`pieceDetailsGroup`); fara `detailSteps` pasii sunt identici (instantaneele v6 neschimbate). Contorul „Ecranul N din M” creste cu unu cand ecranul apare. Corectat dupa revizuirea de cod (m7 fluxuri): la baia v4, cu „Acelasi material…” = Da, ecranul comun (`piece:ALL`) vine inaintea ecranului lavoarului, ca clientul sa aleaga intai materialul (`finishStepsCommonFirst` in `bathroom.v4.ts`; aceiasi pasi, doar alta ordine; cu „Nu” ordinea ramane lavoar → detaliile lavoarului → dulap cu oglinda → coloana). `piece-finish.ts` neatins; ordinea generica a etapei 6 ramane.

### D-E10-11. „Vrei corpuri suspendate?” (2026-11-14, E10-N2)

**Decizie: **Intrebare optionala `wallCabinets` pe ecranul formei bucatariei: Cu corpuri suspendate / Fara corpuri suspendate / Nu stiu. Fara raspuns sau „Cu” = ca azi. „Fara” = piesa „Corpuri suspendate” nu se creeaza, dispar si intrebarile ei de material si deschidere (si zona ei de pe ecranul „Fronturi”), iar pe „Corpuri de baza” apare nota „Fără corpuri suspendate”. „Nu stiu” = piesa ramane, cu materialul si deschiderea date si nota „Corpuri suspendate: clientul vrea recomandarea firmei”.

**Rationale: **Varianta mica: lipsa = comportamentul de azi; firma propune la „Nu stiu”.

**Impact: **`kitchen.v5.ts`; un raspuns trimis pentru intrebarile ascunse e refuzat (`validation.unknownAnswer`). Categoria `KITCHEN_WALL_CABINETS`, 0 puncte.

### D-E10-12. Chiuveta = montaj + material, pe ecranul blatului (2026-11-14, E10-N3)

**Decizie: **Doua intrebari optionale: `sinkMounting` (Incastrata in blat / Montata sub blat) si `sinkMaterial` (Inox / Compozit (granit) / Ceramica), pe un ecran nou al blatului (`countertopScreen`), langa blat. Fara „cine o aduce” (nu e in c9-1). Firma vede „Chiuvetă: compozit (granit), montată sub blat”.

**Rationale: **Montajul schimba decupajul blatului, deci sta langa blat.

**Impact: **`kitchen.v5.ts`; categoriile `KITCHEN_SINK_MOUNTING`, `KITCHEN_SINK_MATERIAL`, 0 puncte. Nota la raspunsuri amestecate: D-E10-30.

### D-E10-13. Frigiderul, doar cand e bifat (2026-11-14, E10-N4)

**Decizie: **`fridgeType` (Incorporabil, in corp de mobilier / Independent) apare doar daca „Frigider” e bifat la electrocasnice, pe un ecran nou al electrocasnicelor (`appliancesScreen`). Nota „Frigider: încorporabil” se pune doar cu frigiderul bifat (garda in plus; validarea refuza oricum altfel).

**Rationale: **Intrebarea n-are sens fara frigider.

**Impact: **`kitchen.v5.ts`; categoria `KITCHEN_FRIDGE`, 0 puncte. Bucataria v5 are 7–8 ecrane in loc de 6.

### D-E10-14. Electrocasnicele si aparatele ajung in descrierea pieselor (2026-11-14, E10-N5, pasul 4 al planului)

**Decizie: **Bucatarie: pe „Corpuri de baza”, „Electrocasnice: cuptor, plită, hotă, …” (in ordinea bifelor), apoi frigiderul si chiuveta. Spalatorie: pe „Dulap încastrare electrocasnice”, altfel pe prima piesa, „Aparate: mașină de spălat și uscător suprapuse; Încărcare: frontală”.

**Rationale: **Pana acum raspunsurile apareau doar in rezumat, nu si in piesele trimise firmei.

**Impact: **Doar pe versiunile noi (`kitchen.v5.ts`, `laundry.v4.ts`); textele stau in fisierele fluxurilor, nu in `common.ts`. Versiunile vechi dau textele de azi.

### D-E10-15. Salteaua 120 × 200 si lungimea 190 (2026-11-14, E10-N6)

**Decizie: **`bedSize` primeste optiunea `D_120` („120 × 200 cm”). Intrebarea separata, optionala, `bedLength` (200 / 190 cm / Nu stiu) apare doar la o marime standard (nu la „Dimensiuni custom”). Descrieri: „saltea 120 × 200”, „saltea 140 × 190”, „saltea 140, lungimea o recomandă firma”. Fara puncte: `bedLength` nu emite niciun rand de scor; marimea intra ca azi, prin latimea saltelei. Corectat dupa revizuirea de cod: pe v4 salteaua „Dimensiuni custom” se scrie „saltea 70 × 160 cm (altă mărime)” (in locul englezismului „saltea custom …”, care ramane pe v2 / v3), iar textul de ajutor al ecranului saltelei are o cheie noua pe v4 (`flows.BEDROOM.v4.bedSize.info.body`) care pomeneste 120 × 200 si lungimea de 190 cm.

**Rationale: **Marimile saltelei nu au puncte nici azi.

**Impact: **`bedroom.v4.ts`; niciun rand de scor pentru `bedSize` / `bedLength`; `firm-text-v7.json`.

### D-E10-16. Stofa patului tapitat (2026-11-14, E10-N7)

**Decizie: **`bedFabric` (Tesatura / Bouclé / Catifea / Nu stiu), doar la patul tapitat, pe ecran propriu. Firma vede „Stofă: catifea”.

**Rationale: **Aceleasi trei ca tapiteria din 3D; ecranul saltelei are deja 3 intrebari.

**Impact: **`bedroom.v4.ts`; categoria `BED_FABRIC`, 0 puncte.

### D-E10-17. Interiorul dulapului din dormitor (2026-11-14, E10-N8)

**Decizie: **`wardrobeInterior`, alegere multipla optionala cu aceleasi 6 module ca dressingul (bare de agatat, rafturi, sertare, suport de pantofi, accesorii, iluminare LED) si „Nu stiu” exclusiv, pe ecranul `piece:WARDROBE:details`. Firma vede „Interior dulap: bare de agățat, rafturi, sertare”.

**Rationale: **„Ca la dressing” (planul); aceleasi texte (`interiorModulesText` din `common.ts`, importat, nemodificat).

**Impact: **`bedroom.v4.ts`; categoria `WARDROBE_INTERIOR` (se aduna pe fiecare modul bifat), 0 puncte.

### D-E10-18. Lavoarul (2026-11-14, E10-N9)

**Decizie: **`basinType` (Lavoar pe blat / Lavoar incastrat in blat / Blat cu lavoar integrat) si `basinSupply` (Il aduc eu / Sa-l aduca firma), optionale, pe ecranul `piece:VANITY_UNIT:details`. Firma vede „Lavoar: încastrat în blat, adus de client” (forma corectata dupa revizuire, D-E10-31).

**Rationale: **Firma face blatul si corpul dupa lavoar si trebuie sa stie daca il include in oferta.

**Impact: **`bathroom.v4.ts`; categoriile `BATHROOM_BASIN_TYPE`, `BATHROOM_BASIN_SUPPLY`, 0 puncte. Nota la raspunsuri amestecate: D-E10-31.

### D-E10-19. „Incarcare de sus” lipseste la aparatele suprapuse (2026-11-14, E10-N10)

**Decizie: **`washerLoading` (Incarcare frontala / Incarcare de sus / Nu stiu), pe ecranul nou al aparatelor (`applianceScreen`, langa amplasare); „de sus” e ascunsa la `STACKED` si un raspuns `TOP` acolo e refuzat si curatat.

**Rationale: **Nu se poate pune un uscator peste o masina cu incarcare de sus.

**Impact: **`laundry.v4.ts`; categoria `LAUNDRY_LOADING`, 0 puncte.

### D-E10-20. Piesele inalte pe camera; living-ul si holul (2026-11-14, E10-N11, E10-N12, E10-N13; de confirmat de PO)

**Decizie: **Piesele inalte (tavan + inaltime optionala): living — biblioteca, vitrina; birou — biblioteca, dulap; dormitor — dulap; baie — dulap cu oglinda, coloana; hol — dulap de hol, cuier cu panou; spalatorie — dulapul pentru electrocasnice, dulapurile de depozitare; balcon — dulapul inalt; debara — dulapurile. Living-ul nu mai cere inaltimea comodei TV, a masutei, a rafturilor si a piesei libere (raspunsul PO c5-2 e mai strict decat pasii planului). Holul primeste si el inaltimea optionala („aceeasi regula peste tot”). Candidati de intrebat: ansamblul TV cu dulapuri (living), rafturile de debara.

**Rationale: **Exact lista planului (c5 pasul 3), aplicata pe camerele noi.

**Impact: **Tabelul 5.0 din proiect; fisierele noi ale camerelor; docs/03 4.1.

### D-E10-21. Peretele „pentru context” ramane obligatoriu (2026-11-14, E10-N14)

**Decizie: **La balcon (lungimea si adancimea balconului), spalatorie (peretele) si debara (laturile) campul ramane obligatoriu, dar nu mai da marimea.

**Rationale: **PO c5-3: „un ecran putin mai lung”; firma pastreaza contextul.

**Impact: **`informativeSlot`. La balcon adancimea pastreaza pasul de 5 cm din v3 (D-E10-42).

### D-E10-22. Latimea holului, cu „Nu stiu — o masoara firma” (2026-11-14, E10-N15)

**Decizie: **`hallWidth` (Hol ingust (sub 1,2 m) / Hol generos / Nu stiu — o masoara firma), optionala, pe ecranul pieselor. Valoarea salvata e tot `FIRM_DECIDES`, cu eticheta proprie. Nu intra in descrierea pieselor: firma o vede din rezumatul camerei. Corectat dupa revizuirea de cod (m3 fluxuri): „Nu stiu” are si descriere proprie („Firma măsoară holul când vine la măsurători.”), subtitlul e neutru („Ajută firma să aleagă adâncimea pieselor.”), iar descrierile optiunilor nu mai promit o schimbare in piese (ingust: „Firma ține cont de lățimea holului când propune adâncimea pieselor.”; generos: „Loc suficient pentru piese de adâncime obișnuită.”).

**Rationale: **E o informatie despre camera, nu despre o piesa.

**Impact: **`hallway.v3.ts` (`firmDecidesLabelKey` pe `optionalChoiceStep`); categoria `HALLWAY_WIDTH`, 0 puncte.

### D-E10-23. Punctele canapelei; fotoliul si taburetul fara puncte noi (2026-11-14, d3 partea a doua; E10-N17, E10-N18; de confirmat de PO)

**Decizie: **Canapeaua v3 primeste puncte pe configuratie: locuri 2 / 3 / 4 = 0 / 1 / 2, sezlong (stanga sau dreapta) 1, dreapta 0, extensibila 2, lada 0 (`SOFA_SEATS`, `SOFA_LAYOUT`, `SOFA_SLEEPER`, `SOFA_STORAGE`). Fotoliul si taburetul raman pe v2, fara randuri noi (nu au locuri sau sezlong; marimea lor vine din `ROOM_SIZE`). Revizuirea de cod (M1 fluxuri) a aratat ca o canapea noua porneste cu 3 locuri, deci ORICE canapea noua costa +1 credit fata de azi, fara nicio alegere a clientului (cu sezlong +1, cu extensibila +2). Lasat asa (partea a doua a lui d3 din plan; randurile se pot regla din Admin → Marime proiect fara deploy); daca PO nu confirma, se pune 0 pe `SOFA_SEATS` / `SOFA_LAYOUT` si ramane doar `SOFA_SLEEPER:YES`.

**Rationale: **Pretul preluarii urmeaza marimea piesei (d3-1); extensibila creste costul (c9-3). Ponderile sunt propunerea proiectului, neconfirmate de PO.

**Impact: **`catalog-v3.ts` (`sofaScoreEntriesV3`); singurele randuri cu puncte din migrarea `20261115100000_form_v7_scores`. Exemple: 3 locuri 8 → 9; 4 locuri cu sezlong, extensibila, cu lada 8 → 13.

### D-E10-24. Piesele 3D: „Alta marime”, lungimea deschisa, inaltimi (2026-11-14, E10-N19, E10-N20, E10-N23; de confirmat de PO)

**Decizie: **Campuri noi optionale in configuratia 3D (D-E10-9): pat `bed.customSize { widthM 0,7–2,2; lengthM 1,6–2,4 }` (a cincea alegere „Alta marime”, porneste de la 120 × 200; o marime standard o sterge; gabaritul = saltea + 2 × sina + 4 cm pe latime, lungime + 20 cm pe adancime); masa `table.openLengthM` doar la masa extensibila (`table.shape = 'EXTENDABLE'`, ca in etapa 9 — nu exista un camp separat „extensibila”), intre latime + 0,3 m si min(latime + 1,2 m; 4 m), stearsa cand masa nu mai e extensibila; masa `table.customHeightM` pe tip (dining 0,70–0,80, cafea 0,30–0,55, consola 0,70–0,90 m; implicit inaltimea tipului); bancuta `bench.customHeightM` 0,35–0,55 m (implicit 0,45). Descrieri: „Saltea: 120 × 190 cm (altă mărime)”, „Lungime deschisă: 240 cm”, „Înălțime: 72 cm”. Enumul marimilor de saltea neschimbat. Toate cu 0 puncte; masa extensibila pastreaza `TABLE_EXTENDABLE:YES`.

**Rationale: **Limitele dormitorului pentru saltea; intervale firesti pe tip pentru inaltimi.

**Impact: **`furniture-config.ts` (normalizarea si `validFurnitureConfig`, aplicate si prin `editPieceConfig` din etapa 9), `furniture-model.ts`, `furniture-v5.ts`. La salteaua „Alta marime” textul standard al fluxului („saltea 160 × 200”) se inlocuieste cu cel ales. Dupa revizuirea de cod (m3 3D): `mattressSize` ramane salvat langa `customSize` (campul e obligatoriu in schema), dar toti consumatorii (gabaritul, geometria, descrierea, chips, costul, lista din interfata) citesc intai `customSize`; textul standard se scoate exact dupa marimea salvata, nu dupa o expresie regulata. Marimea camerei: D-E10-38.

### D-E10-25. Ce se vede cand o inaltime optionala ramane goala (2026-11-14, E10-N21)

**Decizie: **Clientul (Fisa cererii, Sumar, pagina cererii): „Nu ai dat-o — o stabilești cu firma”. Firma: „{slot}: nespecificată de client (de obicei 240 cm)”, mereu in cm; fara valoare tipica (de ex. dulapurile de depozitare de la spalatorie) doar „nespecificată de client”. Campul gol nu e rosu, nu are mesaj si nu intra in „N campuri necompletate”.

**Rationale: **Firma afla ca valoarea lipseste, nu ca e zero.

**Impact: **`dimension-check.ts` (starea `skipped`), `summary-rows.ts`, `room-spec-card.tsx`; pe cererile vechi `missing` lipseste, deci afisarea e identica.

### D-E10-26. Fara insigna „Recomandarea firmei” pe intrebarile noi (2026-11-14, E10-N22)

**Decizie: **„Nu stiu” la intrebarile noi = doar nota in descriere; insigna de pe fisa ramane pentru material si deschidere. Intrebarile noi nu intra in `firmRecommendations`.

**Rationale: **Insigna inlocuieste eticheta „Altul” la material / deschidere; intrebarile noi nu au asa ceva.

**Impact: **Niciuna in `room-spec-card.tsx`.

### D-E10-27. Ce NU intra in etapa 10 (2026-11-14, E10-N24 si PO c9-1)

**Decizie: **Nu intra: „Alta piesa” in baie si dormitor, husa detasabila la canapea, fotoliul rotativ / recliner, tablia patului, „tapitat da / nu” nou la banca / hol, intrebari noi la comoda TV, corpul suspendat, dulapul si biroul 3D, aparatele „standard / alta marime” la spalatorie, „cine aduce chiuveta”.

**Rationale: **PO c9-1 a ales doar grupele care schimba pretul.

**Impact: **Raman pentru o versiune viitoare, daca PO le cere.

### D-E10-28. Subtitlurile „acum” ale ecranelor de dimensiuni, altfel decat in proiect (2026-11-14, alegere `e10-now`; de confirmat de PO)

**Decizie: **Pe cheile existente (deci pe toate versiunile, si pe ciornele vechi) subtitlurile spun ce cer versiunile de azi, inclusiv v1: dormitor si birou „Lățimile cerute mai jos și înălțimea tavanului.”, living „Măsurile cerute mai jos (lățimi și, unde se cer, înălțimi) și înălțimea tavanului.”, spalatorie „Lungimea peretelui principal și înălțimea tavanului.”, balcon „… a balconului, plus înălțimea tavanului.”, debara „Lungimea fiecărei laturi mobilate și înălțimea tavanului.” (corectat dupa revizuirea de cod, m5 fluxuri: debaraua v1–v3 are si dulapuri inchise, deci nu „cu rafturi”), hol „…; înălțimea tavanului doar dacă ai ales dulapul de hol sau cuierul cu panou.”. La birou campul `shelvesTotal` se numeste „Lățimea zonei cu rafturi”. Baia si eticheta rafturilor din living raman neschimbate. Proiectul propunea „Lățimea fiecărei piese alese…”, fals pe v1 (dormitor si birou cer acolo „Lățime spațiu”) si pe v1 / v2 la living.

**Rationale: **Versiunea v1 inca se poate deschide (ciorne vechi, cereri vechi editate). Textul „tavanul doar daca ai piese inalte” sta doar pe cheile noi ale versiunilor noi.

**Impact: **8 chei RO + EN schimbate; nicio cheie noua sau stearsa.

### D-E10-29. Textele intrebarilor noi le-au scris agentii (2026-11-14, alegeri `e10-kd`, `e10-rooms-a`, `e10-rooms-b`, `e10-3d`; de confirmat de PO)

**Decizie: **Proiectul dadea doar etichetele optiunilor; titlurile, subtitlurile si descrierile sunt ale agentilor, de exemplu „Vrei corpuri suspendate?”, „Cum se montează chiuveta?”, „Ce fel de frigider ai?”, „Ce lungime are salteaua?”, „Ce stofă vrei pentru pat?”, „Ce vrei în interiorul dulapului?”, „Ce fel de lavoar vrei?”, „Cine aduce lavoarul?”, „Cum se încarcă mașina de spălat?”, „Cât de lat e holul?”, „Extensibilă (se face pat)”, „Știu lungimea mesei deschise”, „Vreau altă înălțime (de obicei …)”, plus subtitlurile noi ale ecranelor de dimensiuni pe versiunile noi. Pasii noi ai bucatariei au si etichete scurte pentru Sumar (`summaryLabel`).

**Rationale: **Fara texte, pasii nu se puteau afisa.

**Impact: **Fragmentele i18n ale agentilor; RO + EN.

### D-E10-30. Nota chiuvetei la raspunsuri amestecate (2026-11-14, alegere `e10-kd`; de confirmat de PO)

**Decizie: **Un raspuns + „Nu stiu” la celalalt: „Chiuvetă: compozit (granit), montajul îl recomandă firma” / „Chiuvetă: materialul îl recomandă firma, încastrată în blat”. „Nu stiu” la una si nimic la cealalta, sau „Nu stiu” la amandoua: „Chiuvetă: clientul vrea recomandarea firmei”.

**Rationale: **Proiectul nu acoperea cazul.

**Impact: **`kitchen.v5.ts`.

### D-E10-31. Nota lavoarului la raspunsuri amestecate (2026-11-14, alegere `e10-rooms-b`; de confirmat de PO)

**Decizie (corectata dupa revizuirea de cod, m2 fluxuri): **O singura nota, fara „; ” in interior (in descriere notele sunt despartite tocmai prin „; ”). Formele: tip + cine il aduce — „Lavoar: încastrat în blat, adus de client” / „Lavoar: pe blat, adus de firmă”; doar tipul — „Lavoar: pe blat”; doar cine il aduce — „Lavoar: adus de firmă”; tip + „Nu stiu” la cine il aduce — „Lavoar: încastrat în blat (cine îl aduce: recomandă firma)”; „Nu stiu” la tip + cine il aduce — „Lavoar: tipul îl recomandă firma, adus de client”; „Nu stiu” la amandoua (sau „Nu stiu” la una si nimic la cealalta) — „Lavoar: clientul vrea recomandarea firmei”. Forma de dinainte („Lavoar: încastrat în blat; îl aduce clientul”, „tipul: clientul vrea…”) nu mai exista.

**Rationale: **Proiectul dadea doar trei exemple; „îl aduce clientul” dupa „; ” parea o nota separata, iar „tipul: …: …” avea doua puncte la rand.

**Impact: **`basinNote` in `bathroom.v4.ts` (are si varianta EN, doar ca referinta; descrierea pleaca in romana); 20 de combinatii testate in `rooms-b.v7.test.ts`; `firm-text-v7.json`.

### D-E10-32. Dormitorul doar cu pat nu are ecran de dimensiuni (2026-11-14, alegere `e10-rooms-a`; de confirmat de PO)

**Decizie: **Pe dormitorul v4 pasul de dimensiuni apare doar cu dulap, comoda, comoda TV, masa de toaleta sau noptiere bifate (`visibleIf`). Patul nu are slot (latimea vine din saltea), deci doar cu pat nu ramane nimic de cerut; un raspuns de dimensiuni trimis oricum e refuzat. Lungimea camerei = latimea saltelei, ca inainte.

**Rationale: **Alternativa era un ecran gol care cere totusi raspunsul `{}`.

**Impact: **`bedroom.v4.ts`; ajutorul e2e trebuie sa stie ca ecranul poate lipsi.

### D-E10-33. Campurile de dimensiuni in ordinea literelor de pe plansa (2026-11-14, c5 pasul 1 si alegere `e10-ui`; de confirmat de PO)

**Decizie: **Cand exista plansa, campurile apar strict in ordinea literelor: A, B, C…, apoi H1, H2…, apoi H (tavanul); cele fara litera dupa ele, in ordinea fluxului. Se aplica pe toate versiunile (doar afisarea; raspunsul nu se schimba). La bucatarie ordinea devine A, B, C, D (adancimea insulei), L (lungimea ei), H. Inaltimile noi primesc pe planse literele H1, H2… (dormitor, birou, baie, hol).

**Rationale: **Regula din proiect, aplicata intocmai; D inaintea lui L e consecinta ordinii alfabetice.

**Impact: **`step-renderer.tsx`, `dimension-figures.tsx`.

### D-E10-34. „(optional)” langa eticheta, indiciul sub camp (2026-11-14, alegere `e10-ui`; de confirmat de PO)

**Decizie: **Un slot optional are „(opțional)” langa eticheta si, pe randul de sub camp, indiciul „de obicei 240 cm · 180–320 cm”, in unitatea aleasa de client (cu virgula in romana: „de obicei 2,4 m”). Indiciul nu sta in campul gol (placeholder). Eticheta se poate rupe pe doua randuri.

**Rationale: **Ca sa nu rupa randul campului la 390 px.

**Impact: **`step-renderer.tsx`; cheile `Configurator.dimensions.optionalTag`, `Configurator.dimensions.typicalHint`. Ajutorul e2e care cauta campul dupa eticheta trebuie sa accepte sufixul „(opțional)”.

### D-E10-35. Cardul saltelei 120 × 200 e un desen (2026-11-14, alegere `e10-ui`; de confirmat de PO)

**Decizie: **`D_120` foloseste un desen liniar (`IlluBed120`, aceeasi familie de desene ca 90 … 180); celelalte marimi au fotografii (`mattress-90` … `mattress-180`), deci cardul 120 arata altfel decat vecinii lui.

**Rationale: **Nu exista fotografia `mattress-120.png`; uniformitatea cere o imagine noua.

**Impact: **`illustrations/index.tsx`.

### D-E10-36. Stofele patului sunt mostre desenate (2026-11-14, alegere `e10-ui`; de confirmat de PO)

**Decizie: **Tesatura / bouclé / catifea au mostre SVG cu textura, nu mostrele de culoare din 3D (cum propunea proiectul).

**Rationale: **Ilustratiile nu se leaga de fisierele 3D; se poate schimba usor.

**Impact: **`illustrations/*`.

### D-E10-37. Plansa dormitorului deseneaza patul si a doua noptiera, pe toate versiunile (2026-11-14, c5 pasul 1, alegere `e10-ui`)

**Decizie: **Patul apare ca silueta fara litera (cand e bifat), noptierele ca pereche, cate una de fiecare parte; fara pat, a doua noptiera sta langa prima. Walk-in-ul dressingului v5 are plansa proprie cu trei pereti A / B / C si usa pe al patrulea; dressingul v3 / v4 ramane cu doua laturi.

**Rationale: **Pasul „acum” al planului (fara versiune noua).

**Impact: **`dimension-figures.tsx` (`WalkInPlanFigure`, `rowFigure` cu piese fara slot).

### D-E10-38. Patul „Alta marime” nu costa in plus: marimea pentru cost plafonata la 1,8 m (2026-11-14, corectata dupa revizuirea de cod — M2 3D; de confirmat de PO)

**Decizie: **Pe PIECE_BED v5, lungimea camerei = min(latimea saltelei alese, 1,8 m) (`BED_CUSTOM_SIZE_SCORE_WIDTH_MAX_M`). O saltea de 2,0–2,2 m ramane la `ROOM_SIZE:UNDER_2M`, ca cea mai lata saltea standard (180 × 200): acelasi cost ca pe v4. Raman reale: lungimea saltelei (`widthM`), gabaritul si geometria 3D, descrierea pentru firma („Saltea: 220 × 200 cm (altă mărime)”, „Configurat 3D: 233 × 100 × 220 cm”). Prima varianta (lungimea = latimea reala, deci +2 credite la 2,0–2,2 m) a fost schimbata.

**Rationale: **PO c9-3: un raspuns nou nu schimba costul, in afara de „fara corpuri suspendate” si canapeaua extensibila. De confirmat de PO daca vrea ca un pat mai lat de 1,8 m sa coste mai mult (atunci se scoate plafonul).

**Impact: **`furniture-v5.ts`. Efect secundar: `lengthM` e si lungimea camerei salvata in `request_rooms`, deci la o saltea de 2,2 m camera are 1,8 m (la pat lungimea camerei a fost mereu latimea saltelei, nu a cadrului). O lungime reala separata ar cere un camp nou in motor (de ex. `DerivedRoom.sizeLengthM`), nefacut. Test in `v5.test.ts` (220 × 200 = acelasi scor ca 180 × 200 pe v4).

### D-E10-39. Campurile optionale din 3D se pornesc cu o bifa (2026-11-14, alegere `e10-3d`; de confirmat de PO)

**Decizie: **„Știu lungimea mesei deschise” (doar la masa extensibila) si „Vreau altă înălțime (de obicei 75 cm)” (masa) / „(de obicei 45 cm)” (bancuta). Debifat = campul lipseste din configuratie. Bifat = camp cu valoarea de pornire: lungimea inchisa + 60 cm (adusa in interval), respectiv inaltimea obisnuita a tipului. Canapeaua: comutatoarele „Extensibilă (se face pat)” si „Ladă de depozitare” (debifat = cheia scoasa; se pastreaza la schimbarea locurilor sau a formei). Dupa revizuirea de cod (m2 3D): lungimea deschisa aleasa e tinuta minte la ocolul prin alt tip (Dining → Cafea → Dining), prin masa rotunda, la debifarea si rebifarea „Extensibilă” si la o masa scurtata si lungita (adusa in intervalul lungimii de acum), ca bifa „Extensibilă” din etapa 9; se salveaza doar cat masa e extensibila; dupa ce omul debifeaza „Știu lungimea mesei deschise”, nu mai revine.

**Rationale: **Un glisor nu poate fi „gol”.

**Impact: **`furniture-controls.tsx`, `catalog-controls.tsx`, `config-chips.ts`.

### D-E10-40. Inaltimea mesei se sterge MEREU la schimbarea tipului (2026-11-14, alegere `e10-3d`, corectata dupa revizuirea de cod — m1 3D; de confirmat de PO)

**Decizie: **La orice schimbare a tipului mesei inaltimea aleasa se sterge: revine inaltimea obisnuita a tipului nou, bifa „Vreau altă înălțime” se debifeaza, iar indiciul arata valoarea noului tip (dining 75 cm → consola: 80 cm, bifa debifata). Fara mesaj de motiv. Prima varianta o stergea doar cand nu mai incapea in intervalul noului tip; asa o masa dining de 75 cm trecuta pe consola ramanea la 75 cm, langa indiciul „de obicei 80 cm”.

**Rationale: **Inaltimea aleasa tine de tipul mesei; la alt tip omul porneste de la valoarea fireasca.

**Impact: **`furniture-controls.tsx` (interfata); normalizarea din `furniture-config.ts` sterge in continuare o inaltime din afara intervalului tipului. Test in `furniture-controls-features.test.tsx`.

### D-E10-41. Textele pentru firma alese de agenti (2026-11-14, alegeri `e10-rooms-a`, `e10-rooms-b`, `e10-3d`; de confirmat de PO)

**Decizie: **Stofele „țesătură”, „bouclé”, „catifea”; LED-ul din interiorul dulapului „iluminare LED” (textul dressingului); lavoarul in forma din D-E10-31; incarcarea „frontală” / „de sus”. „Extensibilă: nu” / „Ladă de depozitare: nu” apar doar daca configuratia are explicit `false` (interfata scoate cheia la debifare, deci in practica nu apar).

**Rationale: **Proiectul nu dadea toate textele.

**Impact: **Fisierele fluxurilor; `describeCatalogOptions`. Descrierile se salveaza in romana, cu diacritice (testul „fara coduri interne” trece pe toate versiunile).

### D-E10-42. Ordinea sloturilor la baie; pasul adancimii balconului (2026-11-14, alegere `e10-rooms-b`)

**Decizie: **La baia v4 sloturile urmeaza ordinea pieselor din lista (nu ordinea bifarii, ca in v3). Adancimea balconului (`balconyDepth`) pastreaza pasul de 5 cm din v3 (constructorul comun pune 10 cm); validarea nu verifica pasul.

**Rationale: **Ordine stabila; acelasi pas ca azi.

**Impact: **`bathroom.v4.ts`, `balcony.v4.ts`.

### D-E10-43. Plaja schemei 3D largita doar cat incap campurile noi (2026-11-14, alegere `e10-3d`)

**Decizie: **`PIECE3D_RULES`: pat latime 0,83–2,42 / adancime 1,8–2,6 m, masa inaltime 0,3–0,9 m, bancuta 0,35–0,55 m. Configuratiile fara campuri noi sunt fixate in continuare de `validFurnitureConfig` pe gabaritul standard, deci acceptarea pe versiunile vechi e neschimbata. `validFurnitureConfig` nu mai arunca exceptie la o optiune in afara plajei: intoarce `false`, iar eroarea ramane cea a schemei (`validation.answerInvalid`).

**Rationale: **Gabaritul patului cu „Alta marime” si inaltimile noi nu incapeau in plaja veche.

**Impact: **`piece3d/config.ts`, `furniture-config.ts`; test „configuratiile vechi identice”.

### D-E10-44. Abaterile tehnice ale fundatiei (2026-11-14, alegeri `e10-found`)

**Decizie: **Schemele verifica doar plaja fiecarui camp nou (`openLengthM` 1,5–4 m, `customHeightM` la masa 0,3–0,9 m); regulile care depind de alte campuri sunt in `validFurnitureConfig` / normalizare (D-E10-24). Constantele exportate: `BED_CUSTOM_SIZE_LIMITS`, `TABLE_OPEN_LENGTH_ACCEPTED`, `TABLE_CUSTOM_HEIGHT`, `TABLE_CUSTOM_HEIGHT_ACCEPTED`, `BENCH_CUSTOM_HEIGHT`. `optionalChoiceStep` are in plus `firmDecidesLabelKey` (eticheta proprie de la hol). Fixture-urile lasa sloturile optionale goale si in varianta `requiredOnly`, nu doar in `last`. Exporturi in plus: `FIRM_DECIDES_NOTE_TEXT`, `SlotRange`, `OptionalChoiceDef`, `pieceDetailsGroup`, `catalogFlowRegistryV3`, `catalogFlowVersionsV3`, `pieceSofaFlowV3`.

**Rationale: **Plajele dependente de alte campuri nu se pot scrie in schema fiecarui camp.

**Impact: **shared `questionnaire`; afecteaza doar instantaneele v7.

### D-E10-45. Texte noi de interfata si de administrare (2026-11-14, alegeri `e10-ui`, `e10-seed`; de confirmat de PO)

**Decizie: **In engleza golul se spune „Not given — you'll agree it with the company” (glosarul cere „company”, nu „firm”). Cheie in plus `Configurator.roomSpec.dimNotGivenPlain` („nespecificată de client”, fara valoare tipica). In Admin → Marime proiect cele 14 grupuri noi au nume omenesti („Bucătărie · Corpuri suspendate”, „Canapea · Locuri” …); la „Cine aduce lavoarul” optiunile sunt la persoana a III-a („Îl aduce clientul” / „Îl aduce firma”), pentru ca le citeste adminul; „Canapea · Extensibilă” si „Canapea · Ladă de depozitare” arata „Da”, ca „Masă · Extensibilă”.

**Rationale: **Glosarul (docs/glosar.md) si cititorul fiecarui ecran.

**Impact: **Fragmentele `e10-ui`, `e10-seed`.

### D-E10-46. Balcon, spalatorie, debara: marimea = min(suma latimilor pieselor, peretele) (2026-11-14, dupa revizuirea de cod — M3 fluxuri)

**Decizie: **Pe BALCONY / LAUNDRY / PANTRY v4 lungimea camerei pentru marime (`lengthM`) = min(suma latimilor pieselor, „peretele”). „Peretele” = exact ce dadea marimea pe v3: la balcon `balconyLength`, la spalatorie `runA`, la debara suma laturilor folosite (dupa `wallsUsed`). Fara nicio latime de piesa (ciorna partiala) marimea = peretele, deci tot cea de pe v3; fara nicio masura, 0 (cu „Am deja un proiect” intra lungimea aproximativa, ca inainte). Validarea nu blocheaza nimic: clientul poate scrie latimi mai mari decat peretele (piesele pot sta pe mai multi pereti), dar costul nu creste din ele. Pe aceste camere versiunea noua nu poate costa niciodata mai mult decat cea veche.

**Rationale: **Suma latimilor nu era comparata cu nimic: o banca de 3 m si un blat de 4 m pe un balcon de 1,5 m dadeau 7 m (`OVER_4M`, +4 credite fata de azi), la spalatorie un perete de 0,8 m cu piese de 10,2 m. PO c5-3 a ales latimea pieselor ca sa SCADA costul la piesele mici.

**Impact: **`balcony.v4.ts`, `laundry.v4.ts`, `pantry.v4.ts`. Exemplele B, C, F raman la fel. Efect secundar: `lengthM` intra si in `request_rooms` ca lungime a camerei, deci firma vede lungimea plafonata (peretele ramane oricum in rezumat si pe fisa). Teste in `rooms-b.v7.test.ts` (cazul revizorului 1,5 m cu 3 + 4 m → 1,5 m `UNDER_2M`; o grila lungimi × latimi: marimea pe v4 nu e niciodata peste cea de pe v3, la balcon si la spalatorie).

### D-E10-47. Dressingul walk-in: latura C intra in marime (2026-11-14, dupa revizuirea de cod — M2 fluxuri; lasat asa, de confirmat de PO)

**Decizie: **Pe DRESSING v5 walk-in-ul cere A, B si C, iar marimea = suma celor trei. Acelasi dressing (A 1,5 m + B 1,5 m = 3 m, `FROM_2_TO_4M`, 3 puncte pe v4) cu C 1,5 m are 4,5 m (`OVER_4M`, 5 puncte pe v5): +2 credite. Cu C pana la 1,0 m (total ≤ 4 m) costul ramane 3; de la C = 1,1 m urca la 5. Fara C walk-in-ul nu se mai poate publica pe v5 (`validation.dimensionRequired`).

**Rationale: **Coordonatorul a lasat regula: a treia latura e mobilier real, ca la dressingul in U, deci intra in marime. Cealalta varianta (C doar pentru context) ramane la PO.

**Impact: **`dressing.v5.ts` neschimbat; cifrele sunt testate in `kd.v7.test.ts`. Cazul nu e in exemplele de cost din `score-v7.spec.ts` (de completat de coordonator, daca e cazul).

### D-E10-48. Textul nevalid intr-un camp de dimensiune optional = `null`, refuzat (2026-11-14, dupa revizuirea de cod — M1 3D / interfata)

**Decizie: **Intr-un slot OPTIONAL, un text care nu se poate citi ca numar („abc”, „12,,5”, „2,4m”) se scrie in raspuns ca `null`, nu ca cheie stearsa. „Continua” nu trece (campul e rosu, cu „Scrie un număr, de ex. 2,5”, iar cota lui e rosie pe plansa), publicarea e refuzata (`validation.dimensionOutOfRange`, si pe server), iar Sumarul si Fisa nu mai arata „Nu ai dat-o”. Campul nu se numara la „N campuri necompletate” (numara doar obligatoriile). Golul adevarat ramane cheie lipsa. Slotul OBLIGATORIU are comportamentul din etapa 8 (text nevalid → cheia se sterge → „Completează câmpul …”).

**Rationale: **Inainte textul nevalid trecea drept „gol”: omul vedea un mesaj de eroare, dar formularul mergea mai departe, iar firma primea „nespecificată de client” (lectia etapei 1).

**Impact: **`use-decimal-field.ts` (`onValue(…, { invalid })`, ignorat de ceilalti apelanti), `step-renderer.tsx`, `room-screens.ts`; 8 teste in `step-renderer-v7.test.tsx`. Pe versiunile vechi (fara sloturi optionale) nimic schimbat.

### D-E10-49. Textul nevalid se pierde la plecarea de pe ecran, dar campul ramane marcat (2026-11-14, dupa revizuirea de cod — limita lasata)

**Decizie: **Daca omul pleaca de pe ecran cu text nevalid intr-un camp optional si se intoarce, textul scris nu mai e acolo: campul apare gol, dar raspunsul e tot `null`, deci la „Continua” e marcat „Scrie un număr”. Ca sa-l lase gol, omul scrie ceva si sterge.

**Rationale: **Ciorna de text a campului nu se salveaza (ca la etapa 8). Pasul nu trece cu o valoare gresita, iar firma nu primeste nimic inventat.

**Impact: **Niciunul in date.

### D-E10-50. Studio 3D nu poate aduce campurile noi in cost sau la firma (2026-11-14, verificare dupa revizuirea de cod — m6 3D)

**Decizie: **Schema scenelor din Studio (`studio.schemas.ts`, `pieceConfig3dSchema`) ramane neschimbata si accepta campurile noi. Nu e o gaura: in cerere ajunge doar camera („Trimite în cerere” → camera `PIECE_*` cu `answers.config3d`), care la publicare trece prin `validateRoomAnswers` pe versiunea ei, cu verificarea `features`; serverul (`studio-publication.ts`) cere ca piesa din scena sa fie identica cu `config3d`-ul camerei. Pe versiunile vechi campurile noi sunt refuzate, pe cele curente primite exact ca din configurator. Interfata Studio nu le poate produce (pasul 3D din Studio nu primeste `features`). O scena facuta de mana doar salveaza campuri pe care nu le citeste nimeni in afara camerei 3D read-only a firmei.

**Rationale: **Simetria cu D-E10-9 nu e necesara: costul si descrierea vin doar din camera.

**Impact: **Test nou in `piece3d/features.test.ts` („etapa 10 — Studio”).

### D-E10-51. Dulapul de electrocasnice de la spalatorie cere tavanul (2026-11-14, dupa revizuirea de cod — m6 fluxuri; lasat asa, de confirmat de PO)

**Decizie: **Pe LAUNDRY v4 dulapul pentru electrocasnice e mereu „piesa inalta”: cere tavanul si are inaltime optionala, si la „doar masina de spalat”, unde valoarea tipica e 0,9 m (corp sub blat). Varianta de intrebat: piesa inalta doar la aparatele suprapuse (`STACKED`).

**Rationale: **Lista pieselor inalte e cea din proiect (E10-N11); contrazice insa litera lui c5-1 („doar cand exista o piesa inalta”) cand corpul e sub blat.

**Impact: **`laundry.v4.ts` neschimbat.

### D-E11-1. Proprietarul are mereu toate drepturile pe campurile ofertei; coloana lui nu se editeaza (2026-11-13, PO h1-2)

**Decizie: **Rolul OWNER din `company_members` trece mereu verificarea campurilor ofertei (`editableOfferFields` in `companies.constants.ts`, folosit de `QuotesService.assertFieldPermissions`), fara sa citeasca `company_offer_field_permissions`. `GET /companies/me` arata OWNER cu toate campurile bifate (`effectiveOfferFieldPermissions`). In pagina firmei coloana „Proprietar” e bifata, dezactivata si legata de explicatia „Proprietarul poate modifica mereu toate câmpurile ofertei…”. Inlocuieste regula „Owner-ul ajusteaza matricea” in sensul ca isi putea scoate singur drepturile.

**Rationale: **Raspunsul PO (recomandarea): nimeni nu se mai poate bloca singur; un proprietar cu randurile debifate nu mai putea trimite oferte.

**Impact: **`companies.constants.ts`, `quotes.service.ts`, `companies.service.ts` (`getMyCompany`, `updateOfferPermissions`), `offer-permissions-section.tsx`. docs/03 4.13.

### D-E11-2. Firma fara niciun rand de permisiuni primeste matricea de la inscriere (2026-11-13, pasul 1 al planului; PO h1-2)

**Decizie: **Daca firma nu are NICIUN rand in `company_offer_field_permissions`, rolurile care nu sunt proprietar primesc matricea de la inscriere (`defaultOfferFieldPermissions`, o singura sursa): MANAGER tot, EMPLOYEE_TRUSTED tot in afara de PRICE, EMPLOYEE_MANAGED nimic. Firma care are randuri ramane pe ele: un rand lipsa pentru un rol (altul decat proprietarul) = „nu are voie”, ca inainte. Matricea implicita nu da nimanui mai mult decat cea de la inscriere.

**Rationale: **Firmele demo aprobate ulterior nu aveau randuri, iar serverul refuza orice camp; acum o firma fara randuri poate oferta. Riscul din plan (o firma care si-a sters intentionat randurile) nu exista in interfata: aceasta nu poate sterge randuri, doar le schimba.

**Impact: **`effectiveOfferFieldPermissions`, `editableOfferFields`; `quotes.service.ts` numara randurile firmei doar cand rolul nu are randuri. docs/03 4.13.

### D-E11-3. Datele demo creeaza permisiunile pentru toate firmele (2026-11-13, pasul 1 al planului)

**Decizie: **`prisma/seed-demo.ts` scrie matricea de la inscriere (`defaultOfferFieldPermissions`) pentru fiecare firma demo, indiferent de stare (inainte doar pentru cele `APPROVED` la incarcare). Firmele din `seed-inspiration.ts` si `seed-green-inspiration.ts` nu primesc randuri: nu au membri, iar D-E11-2 le acopera oricum.

**Rationale: **O firma demo aprobata ulterior trebuie sa poata oferta imediat.

**Impact: **Doar seed-ul local; firmele demo deja existente pe productie nu se rescriu (le acopera D-E11-1 si D-E11-2).

### D-E11-4. Colegul isi face singur cont de Firma; e adaugat dupa e-mail si primeste clopotel + e-mail (2026-11-13, PO h1-1)

**Decizie: **Ramane fluxul de azi: colegul se inregistreaza singur ca Firma, apoi proprietarul sau managerul il adauga dupa e-mail. Formularul arata cei doi pasi deasupra campurilor, iar un e-mail fara cont de firma primeste un mesaj clar pe camp (D-E11-8). Adaugarea scrie evenimentul `company.member_added` prin outbox, in aceeasi tranzactie (cheie `company.member_added:<id randului din company_members>`), catre colegul adaugat: clopotel („Ai fost adăugat în echipa unei firme”) + e-mail („Ai fost adăugat în firma X”, cu rolul si „Deschide panoul firmei”). Cel care adauga nu primeste nimic (`actorUserId`). Fara invitatie cu link, fara tabele noi.

**Rationale: **Raspunsul PO (recomandarea): fara date noi; colegul nu mai afla din intamplare ca a fost adaugat.

**Impact: **`companies.service.ts` (`addMember`), `event-bus.service.ts`, `notification-emails.service.ts`, `notification-bell.tsx`, `use-socket.ts`, `team-section.tsx`. docs/03 4.7, docs/02 3.5.

### D-E11-5. O singura poza pe lucrare din portofoliu, incarcata din calculator (2026-11-13, alegere marunta din plan)

**Decizie: **O lucrare din portofoliu are cel mult o poza, incarcata de firma prin legaturi presemnate (presign → PUT → confirm, ca la fisierele cererii), nu o adresa de poza scrisa de om. „Schimba poza” o inlocuieste pe cea veche.

**Rationale: **Alegerea marunta din plan (se poate schimba), fara date noi; incape in estimare.

**Impact: **`portfolio-images.service.ts`, rutele noi de portofoliu, `portfolio-section.tsx`. docs/03 4.6, docs/02 3.4.

### D-E11-6. Incercarea de a schimba drepturile proprietarului e ignorata, fara eroare (2026-11-14, alegere `e11-team`; de confirmat de PO)

**Decizie: **`PUT /companies/me/offer-permissions` scoate in tacere randurile `role = OWNER` din cerere si salveaza restul. Randurile OWNER vechi din baza raman cum sunt; doar nu mai conteaza. Interfata nu mai trimite randurile proprietarului.

**Rationale: **Un refuz cu eroare ar fi stricat clientii vechi (o pagina deschisa inainte de lansare) care trimit matricea intreaga.

**Impact: **`companies.service.ts` (`updateOfferPermissions`).

### D-E11-7. Prima salvare la o firma fara randuri scrie intai matricea de la inscriere (2026-11-14, alegere `e11-team`; de confirmat de PO)

**Decizie: **Daca firma nu are niciun rand, salvarea scrie intai matricea de la inscriere (`createMany`, `skipDuplicates`), apoi schimbarile trimise, in acelasi lot.

**Rationale: **Fara asta, o salvare partiala ar fi creat randuri doar pentru o parte din roluri, iar celelalte ar fi trecut de pe matricea implicita pe „nu are voie” (D-E11-2).

**Impact: **`companies.service.ts` (`updateOfferPermissions`).

### D-E11-8. Cod nou `MEMBER_NO_COMPANY_ACCOUNT`, acelasi raspuns pentru „nu exista” si „cont de client” (2026-11-14, alegere `e11-team`; de confirmat de PO)

**Decizie: **`POST /companies/me/members` cu un e-mail care nu are cont activ de tip Firma raspunde 404 `MEMBER_NO_COMPANY_ACCOUNT` (inainte `NOT_FOUND`), cu acelasi `message` si cand contul nu exista, si cand e cont de client. Interfata arata „Persoana nu are încă un cont de firmă. Roag-o să se înregistreze ca Firmă cu acest e-mail, apoi adaug-o aici.” sub campul de e-mail; mesajul dispare cand se schimba e-mailul.

**Rationale: **Mesajul cerut de plan pe camp; raspunsul nu dezvaluie mai mult decat inainte (nu spune daca e-mailul are cont de client).

**Impact: **`error-codes.ts`, `docs/ERROR_CODES.md`, `team-section.tsx`.

### D-E11-9. E-mailul catre colegul adaugat: doar din firme aprobate, o data la 24 h; legatura la pagina firmei (2026-11-14, alegere `e11-team`, corectata dupa revizuirea de cod — M1 permisiuni; de confirmat de PO)

**Decizie: **Clopotelul `company.member_added` pleaca mereu. E-mailul pleaca doar daca: firma e `APPROVED` (citit la trimitere, in `recipientsFor`); acelasi coleg NU a mai fost adaugat in aceeasi firma in ultimele 24 de ore (`MEMBER_ADDED_EMAIL_DEDUP_MS`: `addMember` numara, in tranzactia adaugarii, randurile `domain_event_outbox` `company.member_added` cu aceeasi tinta si acelasi `payload.companyId`; daca gaseste, pune `emailSuppressed: true` in payload); contul are e-mail confirmat si e abonat la e-mailuri, ca toate celelalte. Fara Reply-To de suport. Subiectul e text simplu (`subjectText`: fara `esc()`, fara caractere de control / randuri noi); corpul ramane escapat. Legatura (si cea din clopotel) duce la `/company`. Titlul clopotelului e fix, fara numele firmei; numele e in e-mail (completat la livrare din `companyId`).

**Rationale: **Revizuirea: o firma neverificata, cu un nume ales liber (de ex. „Ai castigat…”), putea trimite in bucla, prin adaugare–scoatere, e-mailuri din domeniul Cozy Home unui cont strain. Numele unei firme aprobate a fost vazut de admin. Outbox-ul e scris sincron in tranzactie, deci o bucla rapida nu poate ocoli numararea (notificarile sunt scrise asincron de worker).

**Impact: **`notification-emails.service.ts`, `notification-bell.tsx`, `companies.service.ts` (`addMember`), `companies.constants.ts`. Completat de D-E11-29.

### D-E11-10. Poza de portofoliu sta pe randul `attachments`, fara coloana noua; `image_url` doar pentru lucrarile vechi (2026-11-14, alegere `e11-place`; de confirmat de PO)

**Decizie: **Nicio migrare. Incarcarea se scrie in `attachments` cu `entity_type = 'COMPANY_PORTFOLIO'` (text liber) si `entity_id = company_id` cat asteapta, apoi se muta pe lucrare (`entity_id` = id-ul lucrarii) doar daca e SAFE. Poza veche a lucrarii (alt rand `COMPANY_PORTFOLIO` pe aceeasi lucrare) si `image_url` se scot. `company_portfolio_items.image_url` nu se mai scrie: `PortfolioItemDto.imageUrl` e refuzat (`VALIDATION_ERROR`); lucrarile vechi cu `image_url` se afiseaza ca inainte. Raspunsurile (`GET /companies/me`, `/companies/partners`) dau in `imageUrl` legatura presemnata a pozei SAFE, altfel adresa veche.

**Rationale: **O coloana noua ar fi cerut migrare; tabelul generic de fisiere tine deja cheia, starea scanarii si regulile de stergere.

**Impact: **`portfolio-images.service.ts`, `companies.service.ts`, `company.dto.ts`. docs/04. Ramane in shared `portfolioItemSchema.imageUrl`, nefolosit de interfata (de scos la o atingere viitoare).

### D-E11-11. Reguli mai stricte pentru pozele de portofoliu (publice) (2026-11-14, alegere `e11-place`; de confirmat de PO)

**Decizie: **Doar JPEG / PNG / WebP (nu PDF / ZIP / SVG), cel mult 25 MB. Verificarea dupa CONTINUT (`detectImageMime`: semnatura de la inceputul fisierului = tipul declarat, altfel BLOCKED) se face doar pentru `COMPANY_PORTFOLIO`; fisierele cererii raman cum erau. Cel mult 3 incarcari neatasate deodata pe firma (`MAX_STAGED_PORTFOLIO_UPLOADS`); cele neatasate mai vechi de o ora se sterg (rand + fisier) la urmatoarea incarcare a firmei. Corectat dupa revizuirea de cod (m2 securitate): stergerea se face rand cu rand, conditionat pe `entity_type`, `entity_id = firma` si aceeasi cheie, iar fisierul se sterge doar daca randul chiar s-a sters — o poza atasata intre citire si stergere ramane.

**Rationale: **Poza de portofoliu e publica (pagina „Firme partenere”), deci un fisier HTML / SVG deghizat nu are voie sa treaca. La fisierele cererii o verificare stricta ar fi blocat pozele clientilor cu extensia gresita.

**Impact: **`uploads.service.ts` (`STRICT_CONTENT_ENTITY_TYPES`), `image-sanitizer.ts`, `portfolio-images.service.ts`. docs/02 3.4.

### D-E11-12. Poza e optionala la adaugarea unei lucrari (2026-11-14, alegere `e11-place`; de confirmat de PO)

**Decizie: **O lucrare se poate adauga fara poza (ca inainte cu adresa pozei); poza se poate pune si mai tarziu („Adaugă o poză” / „Schimbă poza” pe card).

**Rationale: **Nu schimbam ce era permis; pasul de portofoliu din card cere doar o lucrare.

**Impact: **`PortfolioItemDto.attachmentId?`.

### D-E11-13. Coordonatele locatiei le calculeaza serverul (Nominatim), nu Google (2026-11-14, alegere `e11-place`; de confirmat de PO)

**Decizie: **Interfata nu mai trimite `lat` / `lng`. Serverul geocodeaza adresa (`GeoService`, Nominatim, invarianta 3.8, cache 90 de zile). La modificare, daca adresa, orasul si judetul raman aceleasi (comparate fara majuscule si spatii in plus), coordonatele salvate raman. Clientii vechi pot trimite in continuare amandoua coordonatele. Sugestiile Google raman doar ajutor la scris (completeaza judetul si orasul); fara cheie Google campul e text simplu. Blocul / apartamentul pierdute de sugestie se lipesc la sfarsitul adresei.

**Rationale: **Componenta de adresa e „doar UI” (fara coordonate Google salvate), iar cererile se geocodeaza deja pe server; acelasi drum pentru locatii.

**Impact: **`companies.service.ts` (`resolveLocationCoords`), `company.dto.ts`, `locations-section.tsx`, `address-autocomplete.tsx` (prop `label`). docs/02 3.8, docs/03 4.8. Dupa revizuirea de cod: limitele din D-E11-22 … D-E11-24, nota „doar orasul” (D-E11-27); coordonatele scrise de mana raman acceptate de API (D-E11-34).

### D-E11-14. Valorile din selectorul de raza (2026-11-14, alegere `e11-place`; de confirmat de PO)

**Decizie: **2, 5, 10, 15, 20, 30, 50, 75, 100, 150, 200, 300 km (pornind de la `MIN_COVERAGE_RADIUS_KM` = 2). Implicit 50 la adaugare, ca inainte. O raza salvata care nu e in lista apare ca optiune in plus. Serverul accepta in continuare 2–1000 km.

**Rationale: **Planul cerea un selector, fara valori.

**Impact: **`locations-section.tsx` (`RADIUS_OPTIONS_KM`).

### D-E11-15. Plafoanele locatiilor apar ca mesaj al formularului (2026-11-14, alegere `e11-place`)

**Decizie: **`COMPANY_LOCATION_CHANGE_LIMIT` (schimbari pe 24 h) si `COMPANY_LOCATION_LIMIT_REACHED` (numar de locatii) apar ca mesaj al formularului; `GEOCODING_FAILED` sub campul de adresa, raza sub minim sub selector.

**Rationale: **Plafoanele nu tin de un singur camp.

**Impact: **`locations-section.tsx`.

### D-E11-16. Pasul „permisiunile ofertei” din card e doar o legatura optionala (2026-11-14, alegere `e11-dash`, corectata dupa revizuirea de cod — m1 permisiuni, hotararea coordonatorului; de confirmat de PO)

**Decizie: **OFFER_PERMISSIONS ramane in card doar la proprietar, ca legatura „opțional” spre matrice (ca echipa), mereu `done: false`, si NU intra in progres. Serverul nu mai numara randurile de permisiuni (`offerPermissionRows` scos din `CompanySetupFacts` si din interogare). Prima varianta („facut cand firma are macar un rand”) era practic mereu „Făcut”: firmele reale primesc randurile la inscriere, iar cu matricea implicita (D-E11-2) lipsa randurilor nu mai e o problema de rezolvat.

**Rationale: **Planul cerea permisiunile „văzute / setate”, ceea ce nu se poate masura fara date noi (coloana sau jurnal — varianta (c) a revizorului, neaplicata). Varianta (b), pastrarea, ar fi aratat o bifa la un pas pe care proprietarul nu l-a deschis.

**Impact: **`companySetupSteps`, `loadCompanySetup`, comentariul din shared `company.schemas.ts`, `company-setup-card.tsx`.

### D-E11-17. Progresul = 3 pasi obligatorii, la proprietar si la manager (2026-11-14, alegere `e11-dash`, corectata dupa revizuirea de cod; de confirmat de PO)

**Decizie: **Pasii, in ordine: PORTFOLIO, LOCATIONS, BILLING_EMAIL (obligatorii), TEAM (optional), OFFER_PERMISSIONS (optional, doar proprietarului, D-E11-16). Progresul numara cei 3 pasi obligatorii, la proprietar si la manager → „X din 3”. Angajatii: fara card (`setup: null`, fara interogare). Cardul doar indruma: nu schimba ce poate face firma.

**Rationale: **Echipa nu e o conditie ca firma sa lucreze; permisiunile exista mereu (D-E11-2). Inainte de revizuire proprietarul avea 4 pasi obligatorii (cu permisiunile).

**Impact: **`companySetupSteps`, `company-setup-card.tsx`.

### D-E11-18. Pasul „echipa” e facut de la 2 membri cu cont activ (2026-11-14, alegere `e11-dash`; de confirmat de PO)

**Decizie: **TEAM e „facut” cand firma are cel putin 2 membri al caror cont nu e sters. E pas optional (insigna „opțional”), nu tine progresul pe loc.

**Rationale: **Proprietarul singur nu e o echipa; firma de o persoana poate termina pregatirea.

**Impact: **`loadCompanySetup` (`members: { where: { user: { deletedAt: null } } }`).

### D-E11-19. Cardul dispare cand e gata; tine locul lui „Nimic urgent acum” (2026-11-14, alegere `e11-dash`; de confirmat de PO)

**Decizie: **Cardul „Pregătește-ți firma” e primul in coloana principala cat pregatirea nu e gata. Fara nimic urgent, lista goala „De făcut acum” nu mai apare, iar subtitlul spune „Pași făcuți: X din Y”; cu ceva urgent, „De făcut acum” apare sub card. Cand pasii obligatorii sunt facuti, cardul dispare de tot (nu ramane strans intr-un rand).

**Rationale: **Un rand permanent pe panou ar fi zgomot dupa pornire.

**Impact: **`dashboard/page.tsx`, `company-setup-card.tsx`.

### D-E11-20. Fraza despre proba: data, fara reinnoire, doar proprietarul si managerii (2026-11-14, alegere `e11-dash`, corectata dupa revizuirea de cod — m4 permisiuni; de confirmat de PO)

**Decizie: **Pe panou, o firma in proba (`GET /billing/entitlements`: `isTrial`, `expiresAt`, numele planului) vede: „Ești în perioada de probă: planul {plan} e gratuit până pe {data}. După aceea nu se reînnoiește automat: ca să preiei în continuare cereri, alegi un plan în Portofel. Creditele rămase rămân în cont.” + „Vezi planurile”. Data in ora Romaniei; fara „mai sunt N zile” (raspunsul nu are zilele). O vad doar proprietarul si managerii (`companyCan(company, 'BILLING_MANAGE')`; entitlements se cer doar pentru ei): angajatul nu poate alege un plan, deci fraza „alegi un plan în Portofel” nu i se potriveste (corectat dupa revizuire; inainte o vedeau toti membrii). Fara proba (plan platit sau fara abonament) nu apare nimic. „Nu se reînnoiește automat” vine din plan (pasul 5), „creditele rămân în cont” din h2-2; nicio regula noua despre proba.

**Rationale: **Aceeasi sursa si formulare ca mesajul unificat de abonament (h2).

**Impact: **`company-setup-card.tsx` (`TrialSentence`, `TrialNotice`). docs/03 4.16.

### D-E11-21. Stergerea firmelor demo curata pozele de portofoliu (2026-11-14, limita lasata de `e11-place`, reparata dupa revizuirea de cod — m8 securitate; de confirmat de PO)

**Decizie: **`prisma/cleanup-demo.ts` sterge, in tranzactia lui, si randurile `attachments` `COMPANY_PORTFOLIO` ale firmelor demo (pe lucrarile lor si cele neatasate, pe firma) si le scrie cheile in `cleanup-demo-storage-keys.txt`, ca restul fisierelor. Scriptul nu sterge nimic din bucket (conventia lui): obiectele se sterg de mana, cu `mc` / `aws` dupa lista. In aplicatie firmele se sterg doar logic (`deletedAt`), iar pozele lor nu mai primesc legaturi (`listPartners` cere APPROVED si `deletedAt: null`). Stergerea sau inlocuirea unei lucrari nu lasa orfani (fisierele se sterg dupa commit; un esec de storage scrie in jurnal cheia neutra a obiectului ramas — m9).

**Rationale: **Pozele din casele oamenilor nu trebuie tinute fara termen dupa stergerea firmei (GDPR, cost).

**Impact: **`prisma/cleanup-demo.ts`, `portfolio-images.service.ts` (`deleteObjects`).

### D-E11-22. Limite de frecventa pe rutele noi (2026-11-14, dupa revizuirea de cod — M1, M2 securitate; de confirmat de PO)

**Decizie: **`POST /companies/me/locations` si `PUT /companies/me/locations/:id`: 10 pe minut. `POST /companies/me/portfolio/images`, `POST /companies/me/portfolio/images/:attachmentId/confirm`, `PUT /companies/me/portfolio/:id/image`: 30 pe minut, ca rutele vecine de incarcare (cerere, oferte, chat, inspiratie). Ambele sunt pe IP (garda globala) si depind, ca toate, de `TRUSTED_CLIENT_IP_HEADER` (etapa 9, D-E9-34). Depasire → 429 `RATE_LIMITED`.

**Rationale: **Fara ele, ruta de locatii putea fi folosita ca amplificator catre Nominatim, iar incarcarile nu aveau nicio limita.

**Impact: **`companies.controller.ts`. Limita pe echipa: D-E11-29.

### D-E11-23. Cache negativ de 10 minute la geocodare, doar pentru „nu exista” (2026-11-14, dupa revizuirea de cod — M1 securitate; propus de coordonator; de confirmat de PO)

**Decizie: **`GeoService` tine minte in memorie, 10 minute, adresele (aceeasi cheie ca in `geocoding_cache`) la care Nominatim a raspuns „nu exista” la TOATE treptele; cel mult 5.000 de intrari. Erorile HTTP, de retea, timeout-urile si coordonatele nevalide NU intra in cache. Se aplica si la publicarea cererilor. Cache-ul se pierde la repornire si nu e comun intre servere.

**Rationale: **Aceeasi adresa inventata trimisa de multe ori nu mai ajunge la serviciul extern. O pana a serviciului nu trebuie sa blocheze 10 minute publicarea cererilor clientilor.

**Impact: **`geo.service.ts` (`NEGATIVE_CACHE_TTL_MS`, `NEGATIVE_CACHE_MAX`); test nou `geo.negative-cache.spec.ts`. docs/02 3.8.

### D-E11-24. Cel mult 10 geocodari esuate pe ora pe firma (2026-11-14, dupa revizuirea de cod — M1 securitate; propus de coordonator; de confirmat de PO)

**Decizie: **Fiecare `GEOCODING_FAILED` pe o ruta de locatie creste un contor Redis pe firma (`company-geo-fail:<companyId>`, fereastra fixa de o ora de la primul esec, `SET NX PX` + `INCR`, ca blocarea la login). La 10 (`COMPANY_GEOCODE_FAILURES_PER_HOUR`), rutele de locatie raspund 429 `COMPANY_LOCATION_CHANGE_LIMIT` fara sa mai cheme serviciul extern. O modificare care nu schimba adresa (fara geocodare) trece in continuare. Se numara doar „adresa negasita”, nu erorile de retea. Fara Redis, cererea trece (fail open: raman limita pe ruta si cache-ul negativ).

**Rationale: **Plafonul de schimbari pe 24h numara doar schimbarile reusite (din audit), deci incercarile esuate nu il consumau.

**Impact: **`companies.service.ts` (`assertGeocodeFailuresBelowLimit`, `recordGeocodeFailure`). docs/ERROR_CODES.md.

### D-E11-25. Cel mult 30 de lucrari in portofoliu pe firma (2026-11-14, dupa revizuirea de cod — M2 securitate; valoare aleasa de `e11-place`; de confirmat de PO)

**Decizie: **`MAX_PORTFOLIO_ITEMS = 30` (constanta in `uploads/portfolio-images.service.ts`, nu setare din Admin), verificat in tranzactia de adaugare, dupa `SELECT … FROM companies … FOR UPDATE`. Peste → 409 `COMPANY_PORTFOLIO_LIMIT_REACHED` cu `details.max`, cod nou, text RO / EN („Ai ajuns la limita de {max} lucrări în portofoliu. Șterge una ca să adaugi alta.”). Firmele care au deja mai multe isi pastreaza lucrarile; pot sterge si schimba poza, nu pot adauga.

**Rationale: **Plafonul de 3 incarcari neatasate se elibera la fiecare atasare, deci un cont putea urca la nesfarsit poze de 25 MB (cost de stocare fara plafon, coada comuna de verificare a fisierelor clientilor blocata). O setare in Admin ar fi cerut o migrare de date.

**Impact: **`companies.service.ts` (`addPortfolioItem`), `error-codes.ts`, `docs/ERROR_CODES.md`. docs/03 4.6.

### D-E11-26. Firmele suspendate sau respinse nu incarca poze (2026-11-14, dupa revizuirea de cod — M2, m11 securitate; de confirmat de PO)

**Decizie: **La presign, confirmare si atasare (adaugare cu poza, „Schimbă poza”): firma `SUSPENDED` → 403 `COMPANY_SUSPENDED`, firma `REJECTED` → 403 `COMPANY_NOT_APPROVED`, cu text propriu in formular. Firmele `PENDING_VERIFICATION` (isi pregatesc portofoliul pentru verificare) si `APPROVED` pot. Stergerea lucrarilor ramane permisa tuturor.

**Rationale: **Nimic din ce incarca ele nu ajunge public (`listPartners` cere APPROVED), dar consumau spatiu si coada de verificare.

**Impact: **`companies.service.ts` (`assertCanUploadPortfolioImages`).

### D-E11-27. Nota neblocanta cand s-a gasit doar orasul (2026-11-14, dupa revizuirea de cod — m6 securitate; de confirmat de PO)

**Decizie: **Geocodarea spune treapta reusita (`GeoResult.precision`: `ADDRESS` la prima treapta, cu adresa; `CITY` la treptele cu orasul). Cand locatia s-a salvat cu centrul orasului, raspunsul rutei de locatie are in plus `geocodePrecision: 'CITY'`, iar sub locatia salvata apare „Nu am găsit adresa exactă; am folosit centrul orașului. Verifică adresa.” Salvarea nu e refuzata. Limita: la un raspuns din `geocoding_cache` (90 de zile) treapta nu e cunoscuta (tabelul nu are coloana), deci nota nu apare.

**Rationale: **Pentru o firma din Bucuresti, centrul orasului poate fi la cativa km de adresa, la o raza minima de 2 km; firma trebuie sa afle. Cererile se comporta la fel ca inainte (R7).

**Impact: **`geo.service.ts`, `companies.service.ts` (`LocationWriteResult`), `locations-section.tsx`.

### D-E11-28. Un cont blocat nu poate fi adaugat in echipa (2026-11-14, dupa revizuirea de cod — m8 permisiuni)

**Decizie: **Cautarea colegului cere si `blockedAt: null`. Un cont blocat primeste acelasi 404 `MEMBER_NO_COMPANY_ACCOUNT`, cu acelasi mesaj.

**Rationale: **Inainte un cont blocat putea fi adaugat, iar acum ar fi primit si e-mail (trimiterea nu filtreaza conturile blocate).

**Impact: **`companies.service.ts` (`addMember`).

### D-E11-29. Cel mult 10 adaugari de colegi pe ora; adaugarile simultane → 409 (2026-11-14, dupa revizuirea de cod — M1, m10 permisiuni; de confirmat de PO)

**Decizie: **`POST /companies/me/members`: 10 pe ora pe utilizator (`ADD_MEMBER_LIMIT_PER_HOUR`, `UserThrottlerGuard`; garda globala aplica in plus limita pe IP) → 429 `RATE_LIMITED`, cu text propriu in formular. Scoaterea unui coleg nu are limita noua. Doua adaugari simultane ale aceluiasi om (in aceeasi firma sau in doua) → 409 `MEMBER_ALREADY_EXISTS` (din P2002 pe unicitatea `company_members.user_id`; inainte 409 `CONCURRENT_MODIFICATION`).

**Rationale: **Opreste bucla adaugare–scoatere (D-E11-9); limita pe utilizator nu depinde de `TRUSTED_CLIENT_IP_HEADER`.

**Impact: **`companies.controller.ts`, `companies.constants.ts`, `companies.service.ts`. docs/ERROR_CODES.md.

### D-E11-30. Lista de permisiuni trimisa la salvare are cel mult 20 de randuri (2026-11-14, dupa revizuirea de cod — m7 permisiuni)

**Decizie: **`UpdateOfferPermissionsDto.permissions` are `@ArrayMaxSize(OFFER_PERMISSIONS_MAX_ENTRIES)` = 4 roluri × 5 campuri = 20; mai mult → 400 `VALIDATION_ERROR`.

**Rationale: **Proprietarul putea trimite mii de randuri, adica mii de scrieri intr-o tranzactie (exista dinainte).

**Impact: **`company.dto.ts`, `companies.constants.ts`.

### D-E11-31. Derularea la sectiune doar la navigare noua, cu focus pe titlu (2026-11-14, dupa revizuirea de cod — m5 permisiuni; de confirmat de PO)

**Decizie: **Pagina firmei (`useScrollToHashSection`, `company/_components/use-scroll-to-hash.ts`) deruleaza la sectiunea din `#` doar la o navigare noua: nu la „Inapoi” / „Inainte” (`performance` navigation `type === 'back_forward'`) si nu cand pagina e deja derulata (`scrollY > 0`). Dupa derulare, focusul trece pe titlul sectiunii (`tabindex="-1"` + `focus({ preventScroll: true })`). Limita: la „Inapoi” facut in aplicatie Next nu raporteaza `back_forward`, deci acolo protectia e doar `scrollY > 0` (daca pozitia restaurata e chiar sus, pagina ajunge la ancora — inofensiv).

**Rationale: **Derularea stricase pozitia restaurata de browser la „Inapoi”, iar cine foloseste tastatura sau un cititor de ecran ramanea la inceputul paginii.

**Impact: **`company-dashboard.tsx`, `use-scroll-to-hash.ts`; test nou `use-scroll-to-hash.test.tsx`.

### D-E11-32. „Reîncearcă” fara o noua incarcare (2026-11-14, dupa revizuirea de cod — m4 securitate; de confirmat de PO)

**Decizie: **Dialogul si cardul tin minte id-ul pozei deja urcate (`useUploadPortfolioImage({ file, resumeAttachmentId?, onUploaded? })`). Dupa o adaugare sau atasare picata, ori dupa o verificare prea lunga, „Reîncearcă” doar reconfirma aceeasi incarcare si o ataseaza, fara un nou PUT. Alt fisier ales sau un 404 → se urca din nou. Text propriu pentru verificarea lunga: „Poza e încă în verificare. Încearcă din nou peste câteva secunde.” Refuzurile din cauza starii firmei si limitele de frecventa au textul lor.

**Rationale: **Inainte, dupa 3 reincercari, firma primea `FILE_LIMIT_REACHED` timp de o ora, fara sa poata face ceva.

**Impact: **`use-company.ts`, `portfolio-section.tsx`.

### D-E11-33. Reparatii de corectitudine dupa revizuire (2026-11-14 — m3, m7, m10 securitate; m2, m3 permisiuni)

**Decizie: **(1) Atasarea pozei ia `pg_advisory_xact_lock('portfolio_item:<id>')`, iar `UploadsService.relink` muta doar randurile cu sursa si `entity_type` date si `SAFE` (`updateMany` conditionat, cu verificarea numarului; altfel 404) — doua atasari simultane nu mai dau doua poze pe lucrare; regula mai stricta se aplica si la chat / oferte, pe aceleasi conditii pe care le verifica deja citirea. (2) La locatii, geocodarea se face inaintea tranzactiei, apoi, sub `pg_advisory_xact_lock('company_locations:<companyId>')`, plafonul de schimbari se reverifica si se scrie — si la modificare, ca la adaugare. (3) `usePartners` isi reia datele la 4 minute, ca legaturile de 5 minute sa nu expire pe pagina deschisa. (4) Textele echipei: mesajul de pe camp adauga „(sau cu altă adresă, dacă pe aceasta are deja cont de client)”, iar pasul 2 spune „Colegul primește o notificare în aplicație; dacă firma e aprobată și are e-mailul confirmat, primește și un e-mail.”

**Rationale: **Constatarile mici ale revizorilor.

**Impact: **`portfolio-images.service.ts`, `uploads.service.ts`, `companies.service.ts`, `use-company.ts`; fragmentul `e11-team`.

### D-E11-34. Ce a ramas lasat dupa revizuire (2026-11-14 — m1, m5 securitate; m6 permisiuni; de confirmat de PO)

**Decizie: **Raman asa: (1) API-ul accepta in continuare `lat` / `lng` scrise de mana (amandoua), decuplate de adresa — compatibilitate cu clientii vechi; interfata nu le mai trimite. (2) Legatura de urcare (presigned PUT) ramane folosibila 15 minute si dupa confirmare; o urcare repetata lasa un obiect privat fara rand, care nu poate deveni public — tipar mostenit de la fisierele cererii; remediul e o regula de expirare pe bucket pentru obiectele care nu sunt `clean-` / `sealed-` (CHANGELOG etapa 11, „La lansare”). (3) Cat cardul de pornire tine locul lui „De făcut acum”, butonul „Reactivează abonamentul” apare o singura data, in mesajul de abonament de deasupra cardului (nu de doua ori); readucerea listei ar fi readus „Nimic urgent acum”. Limite ramase la reparatii: fereastra de cateva milisecunde intre plafonul de schimbari de locatie si randul de audit scris dupa commit (D-E11-33); nota „doar orasul” lipseste la raspunsurile din cache-ul vechi (D-E11-27); fisierele din bucket ale firmelor demo sterse se sterg de mana (D-E11-21).

**Rationale: **Riscuri mici sau de compatibilitate; remedierea tine de configurarea bucketului sau de o decizie de produs.

**Impact: **Niciunul in cod.

### D-E11-35. Subiectele e-mailurilor existente trec prin `esc()` — reparat doar la e-mailul nou (2026-11-14, defect vechi gasit la revizuire — m9 permisiuni)

**Decizie: **`MailService.send` trimite subiectul ca text simplu (nodemailer nu decodeaza entitatile), deci un subiect trecut prin `esc()` apare literal: `Lemn & Stil` → `Lemn &amp; Stil`. In etapa 11 s-a reparat doar `company.member_added` (`subjectText`). Acelasi tipar ramane la: `requestTitle` in subiectele despre cereri si oferte (`quote.created`, `quote.updated`, `quote.declined`, `claim.created`, `quote.accepted`, `claim.withdrawn`, `delivery.*`, `project.*`, `quote.expired*`, `request.*`, `withdrawal.decided`, `clarification.*`, `review.created`), `companyName` la `message.created` si `clarification.asked`, `ref` la plati (inofensiv). Se repara toate odata in etapa 12.

**Rationale: **Defect din afara etapei; o reparatie transversala are nevoie de testele tuturor e-mailurilor.

**Impact: **Niciunul acum; de facut in etapa 12.

### D-E12-1. Pretul materialelor: „lei / m liniar” scris intreg, cu o fraza in detalii (2026-11-13, PO c12-1; textul frazei refacut dupa revizuirea textelor, 2026-11-15)

**Decizie: **Preturile orientative au un singur format. RO: punct de mii, liniuta fara spatii, „+” doar pentru costuri in plus, unitatea dupa „ / ”: „m liniar”, „bucată”, „front”, „sertar” (plus cele existente, D-E12-12). EN: virgula de mii, moneda „lei” dupa numar (glosarul, D-E8), „per linear metre / piece / front / drawer”. Formatul il verifica `apps/frontend/src/messages/price-format.test.ts` pe orice cheie `Configurator.….price`. Ce inseamna metrul liniar se explica o data, in fereastra de detalii, sub pret (D-E12-13). Cifrele nu se schimba.

**Rationale: **„lei/ml” se putea citi „mililitru”; clientul vede cifre reale si afla ce inseamna metrul liniar. Pretul pe metru liniar ramane doar la corpuri (etapa 6, c1).

**Impact: **`ro.json` / `en.json` (fragmentul `e12-price`), `price-format.test.ts`, `info-dialog.tsx`.

### D-E12-2. La ridicarea suspendarii de catre admin punctele active se anuleaza, cu motiv obligatoriu (2026-11-13, PO k2-1 + pasii 2–4 ai planului)

**Decizie: **`POST /admin/companies/:id/unsuspend` cere `{ reason }` (`UnsuspendCompanyDto`: caracterele de control devin spatiu, apoi trim, INAINTE de validare; 3–1000 de caractere; altfel 400 `VALIDATION_ERROR`). In aceeasi tranzactie cu trecerea firmei in APPROVED, evenimentele `penalty_events` COMPANY active (`expires_at > now`) primesc `expires_at = now` (`cancelActiveCompanyPenalties`); nu se sterg. Raspunsul (deci instantaneul de audit `COMPANY_UNSUSPENDED`) are `penaltyPoints`, `count`, `items` [{ id, ruleKey, points }] si `unsuspendReason` (D-E12-17). O penalizare noua porneste de la 0.

**Rationale: **Inainte punctele ramaneau la prag (12 din 12), deci orice penalizare noua suspenda firma din nou pe loc. Ridicarea e un nou inceput; istoricul ramane in audit.

**Impact: **`admin-companies.controller.ts`, `companies.service.ts` (`adminUnsuspend`), `dto/unsuspend-company.dto.ts`, `penalties.service.ts`, dialogul din `admin/companies/[id]`.

### D-E12-3. Adresa publica de contact pe domeniul firmei (2026-11-13, PO i3-1)

**Decizie: **Adresa din subsol si din regulile publice vine din `system_settings.legal_contact_email`; PO creeaza casuta (`contact@` / `suport@` pe domeniul firmei) si o pune in Admin → Setari, iar pe serviciu seteaza `SUPPORT_EMAIL` (reply-to si linia de suport din e-mailurile de cont). Fara cod.

**Rationale: **Azi apare o adresa personala; una pe domeniul firmei arata serios.

**Impact: **Niciunul in cod; pas in „La lansare” (CHANGELOG, etapa 12).

### D-E12-4. Camera „Birou”, piesa „Birou de lucru” (2026-11-13, PO c11-1)

**Decizie: **Piesa-birou se numeste „Birou de lucru” / „Desk” in formular, in Sumar si in titlul cererii (`ROOM_TITLE_LABELS.PIECE_DESK` = „Birou de lucru” / „Birouri de lucru”); camera ramane „Birou” / „Office”. Titlul devine „Birou + Birou de lucru — Oraș”.

**Rationale: **„Birou + Birou — Oraș” era confuz, iar „Birou — București” se putea citi spatiu de birouri.

**Impact: **`requests.service.ts` (`buildRequestTitle`), `ro.json` / `en.json`.

### D-E12-5. La balcon deschis: doar avertisment, fara materiale de exterior noi (2026-11-13, PO c13-1)

**Decizie: **PAL si MDF raman de ales la balcon deschis, cu insigna „Nerecomandat aici” / „Not recommended here” (D-E12-14); la fel PAL la baia fara aerisire. Nu se adauga optiuni de exterior (pasul 6 al problemei 63 nu se face). Pe BALCONY v4 cu balcon deschis, descrierea fiecarei piese pentru firma incepe cu „Balcon deschis — exterior” (D-E12-15).

**Rationale: **Se poate face imediat, fara versiune noua de flux; firma propune materialul de exterior in oferta.

**Impact: **`material-warning.tsx`, `step-renderer.tsx`, `balcony.v4.ts`, instantaneul `firm-text-v7.json` (doar randurile BALCONY v4 deschis).

### D-E12-6. Alegerile marunte din plan: „Storage room”, engleza britanica, fara document la verificare (2026-11-13, plan, fara PO)

**Decizie: **(1) Camera de depozitare: RO „Debara”, EN „Storage room” (si dressingul „Dressing room”); titlurile cererilor romanesti nu se schimba. (2) O singura engleza, britanica (metre, colour, centre, grey, socket). (3) La verificarea firmei nu se cere document; adminul verifica CUI-ul in registrul public (ca azi). (4) Formatul preturilor si sablonul de titlu le fixeaza planul (D-E12-1, D-E12-7).

**Rationale: **Alegerile planului, aprobat de PO.

**Impact: **`en.json`, `glossary.test.ts`.

### D-E12-7. Sablonul de titlu ramane forma etapelor 6 si 10: „Material — X” (2026-11-14, alegere `e12-words`; de confirmat de PO)

**Decizie: **Planul propunea intrebarea „Ce material vrei pentru {piesă}?”; s-a pastrat forma deja aleasa la etapa 6 si folosita in versiunile noi: „Material — X”, „Material pentru fronturi — X”, „Material pentru cadru — X”, „Material pentru ramă — X”, „Deschidere — X”, fara articol hotarat (EN „Material — X”, „Front material — X”, „Opening — X”). Se aplica tuturor camerelor, si versiunilor vechi (aceleasi chei). La titlurile peste 40 de caractere s-au adaugat etichete scurte de rezumat (`summaryLabel`). Testul glosarului verifica forma.

**Rationale: **Contractul etapei: formularea etapei 6 e hotarata; o singura forma peste tot.

**Impact: **`ro.json` / `en.json` (fragmentul `e12-words`), `glossary.test.ts`.

### D-E12-8. „Altă mărime”, nu „Altă dimensiune” (2026-11-14, alegere `e12-words`; de confirmat de PO)

**Decizie: **„Dimensiuni custom” (patul din dormitor) devine „Altă mărime” / „Other size”.

**Rationale: **E termenul din glosar al etapei 10 pentru aceeasi alegere la patul 3D; „dimensiune” e folosit pentru masuri.

**Impact: **`ro.json` / `en.json`.

### D-E12-9. Glosarul de piese; „Altă piesă” la singular, „2 Alte piese” in titlu (2026-11-14, pasul 2 al problemei 62 + alegeri `e12-words`; de confirmat de PO)

**Decizie: **Un nume pe piesa in interfata si in titlul cererii: Comodă TV / TV unit, Bibliotecă / Bookcase, Rafturi de perete / Wall shelves, Dulap de depozitare / Storage cabinet, Băncuță / Bench, Noptieră / Nightstand, Altă piesă / Other piece, Birou de lucru / Desk; „Pe un perete” / „Along one wall” la forma liniara. Titlul cererii: noptierele se numara dupa „Câte noptiere?” (`ONE` → 1, altfel 2, ca fluxul; „Noptieră” / „2 Noptiere”), „Altă piesă” dupa randurile completate („2 Alte piese”). „Piese individuale” ramane doar numele tabului din cos. Descrierea pieselor pentru firma din fluxurile versionate NU se schimba (instantaneele). Titlul se recalculeaza la orice editare, deci o cerere veche il primeste pe cel nou la prima editare.

**Rationale: **Aceeasi piesa avea mai multe nume („zonă TV”, „Piese individuale”, „Noptiere” la una singura).

**Impact: **`requests.service.ts`, `review-step.tsx` (`cartCountLabel`), `ro.json` / `en.json`.

### D-E12-10. „Opening — X” in engleza (2026-11-14, alegere `e12-words`; lasat dupa revizuire — texte m10; de confirmat de PO)

**Decizie: **Titlurile de deschidere raman „Opening — kitchen” etc. (45 de titluri).

**Rationale: **Pereche directa cu „Deschidere — X”. Revizorul a notat ca se poate citi „o deschidere in perete”; varianta propusa: „How it opens — X”.

**Impact: **Niciunul in plus.

### D-E12-11. „company” in textele EN pentru client; textele pentru firme raman cu „firm” (2026-11-15, dupa revizuirea textelor — M2; de confirmat de PO)

**Decizie: **„the firm” → „the company” in 13 texte EN vazute de client (formular, `Requests`, `Fulfillment.client*`, `Notifications.stageUpdated`). `glossary.test.ts` interzice „firm / firms / firm's” in aceste zone (exceptie: `config3d.catalog.options.FIRM`, fermitatea pernei). Textele pentru FIRME (`Marketplace`, `Quotes`, `Lifecycle`, `Company`, `Penalties`, `Billing`, aproximativ 45 de chei), `Legal` si `Admin` raman cu „firm”.

**Rationale: **Glosarul cere „company” pentru client; o trecere pe textele firmelor e separata.

**Impact: **`en.json`, `glossary.test.ts`.

### D-E12-12. Unitati de pret pastrate; pretul scos de pe „Fără” (2026-11-14, alegeri `e12-price` si ale coordonatorului; de confirmat de PO)

**Decizie: **(1) In plus fata de lista din plan raman unitatile existente „corp”, „modul”, „accesoriu” (EN „unit”, „module”, „accessory”), comparatiile („față de una fixă” / „vs …”) si valorile fara cifre („inclus”, „incluse de regulă”). (2) Pretul „inclus” de pe optiunea „Fără” la depozitarea patului (dormitor si piesa-pat) e scos de tot, nu lasat gol: cheile sunt sterse, iar exceptia e scrisa o data in `PRICE_HINTS_REMOVED` (`apps/frontend/src/messages/flow-text-keys.ts`), citita de testele de chei. Pretul se afiseaza doar daca textul exista.

**Rationale: **Planul dadea lista cu „etc.”; un text gol ar fi fost o cheie goala de intretinut.

**Impact: **`ro.json` / `en.json`, `price-format.test.ts`, `flow-text-keys.ts`, `questionnaire-content.test.tsx`.

### D-E12-13. Fraza despre metrul liniar: sub orice pret pe metru liniar, text neutru (2026-11-14, coordonatorul; text refacut dupa revizuirea textelor — M1; de confirmat de PO)

**Decizie: **Cheia `Configurator.info.linearMetreNote` se afiseaza in `info-dialog.tsx` sub pret doar cand textul pretului contine „m liniar” / „linear metre” (materialele, blaturile, profilul Gola). Textul: „„m liniar” înseamnă metru liniar: lungimea măsurată de-a lungul peretelui. De exemplu, 3 m de mobilier pe un perete = 3 metri liniari. Prețul e orientativ.” / „“Linear metre” means the length measured along the wall — for example, 3 m of furniture along one wall is 3 linear metres. The price is a guide only.”

**Rationale: **Prima varianta („cu tot cu corpuri și fronturi”) era falsa la blaturi si la Gola si putea fi citita ca o promisiune despre ce include pretul. Regula pe text e fragila daca preturile se reformuleaza (testul `info-dialog.test.tsx` o prinde).

**Impact: **`info-dialog.tsx`, `info-dialog.test.tsx`, `ro.json` / `en.json`.

### D-E12-14. Avertismentul „Nerecomandat aici” doar unde exista insigna „Recomandat” (2026-11-14, alegere `e12-hints`; de confirmat de PO)

**Decizie: **`material-warning.tsx` (doar afisare) pune avertismentul pe pasii `single-choice` care au deja o alta optiune „Recomandat” activa: la balcon deschis pe PAL si pe toate MDF-urile (inclusiv „Integral din MDF”, MDF furniruit, MDF-ul din v1), la baia neaerisita pe PAL. Blatul (fara insigna din etapa 6, c6), spalatoria, balconul inchis sau fara raspuns nu au avertisment. Insigna are icon + text si intra in numele butonului („PAL Nerecomandat aici”). Ce se salveaza nu se schimba.

**Rationale: **Aceeasi regula ca insigna, potrivita cu textul balconului („PAL-ul și MDF-ul nu rezistă aici, nici înfoliate”). Daca PO il vrea si pe blat, e o regula in plus.

**Impact: **`material-warning.tsx`, `step-renderer.tsx`; cheia `Configurator.info.notRecommendedHere`.

### D-E12-15. Nota „Balcon deschis — exterior”: prima, pe fiecare piesa, doar pe BALCONY v4 (2026-11-14, alegere `e12-hints`; de confirmat de PO)

**Decizie: **`balcony.v4.ts` adauga `BALCONY_OPEN_NOTE` („Balcon deschis — exterior”, cu majuscula, ca celelalte note) prima in descrierea fiecarei piese (si a piesei de rezerva „Mobilier balcon”) cand `enclosed === 'OPEN'`. Versiunile v1–v3 nu se schimba; singurul instantaneu schimbat e `firm-text-v7.json`, randurile `BALCONY@v4/last` si `/middle`.

**Rationale: **Firma afla de exterior fara sa caute in rezumat; contractul permitea doar aceasta exceptie de instantaneu.

**Impact: **`balcony.v4.ts`, `balcony.v4.test.ts`, `firm-text-v7.json`.

### D-E12-16. Consola de admin: codul in tooltip, „Cereri” in meniu si in pagina (2026-11-14, pasii 1 si 6 ai problemei 56 + alegere `e12-admin`; de confirmat de PO)

**Decizie: **`CodeUnder` pune codul tehnic doar in `title` si `data-code` pe eticheta (pe telefon nu se vede — texte / cod m4, lasat). Meniul „Proiecte” devine „Cereri” / „Requests”, la fel titlul paginii, subtitlul si „Înapoi la …”; coloana „Proiect” si „Proiectul nu a fost găsit” raman. Lista contine si comenzi (cereri cu oferta acceptata); varianta „Comenzi” ramane la PO (texte m21).

**Rationale: **Planul cere „Cereri” (cu i1); ecranele de admin sunt in afara glosarului.

**Impact: **`core-list-parts.tsx`, `admin/page.tsx`, fragmentul `e12-admin`.

### D-E12-17. Motivul ridicarii suspendarii in audit — singurul text liber admis, mascat (2026-11-14, pasul 2 al problemei 56; mascarea aleasa de `e12-admin` si de coordonator, refacuta dupa revizuirea de cod — m1, m2; de confirmat de PO)

**Decizie: **`audit-snapshot.ts` accepta cheia `unsuspendReason` si o trece prin `freeReason`: caracterele de control devin spatiu, trim, e-mail → `[email]`, IBAN → `[iban]`, un sir de cifre cu separatori care are cel putin 9 cifre → `[nr]`, taiere la 1000; un motiv care pare sa contina un secret (`secret`, `token`, `password`, `bearer` urmate de separator) → `[ascuns]`. Raspunsul rutei foloseste aceeasi functie (`auditSafeReason`), deci motivul e identic in raspuns si in audit. Datele („14.11.2026”) si sumele raman citibile. Firma nu vede motivul (nu intra in e-mail sau notificare). Corpul cererii nu ajunge in audit (doar raspunsul).

**Rationale: **Planul aprobat de PO cere motivul „salvat in jurnalul de audit al actiunii”; invarianta 3.9 nu admite text liber, deci e o exceptie documentata, cu mascare (docs/02 3.9).

**Impact: **`audit-snapshot.ts` (+ spec), `dto/unsuspend-company.dto.ts`, `companies.service.ts`; `docs/02` 3.9.

### D-E12-18. Ridicarea AUTOMATA a suspendarii nu anuleaza punctele (2026-11-14, alegere `e12-admin`; de confirmat de PO)

**Decizie: **Doar ridicarea facuta de admin anuleaza punctele active. Ridicarea automata la `suspended_until` (`reconciliation.processor.ts`) ramane neschimbata.

**Rationale: **PO a vorbit doar de ridicarea facuta de admin; dupa 6 luni punctele (fereastra de 180 de zile) sunt de obicei expirate.

**Impact: **Niciunul in cod.

### D-E12-19. Aceeasi blocare pe firma la penalizare si la ridicare (2026-11-15, dupa revizuirea de cod — m3)

**Decizie: **`lockCompanyRow` (`SELECT id FROM companies WHERE id = $1 FOR UPDATE`) e luata de `applyPenalty` la inceputul drumului COMPANY (doar cand are tranzactie) si de `adminUnsuspend` inaintea UPDATE-ului firmei si a anularii punctelor. In READ COMMITTED penalizarea asteapta commitul ridicarii si vede punctele anulate; in Serializable primeste serialization failure si se reia (`runTx`). Ordinea de blocare a apelantilor existenti (cererea, apoi firma) nu face cicluri.

**Rationale: **Fara blocare, o penalizare pornita in timpul ridicarii putea numara punctele vechi si suspenda firma din nou.

**Impact: **`penalties.service.ts`, `companies.service.ts`; `companies.unsuspend.integration.spec.ts` (scris, de rulat).

### D-E12-20. Punctele de pe panoul firmei din aceeasi sursa ca lista (2026-11-14, pasul 5 al problemei 56)

**Decizie: **`PenaltyCard` (`dashboard/page.tsx`) ia cifra din `/penalties/me` (care se reimprospateaza la penalizare / suspendare / ridicare); statisticile panoului raman rezerva pana se incarca. Pe server cifra si lista aveau deja acelasi filtru (COMPANY, `expires_at > now`).

**Rationale: **„12 din 12” ramanea pe panou dupa ridicare, din statistici neimprospatate.

**Impact: **`dashboard/page.tsx`.

### D-E12-21. Datele: trei selectii la „Data livrării”, fusul Romaniei global, regula ESLint (2026-11-14, pasii problemei 57 + alegeri `e12-dates`; fusul global dupa revizuirea de cod — m6; de confirmat de PO)

**Decizie: **(1) „Data livrării” = `DatePartsField`: trei selectii native Zi / Luna / An (nu text `zz.ll.aaaa`), `fieldset` + `legend`, valoarea tot `AAAA-LL-ZZ`, validare pe text (fara `Date`); anii = anul curent in Romania + 5 (un an precompletat din afara listei ramane ales). (2) Nicio data minima: campul accepta si o data din trecut, ca inainte (regula `delivery_min_days_after_accept` priveste doar „Marchează ca livrată”); o data trecuta a variantei precedente nu se precompleteaza (comportament vechi, cod m7). (3) `APP_TIME_ZONE = 'Europe/Bucharest'` in `lib/app-time-zone.ts`; next-intl il primeste global (`i18n/request.ts`, `NextIntlClientProvider` din layout); un `timeZone` explicit are intaietate. (4) ESLint interzice `toLocale*String()` fara limba si `Intl.DateTimeFormat()` fara limba. (5) Testele ruleaza cu `TZ = 'Europe/Bucharest'`.

**Rationale: **Pe iOS tastatura numerica n-are punct; selectiile native sunt accesibile fara munca in plus. Fusul global repara dintr-un singur loc toate afisarile fara `timeZone`.

**Impact: **`date-parts-field.tsx`, `offer-builder.tsx`, `lib/app-time-zone.ts`, `lib/sla-deadline.ts`, `i18n/request.ts`, `layout.tsx`, `.eslintrc.json`, `test/setup.ts`; `docs/02` 3.6.

### D-E12-22. Back / Forward in formular prin istoricul browserului, fara adresa (2026-11-14, alegeri `e12-nav` — D-E12-nav-1, nav-2; corectate dupa revizuirea de cod)

**Decizie: **`stores/configurator-history.ts`: `history.pushState` / `replaceState` fara URL (adresa si ruta Next raman), cu starea Next pastrata prin spread; intrarea `cozyConfiguratorNav` tine doar `{ g, i, pos, prev }` — generatia ciornei, pozitia in istoric, locul (faza; la intrebari camera + ecranul) si locul de dinainte. Store-ul ramane sursa de adevar; schimbarile din acelasi clic dau o singura intrare. „Înapoi” din pagina spre `prev` = `history.back()`; spre intrarea urmatoare cunoscuta = `history.forward()`. Generatia (aleatoare) sta in `sessionStorage` (`mm_configurator_nav_v1:new` / `:edit:<id>`) si se schimba la golirea ciornei, la publicare / salvare si la o nepotrivire; intrarile altei generatii si ale ecranelor care nu mai exista se sar in directia mersului. Prima intrare are `prev: null`, deci Back iese din pagina. Dupa revizuire: plasa de 1 s nu mai face al doilea pas inapoi; cheile `mm_configurator_nav_v1:*` se sterg la deconectare (`clearConfiguratorMemory`).

**Rationale: **Tot formularul sta pe o singura adresa; fara istoric, Back scotea omul din formular.

**Impact: **`configurator-history.ts`, `configurator-wizard.tsx`, `configurator-store.ts`; `docs/02` 3.6.

### D-E12-23. Forward nu trece de un ecran incomplet; ce adauga intrari; dialogurile si focusul (2026-11-15, alegeri `e12-nav`, corectate dupa revizuirea de cod — m11, m16, m17; de confirmat de PO)

**Decizie: **(1) La Forward, daca ecranul de pe care pleaca omul nu trece validarea de la „Continuă” (`canLeaveScreenForward`: cos cu macar o camera, `validateStepIssue` pe pasii ecranului, `detailsPassValidation` la Date generale), istoricul revine pe acel ecran si formularul cere „Continuă” (`requestContinue`, contor doar in memorie); fisierele nu se verifica la Forward (le opresc Sumarul si serverul). (2) Clicul pe pilula unei camere si pe o faza trecuta din bara de sus adauga si ele o intrare. (3) Un dialog deschis se inchide la Back / Forward ca la Escape („Ai o cerere începută” inchis = „Continuă”). (4) La orice schimbare de ecran, titlul ecranului nou primeste focus (`tabIndex=-1`, fara derulare); la incarcarea paginii nu. Pe ecranele de intrebari, `room-flow-runner.tsx` asculta `continueRequest` si face „Continuă” (mesajele si focusul pe primul camp gresit).

**Rationale: **Forward ar fi dus omul pana la Sumar peste ecrane incomplete; dialogul ramas deschis peste alt ecran deruta.

**Impact: **`configurator-wizard.tsx`, `configurator-store.ts`, `details-step.tsx`, `configurator-history.ts`, `room-flow-runner.tsx`.

### D-E12-24. E-mailul la inregistrare vine din ciorna; telefonul pe canalul e-mail (2026-11-14, alegere `e12-nav` — D-E12-nav-3)

**Decizie: **Formularul de inregistrare deschis cu `redirect=/requests/new` ia primul contact EMAIL valid din ciorna (store), doar daca campul e gol; nimic prin adresa paginii; telefonul nu se completeaza. Un telefon scris pe canalul e-mail primeste la „Continuă la sumar” mesajul „Pare un număr de telefon. Schimbă canalul pe „Telefon”.” (`Requests.validation.contactEmailIsPhone`); schema din shared nu s-a schimbat. Pe un calculator comun, urmatorul vizitator poate vedea e-mailul celui dinainte — aceeasi expunere ca ciorna (cod m18, lasat).

**Rationale: **Vizitatorul nu mai scrie e-mailul de doua ori.

**Impact: **`(auth)/register/page.tsx`, `draft-email.ts`, `details-step.tsx`.

### D-E12-25. Numele butoanelor (i): „Detalii: {opțiune}” (2026-11-15, dupa revizuirea textelor — m17; de confirmat de PO)

**Decizie: **`Configurator.info.showInfoFor` = „Detalii: {option}” / „Details: {option}”, pe cardurile mari, langa titlul intrebarii si pe cartonasele mici (de ex. „Detalii: Ce formă are bucătăria?”).

**Rationale: **„Vezi detalii despre Ce formă are…?” era stangaci; „Detalii: …” merge si cu optiunea, si cu intrebarea.

**Impact: **`ro.json` / `en.json`; `e2e/fullscreen-rendering.spec.ts` de adus la zi.

### D-E12-26. Regulile publice: forma propozitiilor, versiunea juridica, cheile vechi (2026-11-14, alegeri `e12-misc`; de confirmat de PO)

**Decizie: **(1) Termenele: toate egale → „{n} pentru orice proiect”; doua egale → „{a} pentru proiectele mici și medii, {b} pentru cele mari” (si analog „… mici, … medii și mari”, „… mici și mari, … medii”); „proiect”, ca restul textului `Legal.*`. (2) La 0 puncte propozitia pierde partea cu punctele; aceeasi regula in panoul si dialogul de preluare, la „Retrage oferta” si la retragerea voluntara; cat se incarca regulile — varianta fara puncte (cod m8). (3) `LEGAL_TERMS_VERSION` nemarita: s-a schimbat doar forma, nu sensul (texte m20). (4) Cheile vechi `Marketplace.claimPanel.ruleSla` si `Marketplace.claimRulesNote` raman in fisiere, nefolosite.

**Rationale: **Planul (pasii 1–3 ai problemei 60); revizorul a confirmat ca sensul juridic e acelasi.

**Impact: **`firm-rules-article.tsx`, `claim-penalty-text.tsx`, `offer-card.tsx`, `claim-lifecycle-panel.tsx`, `legal-messages.test.ts`.

### D-E12-27. E-mailul „Parola ta a fost schimbată”: fara precompletare, data lunga, asteptat in raspuns (2026-11-14, alegeri `e12-misc` si ale coordonatorului; de confirmat de PO)

**Decizie: **(1) Butonul de pe ecranul de succes, „Intră în cont”, nu precompleteaza e-mailul (varianta a): pagina de resetare are doar tokenul, iar a afla e-mailul ar cere serverului adresa pe baza tokenului. (2) Data in forma lunga, in limba contului si ora Romaniei, 24 h. (3) Fara `SUPPORT_EMAIL`: „Dacă nu ai fost tu, resetează parola.” (fara „scrie-ne”); cu adresa: „… și scrie-ne la {adresa} (sau răspunde direct la acest email).” (adresa prin `esc()`). (4) Trimiterea e asteptata (`await`) in raspuns, best-effort, ca celelalte e-mailuri de cont (cod m9, lasat).

**Rationale: **Pasul 3 din plan nu se putea face fara a expune adresa celui care are tokenul; managerul de parole completeaza oricum e-mailul.

**Impact: **`auth.service.ts`, `auth-email.ts`, `reset-password/page.tsx`.

### D-E12-28. Subiectele e-mailurilor: text simplu, 120 de caractere pe valoare (2026-11-14, adaosul la etapa 12 — D-E11-35; prag ales de `e12-misc`; de confirmat de PO)

**Decizie: **In `notification-emails.service.ts` toate valorile din subiecte trec prin `subjectText` (fara `esc()`): caracterele de control C0 / C1 si U+2028 / U+2029 devin spatiu, spatiile se comprima, fiecare valoare se taie la 120 de caractere cu „…”. Corpul ramane escapat cu `esc()`.

**Rationale: **Subiectul e text simplu (`MailService`), deci `esc()` il strica; curatarea randurilor noi opreste antetele strecurate.

**Impact: **`notification-emails.service.ts` (+ spec).

### D-E12-29. Curatenia: 37 de chei, testul permanent, exceptiile (2026-11-14, alegeri `e12-clean`; de confirmat de PO)

**Decizie: **Se sterg (RO si EN) cheile pe care nicio versiune de flux si nicio componenta nu le citeste: `HALLWAY.depthProfile`, `HALLWAY.openingSystems`, `OFFICE.cableManagement` (din plan) si, in plus, `DRESSING.toCeiling`, `BEDROOM.wardrobeToCeiling` (pasul exista doar la `PIECE_WARDROBE` / `PIECE_BOOKCASE`, cu cheile lor). Testul `flow-text-keys.test.ts` ramane permanent. Exceptii, in `flow-text-keys.ts`: `PRICE_HINTS_REMOVED` (D-E12-12) si `KNOWN_MISSING_OPTIONAL_KEYS` = `KITCHEN.layout.options.PARALLEL.info.pros3` (bucataria paralela v1 a avut mereu doua avantaje; fereastra filtreaza cu `has`; nu s-a inventat un text). In plus: `useUnsuspendCompany` vechi sters; `portfolioItemSchema.imageUrl` scos din shared; pragul de control din `price-format.test.ts` coborat de la 80 la 75 de preturi (dupa ce s-au sters doua preturi nefolosite). Readucerea cheilor: se scot randurile din `e12-clean.remove.json` si se ruleaza din nou imbinarea.

**Rationale: **Planul (problema 59); dovezile pe toate versiunile si in tot codul, in raportul `e12-clean`.

**Impact: **`ro.json` / `en.json`, `flow-text-keys.ts` (+ test), `use-company.ts`, `company.schemas.ts`.

### D-E12-30. Ce a ramas lasat dupa revizuire (2026-11-15; de confirmat de PO)

**Decizie: **Raman asa: texte m5 („Altă piesă” la singular, „2 Alte piese” in titlu; varianta „2 piese diverse”), m10 („Opening — X”, D-E12-10), m20 (versiunea juridica, D-E12-26), m21 („Cereri” in admin, D-E12-16); cod m4 (codul doar in tooltip), m7 (data trecuta nu se precompleteaza — comportament vechi), m9 (e-mailul de parola asteptat in raspuns, D-E12-27), m10 (titlul unei cereri vechi se recalculeaza la prima editare, D-E12-9), m13 (`prev` vechi dupa o corectura — doar intrari in plus), m18 (e-mailul vizitatorului anterior pe un calculator comun, D-E12-24).

**Rationale: **Riscuri mici, comportamente mai vechi decat etapa sau alegeri de produs.

**Impact: **Niciunul in cod.

### D-V-1. Cine preia cererea nu primeste clopotel pentru propria preluare (2026-11-14, dupa verificarea in browser a etapelor 8–12; alegerea coordonatorului; de confirmat de PO)

**Decizie: **`claim.created` trimite acum si `actorUserId` (cel care a preluat), deci regula din etapa 9 „cine face actiunea nu primeste nimic pentru ea” (`withoutActor`) se aplica si preluarii. Ceilalti membri ai firmei si clientul primesc in continuare; e-mailul catre client ramane.

**Rationale: **Verificatorul a gasit clopotelul la cel care preluase; preluarea lipsea din lista evenimentelor tratate in etapa 9. Aceeasi regula ca la mesaje, oferte si acceptare.

**Impact: **`claims.service.ts`, `claims.service.spec.ts`.

### D-V-2. Intrebarea de clarificare duce la pagina ofertelor (2026-11-14, alegerea coordonatorului; de confirmat de PO)

**Decizie: **E-mailul „are o întrebare la cererea ta” si clopotelul clientului duc la `/requests/<id>/offers` („Oferte și conversații”), unde sunt intrebarea, campul de raspuns si istoricul; textul e-mailului spune pagina pe nume. Inainte duceau la pagina cererii, unde intrebarea nu apare.

**Rationale: **Clientul ajungea pe o pagina fara intrebare. Varianta cealalta (mutarea casetei pe pagina cererii) schimba asezarea paginilor si nu a fost ceruta.

**Impact: **`notification-emails.service.ts` (+ spec), `notification-bell.tsx`.

### D-V-3. Texte adaugate dupa verificare (2026-11-14, alegerile coordonatorului; de confirmat de PO)

**Decizie: **(a) Etichete scurte pentru 7 intrebari noi ale formularului: „Lungime saltea”, „Stofă pat”, „Interior dulap”, „Tip lavoar”, „Cine aduce lavoarul”, „Lățime hol”, „Încărcare mașină de spălat”; subtitlurile lor incep cu „Opțional.”, ca la intrebarile noi ale bucatariei. (b) Pe spatele cartonasului care se intoarce, sub pretul pe metru liniar: „m liniar = un metru de mobilier, măsurat de-a lungul peretelui” (fraza lunga ramane in fereastra de detalii). (c) La editarea unei cereri publicate ultimul pas se numeste „Verifică și salvează”, cu subtitlu despre salvare; la republicarea cu modificari ramane „Verifică și publică”. (d) „garanție de {n} luni” are plural romanesc („24 de luni”); „Mobilier: ~1 m liniar” la singular. (e) Cheile `Company.lat` / `Company.lng` („Latitudine” / „Longitudine”) raman: formularul de inscriere a firmei le foloseste inca.

**Rationale: **Gasite de verificatori pe ecran: titluri-intrebare in Sumar si la firma, nota lipsa pe cartonas, „publică” pe o salvare, „24 luni”, „1 m liniari”, „Company.lat”.

**Impact: **`ro.json` / `en.json` (fragmentele `vfix*` din `lucru-cu-agenti/verificare-8-12/i18n/`), `playing-card.tsx`, `configurator-wizard.tsx`, `room-spec-card.tsx`, teste noi (`playing-card.test.tsx`, `onboarding-labels.test.ts`).

### D-V-4. Nota de editare si derularea la sectiune: ce se tine pe loc (2026-11-14, alegerile coordonatorului; de confirmat de PO)

**Decizie: **(a) Nota „editarea N din 3” foloseste contoarele de la intrarea in editare pe toata durata editarii; in modul „Republică cu modificări” ramane nota de republicare si dupa ce cererea reincarcata e din nou in piata. (b) Dupa „Republică” se reincarca si cardul „Cine vede cererea”. (c) Pe pagina firmei, la o navigare noua spre `#sectiune`: daca Next a derulat deja la ancora, pozitia nu se mai atinge, dar focusul trece pe titlu doar daca sectiunea e sus in fereastra; dupa „Inapoi” / „Inainte” in aplicatie (un `popstate` in ultimele 2 secunde) nu se intampla nimic. (d) Pe telefon, cand scena 3D nu e inca lipita sub antet, panoul zonei atinse se aduce pe ecran socotind pozitia scenei de dupa derulare.

**Rationale: **Verificatorii au vazut: nota sarind pe „editarea 1 din 3… consumă una” la republicare si pe „2 din 3” la salvare; cardul ramas pe „a expirat”; focusul lipsa la clic din cardul „Pregătește-ți firma”; panoul zonei ramas sub ecran.

**Impact: **`configurator-wizard.tsx`, `use-requests.ts`, `use-repost-with-changes.ts`, `use-scroll-to-hash.ts` (+ test), `piece3d/sticky-scene.ts`, `configurator3d-step.tsx` (+ teste), `illustrations/question-anchor.tsx` (+ test: banda zonelor fara suspendate).

### D-V-5. Ce a ramas pentru PO dupa verificarea in browser (2026-11-14; DECIZIE NECESARA unde scrie)

**Decizie: **Nereparate, fiindca cer o hotarare de produs sau tin de date: (1) DECIZIE NECESARA — angajatul fara drept pe pret nu poate trimite nicio varianta de oferta, nici cu pretul neschimbat (`touchedFieldKeys`: pretul si descrierea sunt mereu socotite atinse), desi mesajul ii spune sa lase rubrica neschimbata; variante: pretul neschimbat fata de varianta dinainte nu mai conteaza, sau mesajul spune limpede ca trimiterea cere dreptul pe pret; (2) `/admin/jobs` arata doar joburile esuate — nu are pornire de mana; (3) istoricul de credite nu se inchide pe soldul portofelului la firmele cu credite puse direct in portofel (fara rand de sold initial), inclusiv pe productie; (4) „Saltea 140 × 200 cm” langa „Lungime saltea 190 cm” (varianta: marimile saltelei doar cu latimea); (5) costul unei bucatarii mari trece de 25 de credite (26) — `claim_cost_max` e gol; (6) inscrierea firmei cere latitudine / longitudine tastate de mana; (7) „Email facturare (opțional)” e pas obligatoriu in cardul de pornire; (8) la o biblioteca veche, schimbarea latimii reface structura dupa regula „coloana de cel mult 80 cm”; (9) marunte: focusul ramas pe „Continuă” la o alegere goala, telefonul scris in „Mesaj pentru firme” trece fara mesaj, „3 points of penalty” in engleza, plansa dressingului nu e la scara, randul de sertare peste plafon revine fara mesaj, butoanele „Șterge zona” / „De la capăt” sub 44 px pe telefon, portofelul arata o clipa textul Stripe.

**Rationale: **Planul nu le acopera sau schimbarea ar inventa o regula.

**Impact: **Niciunul in cod.

### D-V-6. Antetul firmei: pastila de credite fara eticheta pe ecran (2026-11-14, alegerea coordonatorului dupa masuratori in browser; de confirmat de PO)

**Decizie: **In antet, pastila de credite arata la orice latime iconita si numarul; eticheta „CREDITE” ramane doar pentru cititoarele de ecran. Legaturile din meniu pastreaza la `xl` padding-ul de la `lg`, iar numele si firma din butonul contului se taie la `7rem` (inainte `9.5rem`).

**Rationale: **La 1280 px si mai lat (continutul antetului are latime fixa), cu sase legaturi in meniul firmei, pastila acoperea „Firma mea”: de la −26 px cu un nume obisnuit pana la −103 px in engleza cu nume lung. Doar strangerea legaturilor nu ajungea. Dupa schimbare raman 17–106 px liberi in toate cazurile masurate; sub 1280 px si pe telefon nu s-a schimbat nimic. Varianta cealalta (eticheta pastrata, meniu cu text de 13 px) ramanea la limita (~8 px).

**Impact: **`app-header.tsx`, `account-menu.tsx`. Defectul venea din redesign, nu din etapele de reparatii.

### D-E13-1. Adresele de e-mail pe `cozyhome.ro`: facturare, securitate si date personale separate (2026-11-30, PO a creat casutele; legarea in cod = alegerea coordonatorului, de confirmat de PO)

**Decizie: **PO a creat pe `cozyhome.ro`: `notificari@`, `backup@`, `contact@`, `suport@`, `facturare@`, `dmarc@`, `tehnic@`, `securitate@`, `gdpr@` (plus o adresa personala). Regula numelui afisat: „Cozy Home” + rol (`MAIL_FROM="Cozy Home" <notificari@…>`, `BACKUP_MAIL_FROM="Cozy Home Backup" <backup@…>`). Codul stia doar de expeditor si de suport; acum: (1) `BILLING_EMAIL` (optional, gol = `SUPPORT_EMAIL`) e Reply-To si adresa din subsol pe cele 5 e-mailuri de facturare (`payment.transfer_instructions`, `payment.transfer_reminder`, `payment.auto_cancelled`, `payment.confirmed`, `subscription.expiring`) si pe copia pentru contabil; restul e-mailurilor de cont si dispute raman pe suport; (2) `NEXT_PUBLIC_SECURITY_EMAIL` (optional, gol = `NEXT_PUBLIC_SUPPORT_EMAIL`) e `Contact` din `/.well-known/security.txt`; (3) setarea noua `legal_privacy_email` (Admin → Setari, goala = `legal_contact_email`) apare doar in Politica de confidentialitate; Termenii, Regulile pentru firme si subsolul raman pe `legal_contact_email` (`contact@`). Versiunea Politicii NU se schimba: se schimba doar adresa afisata, nu textul (`packages/shared/src/legal.ts`: versiunea se schimba doar la o modificare materiala).

**Rationale: **Casutele exista, dar fara legare contabilii ar fi raspuns tot la suport, iar Politica si security.txt ar fi aratat alte adrese. Fallback-urile pastreaza comportamentul de azi cat timp variabilele/setarea sunt goale (blue/green safe).

**Impact: **`config.schema.ts` (+ garda de productie: `BILLING_EMAIL` setat trebuie sa fie casuta reala, nu no-reply), `mail.service.ts` (`replyToBilling`, `billingContactEmail`), `notification-emails.service.ts`, `legal.constants.ts`, `legal.service.ts`, `admin.service.ts`, `audit-snapshot.ts` (cheia da, valoarea nu), migrarea `20261130100000_legal_privacy_email` (doar un rand in `system_settings`), `seed.ts`, `packages/shared/src/legal.ts` (`privacyEmail`), `legal-article.tsx`, `setting-catalog.ts`, `security-email.ts`, `security.txt/route.ts`, `Dockerfile.app` + `apps/frontend/Dockerfile` (build arg nou), `.env.example`, docs/04, docs/08. Raman deschise (pagina „Harta e-mailurilor”): providerul SMTP, raspunsul automat pe `notificari@`, ce opreste „Dezabonare”, ce trece din clopotel pe e-mail; `postmaster@` / `abuse@` recomandate, inca necreate.

### D-E13-2. Providerul SMTP al aplicatiei: Brevo (2026-12-04, PO)

**Decizie: **E-mailurile aplicatiei pleaca prin Brevo (`smtp-relay.brevo.com`, port 587), pe planul gratuit la pornire. Expeditor `Cozy Home <notificari@cozyhome.ro>`, raspunsurile la `suport@cozyhome.ro`. Casutele raman la Proton. Subdomeniul `cereri.cozyhome.ro`, folosit de Brevo pentru adresa de retur si pentru linkuri, ramane asa. In contul Brevo, blocarea adreselor IP necunoscute e dezactivata pentru cheile SMTP. Serviciul Mailpit de pe productie se sterge.

**Rationale: **Domeniul era deja autentificat la Brevo (DKIM, DMARC), iar planul gratuit (300 de e-mailuri pe zi) acopera inceputul. E-mailul de test a trecut SPF, DKIM si DMARC si a ajuns in inbox, fara semnul „Sent with Brevo”. Railway nu are adresa de iesire fixa, deci o lista de adrese autorizate s-ar fi rupt la fiecare lansare.

**Impact: **Fara schimbari de cod (totul prin variabile). `docs/08` „Trecerea pe domeniul final + email real”: starea variabilelor si ce e de stiut la Brevo. Inchide DECIZIA NECESARA despre provider. Raman deschise: oprirea urmaririi de clicuri si a antetului `List-Unsubscribe` (cerere la suportul Brevo); trecerea pe plan platit cand volumul se apropie de 300 pe zi.

### D-E14-1. Banii platiti de firme nu se ramburseaza (2026-12-04, PO)

**Decizie: **Sumele platite pentru abonamente si pachete de credite nu se ramburseaza: nici la expirarea abonamentului, nici la suspendarea firmei, nici la inchiderea contului. Exceptii: plata facuta de doua ori sau din eroare (se returneaza la cerere) si cazurile in care legea impune rambursarea. La inchiderea contului, creditele nefolosite se pierd. Restituirea in credite dupa o preluare (regulile din `docs/03`) ramane neschimbata: e in credite, nu in bani.

**Rationale: **Regula simpla, obisnuita la servicii intre firme; firma vede pretul si perioada inainte sa plateasca. Se potriveste cu D-E1-8 (creditele nu expira cat timp contul exista) si cu D-E1-9 (credite doar cu abonament activ).

**Impact: **Text: Termenii pentru firme, sectiunea 4 (`Legal.firmTerms.sections.fees`) si rezumatul. Fara schimbari de cod: aplicatia nu are un flux de rambursare in bani. O plata dubla se rezolva manual, din Stripe sau prin transfer.

### D-E14-2. Schimbarea regulilor pentru firme: anunt cu cel putin 15 zile inainte, trimis de PO (2026-12-04, PO)

**Decizie: **Termenii pentru firme promit ca orice schimbare a termenilor, a Regulilor pentru firme sau a valorilor care privesc firmele (costul preluarii, termene, praguri de penalizare, preturi) se anunta pe e-mail cu cel putin 15 zile inainte de a intra in vigoare. Anuntul il trimite PO. Valoarea din Admin → Setari se schimba doar dupa cele 15 zile. Firma care nu e de acord poate inchide contul inainte de data intrarii in vigoare.

**Rationale: **Regulamentul (UE) 2019/1150 (platforma catre firme), art. 3, cere un preaviz de cel putin 15 zile pe suport durabil. PO a ales varianta fara cod nou: regula e scrisa, iar anuntul se face de mana.

**Impact: **Text: Termenii pentru firme, sectiunea 14; Regulile pentru firme, sectiunea „Modificari”. Procedura: `docs/08`, „Cookie-uri, statistici si publicitate” → „Schimbarea unei valori care priveste firmele”. Aplicatia NU blocheaza schimbarea unei valori inainte de termen si NU trimite singura anuntul: respectarea termenului tine de PO.

### D-E14-3. Cookie-uri de statistici si de publicitate, doar cu acord (2026-12-04, PO; detaliile tehnice = alegerea coordonatorului, de confirmat de PO)

**Decizie: **Site-ul foloseste Google Analytics 4 (statistici), Google Ads si Meta Pixel (publicitate). Fiecare porneste doar dupa acordul vizitatorului, dat pe categorii, intr-un banner in care „Doar cele necesare” si „Accept toate” arata la fel. Alegerile coordonatorului: (1) uneltele ruleaza doar pe paginile publice (`TRACKED_PATHS`); la intrarea in cont, in formularul de cerere sau pe paginile de autentificare pagina se incarca din nou, fara ele; (2) alegerea se tine 6 luni, in browser (`cozy.consent`), apoi se cere din nou; (3) retragerea acordului sterge cookie-urile uneltei si reincarca pagina; (4) fara ID-urile uneltelor (variabile de build) nu apare niciun banner si nu pleaca nicio cerere; (5) cookie-urile de autentificare, limba si alegerea privind cookie-urile sunt „strict necesare” si nu cer acord.

**Rationale: **Legea 506/2004 art. 4 alin. (5) si GDPR cer acord inainte de orice cookie care nu e strict necesar; refuzul trebuie sa fie la fel de usor ca acceptarea. Paginile de cont arata date personale si adrese cu identificatori de cereri, deci uneltele de publicitate nu au ce cauta acolo.

**Impact: **Cod nou in interfata: `lib/tracking-config.ts`, `lib/consent.ts`, `lib/tracking.ts`, `lib/cookie-inventory.ts`, `_components/cookie-consent.tsx`, `_components/cookies-article.tsx`, pagina `/cookies`; `lib/csp.ts` (hosturile uneltelor, doar cand sunt configurate); `Dockerfile.app`, `apps/frontend/Dockerfile`, `.env.example` (trei build args). Texte: `Legal.cookies`, `CookieConsent`, Politica de confidentialitate (cui transmitem datele, transferuri, cookie-uri). Fara schimbari pe server si in baza de date. Versiunea Politicii de confidentialitate devine `2026-12-04`.

### D-E14-4. Trei documente: Termeni pentru clienti, Termeni pentru firme, Politica de cookie-uri (2026-12-04, alegerea coordonatorului; de confirmat de PO)

**Decizie: **`/terms` = Termeni si conditii pentru clienti. `/terms/firms` = Termeni si conditii pentru firme (contractul firmei cu operatorul; Regulile pentru firme de la `/firm-rules` fac parte din el). `/cookies` = Politica de cookie-uri. La inscriere si la re-acceptare, clientul vede linkul catre termenii lui, firma catre ai ei. O singura versiune de termeni (`LEGAL_TERMS_VERSION = '2026-12-04'`) acopera ambele documente; Politica de cookie-uri nu se accepta (e informare) si nu are versiune.

**Rationale: **Clientul e consumator, firma e profesionist: regulile, raspunderea si caile de reclamatie difera, iar un singur text le amesteca. O singura versiune pastreaza coloana `users.terms_version` si fluxul de re-acceptare neschimbate.

**Impact: **`legal-sections.ts`, `legal-article.tsx`, `firm-rules-cta.tsx`, `legal-acceptance-gate.tsx`, `register/page.tsx`, `site-footer.tsx`, `metadata.ts` (sitemap), paginile `terms/firms` si `cookies`; `packages/shared/src/legal.ts` (versiunile). Schimbarea versiunii NU cere singura re-acceptare: conturile existente sunt intrebate doar daca `legal_reaccept_existing_users` e `true` — hotarare PO, vezi D-E14-5.

### D-E14-5. Ce a ramas pentru PO si pentru avocat dupa termeni si cookie-uri (2026-12-04; DECIZIE NECESARA unde scrie)

**Decizie: **Textele sunt scrise dupa ce face codul azi si dupa regulile din `docs/03`; nu sunt verificate de un avocat. Raman de hotarat:

- **INCHISA pe 2026-12-05, vezi D-E14-6 — Mobila Unicat** (era DECIZIE NECESARA): firma e tratata aparte in cod (scutita de filtrul de date demo; galeria de pe pagina de start vine de pe site-ul ei). Daca operatorul platformei detine sau controleaza aceasta firma, Termenii pentru firme trebuie sa spuna asta si sa descrie orice tratament diferit (Regulamentul 2019/1150, art. 7). Textul de acum spune ca toate firmele sunt tratate la fel. (Formularea asta e mai larga decat fraza din termeni; fraza exacta e in D-E14-6.)
- **DECIZIE NECESARA — re-acceptarea**: conturile existente accepta noii termeni la urmatoarea intrare (`legal_reaccept_existing_users = true`) sau doar conturile noi?
- **Avocat**: natura „acceptarii ofertei” (contractul se incheie intre client si firma, in afara platformei), varsta minima de 18 ani, raspunsul la sesizari in 30 de zile, limitarea raspunderii, instanta competenta, o eventuala obligatie de raportare DAC7; cele doua puncte despre Mobila Unicat din D-E14-6.
- **Datele operatorului**: nepublicate (`legal_identity_published = false`); pana le completeaza PO in Admin → Setari, documentele arata „date in curs de publicare”.
- **Promisiuni din texte pe care codul nu le acopera inca** (se fac de mana pana atunci): motivul blocarii unui cont nu ajunge in e-mail; e-mailul de suspendare nu numeste regula incalcata si poate fi oprit din preferinte; stergerea contului se face doar la cerere, pe e-mail; raportarea unui continut se face doar pe e-mail; „Dezabonare” opreste si e-mailurile cu facturi; pictograma ANPC–SAL lipseste de pe pagina de start; numele, telefonul si e-mailul nu pot fi schimbate din cont; fisierele incarcate nu sunt scanate de un antivirus real; TVA-ul e afisat diferit pe ecrane diferite; desenele din Studio 3D raman in browser dupa iesirea din cont.

**Rationale: **Regula proiectului: nu inventam reguli si nu ascundem golurile. Fiecare punct de mai sus e fie o alegere de produs, fie o parere juridica.

**Impact: **Nicio schimbare de cod. Lista completa, cu fisierele vizate, e in `CHANGELOG.md`, intrarea „Termeni si conditii pentru clienti si pentru firme + cookie-uri” (2026-12-04).

### D-E14-6. Mobila Unicat este o firma independenta de operator (2026-12-05, PO)

**Decizie: **Raspunsul PO: Mobila Unicat este o firma independenta de operator; PO nu o detine si nu o controleaza. Platforma o trateaza ca pe orice alta firma. Termenii pentru firme raman neschimbati, iar versiunea ramane `2026-12-04`. Termenii nu numesc firma.

**Rationale: **Regulamentul (UE) 2019/1150 cere, la art. 7 alin. (1), ca termenii sa descrie tratamentul diferentiat dintre ce ofera furnizorul platformei insusi sau o firma controlata de el si ce ofera celelalte firme; „control” inseamna proprietatea asupra firmei sau capacitatea de a exercita o influenta decisiva asupra ei (art. 2 pct. 9). Ambele citite pe EUR-Lex pe 2026-12-05. Potrivit raspunsului PO, o astfel de firma nu exista; concluzia juridica ramane a avocatului (mai jos). Fraza din sectiunea 10 a Termenilor pentru firme este: „Toate Firmele sunt supuse acelorași reguli la afișarea cererilor, la preluare și la afișarea ofertelor.” E mai ingusta decat „toate firmele sunt tratate la fel”, cum o rezuma D-E14-5, si e adevarata in cod: numele firmei apare doar in filtrul firmelor demo de pe lista publica de parteneri (`companies/demo-companies.ts`), in `prisma/cleanup-demo.ts`, in catalogul si scriptul galeriei (`prisma/inspiration-catalog.ts`, `prisma/seed-inspiration.ts`) si in galeria statica de pe pagina de start (`apps/frontend/src/lib/inspiration.ts`); nimic in cereri, preluari sau oferte (cautare dupa nume in `apps/backend/src` si `apps/frontend/src`). Stare pe productie, vazuta ca vizitator pe 2026-12-05: pagina „Firme partenere” e goala, Caietul de idei are 0 idei, iar pagina de start arata 8 fotografii incarcate de pe CDN-ul Webflow al firmei, fara numele ei. Gazda fotografiilor nu trimite cookie-uri (cerere HEAD, fara `Set-Cookie`) si e deja trecuta in Politica de confidentialitate (Webflow, sectiunile 5 si 6).

**Impact: **Niciun fisier de cod sau de text schimbat. Inchide DECIZIA NECESARA „Mobila Unicat” din D-E14-5; singura DECIZIE NECESARA ramasa acolo e re-acceptarea. Raman:

- **Avocat**: (1) daca relatia operatorului cu aceasta firma (fotografiile de pe pagina de start; restul detaliilor le da PO avocatului) trebuie descrisa undeva; (2) raspunsul PO e despre el ca persoana, iar datele operatorului sunt inca nepublicate — daca operatorul platformei va fi chiar aceasta firma, ori o firma detinuta sau controlata de ea sau de proprietarul ei, intrebarea se redeschide.
- **PO, inainte de a rula `prisma/seed-inspiration.ts` pe productie**: scriptul creeaza firma direct `APPROVED`, cu CUI `N/A` si fara niciun cont. Ar aparea la „Firme partenere” („Firme de mobilier verificate”) fara inscriere, fara verificare si fara termeni acceptati, adica altfel decat orice alta firma. Drumul obisnuit: firma isi face cont cu numele „Mobila Unicat”, completeaza profilul si e aprobata; abia apoi se ruleaza scriptul, care gaseste firma dupa nume si ii ataseaza fotografiile, fara sa creeze alta. Scriptul nu a fost schimbat (`docs/08`, „Seed initial”).
- **PO**: cele 8 fotografii de pe pagina de start nu arata a cui sunt (acordul de afisare a fost primit de PO in iulie 2026, Sprint R6). De hotarat daca apare sursa.

### D-OR-1. Ofertare Rapida v3 traieste in Cozyhome (2026-12-10, PO)

**Decizie: **Raspunsurile PO din 10.12.2026 (`PLAN-v3.md` §7, in depozitul aplicatiei vechi):
- **Locul:** unealta de ofertare devine parte din Cozyhome, iar firmele o folosesc cu abonament platit.
- **Interfata:** pagini Next.js in spatiul firmei, gandite intai pentru PC. Editorul e un panou lateral langa lista.
- **Motorul:** devine pachet comun.
- **Legaturile, toate:**
  - cererea clientului → proiect de ofertare;
  - proiect → oferta catre client (`Quote` / `QuoteVersion`);
  - limite pe abonament;
  - catalog comun de furnizori.
- **Fronturile:** pe zone (jos / sus / coloane) si pe fiecare front; la coloane, usa de sus si usa de jos separat.
- **Fiecare surub:** roluri si retete editabile. Elementele noi intra automat in ofertele noi, cu preturi estimative „de verificat”.
- **Manopera, calculata mereu in ambele moduri:**
  - A, „ore de om”: automat pe operatii, plus echipa pe oferta, cu suprascriere;
  - B: procent din costul fiecarei piese, pe categorii.
- **3D-ul:**
  - vizualizare pentru client → planificator → chat AI;
  - constructorul e determinist;
  - AI-ul nu scrie cod;
  - fara desen tehnic separat.
- **Aplicatia veche nu se mai modifica.**

**Rationale: **Hotararea PO: o singura platforma pentru firme, cu cont, abonament si cereri reale.

**Impact: **
- Documente noi: `docs/19-ofertare-rapida-v3-integrare.md` si `docs/20-ofertare-rapida-v3-sprinturi.md` (Sprinturile OR-1…OR-7).
- Aplicatia veche ramane inghetata pana la mutarea primei firme (dupa OR-4 sau dupa OR-6), apoi se opreste.
- D-OR-2, D-OR-3, D-OR-4 si D-OR-7 sunt ale coordonatorului si raman de confirmat. D-OR-6 a fost confirmata de PO pe 2026-12-10 (OR-2), cu procentele B implicite hotarate tot atunci, inainte de OR-3.
- D-OR-8…D-OR-14 sunt DECIZII NECESARE. D-OR-5 a fost decisa de PO pe 2026-12-10 (varianta b), deci OR-1 nu mai e blocat.

### D-OR-2. Motorul sta in `packages/pricing` (`@marketplace/pricing`) (2026-12-10, coordonatorul; de confirmat de PO)

**Decizie: **Motorul de ofertare e un pachet separat al spatiului de lucru, nu o parte din `packages/shared`.

**Rationale: **
- `packages/shared` e CommonJS cu `export *`: motorul (≈ 3200 de linii) ar intra in fiecare import al platformei.
- Testele de aur si fixturile lor stau separat.
- Motorul nu depinde de nimic din platforma (doar zod), iar `shared` nu depinde de el.

**Impact: **In OR-1:
- `Dockerfile.app` (liniile cu `packages/shared`), `apps/backend/Dockerfile`, `apps/frontend/Dockerfile`;
- `transpilePackages` in Next;
- un pas de build in CI si scriptul `build:pricing`.

### D-OR-3. Motorul se muta neschimbat, cu API public in engleza (2026-12-10, coordonatorul, dupa PLAN-v3 §4; de confirmat de PO)

**Decizie: **
1. **Copia.** Fisierele motorului (`motor.js`, `tipuri-corpuri.js`, `debitare.js`, `nesting.js`, `spec.js`, `rapid.js`, `schema-analiza.js`) se copiaza **neschimbate**, de la commitul `dff43fe` al aplicatiei vechi, in `packages/pricing/src/legacy/`:
   - numele interne raman romanesti;
   - `allowJs`;
   - conversia ESM → CJS o face build-ul.
2. **Fatada.** `src/index.ts` expune, cu tipuri:
   - `priceCabinet`, `priceRoom`, `priceOffer`, `cutList`, `nest`;
   - plus `parseSeries`, `estimatePerMeter`, `specToOffer`;
   - din OR-2: `layoutCabinet` si `resolveCatalog`.
3. **Conversia.** Un fisier trece in TypeScript doar sub testele de aur si de paritate, unul cate unul.
4. **Oracolul.** Copia `legacy/` ramane ca oracol pentru paritate si pentru migrare.
5. **Copia nu se repara.** Reparatiile din PLAN-v3 se fac in afara ei:
   - discountul negativ: in validarea fatadei (OR-1);
   - conventia peretelui: printr-un test (OR-1);
   - bifa „Activ”: in motorul v2 (OR-2);
   - textul de valabilitate: in documente (OR-4), pentru ca e in interfata veche, nu in motor.

**Rationale: **O traducere in masa risca preturile. Regula Cozyhome (cod in engleza) e respectata la granita publica a pachetului.

**Impact: **OR-1, OR-2; `docs/19` §10.2.

### D-OR-4. Testele de aur se muta cu motorul si trec la ban (2026-12-10, coordonatorul; de confirmat de PO)

**Decizie: **
- **Ce se muta** in `packages/pricing/test/fixtures/`:
  - `kitchen-L.quote.json`, `galerie.json`, `catalog.snapshot.json`;
  - sursa bucatariei (`furniture-spec.v1.example.json`);
  - generatorul.
- **Data testelor** e fixa (`2026-07-22`), injectata.
- **Testele citesc doar fotografia de catalog,** niciodata date reale.
- **Tolerantele raman cele de azi:**
  - galeria: 0,005;
  - bucataria: 0,02 pe totaluri si cost; exact pe pretul de vanzare si pe repere.
- **Setul de aur se extinde din motorul vechi, inainte de mutare:**
  - azi acopera doar valorile implicite ale fiecarui tip;
  - se adauga combinatiile de optiuni si liniile de necesar, pentru paritatea din OR-2.
- Orice schimbare intentionata a unei valori de aur se explica in `CHANGELOG.md`.

**Rationale: **
- Principiul 1 din PLAN-v3: preturile nu se schimba pe ascuns.
- Raportul aplicatiei vechi spunea ca fotografia de catalog e identica cu catalogul live. Nu e: verificat cu `cmp`, fara afisarea valorilor.

**Impact: **OR-1 (extinderea si mutarea), OR-2 (paritatea pe linii); `docs/19` §10.3.

### D-OR-5. Fotografia de catalog din teste: anonimizata (2026-12-10, PO)

**Decizie: **PO a ales pe 10.12.2026 varianta (b), „Prețuri anonimizate (Recommended)”:
- **Preturile si adaosurile.** Fiecare pret de cost (placi, cant, feronerie, consumabile, MDF, blaturi, variante) si fiecare adaos, procent sau tarif al firmei din fotografia de catalog e inmultit cu un factor aleator, **diferit pe fiecare articol**. Factorii si samanta nu se pastreaza nicaieri (nici in depozit, nici in fisiere).
- **Parametrii de lucru ai firmei** din fotografie (minutele pe operatii, orele de atelier pe zi, zilele de lucru, de aprovizionare, de valabilitate, pragul preturilor vechi) sunt si ei schimbati. Valorile implicite din cod pentru minute, ore si zile au ramas insa cele ale motorului vechi (vezi copia, mai jos), deci aceasta schimbare nu le ascunde.
- **Furnizorii** devin generici („Furnizor A”, „Furnizor B”, „Furnizor C”, „Diverse”), iar distribuitorul iese si din numele produselor.
- **Raman:** structura catalogului, id-urile, numele produselor cu marcile si codurile lor publice (de ex. Egger W980), TVA-ul legal, cursul BNR si dimensiunile tehnice.
- **Spec-ul exemplu** avea in nota lui tariful orar real, un pret real si totalurile calculate pe catalogul real: nota e rescrisa fara sume.
- **Fara date de contact**, nume de clienti sau note ale firmei in fixturi.
- **Valorile de aur** se regenereaza din motorul vechi inghetat (`dff43fe`), pe fotografia anonimizata, la data fixa 2026-07-22, inainte de mutare.
- **Copia motorului** (`packages/pricing/src/legacy/`, OR-1). Trei feluri de date ale firmei erau scrise in codul vechi si sunt schimbate, ca exceptii de la D-OR-3 punctul 1:
  - id-ul schemei spec-ului (`SPEC_SCHEMA`, `spec.js`, randul 20) continea numele firmei: acum e `ofertare-rapida.furniture-spec`, la fel ca in spec-ul exemplu;
  - valorile implicite si comentariile cu pretul frontului de sticla, procentul de montaj, pierderile la PAL si la cant si rapoartele tinta aveau cifrele reale (`motor.js`, 15 randuri; `debitare.js` si `nesting.js`, cate 1 rand). Acum sunt valorile din fotografia anonimizata, deci nu mai sunt calibrate;
  - comentariile si promptul AI numeau furnizorii firmei (`motor.js`, 5 randuri; `schema-analiza.js`, 1 rand): acum vorbesc generic de furnizor.
  - Minutele pe operatii, orele pe zi si zilele implicite raman cele ale motorului vechi: sunt calibrarea lui, ca orele pe tip din `tipuri-corpuri.js`.
  - Restul copiei e identic cu `dff43fe`; randurile schimbate si sumele de control sunt in `packages/pricing/test/integrity.test.ts`.

**Rationale: **Dovada de paritate ramane aceeasi: ambele motoare ruleaza pe aceeasi fotografie. Preturile reale ale unei firme nu ajung intr-un depozit public, iar un factor diferit pe fiecare articol face ca un singur pret cunoscut sa nu le dezvaluie pe celelalte.

**Impact: **
- Deblocheaza OR-1.
- Fisierele: `packages/pricing/test/fixtures/*` si generatorul lor.
- Spec-urile scrise de aplicatia veche poarta id-ul vechi al schemei, deci copia nu le mai valideaza. Daca OR-3 sau OR-5 au nevoie de ele, traducerea id-ului se face in fatada, nu in copie.

### D-OR-6. Forma datelor: roluri, retete, fronturi, manopera, versiuni inghetate (2026-12-10, coordonatorul; CONFIRMATA de PO pe 2026-12-10)

**Decizie: **Formele din `docs/19` §3 si §9:
- **Rolurile:**
  - fiecare articol are un rol (rolurile platformei, plus roluri proprii ale firmei);
  - firma are un articol implicit pe fiecare rol (inlocuieste „primul articol activ din lista”);
  - pe corp se pot suprascrie manerul, balamaua, sistemul de sertar si piciorul.
- **Retetele:**
  - o reteta are linii cu: rolul componentei, cantitatea, driverul, masura, pasul, rotunjirea, conditia, varianta, comportamentul la lipsa si grupul;
  - driverele: corp, usa, balama, sertar, maner, polita, punct de imbinare, ml, m², pereche de corpuri vecine, coloana, plus cele cerute de lista de azi (picior, compartiment, umplere, panou de capat, front de electrocasnic, decupaj si imbinare de blat, LED, usa glisanta, camera).
- **Seturile de retete:**
  - lista de materiale de azi = setul `v1`, cu paritate la ban;
  - suruburile noi = setul `v2`, aplicat doar proiectelor noi;
  - proiectele migrate si testele de aur raman pe `v1`.
- **Fronturile:**
  - zone pe camera, material pe componenta si pe front, in ordinea de rezolvare din `docs/19` §9.6;
  - fiecare piesa poarta materialul ei.
- **Manopera:**
  - **A** are doua surse de ore: „pe tip de corp”, ca date (sursa testelor de aur), si „pe operatii”; fiecare activitate are tariful ei; echipa are suprascriere;
  - **B** e un procent pe categorie, cu baza fara adaos si cu pierderi, care se pot exclude;
  - montajul: procent, pe corp, pe ml sau pe ore; transportul: fix + km.
- **Proiectul:**
  - ciorna se salveaza automat;
  - versiunile inghetate se fac la „Salveaza versiunea”, la generarea unui document si la trimitere, **nu la fiecare salvare automata**;
  - versiunile nu se modifica;
  - legatura cu oferta trimisa e in `quoting_project_sends`, fara schimbari in tabelele ofertelor;
  - trimiterea trece prin `QuotesService` (create / revise / reoffer / extra), fara ocoliri.
- **Procentele** se pastreaza ca fractii.
- **Implicitele din PLAN-v3 §4, preluate:**
  - documentul pentru client nu listeaza suruburile;
  - mostra decorului + eticheta colorata pe categorie;
  - RON si EUR; un TVA pe firma; cursul EUR din platforma;
  - cheia AI e a platformei;
  - pretul firmei bate pretul de lista;
  - ofertele salvate si trimise raman cu pretul inghetat.
- **Confirmarea PO (2026-12-10)**, cu raspunsurile la punctele lasate deschise:
  - versiunile inghetate: la salvarea versiunii, la PDF si la trimitere (varianta propusa);
  - sursa orelor pentru firmele noi: **pe tip de corp**;
  - procentele B implicite: **calibrate sa dea cat orele**;
  - adaosul pe manopera **se aplica si lui B**, ca lui A.
- **Valorile implicite alese de coordonator** (in `NEW_FIRM_DEFAULTS`, `packages/pricing/src/v2/catalog-v1.ts`):
  - echipa: 2 oameni × 8 ore, eficienta 1 (= cele 16 ore pe zi de azi);
  - PFL → `CARCASS_PAL`; consumabilele → `HARDWARE`;
  - pretul pleaca din A (`pricedBy = 'A'`); B se calculeaza mereu alaturi, iar termenul vine din A.
- **Procentele B implicite — HOTARATE de PO pe 2026-12-10 (inainte de OR-3), varianta „cant cel mult 200 %”:**
  - CARCASS_PAL 200 %, FRONT_PAL 175 %, FRONT_MDF 10 %, GLASS 60 %, WORKTOP 30 %, EDGE_BAND 200 %, HARDWARE 35 %;
  - pe aceleasi 631 de corpuri si acelasi catalog anonimizat: eroarea medie fata de ore 25,1 %, abaterea medie −10,5 % (B sub A), 42,9 % din corpuri in ±15 %;
  - fitul liber din OR-2 (155 / 0 / 15 / 65 / 25 / 1000 / 25 %, eroare 17,4 %) ramane in `docs/19` §9.8 ca referinta; cantul la 1000 % si frontul PAL la 0 % nu seamana cu felul in care gandeste o firma;
  - punct de plecare aproximativ (preturi anonimizate): firma isi pune procentele ei; `scripts/calibreaza-b.mjs` raporteaza erorile ambelor seturi.
- **Presupunerile implementarii OR-2** (coordonatorul; nu schimba niciun pret de azi):
  - zona unui corp: `def.superior` → sus; tipul cu inaltimea implicita peste 1500 mm → coloane; restul → jos;
  - la coloane, usile suprapuse sunt `DOOR_UPPER` (prima) si `DOOR_LOWER` (restul);
  - panoul de sine statator: cu cel putin 3 muchii vizibile = `END_PANEL`, cu mai putine = `FILLER`, fara muchii date = `APPLIANCE_FRONT`;
  - zona componentei conteaza doar la un corp fara `palFrontId` si doar cand difera de zona corpului (un corp de azi ramane neschimbat);
  - carcasa si blatul urmeaza aceeasi ordine: corp → zona camerei (`carcass`, `worktop`) → proiect → rolul firmei (`CARCASS_SHEET`, `WORKTOP`) → primul activ;
  - cornisa: `frontMaterials.CORNICE` al primului corp ales, apoi al camerei, apoi materialul fronturilor acelui corp;
  - echipa aleasa de mana `{people, days}`: o zi de om are orele pe zi ale echipei (8 cand firma nu are echipa); inlocuieste manopera A a proiectului (corpuri + elementele camerei) ca rand separat (`ajustareEchipa`); sub B pretul ramane B; minimul de zile se aplica si aici;
  - serviciile cumparate (`purchasedServices`: debitare, cantuire) anuleaza minutele activitatii doar in modul pe operatii; orele pe tip de corp nu se pot imparti;
  - montajul `PER_ML` = lei × latimea frontala a corpurilor; `HOURS` = oameni × ore × tariful `INSTALLATION` (implicit tariful de manopera);
  - rolurile noi ale setului `v2`: id-urile si cantitatile sunt propuneri, de confirmat cand articolele intra in catalog (OR-3); fara articol in catalog, linia nu apare (`SKIP`);
  - bifa „Activ” acopera feroneria si consumabilele (`inactiveNotCharged`, implicit da);
  - rolurile de material (`FRONT_MATERIAL`, `CARCASS_SHEET`, `WORKTOP`) nu au articol implicit in catalogul vechi: firma le alege in OR-3.

**Rationale: **
- PLAN-v3 §5: tabelele de catalog din Sprintul 3 depind de forma rolurilor si a retetelor, deci forma se fixeaza acum.
- Datele de azi dau acelasi pret.
- PLAN-v3 spune „fiecare salvare devine o versiune”. Cu salvarea automata, asta ar insemna o versiune la cateva secunde. Propunerea pastreaza intentia (pretul salvat ramane inghetat), fara zgomot.

**Impact: **
- `docs/19` §3 si §9; OR-2, OR-3.
- Daca PO vrea „fiecare salvare = o versiune”, se schimba doar serviciul proiectelor.

### D-OR-7. Chei de abonament si permisiuni noi pentru unealta (2026-12-10, coordonatorul; CONFIRMATA de PO pe 2026-12-10)

**Decizie: **
- **Cheile de abonament:**
  - `QUOTING_TOOL` (acces) si `AI_SKETCH_READS` (contorizat lunar), ambele inchise implicit (`enabled: false`, limita 0);
  - la cheile contorizate, `limit_value` e obligatoriu;
  - luna = luna calendaristica la ora Bucurestiului;
  - contorul e atomic (`company_feature_usage`), iar o citire esuata la furnizor se restituie.
- **Permisiunile in firma:**
  - `QUOTING_USE`: toate rolurile;
  - `QUOTING_CATALOG_MANAGE`: OWNER, MANAGER;
  - `QUOTING_COSTS_VIEW`: OWNER, MANAGER si EMPLOYEE_TRUSTED (PO, 2026-12-10).
  - Cine nu are `QUOTING_COSTS_VIEW` (EMPLOYEE_MANAGED) primeste doar calculul facut pe server, fara preturi de cost si fara adaosuri.
- **Trimiterea** urmeaza regulile existente: EMPLOYEE_MANAGED nu trimite oferte, plus permisiunile pe campuri.

**Confirmarea PO (2026-12-10, inainte de OR-3):**
- Intrebarea: „În ofertare, cine vede prețurile de cost și adaosurile?” → raspunsul: „Și angajatul de încredere”.
- Restul propunerii (cheile, `QUOTING_USE`, `QUOTING_CATALOG_MANAGE`, cheile inchise cu limita 0, luna la ora Bucurestiului, restituirea citirii esuate) e confirmat odata cu raspunsul.
- Ce plan include cheile ramane D-OR-8: pana atunci cheile raman inchise (`enabled: false`).
- **Modificata de D-OR-26 (CONFIRMATA de PO 2026-12-12):** pentru `EMPLOYEE_MANAGED`, `QUOTING_COSTS_VIEW` devine o setare a firmei („angajatii obisnuiti vad costurile”), pornita implicit; oprita, ramane regula de mai sus. `QUOTING_CATALOG_MANAGE` nu se schimba (catalogul, regulile si procentele raman la OWNER si MANAGER). Cine schimba setarea (OWNER si MANAGER), documentele si D-OR-15 cu setarea pornita sunt lectura coordonatorului, de confirmat cu PO (D-OR-26). Implementarea: OR-4 felia 2b (2026-12-13), exact dupa aceasta lectura: setarea o schimba OWNER si MANAGER; necesarul cu preturi de achizitie urmeaza `QUOTING_COSTS_VIEW`; cu setarea pornita, angajatul obisnuit e tratat ca cel de incredere si la montajul pe ore (D-OR-15). Confirmarea ramane la acceptarea feliei 2b.

**Rationale: **
- PLAN-v3 (Sprint 3) numea deja cheile.
- Azi `EntitlementsService.has()` ignora `limit_value`, iar consumul nu e numarat nicaieri, deci contorul e cod nou.
- Salvarea planurilor din Admin parcurge deja lista de chei (`admin.service.ts`). Interfata editorului are insa doar `MARKETPLACE_ACCESS`, scris de mana, deci campurile noi se adauga in OR-3.

**Impact: **`packages/shared` (`plan-features.ts`, `company-permissions.ts`), modulul `entitlements`, OR-3.

### D-OR-8. Ce plan include ofertarea, cate citiri AI pe luna si ce furnizor AI (2026-12-10; HOTARATA de PO pe 2026-12-12)

**Hotararea PO (2026-12-12):**
- **Planurile** (grila noua = D-OR-30), cu cuvintele PO: „O sa avem 3 planuri, momentan denumirile sunt in lucru dar le trecem silver gold si platinum, silver o sa fie 899 si vor avea acces la marketplace, gold la 1499 unde in plus au acces si la ofertarea rapida cu 10 utilizari AI, si platinum care este 2999 cu tot de pana acum 50 de utilizari ai si portofoliul lor apare pe pagina caietul de idei si o sa primesca la cerere o imitatie a formularului de cerere personalizat cu brandul lor care se poate pune pe site-ul lor cu un link personalizat”.
  1. `QUOTING_TOOL`: Gold si Platinum; Silver nu.
  2. `AI_SKETCH_READS`: 10 pe luna (Gold), 50 pe luna (Platinum). PO: „Am raspuns anterior, oricum o sa fie o valoare pe care o pot modifica din tabloul de admin”.
- **Chatul AI pe 3D (punctul 3):** „Limită separată (Recommended)”: o cheie de plan separata, contorizata lunar; valorile de pornire le propune sprintul PL-1, modificabile din Admin.
- **Furnizorul AI (punctul 4):** „Doar Claude”.
- **Completata de D-OR-41 (2026-12-30):** cand limita lunara s-a terminat, se iau mesajele AI cumparate de firma, daca ajung. Limitele si contoarele de mai sus raman.
- Textul initial al deciziei ramane mai jos, pentru istoric.

**Decizie (initiala): **DECIZIE NECESARA. Legata de punctul (4) al DECIZIEI NECESARE E-admin-platform-58 (`docs/03`): ce functii (Ofertare Rapida, citiri AI) intra in fiecare plan. Grila „Start 0 / Ofertare 299 / Prioritate 599” nu e finala, iar facturarea recurenta e tot deschisa. De hotarat:
1. ce planuri includ `QUOTING_TOOL`;
2. limita lunara `AI_SKETCH_READS` pe fiecare plan;
3. daca chatul 3D (OR-7c) consuma din aceeasi limita sau dintr-o cheie separata;
4. furnizorul AI (aplicatia veche: Gemini implicit, Anthropic optional) si bugetul cheii platformei.

**Rationale: **Fara raspuns, cheile raman inchise in toate planurile. Codul se poate livra, dar unealta nu se poate porni.

**Impact: **
- Blocheaza pornirea pe productie a OR-5 si a OR-7c.
- Nu blocheaza OR-1…OR-4.

### D-OR-9. Clientul vede 3D-ul in oferta primita sau doar imagini? (2026-12-10; HOTARATA de PO pe 2026-12-12)

**Hotararea PO (2026-12-12):** „Întâi imagini, apoi 3D (Recommended)”. La OR-6 oferta pleaca cu imagini (varianta a); vizualizarea 3D interactiva pe pagina ofertei (varianta b) vine dupa OR-7, in sprintul OR-7a.

**Decizie (initiala): **DECIZIE NECESARA (PLAN-v3 §6, punctul 2). Variante:
- **(a)** doar imagini, ca atasamente ale ofertei (in limita de 5 fisiere);
- **(b)** vizualizare 3D interactiva pe pagina ofertei, din versiunea inghetata.

Pana la decizie, OR-6 trimite PDF-ul de detaliu fara 3D.

**Rationale: **Varianta (a) incape in contractul de azi al ofertei. Varianta (b) cere o pagina noua pentru client si date 3D pastrate in versiune.

**Impact: **OR-6 (atasamentele), OR-7a (pagina clientului).

### D-OR-10. Cine actualizeaza preturile din catalogul comun si cat de des (2026-12-10; HOTARATA de PO pe 2026-12-10)

**Decizie (PO, 2026-12-10):** intrebarea „Cine ține la zi prețurile din catalogul comun de furnizori?” → raspunsul: „Un agent care citește site-urile”.
- **Agentul e un proiect separat, dupa OR-3** (`docs/20`, „Dupa OR-3”). Varianta aleasa spunea deja: unele site-uri interzic citirea automata, iar preturile publice nu sunt preturi de distribuitor.
- **In OR-3 ramane doar calea de import**, care e si rezerva cand agentul nu merge:
  - editare manuala in Admin si import CSV / XLSX;
  - importul arata intai diferentele (previzualizare), apoi se aplica; schimbarile de pret au `@Audit`;
  - orice schimbare de pret, si cea manuala, trece pe acelasi drum „diferente → aplicare”, intr-un lot de import (`catalog_import_batches`), ca agentul sa produca mai tarziu acelasi fel de lot.
- **Modelul de date e pregatit pentru o sursa automata:** pe fiecare articol, de unde vine pretul (`MANUAL` / `FILE_IMPORT` / `AGENT`), adresa paginii furnizorului si data ultimei verificari.
- **Avertizarea de pret vechi: 90 de zile** (implicitul firmelor noi). Articolele noi intra „de verificat” (`ESTIMATED`) pana la confirmare.
- **Puncte deschise pentru proiectul agentului:** aplicare automata sau cu aprobarea PO; respectarea termenilor site-urilor si a `robots.txt`.

**Rationale: **Avertizarea de pret vechi apare pe orice oferta cu un pret neactualizat. In aplicatia veche, avertizarea aparea pe fiecare oferta, pentru ca preturile nu fusesera actualizate de mult.

**Impact: **OR-3 (Admin, import) si operarea de zi cu zi.

### D-OR-11. Import sau estimare inainte de preluare? (2026-12-10; INCHISA pe 2026-12-12 de D-OR-21)

**Inchisa (2026-12-12):** raspunsul PO la D-OR-21 o inchide: volumul fara lei apare si inainte de preluare; importul ramane doar dupa preluare.

**Decizie (initiala): **DECIZIE NECESARA.
- **Propunerea:** importul din cerere intr-un proiect se face doar cu un loc de preluare activ.
- **Optional:** importul sau o estimare si inainte de preluare, din aceleasi date pe care firma le vede deja in marketplace.
- Varianta optionala nu e in sprinturi.
- **2026-12-11:** inlocuita de D-OR-21 (cine vede estimarea marimii si cand), dupa cererea PO pentru OR-8.

**Rationale: **
- **Nu e o regula de vizibilitate.** Inainte de preluare, detaliul din marketplace (`marketplace.service.ts`, `detail`) arata deja camerele cu dimensiuni si raspunsuri, articolele, atasamentele (cu nume neutre) si scenele din Studio 3D. Textele libere sunt mascate; contactele si adresa exacta lipsesc.
- **E o alegere de produs:**
  - oferta se poate trimite oricum doar dupa preluare;
  - citirile AI din import costa;
  - o estimare inainte de preluare ar ajuta firma sa decida daca preia.

**Impact: **Niciunul pana la raspuns. Daca PO alege varianta optionala, importul foloseste aceleasi date mascate ca marketplace-ul, fara cod nou de vizibilitate.

### D-OR-12. Ce se intampla cu unealta cand abonamentul expira (2026-12-10; HOTARATA de PO pe 2026-12-10)

**Decizie (PO, 2026-12-10): „Doar citire și export”.**
- Proiectele raman vizibile si se pot exporta; editarea, versiunile noi, trimiterea si AI-ul se blocheaza pana la reinnoire.
- In garda: fiecare ruta `/quoting/*` e clasificata citire sau scriere. O firma al carei ultim abonament expirat avea `QUOTING_TOOL` pastreaza rutele de citire; la scriere primeste 403 `SUBSCRIPTION_INACTIVE` (codul existent), cu `readOnly: true`. O firma care n-a avut niciodata unealta primeste 403 `PLAN_FEATURE_REQUIRED`.
- Abonamentul e azi o plata unica de 30 de zile (D-L0-1, D-L0-2).
- **Calculul dupa expirare (review OR-3, 2026-12-10):** `POST /quoting/projects/:id/calculate` ramane o ruta de citire, dar in modul doar-citire calculeaza numai ciorna salvata; o ciorna trimisa in cerere se ignora (altfel calculul ar fi editare fara salvare).
- Firma care trece pe un plan activ fara `QUOTING_TOOL`: D-OR-16.

**Rationale: **Firma nu-si pierde munca, iar platforma nu ofera unealta fara abonament.

**Impact: **OR-3 (garda), OR-4 (ecranul).

### D-OR-13. Date personale: furnizorul AI si clientii din afara platformei (2026-12-10; partea 1 HOTARATA de PO pe 2026-12-12; partea 2 DECIZIE NECESARA PO si avocat)

**Hotararea PO (2026-12-12), partea 1:** „Da, după actualizarea politicii (Recommended)”.
- Codul poate trimite pozele clientului la Claude, dar functia se porneste din Admin abia dupa ce politica de confidentialitate numeste Anthropic ca destinatar.
- Pana atunci AI-ul citeste doar schitele firmei si raspunsurile din formular.
- Textele juridice: PO cu avocatul.
- **Partea 2** (datele clientilor din afara platformei: rol, pastrare, stergere) ramane **DECIZIE NECESARA** (PO + avocat).

**Decizie (initiala): **DECIZIE NECESARA.
1. **Furnizorul AI** primeste schitele firmei, catalogul ei si, la propunerea din cerere, pozele clientului.
   - Politica de confidentialitate trebuie sa-l numeasca inainte de OR-5 (destinatar, tara, temei).
   - De hotarat daca pozele clientului pleaca la AI.
2. **Clientii din afara platformei.** Firma introduce date ale propriilor clienti (nume, telefon, e-mail, adresa) pentru ofertele facute in afara platformei. De lamurit:
   - rolul platformei fata de aceste date (persoana imputernicita a firmei, cu acord de prelucrare in Termenii pentru firme?);
   - cat timp se pastreaza;
   - cum se sterg (invarianta 3.12).

**Rationale: **Textele legale de azi nu acopera niciunul dintre cazuri.

**Impact: **OR-3 (coloanele cu date personale si anonimizarea), pornirea pe productie a OR-5, textele legale.

### D-OR-14. Observatie: PDF-ul ofertei arata datele firmei inainte de acceptare (2026-12-10, gasit in Sprint OR-0; HOTARATA de PO pe 2026-12-12: nicio schimbare)

**Hotararea PO (2026-12-12):** „Cred ca ai inteles gresit, doar firmele nu vad informatiile clientului pana cand nu au dat claim la oferta dupa care toate informatiile devin valabile pentru ambele parti, nu are sens sa ascundem datele firmei de client avand in vedere ca le poate cauta si singur, doar sa ne asiguram ca firmele nu vad datele clientului in perioada de gratie in care poate da cancel la redeem fara penalizari dar sa le dam optiunea de a vedea mai rapid informatiile clientului dar renunta la posibilitatea de a da cancel fara motiv”.
- Datele firmei nu se ascund de client. PDF-ul ofertei ramane cum e (nume, CUI, nr. Reg. Com., adresa).
- Regula e1-1 din `docs/03` (D-E5-6), care azi da clientului datele firmei doar dupa acceptare, se actualizeaza in sprintul PL-2.
- Regula noua despre datele clientului in perioada de gratie: D-OR-34.

**Decizie (initiala): **DECIZIE NECESARA.
- **Ce am gasit.** PDF-ul generat de platforma (`quote-pdf.service.ts`) arata numele firmei, CUI-ul, nr. de la Registrul Comertului si adresa. Il primeste si clientul, inainte de acceptare.
- **Regula.** `docs/03` (e1-1 / D-E5-6) spune ca inainte de acceptare nu pleaca nimic din datele firmei.
- **De hotarat:**
  - aceste date se scot din PDF-ul vazut de client inainte de acceptare;
  - sau regula priveste doar persoana responsabila si contactele ei.
- **Unealta nu adauga date ale firmei** in oferta trimisa (`docs/19` §7.2), oricare ar fi raspunsul.

**Rationale: **Gasit la citirea codului pentru OR-6. Nu tine de unealta; nu s-a schimbat nimic.

**Impact: **Niciun cod schimbat. Dupa raspuns, eventual un task separat.

### D-OR-15. Angajatul fara costuri: doar montajul pe ore e blocat (2026-12-10; HOTARATA de PO pe 2026-12-10)

**Decizie (PO, 2026-12-10):** la intrebarea „Ce poate face cu montajul unei oferte un angajat obișnuit (cel care nu vede costurile)?”, raspunsul „Doar montajul pe ore e blocat (Recommended)”, cu textul optiunii: „Angajatul poate pune montaj ca procent, pe corp sau pe metru: sume pe care le scrie el și care nu arată tariful firmei. Montajul pe ore (oameni × ore × tariful firmei) îl setează doar cine vede costurile, iar angajatul vede doar totalul lui.”
- **Istoric:** primul raspuns din aceeasi zi, „Angajatul nu schimbă montajul (Recommended)” („Montajul pe ore îl setează doar cine vede costurile. Angajatul obișnuit vede doar totalul montajului, fără oameni × ore. Prețurile nu se schimbă.”), se putea citi si ca „tot montajul e blocat”. Intrebarea de mai sus l-a lamurit; ramane o singura lectura: doar montajul pe ore e blocat.
- **Ce face codul (OR-3):** pentru cine nu are `QUOTING_COSTS_VIEW` (EMPLOYEE_MANAGED), la creare, la salvarea ciornei si la calcul:
  - daca montajul stocat **sau** cel trimis e pe ore, cheile montajului (`ajustari.montaj`, `montajActiv`, `montajProcent`) raman exact cele stocate (la un proiect nou: fara montaj);
  - altfel trec valorile angajatului: procent, pe corp, pe metru, bifa veche `montajActiv` + `montajProcent` sau fara montaj;
  - „pe ore” = orice metoda nevida in afara de `PERCENT` / `PER_CABINET` / `PER_ML`, pentru ca motorul calculeaza orice alta metoda ca oameni × ore × tarif;
  - versiunea inghetata ia ciorna stocata, deci urmeaza aceeasi regula.
- **Ce poate angajatul:** sa treaca un proiect de pe procent pe corp sau pe metru (si inapoi). Nu poate trece un proiect pe ore si nu poate schimba sau sterge un montaj pe ore pus de cine vede costurile.
- **Ce vede:** metoda montajului si totalul lui, fara `people` / `hours` (ciorna, calculul, versiunile, exportul).
- **Celelalte campuri din `ajustari`:** discountul, transportul si lei / km sunt sume scrise de om. Niciunul nu inmulteste un tarif al firmei, deci raman editabile.

**Rationale: **Din „1 om × 1 ora” angajatul ar fi aflat tariful pe ora al firmei, adica un pret de cost. Procentul (din vanzare) si sumele pe corp / pe metru le scrie el si nu arata tariful.

**Impact: **OR-3 (`isHoursInstall` / `pinForNonViewer` in serviciul de proiecte), OR-4 (editorul: angajatul alege procent / pe corp / pe metru; optiunea „pe ore” si un montaj pe ore existent sunt pentru el doar de citire, cu totalul).

### D-OR-16. Plan activ fara `QUOTING_TOOL`: doar citire si export (2026-12-10; HOTARATA de PO pe 2026-12-10)

**Decizie (PO, 2026-12-10):** raspunsul „Doar citire și export (Recommended)”, pentru firma cu abonament expirat care avea unealta si trece pe un plan activ fara `QUOTING_TOOL`.
- **Regula exacta (garda, OR-3):**
  - plan activ cu `QUOTING_TOOL` → acces complet;
  - altfel, firma primeste **doar citire** daca ultimul ei abonament expirat avea `QUOTING_TOOL` **sau** are cel putin un proiect de ofertare nesters;
  - altfel → 403 `PLAN_FEATURE_REQUIRED` (de exemplu firma care n-a avut niciodata unealta si nu are proiecte).
- **Raspunsul la scriere in doar-citire:**
  - fara abonament activ → 403 `SUBSCRIPTION_INACTIVE` cu `readOnly: true`, `reason: "NO_ACTIVE_SUBSCRIPTION"`;
  - cu abonament activ, dar fara unealta in plan → 403 `PLAN_FEATURE_REQUIRED` cu `readOnly: true`, `reason: "PLAN_WITHOUT_FEATURE"`.
- **De ce si proiectele:** schimbarea de plan rescrie acelasi rand de abonament, deci planul vechi nu ramane in istoric. Proiectele sunt urma sigura ca firma a lucrat in unealta.
- **Consecinta:** o firma migrata din aplicatia veche (are proiecte) are doar citire chiar daca niciun plan nu include inca `QUOTING_TOOL` (D-OR-8 deschisa).

**Rationale: **Firma nu-si pierde munca nici cand schimba planul (ca la D-OR-12).

**Impact: **OR-3 (`EntitlementsService.featureAccess`, `QuotingAccessGuard`), OR-4 (bannerul doar-citire).

### D-OR-17. Ofertele vechi trimise / acceptate / refuzate intra arhivate, cu statusul vechi pastrat (2026-12-10; HOTARATA de PO pe 2026-12-10)

**Decizie (PO, 2026-12-10):** raspunsul „Arhivate, cu statusul vechi păstrat (Recommended)”.
- **Migrarea (OR-3):**
  - ciorna (`ciorna`) → proiect `DRAFT`;
  - `trimisa` / `acceptata` / `refuzata` → proiect `ARCHIVED`, cu statusul vechi in `quoting_projects.legacy_status`;
  - pe toate: clientul (nume, telefon, e-mail, adresa din `clientContact`), data ofertei ca `created_at` si totalul salvat in aplicatia veche (`legacy_total`, din `snapshot.final` sau `total`);
  - raportul semnaleaza ofertele al caror total salvat difera de recalculul motorului vechi.
- Un proiect arhivat se poate readuce la ciorna (`PUT /quoting/projects/:id` cu `status: DRAFT`); statusul vechi ramane vizibil.
- Un status necunoscut sau o data invalida in export → eroare in raport, scrierea se refuza.

**Rationale: **Istoricul firmei se pastreaza fara sa amestece ofertele vechi cu cele trimise prin platforma (`SENT`, OR-6).

**Impact: **OR-3 (migrarea, `legacy_status` / `legacy_total`), OR-4 (eticheta in lista de proiecte).

### D-OR-18. Angajatul fara costuri vede orele de manopera, fara lei (2026-12-11; HOTARATA de PO pe 2026-12-11)

**Decizie (PO, 2026-12-11, transmisa de coordonatorul OR-4):** la intrebarea „Un angajat obișnuit, care nu vede costurile, vede orele de manoperă pe fiecare corp (de exemplu „2,4 h” pe rând și în panou)? Orele înmulțite cu tariful firmei arată costul manoperei. Acum sunt ascunse; angajatul vede „vizibile doar cu acces la costuri”.”, raspunsul „Vizibile, fără lei”, cu textul optiunii: „Angajatul vede orele (de exemplu „2,4 h”), dar nu și suma în lei a manoperei. Îl ajută să planifice lucrul, însă cu prețul de vânzare poate aproxima tariful.” Cealalta optiune era „Ascunse (Recommended)”.
- **Ce vede EMPLOYEE_MANAGED:** orele de manopera pe fiecare corp si totalul orelor proiectului, in interfata (lista, panoul, bara de sus) si in raspunsul `/calculate` (cheile `workHours` pe corp si pe proiect, rotunjite la 2 zecimale).
- **Ce nu vede niciodata:** nicio suma in lei a manoperei (nici modelul A, nici modelul B), niciun cost si niciun tarif.
- **Orele sunt ale modelului A** (`r.ore` / `totals.ore` din motor). Modelul B e doar o valoare in lei, fara ore, deci nu are ore de aratat.
- **Montajul pe ore ramane ca la D-OR-15:** angajatul vede doar totalul montajului, fara oameni × ore.
- **Consecinta:** constatarea „workdays-reveal-hours-defeats-d-or-18” din revizia OR-4 (orele deductibile din `delivery.workDays`) devine fara obiect: orele sunt acum vizibile oricum.
- **Confirmare PO (2026-12-11):** revizia rundei de reparatii a aratat ca orele pe corp langa pretul de vanzare pe corp lasa angajatul sa afle tariful orar al manoperei (inmultit cu 1 + adaosul pe manopera) din doua calcule, cu o modificare care schimba doar orele (de exemplu un corp suspendat ridicat de la 1800 la 1801 mm: +0,3 h). La o firma noua adaosul pe manopera e 0, deci rezulta chiar tariful intern, care e si tariful implicit al montajului pe ore ascuns de D-OR-15. Intrebat, PO a raspuns „Păstrez orele pe fiecare corp (Recommended)”, cu textul optiunii: „Rămâne cum ai hotărât. Notez în decizie că tariful orar se poate afla din două calcule și că asta slăbește protecția de la montajul pe ore.” Constatarea d-or-18-hours-plus-sale-reveal-labour-rate e deci acceptata, nu reparata.

**Rationale (nota implementarii, nu cuvintele PO): **Orele ajuta angajatul sa planifice si sa explice oferta. Orele singure nu arata costul firmei, dar impreuna cu pretul de vanzare pe corp permit aflarea tarifului orar (vezi confirmarea PO de mai sus).

**Impact: **OR-4 (vederea pe lista alba `workspaceProjectView` / `workspaceCabinetView`: `workHours`; lista, panoul si totalurile din spatiul de lucru). Testele verifica orele prezente si lipsa oricarei valori in lei a manoperei in raspunsul angajatului.

### D-OR-19. Piesele 3D ale clientului intra in oferta firmei dintr-un clic? (2026-12-11; HOTARATA de PO pe 2026-12-12)

**Hotararea PO (2026-12-12):** „În doi pași” (varianta b): firma vede lista cu ce s-ar adauga, bifeaza piesele, apoi apasa „Adauga”. Sprintul OR-5a.

**Decizie (initiala): **DECIZIE NECESARA.
- **Cererea PO (2026-12-11):** „vreau sa pot sa iau camere facute in 3D de catre clienti si cand vine o oferta cu astfel de corpuri sa putem sa le dam firmelor posibilitatea de a le adauga in oferta dintr-un singur click”.
- **Ce schimba:** `docs/19` §6.2 spune azi ca `answers.config3d` e doar intrare pentru propunere, nu corpuri, si ca Studio 3D da doar peretii si golurile.
- **Variante:**
  - (a) da, direct: apasarea butonului e confirmarea; firma vede apoi un rezumat, semnele „de verificat” si „alege” si poate anula tot importul;
  - (b) in doi pasi: o lista cu ce s-ar adauga, firma bifeaza, apoi apasa „Adauga”;
  - (c) nu: piesele raman doar informatie pentru firma (regula de azi).
- **Recomandare:** (a). Maparea e determinista, fara AI: aceeasi cerere da mereu aceleasi corpuri. Rezumatul si „Anuleaza importul” lasa firma in control; (b) adauga un pas fara informatie noua.
- **Impact:** sprintul nou OR-5a (`docs/20`), `docs/19` §6.2 si §7.2, dependentele OR-5 si OR-6.

### D-OR-20. Estimarea din motor schimba creditele, marimea S/M/L sau termenul de raspuns? (2026-12-11; HOTARATA de PO pe 2026-12-12)

**Hotararea PO (2026-12-12):** „Da, înlocuiește punctajul” (varianta c).
- Creditele preluarii, marimea S/M/L si termenul de raspuns vin din estimarea motorului.
- Trecerea se face dintr-un comutator in Admin (ca sa se poata reveni la punctaj).
- Termenii pentru firme se actualizeaza (PO + avocat).
- Sprinturile OR-8a (estimarea si raportul de comparatie) si OR-8b (inlocuirea punctajului).

**Decizie (initiala): **DECIZIE NECESARA.
- **Cererea PO (2026-12-11):** „sa facem un calcul de o estimare a marimii proiectului folosind raspunsurile la formular si calculele din ofertarea rapida”.
- **Ce exista azi:** `SizingService.computeSizing` aduna puncte din raspunsuri (ponderi din Admin). Scorul de baza da costul in credite al preluarii (fara plafon), glisorul de buget al clientului si „Estimare din raspunsuri” a firmei; scorul total da S/M/L si zilele de raspuns. Costul e inghetat la publicare si la preluare, iar Termenii firmelor promit ca suma aratata inainte de preluare e cea platita.
- **Variante:**
  - (a) nu, deocamdata: estimarea e o cifra separata; creditele, marimea si termenul raman pe punctajul de azi;
  - (b) mai tarziu, partial: doar punctele provizorii ale pieselor (canapea, bufet, mobilier de baie etc.) se inlocuiesc cu cifre din motor, cu previzualizare in Admin;
  - (c) da, complet: creditele si marimea vin din estimarea motorului.
- **Recomandare:** (a) acum; (b) ca decizie separata, dupa cateva saptamani de comparatie in raportul din Admin (ultimele 200 de cereri, cele doua cifre una langa alta).
- **Impact:** OR-8. Cu (a), `computeSizing`, `credit_cost`, pragurile si testele de invarianta raman neschimbate.

### D-OR-21. Cine vede estimarea marimii si cand? (2026-12-11; HOTARATA de PO pe 2026-12-12; inlocuieste si inchide D-OR-11)

**Hotararea PO (2026-12-12):** „Și un interval în lei pentru client” (varianta c).
- Firma vede volumul fara lei si inainte de preluare; dupa preluare, volumul si intervalul calculat cu preturile ei.
- Clientul vede un interval in lei. Sursa: „Catalogul comun, marcat orientativ (Recommended)”: din preturile de lista ale catalogului comun si procentele implicite ale platformei, cu un interval larg si textul „orientativ, ofertele firmelor pot diferi”.
- Importul ramane doar dupa preluare.
- Sprinturile OR-8a (estimarea) si OR-8b (intervalul pentru client).

**Decizie (initiala): **DECIZIE NECESARA.
- **Variante:**
  - (a) doar firma, dupa preluare: volumul si intervalul in lei calculat cu preturile ei; inainte de preluare nu apare nimic nou;
  - (b) ca (a), plus volumul fara lei (numar de corpuri, metri de mobilier) si inainte de preluare, pe pagina cererii;
  - (c) ca (b), plus un interval in lei aratat clientului. Cere un catalog de preturi al platformei, care azi nu exista.
- **Recomandare:** (a) acum, (b) dupa ce raportul de comparatie arata cifre bune. Importul ramane doar dupa preluare.
- **De ce:** firma vede deja datele cererii inainte de preluare, deci volumul nu dezvaluie nimic nou; dar o cifra gresita inainte de preluare ar influenta o decizie platita cu credite. Un pret in lei pentru client ar cere catalogul platformei si ar putea fi luat drept promisiune de pret.
- **Impact:** OR-8; inchide D-OR-11.

### D-OR-22. Dulapul clientului cu coloane diferite: cate corpuri devine? (2026-12-11; HOTARATA de PO pe 2026-12-12)

**Hotararea PO (2026-12-12):** „Putem sa facem incat motorul sa aibe compartimente diferite? Daca da putem sa le oferim firmelor sa isi deseneze corpul in configuratorul de pe site si sa defineasca fiecare zona astfel incat ofertarea sa fie cat mai exacta si mai usoara pentru firme”.
- Raspunsul: da. Dulapul clientului din 3D devine **un singur corp cu zonele lui** (niciuna dintre variantele a / b / c de mai jos).
- Motorul cu zone si editorul de zone: D-OR-31, sprintul OR-Z (inainte de OR-5a).

**Decizie (initiala): **DECIZIE NECESARA.
- **Problema:** in Studio 3D o piesa poate avea coloane diferite (bara de haine intr-una, rafturi sau sertare in alta). Motorul face un corp cu compartimente identice.
- **Variante:**
  - (a) un corp pentru fiecare grup de coloane identice alaturate: dulapul uniform ramane un corp, cel amestecat devine 2-3 corpuri;
  - (b) mereu un singur corp pe piesa: simplu, dar numara gresit rafturile si barele cand coloanele difera;
  - (c) mereu un corp pe fiecare coloana: continutul e exact, dar apar mai multe laterale si mai multe ore.
- **Recomandare:** (a), verificata pe 3-5 dulapuri reale ale primei firme inainte de lansare. Fiecare piesa impartita primeste semnul „impartit in N corpuri”.
- **Impact:** OR-5a (maparea si testele de aur).

### D-OR-23. Piesele fara corp (pat, masa, banca, canapea, fotoliu, taburet, oglinda, lavoar) (2026-12-11; HOTARATA de PO pe 2026-12-12)

**Hotararea PO (2026-12-12):** „Pai cred ca putem sa le adaugam in aplicatia de ofertare si pe acestea, incat sa le fie cat mai bine si usor firmelor”.
- Piesele devin tipuri in ofertare (niciuna dintre variantele a / b / c de mai jos): D-OR-32, sprintul OR-P (inainte de OR-5a).

**Decizie (initiala): **DECIZIE NECESARA.
- **Problema:** clientul le poate pune in camera 3D, dar motorul nu are corpuri pentru ele.
- **Variante:**
  - (a) linii separate la 0 lei, cu „pret de completat” si o avertizare la inghetarea versiunii;
  - (b) nu se adauga; apar doar in rezumat;
  - (c) devin corpuri „personalizate” din placi.
- **Recomandare:** (a). Nimic din cerere nu se pierde, iar avertizarea impiedica trimiterea unei oferte prea ieftine; (c) ar da un pret fara sens pentru o canapea.
- **Impact:** OR-5a.

### D-OR-24. Firmele fara unealta de ofertare in abonament, la o cerere cu piese 3D (2026-12-11; HOTARATA de PO pe 2026-12-12)

**Hotararea PO (2026-12-12):** „Buton inactiv, „Disponibil cu Gold” (Recommended)” (varianta a, cu numele planului din D-OR-30). Sprintul OR-5a; textul butonului foloseste numele planului din Admin (PL-1).

**Decizie (initiala): **DECIZIE NECESARA.
- **Context:** azi niciun plan nu include `QUOTING_TOOL` (D-OR-8 deschisa).
- **Variante:**
  - (a) butonul apare inactiv, cu mesajul „Disponibil cu Ofertare”;
  - (b) butonul nu apare deloc;
  - (c) o previzualizare fara preturi a corpurilor care s-ar adauga.
- **Recomandare:** (a). Arata valoarea uneltei exact cand conteaza, fara o a doua cale de import; (c) ar da gratuit o mare parte din unealta.
- **Impact:** OR-5a (fisa de lucru a preluarii).

### D-OR-25. Bucataria intra si ea in acelasi clic? (2026-12-11; HOTARATA de PO pe 2026-12-12)

**Hotararea PO (2026-12-12):** „O sa facem incat clientul sa poata crea si o bucatarie in 3D mai tarziu  dar pana atunci vreau sa pregatim motorul si pentru acest caz si sa faci ce crezi ca e mai bine pana in acel punct”.
- Bucataria in Studio 3D pentru clienti (varianta c) vine mai tarziu: sprintul PL-4.
- Pana atunci, pregatirea (alegerea coordonatorului, delegata de PO): D-OR-33.

**Decizie (initiala): **DECIZIE NECESARA.
- **Problema:** Studio 3D are doar 17 tipuri de mobilier independent; clientul nu poate desena o bucatarie in 3D, doar raspunde la intrebari (laturi, colt, corpuri suspendate, electrocasnice).
- **Variante:**
  - (a) da, dupa OR-8: corpurile propuse din raspunsuri, marcate clar „propunere — de verificat”;
  - (b) nu; se asteapta propunerile AI din OR-5;
  - (c) bucataria se adauga in Studio 3D pentru clienti (proiect mare, separat).
- **Recomandare:** (a) dupa OR-8; (c) doar daca o cer clientii. Propunerea din raspunsuri se construieste oricum pentru estimare, iar AI-ul din OR-5 o poate imbunatati.
- **Impact:** OR-8, OR-5.

### D-OR-26. Cine vede preturile de cost: o setare a firmei, pornita implicit (2026-12-12; CONFIRMATA de PO 2026-12-12; modifica D-OR-7)

**Decizie (PO, 2026-12-12), cu cuvintele PO:**
- Primul raspuns al PO, dat la intrebarea despre documente („Ce documente poate genera un angajat obișnuit…”): „angajatul obisnuit poare vedea preturile doar nu le poate modifica asta este diferenta”.
- Rugat sa lamureasca, PO a ales optiunea „Fiecare firmă alege, implicit vede (Recommended)”, al carei text era: „O setări a firmei: „angajații obișnuiți văd costurile”, pornită implicit. Firmele care vor să ascundă adaosurile o pot opri. Modificarea catalogului, a regulilor și a procentelor rămâne doar la proprietar și manager.”
- **Ce spune optiunea aleasa:**
  - o setare a firmei, „angajatii obisnuiti vad costurile”, pornita implicit; firma care vrea sa ascunda adaosurile o opreste;
  - pornita: si `EMPLOYEE_MANAGED` primeste `QUOTING_COSTS_VIEW`; oprita: ramane regula de azi (D-OR-7: OWNER, MANAGER, EMPLOYEE_TRUSTED);
  - catalogul, regulile si procentele raman editabile doar de OWNER si MANAGER (`QUOTING_CATALOG_MANAGE` nu se schimba).

**Lectura coordonatorului (de confirmat cu PO):** punctele de mai jos nu sunt in raspunsul PO; sunt citirea noastra, de confirmat inainte de 2b.
- (a) setarea o schimba doar OWNER si MANAGER;
- (b) documentele urmeaza aceeasi regula: cine are `QUOTING_COSTS_VIEW` dupa aplicarea setarii firmei primeste necesarul pe furnizor cu preturile de achizitie; cine nu o are primeste doar cantitatile si codurile;
- (c) cu setarea pornita, angajatul obisnuit vede costurile, deci D-OR-15 (montajul pe ore il pune doar cine vede costurile) nu-l mai opreste; D-OR-15 si D-OR-18 (orele fara lei) raman pentru membrii fara permisiune, adica in firmele care opresc setarea.

**Firmele existente — HOTARATA de PO pe 2026-12-12:** „Da, ca implicit”: firmele existente la lansarea 2b (si atelierul PO, la mutare) primesc setarea **pornita**, ca firmele noi. (Intrebarea de atunci: pornita, ca valoarea implicita, sau oprita la migrare.)

**Lectura coordonatorului, aplicata in 2b (2026-12-12):** brieful sprintului 01, scris dupa raspunsurile PO din 12.12, cere (a) si (b) de mai sus; (c) urmeaza din regula (setarea da permisiunea, iar D-OR-15 / D-OR-18 se aplica doar membrilor fara ea).

**Planul pentru felia 2b a OR-4 (prima ei parte; nimic implementat in 2a):**
- setarea, stocata pe firma (o migratie mica);
- un singur loc care hotaraste permisiunea, folosit peste tot unde azi se verifica `QUOTING_COSTS_VIEW`: garzile backendului, vederile si catalogul, permisiunile din `/quoting/access`, documentele;
- frontendul urmeaza `/quoting/access`;
- teste pentru ambele valori ale setarii, inclusiv verificarea in retea ca, cu setarea oprita, niciun camp de cost nu pleaca de pe server.

**Rationale: **Raspunsul PO: angajatul obisnuit poate vedea preturile, dar nu le poate modifica; asta e diferenta. Firma care vrea sa le ascunda opreste setarea.

**Impact: **OR-4 felia 2b (backend, `/quoting/access`, frontend), documentele (livrabilul 4), `packages/shared` (`company-permissions.ts`); D-OR-7.

### D-OR-27. Documentele cand abonamentul a expirat (doar citire si export) (2026-12-12; CONFIRMATA de PO 2026-12-12)

**Decizie (PO, 2026-12-12):** PO a ales „Din versiunile deja înghețate (Recommended)”.
- documentele generate deja se pot descarca;
- documente noi se pot genera din versiunile inghetate inainte de expirare;
- din ciorna curenta nu se genereaza nimic pana la reinnoire, pentru ca nu se poate ingheta o versiune noua (D-OR-12).

**Rationale: **Firma isi pastreaza munca facuta (ca la D-OR-12), iar un document nou e tot din cifre inghetate, nu dintr-o ciorna care nu se mai poate salva.

**Si pentru D-OR-16 — HOTARATA de PO pe 2026-12-12:** „Da, la fel ca la expirare (Recommended)”: o firma care trece pe un plan fara ofertare (Silver, D-OR-30) descarca documentele existente si genereaza documente noi din versiunile inghetate; din ciorna, nimic.

**Impact: **OR-4 livrabilul 4 (`QuotingDocumentsService`, garda modului doar citire); D-OR-12.

### D-OR-28. Fisierele pe proiect: cel mult 50 (2026-12-12; CONFIRMATA de PO 2026-12-12)

**Decizie (PO, 2026-12-12):** PO a ales „50 pe proiect”.
- schitele, pozele si documentele generate se numara impreuna (atasamentele `QUOTING_PROJECT`);
- regenerarea unui document de acelasi tip din aceeasi versiune il inlocuieste pe cel vechi (nu ocupa un loc nou).

**Impact: **`docs/19` §3.12, OR-4 livrabilul 4 (documentele), incarcarile pe proiect.

### D-OR-29. Tinta asistentului de pornire: 15 minute (2026-12-12; CONFIRMATA de PO 2026-12-12)

**Decizie (PO, 2026-12-12):** „15 minute este perfect”.
- O firma noua ajunge singura, fara ajutor, la o bucatarie exemplu cu pret in cel mult 15 minute.

**Impact: **OR-4 livrabilul 6 (asistentul de pornire), planul de test manual din `docs/20`.

### D-OR-30. Grila de planuri: Silver, Gold, Platinum (2026-12-12; HOTARATA de PO pe 2026-12-12; completeaza D-OR-8)

**Decizie (PO, 2026-12-12), cu cuvintele PO:** „O sa avem 3 planuri, momentan denumirile sunt in lucru dar le trecem silver gold si platinum, silver o sa fie 899 si vor avea acces la marketplace, gold la 1499 unde in plus au acces si la ofertarea rapida cu 10 utilizari AI, si platinum care este 2999 cu tot de pana acum 50 de utilizari ai si portofoliul lor apare pe pagina caietul de idei si o sa primesca la cerere o imitatie a formularului de cerere personalizat cu brandul lor care se poate pune pe site-ul lor cu un link personalizat”.
- **Silver, 899 lei:** acces la marketplace. Fara ofertare.
- **Gold, 1.499 lei:** Silver + `QUOTING_TOOL` + 10 citiri AI pe luna.
- **Platinum, 2.999 lei:** tot din Gold + 50 de citiri AI pe luna + portofoliul firmei pe pagina „Caietul de idei” (`/inspiration`) + la cerere un formular de cerere cu brandul firmei, pus pe site-ul ei cu link personalizat.
- Numele planurilor sunt provizorii si se dau din Admin; limitele AI se modifica din Admin („oricum o sa fie o valoare pe care o pot modifica din tabloul de admin”).
- Chatul AI pe 3D are o limita separata (D-OR-8, punctul 3).

**Rationale: **Inlocuieste grila provizorie „Start 0 / Ofertare 299 / Prioritate 599”.

**Impact: **Sprintul PL-1 (grila, cheile de plan, limitele AI din Admin), PL-3 (avantajele Platinum), OR-5a (D-OR-24: „Disponibil cu Gold”). Preturile reale pe productie le pune PO din Admin.

**Implementare PL-1 (2026-12-13):** grila de mai sus ca valori de seed (doar pe o baza noua; un seed rulat din nou nu rescrie ce s-a schimbat din Admin), cheile noi `AI_3D_CHAT` (contorizata), `PORTFOLIO_INSPIRATION`, `BRANDED_REQUEST_FORM`; creditele incluse raman 15 / 50 / 120. **Propunerea PL-1 pentru chatul 3D (D-OR-8 punctul 3), de confirmat de PO:** unitatea = un raspuns AI in chatul 3D; Gold 30 / luna, Platinum 150 / luna (se schimba din Admin). Pe productie: pasii din raportul PL-1 (`docs/20`, sectiunea PL-1) — preturile din Admin, functiile din Admin sau cu scriptul idempotent `apps/backend/prisma/pl1-plan-grid.ts`.

### D-OR-31. Motorul cu zone: compartimente diferite in acelasi corp (2026-12-12; HOTARATA de PO pe 2026-12-12; din D-OR-22)

**Decizie (PO, 2026-12-12), cu cuvintele PO:** „Putem sa facem incat motorul sa aibe compartimente diferite? Daca da putem sa le oferim firmelor sa isi deseneze corpul in configuratorul de pe site si sa defineasca fiecare zona astfel incat ofertarea sa fie cat mai exacta si mai usoara pentru firme”.
- Un corp poate avea **zone**: coloane, fiecare impartita in compartimente cu continut propriu (polite, bara de haine, sertare, usi).
- Firmele deseneaza zonele intr-un editor in panoul corpului, refolosind piesele configuratorului de pe site unde se potrivesc.
- Dulapul clientului din 3D devine un singur corp cu zonele lui.
- **Corpurile fara zone dau exact preturile de azi** (testele de aur nu se schimba).

**Impact: **Sprintul OR-Z (motorul in `packages/pricing` si editorul de zone), inainte de OR-5a.

### D-OR-32. Piesele fara corp intra in ofertare (2026-12-12; HOTARATA de PO pe 2026-12-12; din D-OR-23)

**Decizie (PO, 2026-12-12), cu cuvintele PO:** „Pai cred ca putem sa le adaugam in aplicatia de ofertare si pe acestea, incat sa le fie cat mai bine si usor firmelor”.
- Patul, masa, banca, canapeaua, fotoliul, taburetul, oglinda si lavoarul devin tipuri in ofertare.
- Cele facute din placi se calculeaza cu motorul; cele cumparate (de exemplu canapea, fotoliu, lavoar) sunt produse din catalogul firmei, cu pret pe bucata.

**Impact: **Sprintul OR-P, inainte de OR-5a.

### D-OR-33. Bucataria: motorul si importul pregatite inainte de Studio 3D (2026-12-12; alegerea coordonatorului, delegata de PO; din D-OR-25)

**Decizie (PO a delegat: „sa faci ce crezi ca e mai bine pana in acel punct”):**
- importul din OR-5a accepta de la inceput si formatul unei bucatarii 3D (corpuri jos / sus / coloane pe pereti, colt, electrocasnice), testat cu date de proba, ca bucatariile din Studio 3D (sprintul PL-4) sa intre fara cod nou de import;
- pana atunci, dupa OR-8a, bucataria propusa din raspunsuri apare in importul in doi pasi, marcata „propunere — de verificat”; AI-ul din OR-5 o poate imbunatati.

**Impact: **OR-5a (formatul de import), OR-8a (propunerea din raspunsuri), OR-5, PL-4.

### D-OR-34. Datele clientului ascunse in perioada de gratie; „Vezi datele acum” (2026-12-12; HOTARATA de PO pe 2026-12-12; din D-OR-14)

**Decizie (PO, 2026-12-12), cu cuvintele PO:** „doar sa ne asiguram ca firmele nu vad datele clientului in perioada de gratie in care poate da cancel la redeem fara penalizari dar sa le dam optiunea de a vedea mai rapid informatiile clientului dar renunta la posibilitatea de a da cancel fara motiv” (citatul complet: D-OR-14).
- Firma nu vede datele de contact ale clientului cat timp poate renunta gratuit la preluare (azi `VOLUNTARY_WITHDRAWAL_GRACE_MS` = 30 min; setarea Admin `claim_contact_reveal_policy` are deja varianta `AFTER_GRACE`).
- Firma poate alege „Vezi datele acum”; atunci pierde dreptul de a renunta fara penalizare.
- Dupa aceea datele devin disponibile ambelor parti („toate informatiile devin valabile pentru ambele parti”).
- **Propunerea de pornire (de confirmat cu PO la inceputul PL-2):** datele de contact ale firmei ajung la client in acelasi moment in care firma vede datele clientului.

**Impact: **Sprintul PL-2 (si actualizarea regulii e1-1 / D-E5-6 din `docs/03`); termenii pentru firme (PO + avocat).

**Completare (PO, 2026-12-17), cu cuvintele PO:** „vreau sa ramana cum am stabilit cu butonul de vreau sa vad acum si renunt la anularea gratis, este ceva ce eu am decis, modificam termenii incat sa fie la zi cu aceasta modificare”. Productia avea deja `AFTER_GRACE`. Regulile pentru firme (sectiunea 6, „Pe scurt”, penalizarile) si Termenii pentru firme (sectiunile despre serviciu si preluari) descriu acum butonul; `LEGAL_TERMS_VERSION` = `2026-12-17`. Textul nu a fost verificat de un avocat. Preavizul de 15 zile (D-E14-2) pentru firmele deja inscrise tine de PO.

### D-OR-35. Procesul de lucru pentru sprinturile ramase (2026-12-12; HOTARATA de PO pe 2026-12-12)

**Decizie (PO, 2026-12-12), cu cuvintele PO:**
- Ordinea: „Ordinea din plan” (2b, 2c, 2d, OR-5a, OR-5, OR-6, OR-7, OR-8, apoi mutarea), cu sprinturile noi puse unde le cer dependentele (`docs/20`, „Ordinea”).
- Modelul: „Toate pe Opus 5.5, gândire medie”.
- Verificarea: „Ca până acum” (revizie cu mai multi verificatori si runde de reparatii pana nu mai ramane nimic mediu sau grav).
- Commitul: „Automat când totul trece (Recommended)” (commit local cand toate testele trec si nu a ramas nimic mediu sau grav; fara push, fara unire in main).
- Fiecare sprint are chatul lui: „vreau fiecare sprint sa aibe chat-ul lui individual”.
- Locul de lucru comun: worktree-ul `E:\Cozy-ofertare-v3`, ramura locala `ofertare-v3` (creat de sprintul 01).

**Impact: **Toate sprinturile ramase; inlocuieste „commitul propus, nu facut fara PO” din contractul `sprint-delivery` (`docs/20`) cu commitul local automat.

### D-OR-36. Avantajele Platinum: portofoliul in Caietul de idei si formularul de cerere cu brandul firmei (2026-12-14; HOTARATA de PO pe 2026-12-14, inclusiv cele doua puncte confirmate ulterior; din D-OR-30 si D-OR-8)

**Decizie (PO, 2026-12-14), cu cuvintele PO:** „Firma isi selecteaza lucrari din portofoliu, nu neaparat cate una per proiect pentru ca eu in caietul de idei vreau sa le dau clientilor un fel de pinterest si intr-un proiect poti avea o bucatarie frumoasa dar si un living frumos”; „aprobare in admin”; „Intra in marketplace dar firma primeste o notificare pe mail in care zice ca clientul a folosit ca inspiratie o poza din portofoliul ei”; „Doar link fara formular in pagina dar cine completeaza acest formular personalizat, cererea ajunge doar la firma respectiva si nu o costa nimic ca sa se ocupe de ea”. Celelalte puncte (3, 4, 7, 8, 9, 11) = recomandarile acceptate („R”). Raspunsurile complete: `docs/20`, sectiunea PL-3.

**Portofoliul in Caietul de idei (`PORTFOLIO_INSPIRATION`):**
- Firma alege poze din portofoliu; fiecare poza devine un cartonas separat, cu camera ei si etichete. Cartonasul apare doar dupa aprobarea unui admin; orice modificare il trimite din nou la verificare.
- Cartonasele firmelor stau in grila obisnuita, cu numele firmei, link spre firma si filtrul „Firmă”; cele de pe prima pagina raman primele.
- Firma iesita din plan: pozele ei trimise se ascund (nu se sterg) si revin cand planul revine; cererile publicate le pastreaza. Pozele puse din Admin raman independente de plan.
- Cand un client foloseste o poza a firmei intr-o cerere obisnuita, firma primeste un e-mail (fara datele clientului si fara textele cererii; respecta preferintele de e-mail si dezabonarea), o data pe (cerere, firma).

**Formularul cu brandul firmei (`BRANDED_REQUEST_FORM`):**
- Doar link: `cozyhome.ro/f/<slug>`. Fara iframe si fara script de incadrat; raman `X-Frame-Options: DENY` si `frame-ancestors 'none'`.
- Adminul porneste / opreste formularul pe firma si alege slug-ul (litere mici, cifre, cratima, 3–40, unic, fara numele rezervate). Schimbarea slug-ului opreste linkul vechi.
- Formularul merge doar cat: e pornit + firma e aprobata + planul firmei are functia. Altfel linkul arata „Formularul nu mai e disponibil” cu link spre cozyhome.ro, acelasi mesaj pentru orice motiv.
- Proprietarul (dreptul `COMPANY_PROFILE_EDIT`) editeaza logo-ul, culoarea, titlul si textul de bun venit RO/EN dupa pornire; adminul le poate edita oricand.
- Clientul vede mereu „prin Cozyhome”, isi face cont Cozyhome la ultimul pas si accepta termenii Cozyhome; datele lui urmeaza aceleasi reguli ca la formularul obisnuit (inclusiv mascarea din perioada de gratie, D-OR-34).
- Cererea trimisa prin formular merge DOAR la acea firma (`requests.direct_company_id`): nu apare in marketplace la alte firme (nici in lista, nici in detaliu, nici la preluare: 404 ca o cerere inexistenta), nu intra in anuntul „cereri noi in zona”. Firma tinta o vede imediat, si in afara razei, si o preia cu 0 credite. Firma tinta primeste un e-mail fara datele cererii.
- Cererile deja trimise raman la firma si daca ea iese din Platinum.

**Confirmate de PO pe 2026-12-14 (prin orchestrator):**
1. **Cum preia firma cererea directa — (a)**, cuvantul PO: „A”. Implementat (a): firma o preia normal, la 0 credite; termenul de raspuns, cele 30 de minute de retragere gratuita (D-OR-34) si responsabilul pornesc de la preluare. Deci la o preluare gratuita se aplica regulile obisnuite: termenul depasit si retragerea dupa cele 30 de minute aduc penalizarile obisnuite. Varianta (b) (preluare automata la publicare, fara penalizari) NU s-a ales.
2. **Punctul 10 — „Trimite în marketplace”**, cuvintele PO: „Cand firma refuza, ii oferim clientului sa isi publice cererea pe marketplace, dar nu o facem automat”. La refuz (firma renunta) si la termen depasit, clientul primeste doar OFERTA; trimiterea la toate firmele se face numai cand clientul o alege, niciodata automat. Implementat: daca firma nu a preluat cererea (sau a renuntat / cererea a expirat), clientul o poate trimite la toate firmele din zona; atunci devine o cerere obisnuita (cu credite). Pe ciorna, clientul o poate trimite la toate firmele inainte de publicare.

**Impact:** `docs/04` (coloanele noi din `inspiration_photos`, tabelul `company_branded_forms`, coloanele `requests.direct_company_id` / `branded_form_company_id`), `docs/ERROR_CODES.md`, sprintul PL-3 (`docs/20`), termenii pentru firme (PO + avocat: cererea directa gratuita, pozele publice cu numele firmei).

### D-OR-37. Fara date despre clienti din afara platformei (2026-12-14; HOTARATA de PO pe 2026-12-14; inchide D-OR-13 partea 2 pentru acesti clienti)

**Decizie (PO, 2026-12-14), cu cuvintele PO:** „nu vreau sa apara nici o data despre clienti sin afara platformei, deci le stergem si venim cu un clean import”.

**Ce inseamna:**
- Pe platforma nu apar NICIODATA date despre clientii unei firme care nu sunt clienti ai platformei: nume, telefon, e-mail, adresa, nici in titlul proiectului.
- Datele de acest fel aduse de unealta de ofertare (campurile clientului din proiect) si de importul atelierului se sterg.
- Mutarea atelierului PO din aplicatia veche (sprintul 19, `docs/19` §8) devine un „clean import”: proiectele vin fara datele clientilor.
- Proiectele legate de o cerere din platforma iau datele clientului din cerere, dupa regulile existente (D-OR-34). Ele nu se stocheaza in proiect.

**Pana la sprintul de reparatie:** pe productie `QUOTING_TOOL` nu se porneste pe niciun plan si importul nu se ruleaza (`docs/21` §3.1 pasul 1 si §6).

**Impact:** `docs/21` §6 (inventarul si planul sprintului de reparatie, inainte de productie), `docs/04` (coloanele `quoting_projects.client_*`), `docs/19` §8 (importul), sprintul 19.

**Implementata (sprintul de reparatie 18b, 2026-12-14, `docs/20` §18b):** coloanele `quoting_projects.client_*` si `anonymized_at` scoase (migratie noua); schemele, API-ul, ecranele si PDF-ul ofertei fara datele clientului (si la proiectele din cerere: clientul se vede doar pe fisa preluarii, PDF-ul fiind un fisier pastrat); importul atelierului = „clean import” (fara client, contact, nume vechi de proiect si note; titlul „Oferta veche <numar>”); avertisment RO + EN la titlu, schite si nota pentru AI. Ramane la PO / avocat: regula din termenii pentru firme (`docs/21` §4 randul 2).
### D-OR-38. Productia: corpul in 3D, debitarea si gaurirea din proiectul de ofertare (2026-12-25; cererea PO din 2026-12-25; alegerile = coordonatorul, de confirmat de PO)

**Decizie (cererea PO):** „cea mai buna aplicatie de ofertare care sa imi creeze si corpurile in 3D si sa le pot oferi firmelor si programul de debitare si cel de gaurire”, legata cu Studioul 3D si cu „3D Builds” din Claude. Descrierea completa: `docs/23`.

**Alegerile coordonatorului, varianta cea mai prudenta:**
- **Pretul nu se schimba.** Regulile de gaurire si planul nou de debitare nu intra in calculul ofertei; o diferenta intre ce s-a platit si ce se gaureste e o avertizare.
- **O gaura nesigura nu se da.** Ce nu are o cota sigura in fisa producatorului e oprit la inceput („dupa sablon”); firma o porneste din „Reguli”.
- **Fisiere pentru masini, nu G-code.** MPR, CIX, XXL, TCN, KDT si DXF, toate marcate experimentale: niciunul nu a rulat inca pe o masina. O piesa cu eroare nu primeste niciodata fisier.
- **„3D Builds” nu se poate pune in aplicatie** (nu exista o cale oficiala); legatura e fisierul STEP, azi intr-un singur sens: din aplicatie spre Claude.
- **Cine vede**: orice firma cu acces la Ofertare; raspunsurile nu au preturi si nici date ale clientului.
- **Ce s-a trimis clientului nu se schimba.** Sertarele corpurilor joase stau de acum deasupra usilor, iar balamalele au alte parti implicite; versiunile inghetate inainte raman desenate cum au fost trimise (`docs/23` §2.2).

**De hotarat de PO:** lista din `docs/23` §10; cele mai importante sunt cutia de sertar, foile de la colt (o greseala de 20 mm in motorul de pret de azi) si masinile firmelor.

**Impact:** `docs/04` (coloana `company_pricing_rules.production`, doua feluri de `quoting_documents`), migrarea `20261225090000_quoting_production`, `docs/23`; rutele din `docs/23` §2.1.

### D-OR-39. Productia pe pasi, camera intreaga in 3D si „Vezi in camera ta” (2026-12-28; cererile PO din 2026-12-28; alegerile marcate = coordonatorul, de confirmat de PO)

**Decizie (PO):** Productia, Studioul 3D, zona clientului si prima pagina se duc „la maxim”. Vederea prin camera telefonului (AR) e si pentru clienti, in Studioul 3D: camera desenata sau piesa aleasa, la marimea reala. Proba pe un iPhone adevarat: mobila apare si sta pe podea.

**Alegeri ale coordonatorului:**
- Programul arata ordinea lucrului, dar nu tine evidenta din atelier (ce s-a taiat, cine, cand): ar cere o entitate noua → DECIZIE NECESARA. Pagina tine minte doar unde ai ramas in vizita aceea.
- „Vezi in camera ta” apare si sub imaginea 3D a ofertei primite de client (aceleasi placi si culori ca in fereastra 3D de acolo, fara preturi si fara nume). PO nu a cerut-o explicit: de confirmat; se scoate dintr-un singur loc (`offer-picture.tsx`). Butonul se vede doar pe telefoanele care stiu; pe calculator Studioul spune cum se face de pe telefon.
- Fisierul AR se face in browser, nu contine nume, preturi sau peretii camerei si nu se trimite nicaieri.
- Preturile, modelul de productie, regulile de gaurire si formatele de masina raman neatinse. Tot fara G-code (D-OR-38).
- **Fisele si ecranele spun in cuvinte cum se face piesa** (cererea PO din 2026-12-28, dupa ce a pus langa aplicatie o fisa care ii place): cota de taiat, cantul, cate gauri, cu ce burghiu, cat de adanc si de la ce muchie se masoara, din acelasi program ca desenul. Regulile noi (randul din spate al politelor, axul picioarelor, lucrul de mana) sunt optionale si goale la inceput: cat timp firma nu le scrie, raspunsul, programele si fisierele raman aceleasi.
- **DECIZIE NECESARA:** alte feluri de a construi corpul, alese in Reguli (de exemplu laterale asezate pe fund, cant si la capete, adaosul frezat de masina de cantuit scazut din cota de taiat). Schimba cotele si pretul, deci nu s-au scris; vezi `docs/23` §10.

### D-OR-40. Exporturile dupa regulile firmei: valori de pornire date de PO, intrebari pentru fiecare firma (2026-12-30; cererea PO din 2026-12-30; alegerile marcate = coordonatorul, de confirmat de PO)

**Decizie (PO):** „make the exports based on my rules, and we will let each firm answer and modify based on their rules”. Listele de debitare, programele de gaurire, fisele si modelul 3D se fac dupa regulile de lucru date de PO; ele sunt valorile de pornire ale platformei. Fiecare firma le vede ca intrebari si schimba orice raspuns. Descrierea completa: `docs/23` §11. Inchide punctele 20 si 21 din `docs/23` §10 si completeaza D-OR-38 / D-OR-39.

**Ce se schimba:**
- **Regulile de constructie intra in motorul de pret** (D-OR-38 spunea ca productia nu atinge pretul), de la lansare, la orice firma cu Ofertare: si cea care nu a raspuns la nicio intrebare calculeaza cu valorile de pornire. Un corp cu aceleasi cote costa in medie cu 0,8 % mai putin pe catalogul de proba (intre −6,1 % si +6,8 %); un corp nou porneste cu cotele firmei si cu o singura usa pana la 700, deci unul de 600 poate costa cu pana la 21 % mai putin decat cel de dinainte. Raftul nou fara usi costa cu 10–13 % mai mult, fiindca spatele lui, care se vede, e din placa corpului.
- **Ce s-a trimis clientului nu se schimba:** pretul, placile si oferta unei versiuni inghetate raman cum au fost. Gaurile raman si ele, cand versiunea a fost inghetata cu regulile de productie ale firmei. O versiune de dinainte de 26 decembrie 2026 nu le are, deci se gaureste, ca si pana acum, dupa raspunsurile de azi ale firmei (`docs/23` §10, randul 8); un raspuns nou ii poate muta gaurile. Ciornele se calculeaza cu regulile noi de la prima deschidere.

**Alegeri ale coordonatorului:**
- Gaurile care tin de o marca de feronerie sunt doar propuse; se dau abia dupa raspunsul firmei. Restul merg de la inceput.
- Unde documentul de reguli si mobila deja aprobata de PO difera, cota de pornire e aleasa una cate una (`docs/23` §10, randul 23): prinderile ascunse, butonii si polita fixa ca in mobila; adancimile butonilor, ale picioarelor si ale glisierei, si balamalele din mijloc ca in document.
- Polita fixa de la dulapul mai inalt de 1500 vine din aceeasi mobila; documentul o cere doar la coloana (trei).
- Dialectul nou de MPR e marcat neverificat: niciun fisier nu a rulat pe o masina. (Rescris in aceeasi zi dupa programe adevarate si pus la pornire: D-OR-42.)
- Raspunsurile nu cer nici tabel, nici migrare: stau in `company_pricing_rules.production`. Singura migrare a lucrarii
  (`20261230080000_catalog_role_names`) schimba doar doua nume afisate in catalog.

**La lansare:**
- Imaginea dinainte se mai poate pune doar cat timp nicio firma nu a salvat sau amanat un raspuns nou si nu a inghetat o versiune. Dupa aceea se merge doar inainte, cu o reparatie: codul vechi raspunde 400 la orice salvare a regulilor acelei firme, si la adaosuri, iar placile si gaurile unei versiuni inghetate intre timp ies altele decat cele din pretul ei, fara nicio eroare. Migrarea celor doua nume de rol nu cere nimic la intoarcere.
- Opt cote de gaurire au limita de scris mai stransa. Ce a salvat o firma dincolo de ea se citeste la limita, fara anunt, in ciorne si in versiunile inghetate de acum inainte: pe placi de 18 mm nu se muta nicio gaura, in afara locasului de excentric scris sub 9,5 mm; pe placi mai groase, gaurile ies la limita noua.
- Cine are pagina Reguli deschisa in timpul lansarii o reincarca inainte sa salveze.
- `OWN_RULES_SINCE` (`apps/frontend/src/app/[locale]/quoting/_components/notices.tsx`) se pune pe ziua lansarii: de la ea se socoteste ce ciorna primeste anuntul ca s-a recalculat.

**DECIZIE NECESARA:** masca laterala la nivel cu usa sau iesita 3 mm; laterala de sertar taiata la locul ramas sau doar la inaltimile din lista; cotele care difera intre document si mobila aprobata; lista intreaga in `docs/23` §10.

**Impact:** `docs/23` §11; `docs/04` (`company_pricing_rules.production`); ruta `PATCH /quoting/rules/answers`; `construction` in `GET /quoting/projects/:id`; pagina `/quoting/rules/how-we-work`.

### D-OR-41. Pachete de mesaje AI pentru firme, nu conectarea AI-ului propriu (2026-12-30; cererea PO din 2026-12-30; alegerile marcate = coordonatorul, de confirmat de PO)

**Decizie (PO):** „Am zis ca facem pachete de mesaje, paginile noi, da le punem dupa pachetele de mesaje”; despre AI-ul propriu al firmei: „Nu acum, facem pachet de mesaje”. O firma care si-a terminat limita lunara de AI din Ofertare poate cumpara mesaje AI si lucreaza mai departe. Conectarea AI-ului propriu al firmei (MCP) nu se face acum. Descrierea completa: `docs/24`.

**Alegeri ale coordonatorului (de confirmat de PO):**
- **Marimile si preturile:** 50 de mesaje = 100 lei, 150 = 250 lei, 400 = 500 lei, fara TVA. Toate trei pornesc oprite; PO le schimba si le pune in vanzare din Admin.
- **Un singur sold** pentru amandoua functiile (citirile si chatul 3D), al firmei, nu al fiecarui angajat.
- **Cat ia o folosire:** un mesaj in chatul 3D ia 1; citirea unei schite si propunerea din cerere iau cate 3 (setarea `ai_sketch_read_messages`, intre 1 si 50). O folosire se ia intreaga dintr-un singur loc: ori din luna, ori din sold.
- **Intai luna:** se folosesc cele din abonament, apoi cele cumparate.
- **Nu expira.**
- **Cine cumpara:** proprietarul si managerii (`BILLING_MANAGE`), ca la credite. Le foloseste oricine din firma lucreaza in Ofertare.
- **Fara abonament cu AI, mesajele asteapta in cont:** nu se pot nici folosi, nici cumpara. La fel cat timp AI-ul platformei e oprit.
- **Functie pornita in plan cu limita 0:** merge doar pe mesaje cumparate; pana acum limita 0 insemna nicio folosire (`docs/19` §4.1). Oprita in plan, functia nu merge, oricat sold are firma.
- **Nu se dau inapoi in bani**, ca abonamentele si creditele (D-E14-1). Cand AI-ul nu da un raspuns, mesajele luate se intorc in sold.

**Ce schimba in hotararile de pana acum:**
- **D-OR-8 si D-OR-30:** limitele lunare, contoarele separate si „Doar Claude” raman. La limita nu mai urmeaza direct refuzul: se iau mesajele cumparate, daca ajung.
- **D-OR-13:** nimic. Ce date pleaca la AI, cine vede pozele clientului si acordul cerut raman la fel. Cheia platformei sta oprita pe productie pana cand politica de confidentialitate numeste furnizorul AI; pana atunci nu se vinde niciun pachet (409 `AI_MESSAGES_NOT_AVAILABLE`).
- **Creditele** raman separate: alt sold, alt registru. Un mesaj nu se plateste cu credite si nu se schimba in credite.

**La lansare:**
- Firmele nu vad nimic despre mesaje AI pana cand PO pune un pachet in vanzare.
- Imaginea dinainte se mai poate pune doar cat timp nu exista nicio comanda de mesaje AI, nici macar una neplatita: codul vechi nu poate citi felul nou de comanda (`docs/24` §9).

**DECIZIE NECESARA (PO):** marimile si preturile; cate mesaje ia o citire; textul din Termeni si anuntul de 15 zile, inainte de prima vanzare (`docs/24` §11, cu avocatul); ce se intampla cu mesajele nefolosite la inchiderea contului. Lista intreaga: `docs/24` §10.

**Impact:** `docs/24`; `docs/02` §3.2; `docs/03` §4.16; `docs/04`; `docs/19` §3.11; `docs/21` §3.5; `docs/ERROR_CODES.md`; migrarile `20261230200000_ai_message_packages_order_type` si `20261230200100_ai_message_packages`; modulul `ai-messages`; rutele `/billing/ai-messages*` si `/admin/ai-message-packages*`.

### D-OR-42. Programele MPR au forma programelor adevarate ale masinii, gaurile raman cele din fisele produselor (2026-12-30; cererea PO din 2026-12-30; alegerile marcate = coordonatorul, de confirmat de PO)

**Decizie (PO):** la trimiterea unor programe woodWOP adevarate: „vreau sa pastrezi gaurile bazate pe fisele produselor, foloseste doar ca model”. Din programele primite se ia numai felul in care e scris fisierul. Locul, diametrul si adancimea fiecarei gauri raman cele din regulile firmei si din fisele feroneriei. Completeaza D-OR-40.

**Ce s-a luat din programe:** antetul, ordinea operatiilor, numele cheilor, coltul din care se masoara fiecare muchie (`KO` 00, 01 si 03) si gaurile de pe fata de jos, scrise in acelasi program (operatia 131). Aceleasi programe, citite si scrise din nou de aplicatie, ies cu acelasi text, in afara de adancimea gaurilor strapunse (o da regula firmei) si de ce aplicatia numeste altfel sau nu scrie: numele operatiilor si ale componentelor, masurarea capatului (cu cheia `MX` a gaurilor din acele programe) si contururile. Nu intra in depozit nici ele, nici vreo cota din ele.

**Alegeri ale coordonatorului:**
- **Programul vede placa dinspre interiorul corpului**, cu fata A sus, ca in programele primite, in afara de doua laterale din stanga, descrise din exterior. Fata si spatele cutiei de sertar le vede din exterior, cu fata B sus: in toate programele primite, locasurile excentricelor lor sunt date de sus. Pana acum, cand masina da ambele fete dintr-o trecere, programul o vedea dinspre exterior.
- **Placa e si asezata ca in ele** (2026-12-31, dupa o verificare independenta care a refacut corpurile din programele primite): peretii cutiei de sertar si frontul ei, cand sunt mai lungi decat inalti, au spre operator muchia de jos, nu pe cea de sus; laterala mai joasa decat adanca are muchia din fata in dreapta; montantul mai lat decat inalt nu se roteste, cat timp masina ia latura lui scurta pe X (150 mm la pornire). Gaurile raman la locul lor pe piesa. Fara asta, cine pune placa „la fel ca la programele de pana acum” ar fi gaurit-o intoarsa cu jumatate de tura. La raspunsul „Nu” la „Ambele fete dintr-o trecere” asezarea ramane cea dinainte.
- **Raspunsurile de pornire** la „Programele MPR” si la „Ambele fete dintr-o trecere” sunt forma aceasta si „Da”, ca valorile celelalte de pornire (D-OR-40). Firma cu alta masina le schimba. Formatul obisnuit, cu cotele scrise in program, ramane octet cu octet, iar versiunile inghetate pana la lansare nu se schimba. De la lansare, la orice firma care nu a raspuns altfel, si daca gaureste de mana sau cu alt format, ciornele ies altfel: programele MPR in forma aceasta, celelalte formate cu placa asezata la fel, iar fisele, etichetele si pasii de gaurire arata placa dinspre interior, cu gaurile de pe cealalta fata date de dedesubt, fara intoarcere. Foaia cu regulile firmei spune ce raspuns o schimba.
- **La alt format decat MPR** (CIX, XXL, TCN, KDT, DXF), piesele gaurite si pe fata de jos nu primesc fisier pana cand firma raspunde „Nu” la „Ambele fete dintr-o trecere”; pagina o spune o data, cu drumul la intrebare, si cere sa nu li se scaneze codul de bare. Fisierul nu se face singur cu placa intoarsa, ca fisele si etichetele sa nu spuna altceva.
- **Intrebarea „placa sta cu fata dinauntru in jos” a disparut**: aplicatia spune cum vede programul placa, nu cum se pune pe masa.
- Numele gaurilor din program sunt cuvintele noastre. Contururile pentru banda LED si masurarea capatului, gasite in cateva programe, nu se scriu: aplicatia nu are ce sa le ceara.
- „Experimental” ramane scris pana cand un fisier facut de aplicatie ruleaza pe o masina.

**Neverificat:** canalele frezate (niciun program primit nu are unul) si sensul pe X al gaurilor din muchia de sus (`KO="03"`): vine din descrierea formatului, iar programele primite aproape toate au gaurile acelea simetrice.

**DECIZIE NECESARA (PO):** programele descriu placa cu fata dinauntru in sus, iar documentul de reguli cere sa fie asezata invers: cum se pune la aceste programe? Ce burghie are capul de jos? `docs/23` §10, randurile 50 si 51.

**Impact:** `docs/23` §10 si §11.5; `packages/pricing/src/production/export/mpr.ts`, `programs.ts`, `export-rules.ts`; intrebarile `machine.dialect` si `machine.passes`; textele fisierelor din „Productie” si `CITESTE.txt`.

### D-E15-1. Cursul EUR vine zilnic de la BNR, cu data lui (2026-12-10, PO; detaliile = alegerea coordonatorului, de confirmat de PO)

**Decizie: **Cererea PO: „cursul de la euro sa fie luat zilnic de la BNR”. Serverul citeste cursul EUR din fluxul public al Bancii Nationale (`https://curs.bnr.ro/nbrfxrates.xml`) in fiecare zi la 13:15 si la 16:15, ora Romaniei, si o data la pornire. Scrie valoarea in `eur_ron_rate` si data cursului in setarea noua `eur_ron_rate_date`. Tabelul de comparare a ofertelor si PDF-ul ofertei arata „Curs BNR din <data>: 1 EUR = … lei”. Alese de coordonator, de confirmat de PO:

- **Conversia ramane informativa** (D-v6-12) si se calculeaza la afisare cu cursul curent, nu cu cel din ziua ofertei. Urmare: suma convertita a unei oferte in euro deja trimise (pe ecran si pe un PDF descarcat din nou) se poate schimba de la o zi la alta. Suma contractuala, in moneda aleasa de firma, nu se schimba. Daca PO vrea cursul inghetat pe fiecare varianta de oferta, e o schimbare separata (coloana noua pe `quote_versions`).
- **Fara istoric**: se tine doar ultimul curs si data lui. Schimbarile raman in jurnalul de audit (`SETTING_UPDATED`, cu valoarea dinainte si cea noua).
- **Zile fara curs nou** (weekend, sarbatori legale): ramane ultimul curs publicat, cu data lui. Serverul nu se intoarce niciodata la o data mai veche si respinge o valoare in afara intervalului 1–20 lei.
- **Schimbarea de mana din Admin ramane posibila**, pentru cazul in care BNR nu raspunde. Valoarea pusa de mana tine pana la urmatoarea citire reusita si se afiseaza fara data („Curs informativ”). In Admin → Setari → Oferte apare si butonul „Actualizeaza acum de la BNR”.
- **Cand citirea nu merge**: jobul esuat se vede in Admin → Joburi (coada `exchange-rate`), iar daca cursul ajunge mai vechi de 6 zile adminii primesc o notificare la clopotel, cel mult una pe zi.

**Rationale: **Pana acum cursul era un numar pus de mana (5,2), fara data (D-E4-12), deci ramanea in urma fara sa se vada. BNR publica un curs pe zi lucratoare, in jurul orei 13:00; a doua citire, la 16:15, acopera o publicare intarziata. Fluxul a fost verificat pe 2026-12-10: adresa veche `www.bnr.ro/nbrfxrates.xml` redirectioneaza spre pagina de start, cea buna e pe `curs.bnr.ro`.

**Impact: **Inlocuieste D-E4-12 si completeaza D-E4-8 / D-v6-12 (`docs/03` 4.13). Modul nou `apps/backend/src/modules/exchange-rate/`; coada `exchange-rate`; migrarea `20261218100000_eur_ron_rate_date` (un rand de setare); `POST /admin/exchange-rate/refresh`; `QuoteDto.eurRonRateDate`; eroarea `EXCHANGE_RATE_SOURCE_UNAVAILABLE`; evenimentul `exchange_rate.stale`; variabila optionala `BNR_RATES_URL` (doar https). Serverul face o cerere noua spre exterior, catre `curs.bnr.ro`: fara date personale, fara redirectionari urmate, cel mult 10 secunde si 200.000 de caractere citite. La prima pornire dupa lansare cursul din baza (5,2 sau ce a pus PO) e inlocuit cu cel BNR.

### D-E15-2. Consola de admin: o singura lista de zone, cu „ce poti face aici” (2026-12-10, PO a cerut claritate; forma = alegerea coordonatorului)

**Decizie: **Cererea PO: „sa imi fie mai usor sa inteleg toate actiunile pe care le pot face”. Zonele consolei (firme, dispute, retrageri, plati, cereri, utilizatori, date de contact detectate, audit, caietul de idei, setari, punctaj, calendar, joburi) sunt descrise intr-un singur loc (`admin/_components/admin-areas.ts`), din care se construiesc meniul, ghidul de pe prima pagina si caseta „Ce poti face aici” de pe fiecare pagina. Prima pagina arata tot ce asteapta o hotarare a adminului: firme de aprobat, plati de confirmat, dispute, retrageri, cazuri de proiect deschise, facturi de raportat si joburi esuate. Codurile tehnice (chei de setari, coduri de actiune) trec in spatele etichetei, acolo unde exista o eticheta tradusa.

**Rationale: **Inventarul celor 15 pagini a aratat ca actiunile existau, dar nu erau spuse nicaieri: prima pagina numara doar trei din cele sapte cozi, iar paginile aratau coduri in loc de cuvinte.

**Impact: **Doar claritate: nicio putere noua pentru admin, nicio ruta noua, nicio regula schimbata. `AdminKpiDto` are trei numaratori noi, optionale (`pendingWithdrawals`, `openProjectCases`, `failedJobs`). Verificarea rolului ADMIN se face acum si in `admin/layout.tsx`, pentru toate paginile (serverul verifica oricum fiecare ruta). Doua rute de server raman fara ecran, ca inainte: `POST /admin/credit-packages` si `GET /admin/credits/ledger-check`.

### D-E15-3. Poze luate automat de pe site-urile firmelor cu abonament Platina, doar ele in Caietul de idei — HOTARATA 2026-12-18 (cerere PO 2026-12-10; construita oprita)

_Actualizare 2026-12-18: o parte e deja hotarata si pe productie prin PL-3 (D-OR-36): firmele cu planul care are „Portofoliul firmei in Caietul de idei” isi aleg singure pozele din portofoliu, adminul le aproba (Admin → Caietul de idei), iar pozele se ascund cand firma pierde planul. Raman deschise doar partile despre luarea AUTOMATA de pe site-ul firmei: adresa site-ului, acordul firmei pentru copiere si textul din Termenii pentru firme. Punctele 3 si 4 de mai jos sunt acoperite de D-OR-36, cu exceptia celor 70 de poze locale fara firma cu cont._

_Actualizare 2026-12-18 (PO): cele trei puncte ramase sunt HOTARATE — (1) adresa site-ului o completeaza **firma, in profil**; (2) acordul e o **bifa in profil**, cu data pastrata si retragere oricand; (3) functia se construieste **oprita**, iar textul pentru Termenii pentru firme e o propunere (`docs/22-poze-site-firma.md`); se porneste pe live doar dupa avocat + aprobarea PO._

_Alegeri de coordonator (2026-12-18), varianta cea mai prudenta, **de confirmat de PO**: (a) dreptul = functia de plan existenta `PORTFOLIO_INSPIRATION` (nu o cheie noua); (b) pozele aduse intra intr-o zona privata a firmei, nu direct in portofoliu (portofoliul e public): firma alege, poza devine lucrare in portofoliu, apoi urmeaza pasii din D-OR-36 (etichete + aprobarea adminului); (c) cautarea ruleaza o data la acord, la buton (cel mult o data pe ora) si la 7 zile de la ultima; (d) se citesc pagina data + cel mult 10 pagini ale aceluiasi site, cel mult 40 de poze noi pe rulare si 60 in asteptare pe firma, minim 600 x 400 px; (e) la retragerea acordului sau la schimbarea adresei pozele nealese se sterg, cele deja puse in portofoliu raman (le sterge firma); (f) fara plan: nu se mai cauta si lista se ascunde, fara stergere; (g) o poza data la o parte nu mai e propusa; (h) comutatorul `company_site_photos_enabled` (Admin → Setari → Reguli pentru firme), `false` implicit, se verifica in API, in job si in interfata._

**Decizie: **Cererea PO: „sa luam noi automat pozele de pe site-ul firmelor cu abonament platina si sa le dam posibilitatea doar lor sa apara in caietul de idei”. Nu s-a scris cod pentru ea. Patru puncte trebuie hotarate de PO inainte:

- **DECIZIE NECESARA — Termenii pentru firme.** Sectiunea 10 spune ca toate firmele sunt supuse acelorasi reguli (D-E14-6), iar Regulamentul (UE) 2019/1150 cere ca un tratament diferit intre firme sa fie descris in termeni. „Doar Platina apare in Caietul de idei” este un asemenea tratament. Trebuie scris in Termenii pentru firme si in descrierea abonamentelor, cu anuntul de 15 zile din D-E14-2. Formularea = avocat.
- **DECIZIE NECESARA — acordul firmei si adresa site-ului.** `companies` nu are un camp pentru site. Cine il completeaza (firma, in profil, sau adminul)? Copierea pozelor pe serverele platformei cere acordul firmei care le detine: o bifa explicita in profil, sau o clauza in termeni? Fara acord nu se copiaza nimic.
- **DECIZIE NECESARA — publicare automata sau dupa verificare.** O idee din Caiet are obligatoriu tipul camerei, iar filtrele folosesc culori, materiale si sisteme; un site nu le spune. Variante: (a) pozele intra intr-o coada si adminul le eticheteaza si le publica; (b) firma isi alege si isi eticheteaza singura pozele aduse; (c) publicare directa, cu o eticheta generala. Tot aici: ce se intampla cu sigle, poze cu oameni sau poze care nu sunt ale firmei.
- **DECIZIE NECESARA — pozele de acum si pierderea abonamentului.** Local, toate cele 70 de idei sunt ale unei firme fara cont si fara abonament (D-E14-6); pe productie Caietul e gol. Raman, dispar, sau firma isi face cont si abonament? Cand o firma nu mai are Platina: pozele ei se ascund imediat, dupa o perioada, sau raman? Ce se intampla cu ideile deja alese de clienti in cereri (propunere: raman vizibile in cererea respectiva)?

**Rationale: **Regula proiectului: nu inventam reguli si nu ascundem golurile. Fiecare punct schimba ce vad firmele si clientii sau ce promit termenii.

**Impact: **Constrangeri tehnice deja stabilite, pentru cand se hotaraste: dreptul se leaga de o functie de plan (`packages/shared/src/plan-features.ts`), nu de codul `PLATINUM` scris in cod, ca sa poata fi dat din Admin; regula de vizibilitate se schimba in acelasi loc pentru lista publica, pentru alegerea in cerere si pentru colectii (`inspiration.service.ts`); pozele se copiaza in stocarea proprie, trecute prin `sanitizeImage`, nu se afiseaza direct de pe site-ul firmei (CSP-ul permite azi o singura gazda externa); citirea unui site strain se face doar pe http(s), cu blocarea adreselor private si locale dupa rezolvarea numelui si la fiecare redirectionare, cu limite de marime, de numar de poze si de timp.

### D-E15-4. Intarzierea pe plan (gating) stearsa de tot (2026-12-11, PO)

**Decizie: **„vreau sa facem o schimbare si sa stergem de tot functia de gating, sa nu mai existe”. Intarzierea pe plan (4.10) nu mai exista nici ca setare: coloana `subscription_plans.marketplace_gating_delay_minutes` se sterge (migrarea `20261218110000_drop_plan_gating_delay`), campul dispare din Admin → Setari → Planuri si din API, iar codul de eroare `GATING_NOT_OPEN` iese din `ERROR_CODES`. Orice cerere publicata se vede si se poate prelua imediat de orice firma eligibila (raza, excluderi, locuri libere, abonament cu `MARKETPLACE_ACCESS` — neschimbate).

**Rationale: **Din 2026-11-13 (D-E1-2) intarzierea era 0 la toate planurile; mecanismul pastrat „daca se vrea vreodata inapoi” nu mai e dorit.

**Impact: **Inlocuieste partea „coloana si setarea din Admin raman” din D-E1-2. Alegeri de coordonator, de confirmat: (1) coloana se sterge in aceeasi lansare, nu intr-o lansare separata — proiectul de productie nu mai are sloturi blue/green; migrarea ruleaza la pornire (`start-combined.sh`), iar cat timp imaginea veche mai serveste (pana trece health-ul celei noi) ea da eroare la orice citire de plan, inclusiv in garda de abonament — lista, detaliul si preluarea din marketplace, pentru toate firmele; daca imaginea noua nu trece de health, eroarea tine pana la SQL-ul de rollback. HOTARAT de PO la 2026-12-11 („In lansarea asta”): coloana se sterge in aceasta lansare, intr-o ora linistita, cu SQL-ul de rollback la indemana (alternativa respinsa: coloana pastrata o lansare si stearsa la urmatoarea); (2) un corp de cerere de la Admin care mai trimite `marketplaceGatingDelayMin` (pagina veche, nereincarcata) primeste 400; (3) pe cardurile de abonament ale firmei dispare randul „Acces imediat la cererile noi”; (4) Termenii pentru firme spun deja ca toate planurile vad cererile imediat ce sunt publicate si pastreaza rezerva „daca introducem o intarziere, o anuntam” — nu i-am schimbat (text juridic, cu versiune). Fara schimbari de preturi, credite sau acces la marketplace. docs/02 3.5, docs/03 4.8 / 4.10 / 4.14, docs/04, docs/ERROR_CODES.md.

### D-E15-5. Consola de admin redesenata: Setari pe teme, tabel de planuri, tabloul de bord cu ce e de hotarat (2026-12-18, PO)

**Decizie: **Cererea PO: „o consola de admin mult mai frumoasa si usor de citit / umblat prin setari”, intai ca Claude Design, apoi in site. Pagina Setari are acum o prima pagina cu cautare (fara diacritice, peste numele, explicatiile si cheile setarilor), scurtaturi si 8 teme (Bani si facturare, Cereri si preluari, Oferte si proiecte, Abonamente si credite, Reguli pentru firme, Marimea proiectelor, Juridic, Instrumente de test), fiecare cu valorile de acum la vedere. O tema deschisa arata doar sectiunile ei. Cursul euro are sectiunea lui la „Bani si facturare” (inainte sta la „Oferte”). Planurile se editeaza intr-un tabel, unul langa altul. Tabloul de bord incepe cu „Ai N lucruri de hotarat” si arata „Reguli in vigoare” (curs cu data BNR, TVA, valoarea creditului, firme pe cerere, perioada de proba, valabilitatea ofertei). Cozile cu ceva de facut au card cu buton; cele goale stau intr-un rand „Nimic de rezolvat la:”.

**Rationale: **Pagina veche avea 13 sectiuni una sub alta; pentru o singura valoare trebuia derulat mult. Temele grupeaza dupa ce vrea adminul sa schimbe, nu dupa tabelul din baza.

**Impact: **Doar interfata; fara schimbari de API, baza sau reguli. Tema sta in # pe aceeasi ruta (`/admin/settings#money`), ca valorile nesalvate sa ramana la trecerea intre teme; linkurile vechi (`#plans`, `#fiscal`, `#thresholds`) deschid tema lor, iar `#s-<cheie>` duce la randul setarii. Alegeri de coordonator, de confirmat: (1) din design au ramas pe dinafara cautarea peste firme si cereri, „cine a schimbat ultima data” pe fiecare valoare, chip-urile „Afecteaza” si jurnalul „Ce s-a schimbat recent” — serverul nu le da azi; (2) numele temelor si gruparea sectiunilor; (3) notificarea „cursul e vechi” duce acum la randul cursului, nu la tema Oferte. Designul: https://claude.ai/artifact/UYMUHF5XwCQyLfCDxwkYoZ.

### D-E15-6. Consola de admin in designul „Ivoriu”, pe toate paginile (2026-12-18, PO)

**Decizie: **prototipul „Ivoriu” e designul final; se aplica pe TOATE paginile de admin, nu doar pe tabloul de bord si Setari. Inlocuieste aspectul din D-E15-5 (temele, linkurile si salvarea din D-E15-5 raman).

**Impact: **Doar interfata; fara schimbari de API, baza sau reguli.

- **Separare de site**: consola are stilurile, fonturile si componentele ei (`admin/_styles`, `admin/_ui`, `admin/_shell`), toate prefixate `adm-`. Stilurile globale ale site-ului public nu s-au schimbat.
- **Ce difera voit de prototip** (datele reale au prioritate fata de textele lui de proba): fara „Date fictive” / „Exemplu”; cifrele vin din server; unde lipseste o cifra se arata „—”; avertismentele reale (facturare incompleta, curs vechi) raman pe tabloul de bord.
- **Numerotarea facturilor**: textul din prototip spunea ca numerotarea continua de la ultima factura. In cod maximul se ia PE SERIE (`payments.service.ts`), deci o serie noua porneste de la 1; textul din Setari spune asta.
- **Caietul de idei**: formularul „Adauga o lucrare” s-a mutat din coloana laterala intr-o fereastra deschisa din butonul principal.
- **Plati**: confirmarea si anularea unei comenzi in asteptare se fac din fereastra „Verifica plata”, cu toate datele comenzii la vedere.

### D-E15-7. Zona firmei in aceeasi consola „Ivoriu” (2026-12-19, PO)

**Decizie: **paginile firmei primesc aspectul consolei de admin, „folosind aceleasi reguli” (D-E15-6): panou, cereri disponibile, fisa cererii, preluari, fisa de lucru, mesaje, portofel, firma mea.

**Impact: **Doar interfata; fara schimbari de API, baza, drepturi sau reguli.

- **Cine vede consola**: doar contul de firma. Vizitatorul, clientul si adminul vad pe aceleasi adrese ce vedeau si inainte.
- **Un singur cadru**: `app/[locale]/_console` (meniu, antet, cont, notificari) e folosit si de admin, si de firma; fiecare isi da lista de pagini. Setul de componente ramane in `admin/_ui` si `admin/_styles`; completarile firmei sunt in `_firm/firm.css`.
- **Componentele comune cu clientul** (camere, oferta, conversatie, acord, etape) nu au fost redesenate: stau in consola cu aspectul lor, ca pagina clientului sa nu se schimbe.
- **Ofertare Rapida**: primeste meniul si antetul consolei; spatiul de lucru ramane cum era.

### D-E16-1. Zona clientului si prima pagina, refacute (2026-12-28, PO)

**Decizie (PO):** designul de la client si prima pagina se imbunatatesc „la maxim”. Paginile de autentificare raman cum le-a ales PO.

**Alegeri ale coordonatorului, de confirmat de PO:**
- Prima pagina porneste de la „Pana la trei oferte. Una langa alta.”, cu un tabel de oferte **de exemplu** (cifre inventate, scris „Exemplu”). Imaginile sunt facute din corpurile noastre 3D si o spun; pozele reale sunt cele din proiectele publicate.
- Nicio cifra, nota sau recomandare pe care nu o avem. Ce promite pagina e ce face programul azi.
- Paginile clientului spun mereu un singur lucru de facut; dupa alegerea ofertei, pagina cererii devine pagina comenzii.
- Culorile, literele si formele stau in `docs/design-tokens.md`; consola firmei (D-E15-7) nu se schimba.
- **Titlurile intrebarilor din formular sunt propozitii, fara liniuta.** Inlocuieste sablonul „Material — X”, „Deschidere — X” (D-E6-37, D-E6-45, D-E12-7, D-E12-10): acum „Materialul patului”, „Materialul fronturilor la dulap”, „Cum se deschide comoda”, iar in engleza „Bed material”, „Front material for the wardrobe”, „How the dresser opens”. La fel textele: „Nu ai dat-o, o stabilești cu firma” la o inaltime optionala lasata goala, „Nu știu, vreau recomandarea firmei”. Cheile, optiunile si fluxurile inghetate nu s-au schimbat, nici ce scrie serverul in descrierea pieselor.

### D-E16-2. La corpurile suspendate din bucatarie, usa pe pistoane doar se ridica (2026-12-30, PO)

**Decizie (PO):** la corpurile suspendate ale bucatariei nu are sens o usa care coboara. Raspunsul „pe pistoane” arata si spune acolo doar usa care se ridica.

**Ce s-a schimbat:** poza lui (un corp suspendat, cu o singura usa ridicata), textele („Se ridică, pe pistoane”) si nota pentru firma („Uși care se ridică, pe pistoane”). La comoda TV din living si dormitor raman amandoua sensurile, cu o poza de comoda joasa. Completeaza D-E6-16.

**Fara versiune noua de formular:** valoarea (`PISTONS`), validarea si costul sunt aceleasi; se schimba doar cuvintele. Descrierile deja salvate in cererile publicate raman cum sunt; la o editare se scriu cu textul nou.

# 9. Checklist uman: ce faci acum

- Citește integral acest document o dată. Verifică Decisions Log (Secțiunea 8, inclusiv 8.4). Dacă o decizie te deranjează, schimb-o ACUM în document, înainte ca agentul să scrie cod.

- Nu mai există [PROPUNERE] sau [DECIZIE NECESARĂ] deschise — documentul e complet.

- Creează monorepo-ul (D-v6-14) și commit-uiește: docs/PRODUCT_BIBLE_MASTER_V6.docx.

- Deschide chat nou cu coding agentul (Claude Code). Copiază MASTER PROMPT (Secțiunea 6) ca prim mesaj, cu acest document atașat.

- Așteaptă Sprint 0 (fără cod). Revizuiește schema, STATE_CONVENTIONS.md, ERROR_CODES.md, seed-ul de scoring ȘI câmpurile formularului de cerere. Corectează aici, nu după Sprint 5.

- La fiecare sprint, verifică manual checklistul de acceptare folosind seed scenarios ca scripturi de test live.

- Dacă vrei să schimbi o regulă, schimb-o în acest document, apoi spune agentului „citește din nou, secțiunea X s-a schimbat”. Nu da instrucțiuni de schimbare direct în chat fără update.

*Succes la build. Un document master coerent valorează săptămâni de refactor și de neînțelegeri evitate.*
