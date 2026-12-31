# 24 — Pachetele de mesaje AI (D-OR-41): ce fac, datele, pornirea si textul propus pentru Termeni

Stare: **construite, oprite** (cele trei pachete din baza au `is_active = false`). Marimile, preturile si celelalte alegeri marcate in `docs/07` D-OR-41 asteapta confirmarea PO. Textul din §11 e o **propunere**; nimic din paginile publicate (`Legal.*`) si nici `LEGAL_TERMS_VERSION` nu s-au schimbat.

## 1. Pe scurt
1. Abonamentul da, pe luna, un numar de citiri (`AI_SKETCH_READS`) si un numar de mesaje in chatul 3D (`AI_3D_CHAT`). Asta ramane cum era.
2. Cand luna s-a terminat, firma lucreaza mai departe cu **mesaje AI cumparate**: un pachet platit cu cardul sau prin transfer, cu factura, ca un pachet de credite.
3. Un mesaj in chatul 3D ia 1 mesaj cumparat. Citirea unei schite si propunerea din cerere iau cate 3.
4. Cand AI-ul nu da un raspuns, ce s-a luat se intoarce de unde s-a luat.
5. Firma nu isi leaga AI-ul propriu: merge doar AI-ul platformei (D-OR-8, D-OR-41).

## 2. Regulile
- **Ordinea:** intai folosirile din abonament, apoi mesajele cumparate. O folosire se ia intreaga dintr-un singur loc: cu 2 mesaje in cont merge un mesaj in chat, dar nu o citire de 3.
- **Doua unitati:** luna numara folosiri, separat pe fiecare functie; soldul numara mesaje, unul singur pentru amandoua. O citire din abonament e o folosire, nu 3.
- **Cat ia o folosire:** chatul mereu 1; citirea si propunerea, setarea `ai_sketch_read_messages` (3 la pornire, intre 1 si 50), oricate schite sunt bifate. Setarea se citeste la fiecare folosire, deci o schimbare atinge si mesajele deja cumparate (§10, randul 2).
- **Nu expira.**
- **Asteapta in cont** (nu se pot nici folosi, nici cumpara) cat timp: firma nu are abonament activ; planul nu are Ofertarea sau nicio functie AI; AI-ul platformei e oprit.
- **Functie pornita in plan cu limita 0:** merge doar pe mesaje cumparate. **Functie oprita in plan:** nu merge, oricat sold are firma (403 `PLAN_FEATURE_REQUIRED`).
- **Cine:** cumpara proprietarul si managerii (`BILLING_MANAGE`); foloseste oricine din firma lucreaza in Ofertare. Soldul e al firmei. Cine a folosit mesajele se vede in istoric doar la proprietar si la manageri.
- **Nu se dau inapoi in bani** (D-E14-1). **Creditele sunt altceva:** alt sold, alt registru; nu se schimba unele in altele.
- **Comanda tine marimea si pretul din ziua ei:** o schimbare in Admin nu atinge comenzile deja facute.

## 3. Datele
Migrarile (expand, fara backfill): `20261230200000_ai_message_packages_order_type` (doar valoarea noua din `billing_order_type`, singura in migrarea ei: nu poate fi folosita in aceeasi tranzactie) si `20261230200100_ai_message_packages` (restul).

| Tabel | Coloane | De ce |
|---|---|---|
| `ai_message_packages` | `id`; `messages`; `price_ron` (fara TVA); `is_active` (implicit `false`) | Ce se vinde. Trei randuri, puse oprite de migrare. |
| `company_ai_wallets` | `company_id` (cheia primara); `balance`; `updated_at` | Soldul: un rand pe firma, facut la prima cumparare. |
| `ai_message_transactions` | `id`; `company_id`; `type` (`PURCHASE`, `USE`, `REFUND`); `amount` (mereu pozitiv); `feature_key`; `order_id`; `usage_id`; `created_at` | Registrul: un rand la fiecare miscare, ca soldul sa se poata dovedi (§6.2). `usage_id` = id-ul din `ai_usage_events` al aceleiasi folosiri. |
| `mock_billing_orders`, coloane noi | `ai_message_package_id`; `ai_messages` | Ce s-a comandat: marimea se copiaza in comanda. `credits` ramane gol la felul acesta. |

