# Design tokens si primitive UI (Sprint 75, plan 2026-09-28)

Sursa de adevar pentru limbajul vizual ATELIER din `apps/frontend`. Tokenii sunt variabile CSS in
`apps/frontend/src/app/globals.css`, expuse ca utilitare Tailwind prin `apps/frontend/tailwind.config.ts`.
Produsul se numeste "Cozy Home"; in texte pentru utilizatori se spune "firma", niciodata "atelier".

## 1. Culori

Toate culorile sunt `hsl(var(--x))`; in cod se folosesc numele Tailwind (`bg-surface`, `text-walnut` etc.).

| Token | Folosire |
|---|---|
| `background` / `foreground` | fundalul paginii (ivorie) / textul principal (espresso) |
| `surface` | suprafata cardurilor, panourilor, header-ului. Singurul token pentru "card" in cod (`bg-card` e interzis de lint; `card` exista doar pentru contractul shadcn din `components.json`) |
| `surface-2` | suprafata secundara: tile-uri in interiorul cardurilor, note, fundal de antet de card |
| `surface-3` | placeholder de incarcare (`Skeleton`), hover usor |
| `border` / `border-2` | chenar de card / chenar de control si pastila |
| `ink-2` | text secundar pe fundal deschis (nav admin) |
| `muted` / `muted-foreground` / `muted-2` | text atenuat (descrieri, etichete) / text si icoane foarte discrete |
| `walnut` / `walnut-deep` / `walnut-soft` | accentul de brand (nuc): butoane principale, link-uri, chip activ |
| `sage` / `sage-soft` / `sage-ink` | succes, "confirmat", rol activ: puncte, bare, iconite / fond slab / **cuvinte** |
| `amber` / `amber-soft` | atentie, "in asteptare", avertizari: puncte, bare, iconite / fond slab. Cuvintele sunt `brass-ink` |
| `brass` / `brass-2` / `brass-ink` | detalii premium (kicker, stele) / **cuvinte** in alama sau de atentie |
| `field` | marginea unui camp (`Input`, `Select`, `Textarea`): se vede (3.1:1 pe card), spre deosebire de `border-2` |
| `crimson` / `crimson-soft` | eroare, pericol, necitit |
| `info` / `info-soft` | informativ (oferta trimisa, PUBLISHED) |
| `on-walnut` | text pe fundal nuc (initialele din `Avatar`) |
| `tier-platinum-*`, `tier-gold-*`, `tier-silver-*` (`from`, `to`, `fg`) | panglicile `TierBadge` (gradient + text) |

**Cuvintele nu se scriu niciodata in `amber`, `sage`, `brass` sau `muted-2`** (2.6 - 4.1:1). Treptele pentru text
trec toate de 4.5:1: `sage-ink` (5.0 - 6.2), `brass-ink` (4.6 - 5.5), `muted-foreground` (4.6 - 5.8), pe ivoriu, pe card si pe
fondurile lor slabe. Pe `walnut-soft` se scrie cu `walnut-deep` sau `ink-2`.

Modul intunecat (`.dark`) nu redefineste `on-walnut` si `tier-*` (aspect identic in ambele moduri).

## 2. Raze

| Element | Clasa |
|---|---|
| card (`Card`, `CardSection`, `EmptyState` cu chenar) | `rounded-xl` (14px) |
| tile in interiorul unui card | `rounded-lg` (8px, `--radius`) |
| control (buton, input, item de meniu) | `rounded-md` |
| pastila (badge, chip, avatar) | `rounded-full` |

## 2b. Adancime (paginile clientului si cele publice, 2026-12-28)

Patru trepte, toate cu umbre calde; niciun chenar in alt chenar (in interiorul unui card: adancitura sau o linie subtire).

