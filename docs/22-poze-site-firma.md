# 22 — Pozele de pe site-ul firmei (D-E15-3): ce face si textul propus pentru Termeni

Stare: **construita, oprita** (`company_site_photos_enabled = false`). Textul de mai jos e o **propunere**, neverificata de avocat. Nimic din paginile publicate (`Legal.*`) si nici `LEGAL_TERMS_VERSION` nu s-au schimbat.

## 1. Pe scurt
1. Firma (proprietar / manager), cu un plan care are `PORTFOLIO_INSPIRATION`, scrie in „Firma mea” → Portofoliu adresa site-ului si bifeaza acordul.
2. Serverul citeste pagina data si cel mult 10 pagini ale aceluiasi site si aduce pozele mari (minim 600 × 400). Cauta la acord, la „Cauta din nou” (cel mult o data pe ora) si la 7 zile.
3. Pozele ajung intr-o zona **privata** a firmei. Firma pune in portofoliu ce vrea sau da la o parte.
4. Din portofoliu, drumul e cel existent (D-OR-36): etichete → aprobarea adminului → Caietul de idei, cat timp planul include functia.
5. Acordul se retrage oricand, si fara plan sau cu functia oprita: cautarea se opreste, pozele nealese se sterg; cele din portofoliu raman si le sterge firma.

## 2. Pornirea pe productie (PO)
1. Avocatul verifica textul din §3; PO il aproba.
2. Sprint mic: textele RO + EN in `Legal.firmTerms`, versiunea noua, hotararea despre reacceptare si anuntul catre firme (vezi `docs/21` §4); apoi lansarea.
3. Admin → Setari → „Reguli pentru firme” → „Poze aduse de pe site-ul firmelor” → pornit.

Oprirea are efect imediat: si o cautare in curs se opreste la poza urmatoare. Nimic nu se sterge la oprire.

## 3. Propunere de text — Termenii pentru firme, sectiunea 9 (`Legal.firmTerms.sections.content`)

### 3.1 Paragraf nou, dupa „Fotografiile din portofoliu apar…”

**RO**
> Fotografii de pe site-ul Firmei. Dacă abonamentul tău include această funcție, ne poți da, din profilul Firmei, adresa site-ului tău și acordul să copiem fotografiile de acolo. Acordul este opțional și nu condiționează folosirea Platformei.
>
> Cu acordul tău, citim automat pagini ale acelui site, copiem fotografiile găsite și ți le arătăm doar ție. Repetăm căutarea aproximativ o dată pe săptămână. O fotografie devine publică numai dacă o pui tu în portofoliu; în Caietul de idei apare numai dacă o trimiți și o aprobă administratorul Platformei. Licența de mai sus se aplică și acestor fotografii.
>
> Îți poți retrage acordul oricând, din același loc. După retragere nu mai citim site-ul și ștergem fotografiile pe care nu le-ai ales. Cele puse deja în portofoliu rămân până le ștergi tu.

**EN**
> Photos from the Company's website. If your subscription includes this feature, you can give us, from the Company profile, your website address and your consent to copy the photos on it. The consent is optional and is not a condition for using the Platform.
>
> With your consent, we automatically read pages of that website, copy the photos we find and show them only to you. We repeat the search about once a week. A photo becomes public only if you add it to your portfolio; it appears in the Idea Book only if you send it and the Platform administrator approves it. The licence above also applies to these photos.
>
> You can withdraw your consent at any time, from the same place. After that we no longer read the website and we delete the photos you did not choose. Those already in the portfolio stay until you delete them.

### 3.2 Completare la „Firma garantează…”

**RO**
> Garanția se aplică și fotografiilor copiate de pe site-ul Firmei. Nu ne da acordul pentru un site care conține fotografii ale altora (de exemplu, din cataloage, de la furnizori sau de la fotografi) pe care nu ai dreptul să le folosești aici și nu pune în portofoliu fotografii în care se recunosc persoane fără acordul lor.

**EN**
> This warranty also applies to photos copied from the Company's website. Do not give us your consent for a website containing other people's photos (for example, from catalogues, suppliers or photographers) that you have no right to use here, and do not add to the portfolio photos in which people can be recognised without their consent.

### 3.3 Fraza de corectat
Textul publicat spune ca pozele din Caietul de idei „sunt adăugate de administratorul Platformei”. Din D-OR-36 le poate trimite si firma, iar adminul le aproba. Corectura e ceruta deja in `docs/21` §4 randul 6; cele doua se pun impreuna.

## 4. Textul bifei (versiunea `COMPANY_SITE_CONSENT_VERSION` = `2026-12-18`)
> Confirm că firma are drepturile asupra pozelor de pe acest site și sunt de acord ca Cozy Home să le copieze, ca să le pot pune în portofoliu.

Versiunea se pastreaza cu data si persoana. Daca avocatul schimba textul, se schimba si versiunea, in acelasi commit.

## 5. Intrebari pentru avocat
1. Ajunge bifa din profil, cu data, persoana si versiunea textului, ca dovada a licentei?
2. Pozele pot contine persoane sau interioare ale clientilor firmei: ajunge garantia firmei (3.2) sau trebuie si un rand in Politica de confidentialitate, pentru perioada in care pozele stau nealese?
3. Dupa retragere pastram, pentru fiecare poza data la o parte sau aleasa, adresa ei si o amprenta tehnica (ca sa nu o mai propunem). E in regula sau se sterg si acestea?

## 6. Cum e aparat serverul
Adresa o scrie firma, deci e nesigura. Doar `http` / `https` pe porturile obisnuite; adresa IP e verificata in momentul conectarii, la fiecare redirectionare; retelele private, locale si rezervate sunt refuzate; pagini de cel mult 2 MB, poze de cel mult 10 MB, 150 MB si 4 minute pe cautare; tipul pozei se ia din continut; poza se reface (fara EXIF / GPS) inainte sa fie aratata. `robots.txt` nu se citeste: cererea vine de la proprietarul site-ului.

## 7. Limite cunoscute
- Nu se gasesc pozele puse ca fundal din CSS si nici cele pe care pagina le incarca doar prin JavaScript.
- Pot aparea si poze care nu sunt lucrari (bannere, imaginea de distribuire a paginii): firma le da la o parte si nu mai revin.
- Aceeasi poza salvata diferit (alta compresie) e propusa de doua ori: comparatia e pe continutul exact si pe adresa.