Cheile si verificarile din baza, fiecare cu motivul ei:

| Cheia | De ce |
|---|---|
| UNIQUE `order_id` | O plata confirmata da mesajele o singura data, si cand confirmarea vine de doua ori. |
| UNIQUE (`usage_id`, `type`) | O folosire se ia o data si se da inapoi cel mult o data, oricate incercari se fac. |
| index (`company_id`, `created_at`) | Istoricul firmei, cele mai noi primele. |
| CHECK `company_ai_wallets_balance_nonneg` | Plasa de siguranta: soldul nu coboara sub zero. |
| CHECK `ai_message_transactions_amount_positive` | Semnul il da felul miscarii, nu suma. |
| CHECK `ai_message_transactions_source_check` | O cumparare e legata de o comanda, o folosire si o restituire de folosirea lor; niciodata de amandoua. |
| CHECK `ai_message_packages_values_positive` | Marimea si pretul peste zero. |

`usage_id` nu are cheie straina: randul din `ai_usage_events` se scrie abia dupa raspunsul AI-ului, deci dupa miscare. Setarea noua: `system_settings.ai_sketch_read_messages` = `3`.

## 4. Cumpararea si folosirea, in ordine

### 4.1 Cumpararea
1. `POST /billing/ai-messages/purchase`, cu `Idempotency-Key`. Se verifica, inainte de comanda si de Stripe: datele fiscale ale platformei (503 `BILLING_NOT_CONFIGURED`); firma poate folosi mesajele acum (409 `AI_MESSAGES_NOT_AVAILABLE`, cu motivul); pachetul e in vanzare (409 `AI_MESSAGE_PACKAGE_INACTIVE`).
2. Comanda `AI_MESSAGE_PACKAGE` copiaza marimea, pretul si TVA-ul. Plata: cardul sau transferul, pe proforma.
3. „Continua plata” verifica din nou daca firma poate folosi mesajele. Confirmarea nu mai verifica: un transfer deja facut se confirma, iar mesajele asteapta in cont.
4. La confirmare, intr-o singura tranzactie: miscarea `PURCHASE`, soldul si factura. O comanda care n-ar da nimic nu primeste factura.

### 4.2 Folosirea
1. Fara cheia platformei → 503 `AI_PROVIDER_UNAVAILABLE` (`NOT_CONFIGURED`); nu se ia nimic. In chat, serverul calculeaza intai ciorna: una gresita (400) sau calculul ocupat (503) nu costa nimic.
2. Se face id-ul folosirii, acelasi in registru si in `ai_usage_events`.
3. Se ia din luna (`EntitlementsService.consume`, neschimbat).
4. Luna s-a terminat → se ia din sold: intr-o singura instructiune SQL soldul scade, doar daca ajunge, si se scrie miscarea `USE`. La doua cereri pe ultimul mesaj trece una singura.
5. Nu ajunge nici soldul → 403 `PLAN_LIMIT_REACHED` (cu `packBalance` si `packPerUse`) si un eveniment `REFUSED_LIMIT`. AI-ul nu e chemat.
6. Apelul la AI, in afara oricarei tranzactii. Tot apelul, cu reincercarile lui, are cel mult 280 de secunde (`QUOTING_AI_DEADLINE_MS`): site-ul taie cererea la 330 s, iar un raspuns venit dupa aceea ar ramane platit si pierdut.
7. Raspunsul e gata de trimis → evenimentul `SUCCEEDED`. In chat, un raspuns ale carui schimbari nu se pot aplica ramane numarat: AI-ul a raspuns.