| Treapta | Clasa | Unde |
|---|---|---|
| adancitura | `<Card tone="well">` = `bg-surface-2 shadow-well`, fara chenar | note, citate, scena unei poze, optiunea aleasa |
| 1 hartie | `<Card>` = `border border-border bg-surface shadow-sm` | randuri, liste, date, formulare |
| 2 ridicat | `<Card tone="raised">`, `PictureCard` = `shadow`, fara chenar | cardurile cu poza si UN singur card principal pe pagina |
| 3 plutitor | `shadow-lg` pe `bg-surface` | hartia de peste o poza, meniu, foaie, fereastra |

`shadow-md` nu e al nostru (umbra rece din Tailwind). La mouse, un card pe care se poate apasa primeste `lift-card`: se ridica
2px, iar poza din el (`lift-photo`) creste cu 3%. La deget nu se intampla nimic.

## 3. Scala tipografica

Regula: **mono doar pentru date** (ID, sume, statusuri), iar pe paginile clientului deloc: sumele, datele si contoarele sunt
in DM Sans cu `tabular-nums`. Etichetele sunt sans spatiat (`.label`).
Nu se folosesc marimi arbitrare `text-[..px]` (regula ESLint). Numele de clase personalizate nu au
prefix `h-` / `text-` (tailwind-merge le-ar confunda cu height / culoare).

| Rol | Clasa | Marime |
|---|---|---|
| titlu de pagina (display) | `.page-title` | clamp(32px, 3.6vw, 50px), serif |
| propozitia de sub titlul paginii | `.page-lead` (o pune `PageHeader`) | 15px / 22px, cel mult 620px latime |
| titlu de sectiune pe paginile clientului | `.section-title` | 24px, 30px de la 640px, serif |
| titlu de sectiune in card | `.heading-section` | 20px, serif |
| titlu de card | `.heading-card` | 18px, serif |
| text lead (logo mic, mobile nav) | `text-lead` | 15px / 22px |
| text de baza | `text-sm` | 14px |
| text UI compact (nav, tabel) | `text-ui` | 13px / 18px |
| text secundar | `text-xs` | 12px |
| meta (ore, contoare) | `text-meta` | 11px / 16px |
| micro (badge, antet de tabel, cifra de pas) | `text-micro` | 10px / 15px |
| eticheta (sans, uppercase spatiat) | `.label` | 11px |
| kicker (deasupra titlului) | `.kicker` | 10.5px, alama |
| text meta atenuat | `.meta-text` | 11px, `muted-foreground` |
| date in font mono | `.data-mono` | 12px, cifre tabulare |

`cn()` (din `@/lib/utils`) foloseste `extendTailwindMerge` cu `micro/meta/ui/lead`, altfel
`cn('text-meta', 'text-muted-foreground')` ar sterge tacit marimea (testat in `lib/utils.test.ts`).

## 4. Primitive (`apps/frontend/src/components/ui/`)

| Primitiva | Cand se foloseste |
|---|---|
| `Card`, `CardHeader`, `CardTitle`, `CardDescription`, `CardBody`, `CardFooter` | orice container de suprafata; `tone` = default / raised / well / muted / dashed / amber / crimson / sage / info; `asChild` + `interactive` pentru link-card |
| `CardSection` | card cu titlu (`aria-labelledby`), actiuni in antet si corp in coloana; inlocuieste functiile locale `Section` |
| `EmptyState` | gol, eroare sau blocaj; `variant` card / dashed / plain, `tone` neutral / warning / error; `picture` = o poza 3:2 in locul iconitei |
| `Skeleton`, `SkeletonText/Card/StatGrid/List/Table/Page`, `LoadingRegion` | incarcare; textul "Se incarca..." exista doar `sr-only` |
| `QueryState`, `LoadError` | skeleton cat timp se incarca; dupa 15 s (`LOADING_TIMEOUT_MS`) sau la eroare -> "Reincearca" |
| `PageHeader` | un singur `h1` per pagina, cu back-link, subtitlu, actiuni si meta |
| `FilterChips` | filtre ca pastile: grup etichetat, `aria-pressed`, single / multiple / `allowDeselect`; `scroll` = un singur rand pe telefon |
| `StatusPill` | starea unei cereri / oferte / firme pe paginile clientului: culoarea in punct, cuvintele in cerneala; una pe card. `Badge` ramane pentru firme si admin |
| `StepRail` | drumul unui formular: `ol` cu pasul curent marcat, pasii facuti sunt butoane |
| `Sheet` | foaie de jos pe telefon, fereastra de la 640px; antetul si butoanele raman pe loc |
| `Popover`, `DropdownMenu` | panouri ancorate (Radix): Escape, click in afara, focus; fara `animate-out` (vezi mai jos) |

### Pozele paginilor clientului (`components/media`, 2026-12-28)

| Piesa | Cand se foloseste |
|---|---|
| `RoomCover` | fata unei cereri: poza clientului, altfel imaginea redata a camerei, altfel poza din formular. Mai multe camere = una mare si celelalte mici in colt |
| `PictureHeader` | capul unei pagini („hartie peste poza”) sau cardul ei principal |
| `PictureCard` | cardul cu poza dintr-o lista; tot cardul e o singura legatura |
| `PhotoCollage` | pana la trei poze reale (lucrarile unei firme, coperta unei colectii) |
| `IdeaViewer` | o poza reala vazuta mare, cu glisare |
| `RenderPicture`, `SafeRender` | imaginile redate din motor (`public/renders`, scrise doar de `tools/render`) |
| `CtaBand` (`app/[locale]/_components`) | indemnul de la capatul unei pagini publice, unul pe pagina |

1. **Imaginile redate sunt ale noastre**: decorative (`alt=""`), niciodata printre lucrarile unei firme sau printre ideile reale.
2. **O singura poza cu `priority` pe pagina**, cea din primul ecran; niciodata `opacity-0` pe ea.
3. Pozele decupate din formular stau pe `.picture-ground` si se dau cu `mix-blend-multiply`.
4. Toate starile: `/ro/dev/client-kit` (doar in dev).

### Marimi care depind de ecran si de zona

`globals.css` tine sase variabile: `--control-lg` si `--control-icon` (butoanele `lg` si `icon`: 44px, tinta de atins),
`--touch-min` (`min-h-[var(--touch-min)]`: 44px sub 1024px), `--empty-x` (marginea laterala din `EmptyState` cu chenar), `--field-size` si `--field-leading` (16px pe telefon, altfel iPhone-ul
mareste pagina cand atingi un camp). In consola (`.adm-root`) si pe ecranele de cont (`.auth-backdrop`) toate, impreuna cu
`--field`, se intorc la valorile de dinainte, si in ferestrele deschise din ele. Un `h-*` dat de pagina castiga mereu.

### Consola de administrare are setul ei (2026-12-18, „Ivoriu”, `docs/07` D-E15-6)

Paginile din `app/[locale]/admin` NU folosesc primitivele de mai sus, ci componentele din `admin/_ui` (import din `../_ui`):
`PageHead`, `Card`, `Head`, `Badge`, `Tile`, `Pair`, `DataTable`, `Tags` / `MultiTags`, `SearchInput`, `FormField` + `TextInput` / `TextArea` / `SelectInput` / `SwitchInput` / `CheckField`, `Btn` / `BtnLink` / `IconBtn`, `AdminDialog` / `ConfirmDialog`, `ActionBar`, `Notice`, `Loading`, `LoadFailed`, `Empty`, `Pager`.