## 5. Ordinea unei restituiri
1. **Cand:** AI-ul nu raspunde, nu termina in cele 280 de secunde (motivul `TIMEOUT`), refuza sau raspunde taiat ori nepotrivit; o schita nu se poate citi; din propunere nu iese o ciorna valida; in chat, la orice eroare aparuta dupa raspunsul AI-ului, de exemplu calculul ocupat.
2. Se scrie evenimentul `FAILED`. In chat, la ultimul caz, se scrie `SUCCEEDED`, dupa restituire: AI-ul a raspuns.
3. Ce s-a luat se intoarce de unde s-a luat: in contorul lunii din care s-a luat, sau in sold, cu o miscare `REFUND` egala cu `USE`. Indexul unic o lasa o singura data.
4. Restituirea care pica se mai incearca o data. Daca pica si a doua oara, mesajele cumparate se intorc la verificarea din ora (§6.1).
5. Firma primeste 503 (500, cand restituirea unui apel esuat a picat de doua ori). In chat, textul scris se intoarce in casuta.

## 6. Verificarile automate

### 6.1 Din ora in ora: folosirile pierdute
- Daca serverul se opreste in timpul apelului, nu mai are cine sa restituie. Jobul orar `bank-transfer-expiry` (la minutul 15 si o data la pornire) cauta mesajele cumparate luate cu mai mult de 2 ore si cu mai putin de 7 zile in urma, fara eveniment `SUCCEEDED` si fara `REFUND`, si le da inapoi.
- Un apel dureaza cel mult 5 minute, deci nu se atinge nicio folosire in curs. Rulat de doua ori, nu da nimic in plus.
- In jurnal: `AI messages: N unfinished uses refunded`.
- Doar mesajele cumparate. O folosire din abonament pierduta asa nu se intoarce, ca si pana acum.

### 6.2 Zilnic: soldul fata de registru
- Jobul `ledger-check` (03:40, ora Romaniei, si la pornire) verifica la fiecare firma: soldul = cumparate − folosite + date inapoi. Apare si firma cu miscari, dar fara sold.
- Nu repara nimic. La o diferenta, adminii primesc in clopotel un singur anunt pe zi, doar cu numere (`credits.ledger_mismatch`). Lista: `GET /admin/credits/ledger-check` (`aiWalletMismatches`, cel mult 100 de randuri).

## 7. Pornirea (PO), pas cu pas

**Inainte, in afara Admin-ului:**
1. Avocatul verifica, iar PO aproba: politica de confidentialitate, cu furnizorul AI numit (`docs/21` §4, randul 1), si textul din §11.
2. PO anunta firmele pe e-mail cu cel putin 15 zile inainte ca Termenii noi sa se aplice (sectiunea 14; D-E14-2), apoi textele se publica (cum: `docs/21` §4).
3. Se pune variabila `ANTHROPIC_API_KEY` la serviciul `app` (`docs/21` §1). Fara ea nicio firma nu poate cumpara, iar cardul „Pachete de mesaje AI” din Setari o spune.

**In Admin:**
1. Setari → „Abonamente si credite”. In tabelul planurilor, planul are pornite „Ofertare rapida” si cel putin una dintre „Citiri de schite cu AI” si „Chat AI pe 3D”.
2. Pe aceeasi pagina, la „Pachete de mesaje AI”: „Modifica pachetele de mesaje”.
3. La fiecare pachet: cate mesaje are si pretul fara TVA. Dedesubt apare pretul pe mesaj; daca un pachet mai mare sau la fel de mare iese mai scump pe mesaj, pagina o spune.
4. Tot acolo: „Cate mesaje ia citirea unei schite”. Schimbarea se aplica si mesajelor pe care firmele le au deja; textul de sub camp o spune.
5. Bifezi „Pus in vanzare” la pachetele pe care le vinzi, apoi „Aplica”.
6. Jos, „Verifica si salveaza”: citesti lista schimbarilor si salvezi.
7. Verificare, din contul unei firme cu un asemenea plan: Portofel → „Mesaje AI” arata pachetele.

**Dupa aceea:** plata unui pachet apare in Admin → Plati, cu felul „Mesaje AI”; transferul se confirma de acolo, ca la credite. O schimbare de pret sau a numarului de mesaje pe citire se anunta si ea cu 15 zile inainte (D-E14-2).

## 8. Ce vede firma

| Situatia | In Portofel | In Ofertare (chatul 3D, citirea, propunerea) |
|---|---|---|
| Niciun pachet in vanzare, niciun mesaj in cont | nimic despre mesaje AI | textele de dinainte, cuvant cu cuvant |
| Pachete in vanzare, mai are din abonament | sectiunea „Mesaje AI”: soldul, ce mai are luna asta la fiecare functie, pachetele, istoricul | contorul de pana acum; cu mesaje in cont, si cate sunt cumparate (in chat „+ n cumparate”, la citire si la propunere „Ai si n mesaje cumparate.”) |
| Luna s-a terminat, soldul ajunge | „S-au terminat” si cat ia acum o folosire | inainte de folosire scrie cate mai are, iar la citire si la propunere si cat ia; merge mai departe |
| Luna s-a terminat, soldul nu ajunge | cate mesaje ii trebuie pentru o folosire | folosirea nu porneste; scrie ce lipseste, cand se reface luna si „Cumpara mesaje” (proprietar, manager; fila noua) sau cine poate cumpara |
| Luna s-a terminat, nimic in vanzare, niciun mesaj | nimic despre mesaje AI | textele de dinainte |
| Fara abonament activ, cu mesaje in cont | soldul, „asteapta in cont pana la reactivare” si „Reactiveaza abonamentul” | doar citire, ca pana acum |
| Planul nu include AI-ul din Ofertare, cu mesaje in cont | soldul, de ce asteapta si „Vezi planurile” | ca pana acum |
| AI-ul platformei oprit, cu mesaje in cont | soldul si de ce asteapta | ca pana acum: AI-ul nu e disponibil |
| Aceleasi trei situatii, fara mesaje in cont | nimic despre mesaje AI | ca pana acum |
| AI-ul nu a dat un raspuns | in istoric: „Dat inapoi: fara rezultat” | eroarea; soldul e cel de dinainte |
| Angajat | soldul, pachetele si istoricul (fara nume), fara butoane; scrie cine poate cumpara | foloseste mesajele ca oricine |

Unei firme suspendate serverul ii refuza si Portofelul, si Ofertarea (403 `COMPANY_SUSPENDED`); soldul ei nu se schimba.

## 9. Cum se da inapoi
1. **Cel mai simplu, oricand:** pachetele se scot din vanzare, din Admin. Firmele nu mai pot face comenzi noi; cine are mesaje le foloseste mai departe, iar comenzile deja facute raman cu marimea si pretul lor.
2. **Imaginea dinainte** se poate pune inapoi doar cat timp nu exista nicio comanda `AI_MESSAGE_PACKAGE`, nici macar una neplatita: codul vechi nu o poate citi. Cat timp niciun pachet nu a fost pus in vanzare, o asemenea comanda nu poate exista.
3. Tabelele, coloanele si setarea se sterg, daca trebuie, cu pasii scrisi in `20261230200100_ai_message_packages/migration.sql`, tot doar cat timp nu s-a vandut niciun pachet. Valoarea noua din `billing_order_type` ramane, nefolosita: PostgreSQL nu scoate valori dintr-un enum.
4. Dupa prima comanda se merge doar inainte, cu o reparatie.

## 10. Hotarari deschise (PO)
1. **Marimile si preturile:** propunerea e 50 de mesaje = 100 lei, 150 = 250 lei, 400 = 500 lei, fara TVA.
2. **Cate mesaje ia o citire:** propunerea e 3. O schimbare atinge si mesajele deja cumparate: la 3 pe citire, 30 de mesaje ajung pentru 10 citiri; la 5, pentru 6. De hotarat daca numarul mai poate creste dupa prima vanzare (vezi si §11.4).
3. **Limitele lunare ale chatului 3D** (Gold 30, Platinum 150) asteapta si ele confirmarea (`docs/21` §3.1).
4. **Termenii:** textul din §11 si anuntul de 15 zile, inainte de prima vanzare.
5. **La inchiderea contului:** mesajele nefolosite se pierd, ca creditele? Termenii de azi o spun doar despre credite.
6. **O plata facuta de doua ori sau din eroare:** Termenii spun ca banii se returneaza la cerere. Admin-ul nu poate scoate mesajele din cont, cum nu poate nici la credite.
7. **Limita 0 in plan:** functia pornita cu limita 0 merge pe mesaje cumparate; pana acum limita 0 o oprea. Un plan se poate vinde asa, dar cardurile planurilor din Portofel nu il arata ca avand AI.
8. **Celelalte alegeri ale coordonatorului** din D-OR-41: un singur sold, intai luna, fara expirare, cine cumpara, asteptarea in cont.