1. **Stilurile** stau in `admin/_styles`: `console.css` = prototipul aprobat, cu clasele prefixate `adm-`; `console-extra.css` = completari din aceleasi variabile. Niciun selector fara `.adm` / `adm-`, deci site-ul public nu e atins. Fonturile consolei (Source Serif 4, DM Sans) sunt locale, in `admin/_styles/fonts`.
2. **O pagina noua** incepe cu `PageHead` (titlu, o propozitie, actiunea principala in dreapta), apoi `adm-stack` (liste) sau `adm-col` (sectiuni). Fara clase Tailwind de culoare, marime sau spatiere in paginile consolei.
3. **Culoarea spune starea**, doar in `Badge`, `Tile` si `Notice`: portocaliu = asteapta o hotarare, verde = in regula, rosu = oprit / picat, albastru = informatie.
4. **Butoane**: unul principal (`primary`) pe zona; ce sterge, respinge sau inchide definitiv e `danger` si trece prin `ConfirmDialog`.
5. **Tabele**: coloanele au mereu nume text; sub 650 px fiecare rand devine o fisa, iar valoarea isi poarta numele coloanei.

### Zona firmei foloseste acelasi set (2026-12-19, `docs/07` D-E15-7)

Paginile firmei (`dashboard`, `marketplace`, `company`) urmeaza cele cinci reguli de mai sus, cu acelasi `admin/_ui`. In plus:

1. **Cadrul** vine din `_firm/firm-area.tsx` (in `layout.tsx`); cine nu e firma primeste cadrul obisnuit al site-ului.
2. **Ajutoarele firmei** sunt in `_firm`: `FirmSection` (card cu titlu si ancora), `FirmConfirm` (confirmare), `FirmLoading`, `BackLink`, `Meter`. Stilurile lor sunt in `_firm/firm.css`, tot cu prefixul `adm-`.
3. **Culoarea starii unei preluari** se ia din `claimTone` (`marketplace/_components/claim-tone.ts`), nu se alege in pagina.
4. **Componentele comune cu clientul** se pun in `adm-shared` sau `adm-embedded`; nu se rescriu pentru consola. Fara invelis, regulile consolei pentru `p`, `button` si `a` le schimba culoarea si chenarul.

Exit-animatiile Radix sunt omise intentionat: `Presence` asteapta `animationend`, iar in pane-ul de preview
animatiile ingheata; panourile se inchid instant.

Tipar de pagina:

```tsx
if (me.isPending || me.isError)
  return <QueryState pending onRetry={() => void me.refetch()} skeleton={<SkeletonPage variant="table" />} />;
```

## 5. Reguli de lint (`apps/frontend/.eslintrc.json`)

1. `text-[<numar>px]` este interzis (in literale si in template literals) -> foloseste scala de mai sus.
2. `bg-card` este interzis -> foloseste `bg-surface`.

Verificare: `echo "export const x = 'mt-1 text-[11px]';" | pnpm -F frontend exec eslint --stdin --stdin-filename src/probe.tsx`
trebuie sa iasa cu eroare `no-restricted-syntax`.

## 6. Indiciul de sesiune (header fara salt)

Backendul seteaza cookie-ul `mm_session` (httpOnly, `SameSite=Lax`, `path=/`) cu valoarea = rolul, la login /
refresh / schimbare de parola, si il sterge la logout / refresh esuat. `app/[locale]/layout.tsx` il citeste pe
server (`parseSessionHint`) si il da contextului `SessionHintProvider`; `useSessionRole()` il foloseste DOAR cat
`useMe` e pending. Nu este material de sesiune si nu se foloseste pentru autorizare (`GET /auth/me` il ignora).

## 7. Ramas pentru faza 2 (nemigrat in Sprint 75)

`components/studio/studio-page.tsx`, `_components/offer-card.tsx`, `_components/project-case-panel.tsx`,
`configurator3d-step.tsx`, `claim-lifecycle-panel.tsx`, `client-fulfillment.tsx`, `requests/[id]/offers/page.tsx`,
`requests/[id]/page.tsx` (`SectionHeading`), `inspiration/boards/page.tsx`, `partners/page.tsx`, `company/page.tsx`,
`(auth)/change-password/page.tsx`, `configurator-wizard.tsx`, `firm-rules-article.tsx` si restul configuratorului
si al Studio-ului (inclusiv hex-urile din `studio-page.tsx` si `tutorial.tsx`). Se migreaza pagina cu pagina, cu
aceleasi primitive.