## 11. Text pentru Termenii pentru firme
**Propunere, de verificat de avocat; textul publicat nu s-a schimbat.**

### 11.1 De ce
Termenii publicati (`Legal.firmTerms`) numesc doar abonamentele si pachetele de credite: sectiunea 1 (preturile din contract), sectiunea 4 (plata si nerambursarea), sectiunea 12 (incetarea) si rezumatul. Mesajele AI nu apar in nicio fraza. O schimbare a Termenilor se anunta pe e-mail cu cel putin 15 zile inainte sa se aplice (sectiunea 14).

### 11.2 Paragraf nou in sectiunea 4 (`sections.fees`), dupa lista „Creditele”

**RO**
> Mesajele AI:
>
> • se cumpără în pachete și se folosesc pentru funcțiile de inteligență artificială din Ofertare, după ce se termină folosirile incluse în abonament pentru luna în curs; câte mesaje ia fiecare folosire este afișat în Platformă;
> • nu expiră, dar pot fi folosite și cumpărate doar cu un abonament activ care include aceste funcții și doar cât timp funcțiile sunt pornite în Platformă;
> • se întorc în contul Firmei dacă funcția nu dă un răspuns;
> • nu pot fi schimbate în bani sau în credite.

**EN**
> AI messages:
>
> • are bought in packages and are used for the artificial intelligence features in Quoting, after the uses included in the subscription for the current month run out; the number of messages each use takes is shown in the Platform;
> • do not expire, but can be used and bought only with an active subscription that includes these features, and only while the features are turned on in the Platform;
> • are returned to the Company’s account if the feature gives no answer;
> • cannot be exchanged for money or for credits.

### 11.3 Cuvinte de adaugat in frazele existente

| Unde | RO | EN |
|---|---|---|
| sectiunea 1, ultimul punct; sectiunea 4, primul paragraf | „prețurile abonamentelor, ale pachetelor de credite **și ale pachetelor de mesaje AI**” | “the prices of the subscriptions, of the credit packages **and of the AI message packages**” |
| sectiunea 4, plata | „abonamentul, creditele **sau mesajele AI** se activează după confirmarea încasării” | “the subscription, the credits **or the AI messages** are activated after receipt of the payment is confirmed” |
| sectiunea 4, nerambursarea | „Sumele plătite pentru abonamente, credite **și mesaje AI** nu se rambursează” | “The sums paid for subscriptions, credits **and AI messages** are not refunded” |
| rezumatul (`summary.noRefund`) | „Abonamentele, creditele **și mesajele AI** plătite nu se rambursează” | “Subscriptions, credits **and AI messages** that have been paid for are not refunded” |

### 11.4 De hotarat inainte (PO, cu avocatul)
- **Inchiderea contului** (sectiunile 4 si 12): „creditele nefolosite se pierd” — la fel si mesajele AI?
- **Schimbarea preturilor** (sectiunea 4): „Modificarea nu afectează […] creditele deja cumpărate” — ce se promite despre mesajele deja cumparate, daca se schimba cate ia o citire?
- **Mutarea la alta firma:** creditele „nu pot fi transferate altei firme”. La mesaje, aplicatia nu are nicio cale de mutare, dar textul de mai sus nu o spune.

## 12. Limite cunoscute
- Sunt trei pachete: Admin-ul le schimba, dar nu adauga si nu sterge.
- Admin-ul nu poate adauga sau scoate de mana mesaje din contul unei firme.
- Nu pleaca niciun e-mail cand soldul e pe terminate; se vede in Ofertare si in Portofel.
- O folosire din abonament pierduta la o repornire a serverului nu se intoarce (§6.1).
