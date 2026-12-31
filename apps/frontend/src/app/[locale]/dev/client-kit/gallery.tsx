'use client';

import { ROOM_TYPES, type RoomType } from '@marketplace/shared';
import { Bookmark, Clock, Inbox, Mail, Minus, MoreHorizontal, Share2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState, type ReactNode } from 'react';
import { CtaBand } from '../../_components/cta-band';
import { IdeaViewer, ViewerTag } from '@/components/media/idea-viewer';
import { PhotoCollage } from '@/components/media/photo-collage';
import { PictureCard } from '@/components/media/picture-card';
import { PictureHeader } from '@/components/media/picture-header';
import { firstRender, renderUrl, SafeRender } from '@/components/media/render-picture';
import { PictureChip, RoomCover, roomRender } from '@/components/media/room-cover';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, type CardTone } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { Field } from '@/components/ui/field';
import { FilterChips } from '@/components/ui/filter-chips';
import { Input } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { LoadError } from '@/components/ui/query-state';
import { Select } from '@/components/ui/select';
import { Sheet, SheetBody, SheetClose, SheetContent, SheetFooter, SheetHeader } from '@/components/ui/sheet';
import { StatusPill, type StatusTone } from '@/components/ui/status-pill';
import { StepRail, type RailStep } from '@/components/ui/step-rail';
import { Textarea } from '@/components/ui/textarea';
import { INSPIRATION_PINS } from '@/lib/inspiration';
import { cn } from '@/lib/utils';

const PHOTOS = INSPIRATION_PINS.map((p) => p.img);
const BROKEN = '/renders/nu-exista.webp';
const sketch = firstRender('kitchen-sketch');
const MODEL = sketch ? renderUrl(sketch, 800) : null;
const SEVERAL: RoomType[] = ['BEDROOM', 'KITCHEN', 'DRESSING'];

function Part({ name, note, children, className }: { name: string; note?: string; children: ReactNode; className?: string }) {
  return (
    <section className="flex flex-col gap-4 border-t border-border-2 pt-6" data-part={name}>
      <div className="flex flex-wrap items-baseline gap-x-3">
        <h2 className="section-title">{name}</h2>
        {note && <p className="text-sm text-muted-foreground">{note}</p>}
      </div>
      <div className={cn('flex flex-col gap-4', className)}>{children}</div>
    </section>
  );
}

const TONES: [StatusTone, string][] = [
  ['turn', 'Ai 2 oferte de comparat'],
  ['waiting', 'Aștepți oferte'],
  ['good', 'În lucru'],
  ['problem', 'Dispută deschisă'],
  ['done', 'Încheiată'],
];

const STEPS = (now: number): RailStep[] =>
  ['Camere', 'Detalii camere', 'Livrare', 'Contact', 'Revizuire', 'Trimitere'].map((label, i) => ({
    key: label,
    label,
    state: i < now ? 'done' : i === now ? 'now' : 'next',
  }));

export function ClientKitGallery({ view, open }: { view?: string; open?: string }) {
  return (
    <div className="flex min-h-screen flex-col">
      {/* locul antetului: 60px, ca in aplicatie */}
      <div className="sticky top-0 z-40 flex h-[60px] items-center border-b border-border bg-surface/95 px-4 font-serif text-lg sm:px-6">Cozy Home</div>
      <main className="mx-auto w-full max-w-6xl flex-1 animate-pageIn px-4 py-8 sm:px-6">
        {view === 'home' ? <HomeLike /> : view === 'request' ? <RequestLike /> : view === 'offers' ? <OffersLike /> : view === 'empty' ? <EmptyLike /> : <Everything />}
      </main>
      <Windows open={open} />
    </div>
  );
}

// ferestrele, deschise din butoane sau din adresa (?open=viewer | sheet)
function Windows({ open }: { open?: string }) {
  const [viewer, setViewer] = useState<number | null>(open === 'viewer' ? 1 : null);
  const [sheet, setSheet] = useState(open === 'sheet');
  const t = useTranslations('Inspiration');
  const photos = [...INSPIRATION_PINS.map((p) => ({ id: p.id, title: t(`pins.${p.id}`), imageUrl: p.img })), { id: 'lipsa', title: 'O poză care nu se mai încarcă', imageUrl: BROKEN }];
  return (
    <>
      <div className="mx-auto flex w-full max-w-6xl flex-wrap gap-3 px-4 pb-12 sm:px-6">
        <Button variant="outline" size="lg" onClick={() => setViewer(0)}>
          Deschide poza mare
        </Button>
        <Button variant="outline" size="lg" onClick={() => setSheet(true)}>
          Deschide foaia
        </Button>
      </div>
      {viewer !== null && (
        <IdeaViewer
          photos={photos}
          index={viewer}
          onNavigate={setViewer}
          onClose={() => setViewer(null)}
          byline={() => (
            <>
              de <a className="font-medium text-walnut underline-offset-4 hover:underline" href="#firma">Firma A</a>
            </>
          )}
          facts={() => (
            <>
              <ViewerTag onClick={() => {}}>Bucătărie</ViewerTag>
              <ViewerTag onClick={() => {}}>Lemn natur</ViewerTag>
              <ViewerTag>MDF vopsit</ViewerTag>
            </>
          )}
          actions={() => (
            <>
              <Button variant="walnut" size="xl" className="w-full">
                <Bookmark aria-hidden /> Salvează ideea
              </Button>
              <Button size="lg" variant="outline" className="w-full">
                <Share2 aria-hidden /> Trimite linkul
              </Button>
            </>
          )}
          more={() => (
            <>
              <h3 className="mb-3 text-sm font-medium">Idei asemănătoare</h3>
              <div className="grid grid-cols-3 gap-2">
                {PHOTOS.slice(2, 5).map((url) => (
                  <PhotoCollage key={url} photos={[{ url, title: '' }]} className="aspect-square" />
                ))}
              </div>
            </>
          )}
        />
      )}
      <Sheet open={sheet} onOpenChange={setSheet}>
        <SheetContent>
          <SheetHeader title="Accepți oferta de la Firma A?" description="Firma primește datele tale de contact, iar celelalte oferte se închid." />
          <SheetBody>
            <ul className="flex flex-col divide-y divide-border">
              {['Bucătărie 3,40 x 2,60 m', 'Fronturi MDF vopsit', 'Blat de compozit', 'Sertare cu închidere lentă', 'Montaj inclus', 'Garanție 24 de luni', 'Termen: 6 săptămâni', 'Transport inclus'].map((line) => (
                <li key={line} className="py-3 text-sm">
                  {line}
                </li>
              ))}
            </ul>
            <label className="mt-4 block text-sm font-medium" htmlFor="kit-note">
              Mesaj pentru firmă
            </label>
            <Textarea id="kit-note" className="mt-1.5" placeholder="Opțional" />
          </SheetBody>
          <SheetFooter>
            <Button variant="walnut" size="xl" className="w-full sm:w-auto">
              Accept oferta
            </Button>
            <SheetClose asChild>
              <Button size="xl" variant="outline" className="w-full sm:w-auto">
                Mă mai gândesc
              </Button>
            </SheetClose>
          </SheetFooter>
        </SheetContent>
      </Sheet>
    </>
  );
}

const menu = (
  <button type="button" aria-label="Mai multe" className="grid size-11 place-items-center rounded-full bg-surface/90 shadow">
    <MoreHorizontal aria-hidden className="size-5" />
  </button>
);

function HomeLike() {
  return (
    <div className="flex flex-col gap-8">
      <PageHeader title="Bună, Ana" subtitle="Ai două oferte noi la bucătărie." />
      <PictureHeader
        variant="card"
        titleAs="h2"
        picture={<RoomCover roomTypes={['KITCHEN', 'HALLWAY']} size="hero" ratio="fill" priority sizes="(min-width: 1024px) 640px, 100vw" />}
        pill={<StatusPill tone="turn">E rândul tău</StatusPill>}
        title="Compară cele două oferte pentru bucătărie"
        subtitle="Bucătărie și hol, București. Ofertele sunt valabile până pe 14 ianuarie."
        actions={
          <>
            <Button variant="walnut" size="xl" className="w-full sm:w-auto">
              Vezi ofertele
            </Button>
            <a className="quiet-link text-sm" href="#cererea">
              Deschide cererea
            </a>
          </>
        }
      />
      <h2 className="section-title">Cererile tale</h2>
      <Grid />
      <CtaBand title="Ai și altă cameră în plan?" body="Descrie-o în câteva minute. Firmele îți răspund cu oferte pe care le poți compara." href="/requests/new" label="Începe o cerere" />
    </div>
  );
}

function Grid() {
  return (
    <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 lg:gap-5">
      <PictureCard as="li" href="/dev/client-kit" picture={<RoomCover roomTypes={['KITCHEN']} size="card" />} pill={<StatusPill tone="turn">Ai 2 oferte de comparat</StatusPill>} title="Bucătărie în L, bloc nou" line="București, trimisă pe 12 decembrie" menu={menu} />
      <PictureCard as="li" href="/dev/client-kit" picture={<RoomCover roomTypes={SEVERAL} size="card" />} pill={<StatusPill tone="waiting">Aștepți oferte</StatusPill>} title="Mobilier pentru tot apartamentul, cu un titlu mai lung decât un rând" line="Cluj-Napoca, trimisă pe 20 decembrie" />
      <PictureCard
        as="li"
        href="/dev/client-kit"
        picture={
          <RoomCover roomTypes={['LIVING']} size="card" photoUrl={PHOTOS[3]}>
            <PictureChip>Poza ta</PictureChip>
          </RoomCover>
        }
        pill={<StatusPill tone="good">În lucru</StatusPill>}
        title="Bibliotecă pe tot peretele"
        line="Brașov, livrare în 3 săptămâni"
        action={
          <Button variant="outline" size="lg" className="w-full">
            Scrie firmei
          </Button>
        }
      />
    </ul>
  );
}

function RequestLike() {
  return (
    <div className="flex flex-col gap-6">
      <PictureHeader
        variant="over"
        wide="card"
        back={{ href: '/requests', label: 'Cererile mele' }}
        picture={
          <RoomCover roomTypes={['LIVING', 'BEDROOM', 'OFFICE', 'BATHROOM']} size="hero" ratio="fill" priority sizes="(min-width: 1024px) 640px, 100vw">
            <PictureChip>Imagine de exemplu</PictureChip>
          </RoomCover>
        }
        pill={<StatusPill tone="waiting">Aștepți oferte</StatusPill>}
        title="Mobilier pentru living, dormitor, birou și baie"
        subtitle="Timișoara, trimisă pe 20 decembrie. Trei firme lucrează la ofertă."
        actions={
          <Button variant="walnut" size="xl" className="w-full sm:w-auto">
            Vezi cererea trimisă
          </Button>
        }
      />
      <Card padding="lg">
        <p className="text-sm text-muted-foreground">Restul paginii</p>
      </Card>
    </div>
  );
}

function OffersLike() {
  return (
    <div className="flex flex-col gap-6">
      <PictureHeader
        variant="over"
        back={{ href: '/requests', label: 'Înapoi la cerere' }}
        picture={<RoomCover roomTypes={['KITCHEN', 'DRESSING']} size="hero" ratio="fill" priority />}
        title="Compară ofertele"
        subtitle="Bucătărie și dressing, București. Două oferte, valabile până pe 14 ianuarie."
        actions={
          <Button variant="walnut" size="xl" className="w-full sm:w-auto">
            Compară pe rânduri
          </Button>
        }
        aside={
          <Card tone="well" padding="md" className="lg:mt-6">
            <p className="text-sm text-ink-2">Aici stă ce ajută la alegere: diferența de preț, termenele.</p>
          </Card>
        }
      />
      <Card padding="lg">
        <p className="text-sm text-muted-foreground">Restul paginii</p>
      </Card>
    </div>
  );
}

function EmptyLike() {
  return (
    <div className="flex flex-col gap-8">
      <PageHeader title="Mesaje" subtitle="Aici vorbești cu firmele care îți fac oferte." />
      <EmptyState
        variant="card"
        picture={<RoomCover roomTypes={['LIVING']} size="card" ratio="fill" sizes="320px" />}
        title="Încă nicio conversație"
        hint="După ce trimiți o cerere, firmele interesate îți pot scrie aici."
        action={<Button variant="walnut" size="lg">Începe o cerere</Button>}
      />
    </div>
  );
}

function Everything() {
  const rooms = useTranslations('Configurator.rooms.type');
  const [picked, setPicked] = useState<string>('all');
  const chosen = { value: picked, onChange: (v: string | null) => setPicked(v ?? 'all') };
  const chips = [
    { value: 'all', label: 'Toate', count: 7 },
    { value: 'turn', label: 'La rândul tău', count: 2 },
    { value: 'wait', label: 'În așteptare', count: 5 },
    { value: 'done', label: 'Încheiate', count: 0, dimmed: true },
    { value: 'off', label: 'Indisponibilă', disabled: true },
  ];
  return (
    <div className="flex flex-col gap-12">
      <PageHeader
        back={{ href: '/requests', label: 'Cererile mele' }}
        title="Piesele paginilor clientului"
        subtitle="Fiecare piesă, în fiecare stare. Propoziția de sub titlu are cel mult 620 px lățime, ca să se citească ușor și pe un ecran lat."
        actions={<Button variant="walnut" size="lg">Cerere nouă</Button>}
      />

      <Part name="Cuvinte și culori">
        <div className="grid gap-4 sm:grid-cols-2">
          {(['bg-background', 'bg-surface', 'bg-walnut-soft', 'bg-sage-soft', 'bg-amber-soft', 'bg-surface-2'] as const).map((bg) => (
            <div key={bg} className={cn('rounded-xl p-5', bg)}>
              <p className="text-sm font-medium">{bg}</p>
              <p className="text-ui text-ink-2">Cerneală 2, textul curent</p>
              <p className="text-ui text-muted-foreground">Gri, rândul al doilea</p>
              <p className="text-ui text-sage-ink">Salvie închisă, confirmare</p>
              {/* pe nuc deschis alama inchisa are doar 4.4:1, deci acolo se scrie cu nuc inchis */}
              {bg !== 'bg-walnut-soft' && <p className="text-ui text-brass-ink">Alamă închisă, de reținut</p>}
              <p className={cn('text-ui', bg === 'bg-walnut-soft' ? 'text-walnut-deep' : 'text-walnut')}>Nuc, o legătură</p>
            </div>
          ))}
        </div>
      </Part>

      <Part name="Card" note="patru trepte de adâncime, plus tonurile">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {(['default', 'raised', 'well', 'muted', 'dashed', 'amber', 'sage', 'crimson'] as CardTone[]).map((tone) => (
            <Card key={tone} tone={tone}>
              <p className="heading-card">{tone}</p>
              <p className="mt-1 text-sm text-ink-2">Un rând de text.</p>
            </Card>
          ))}
        </div>
      </Part>

      <Part name="Button">
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="walnut" size="xl">
            Principal, 48
          </Button>
          <Button variant="walnut" size="lg">
            Obișnuit, 44
          </Button>
          <Button variant="walnut">Implicit, 36</Button>
          <Button variant="walnut" size="sm">
            Mic, 32
          </Button>
          <Button size="icon" variant="outline" aria-label="Mai multe">
            <MoreHorizontal aria-hidden />
          </Button>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button size="lg" variant="outline">
            Contur
          </Button>
          <Button size="lg" variant="secondary">
            Secundar
          </Button>
          <Button size="lg" variant="ghost">
            Discret
          </Button>
          <Button size="lg" variant="destructive">
            Șterge
          </Button>
          <Button size="lg" disabled>
            Oprit
          </Button>
          <a className="quiet-link text-sm" href="#x">
            Legătură liniștită
          </a>
        </div>
        <div className="walnut-ground rounded-xl p-6">
          <Button size="xl" variant="onWalnut">
            Pe nuc
          </Button>
        </div>
      </Part>

      <Part name="Câmpuri" note="16 px pe telefon, margine vizibilă">
        <div className="grid gap-4 rounded-xl bg-surface p-5 shadow sm:grid-cols-2">
          <Field label="Oraș" hint="Firmele văd doar orașul.">
            <Input className="h-12 sm:h-11" placeholder="ex. București" />
          </Field>
          <Field label="Oraș, completat">
            <Input className="h-12 sm:h-11" defaultValue="Cluj-Napoca" />
          </Field>
          <Field label="Telefon, cu eroare" error="Scrie un număr cu 10 cifre.">
            <Input className="h-12 sm:h-11" aria-invalid defaultValue="0700" />
          </Field>
          <Field label="Oprit">
            <Input className="h-12 sm:h-11" disabled defaultValue="Nu se schimbă" />
          </Field>
          <Field label="Termen">
            <Select className="h-12 sm:h-11" defaultValue="a">
              <option value="a">În 2 luni</option>
            </Select>
          </Field>
          <Field label="Mesaj">
            <Textarea placeholder="Scrie firmei" />
          </Field>
        </div>
      </Part>

      <Part name="StatusPill" note="o pastilă pe card; Badge rămâne pentru firme">
        <div className="flex flex-wrap items-center gap-2.5 rounded-xl bg-surface p-5 shadow">
          {TONES.map(([tone, label]) => (
            <StatusPill key={tone} tone={tone}>
              {label}
            </StatusPill>
          ))}
          <StatusPill tone="turn" icon={<Clock aria-hidden />}>
            Expiră mâine
          </StatusPill>
          <StatusPill tone="done" icon={<Minus aria-hidden />}>
            Anulată
          </StatusPill>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          {TONES.map(([tone, label]) => (
            <StatusPill key={tone} tone={tone} onPage>
              {label}
            </StatusPill>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          {(['muted', 'walnut', 'sage', 'amber', 'crimson', 'info'] as const).map((tone) => (
            <Badge key={tone} tone={tone}>
              Badge {tone}
            </Badge>
          ))}
        </div>
      </Part>

      <Part name="Alert">
        <Alert tone="amber">Oferta expiră mâine la ora 18:00.</Alert>
        <Alert tone="sage">Am trimis cererea ta.</Alert>
        <Alert tone="crimson">Nu am putut trimite. Încearcă din nou.</Alert>
        <Alert tone="info">Firmele văd doar orașul, nu și adresa.</Alert>
      </Part>

      <Part name="FilterChips" note="scroll: un singur rând pe telefon">
        <FilterChips label="Stări, un rând" scroll options={chips} {...chosen} />
        <FilterChips label="Stări, mai multe rânduri" options={chips} {...chosen} />
        <FilterChips label="Mici" size="sm" options={chips} {...chosen} />
      </Part>

      <Part name="StepRail" note="normal, apoi compact">
        <StepRail label="Pașii cererii" steps={STEPS(2)} onSelect={() => {}} selectLabel={(l) => `Înapoi la ${l}`} position="Faza 3 din 6" />
        <StepRail label="Pașii cererii, compact" steps={STEPS(3)} onSelect={() => {}} selectLabel={(l) => `Înapoi la ${l}`} position="Faza 4 din 6" compact />
      </Part>

      <Part name="RoomCover" note="imagine redată, poza clientului, poza din formular, poză care nu se încarcă, mai multe camere">
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <Shot label="imagine redată">
            <RoomCover roomTypes={['KITCHEN']} size="card" />
          </Shot>
          <Shot label="poza clientului">
            <RoomCover roomTypes={['BEDROOM']} size="card" photoUrl={PHOTOS[4]} alt="Dormitor cu verde petrol" />
          </Shot>
          <Shot label="poza din formular">
            <RoomCover roomTypes={['KITCHEN']} size="card" source="form" />
          </Shot>
          <Shot label="poză ruptă, rămâne camera">
            <RoomCover roomTypes={['LIVING']} size="card" photoUrl={BROKEN} />
          </Shot>
          <Shot label="două camere">
            <RoomCover roomTypes={['KITCHEN', 'DRESSING']} size="card" />
          </Shot>
          <Shot label="trei camere">
            <RoomCover roomTypes={SEVERAL} size="card" />
          </Shot>
          <Shot label="cinci camere, cu etichetă">
            <RoomCover roomTypes={['OFFICE', 'BATHROOM', 'LIVING', 'BEDROOM', 'PIECE_SOFA']} size="card">
              <PictureChip>Exemplu</PictureChip>
            </RoomCover>
          </Shot>
          <Shot label="modelul 3D, întreg">
            <RoomCover roomTypes={['KITCHEN', 'PIECE_BOOKCASE']} size="card" photoUrl={MODEL} photoFit="contain" photoRoom="PIECE_BOOKCASE">
              <PictureChip>Modelul tău 3D</PictureChip>
            </RoomCover>
          </Shot>
        </div>
        <div className="flex flex-wrap gap-3">
          {(['KITCHEN', 'LIVING', 'BEDROOM', 'PIECE_DESK', 'BATHROOM'] as RoomType[]).map((r) => (
            <RoomCover key={r} roomTypes={[r]} size="thumb" />
          ))}
          <RoomCover roomTypes={SEVERAL} size="thumb" className="size-24" />
        </div>
        <RoomCover roomTypes={SEVERAL} size="hero" ratio="16/9">
          <PictureChip>Imagine de exemplu</PictureChip>
        </RoomCover>
      </Part>

      <Part name="Toate camerele" note="pozele din formular">
        <div className="grid grid-cols-3 gap-3 sm:grid-cols-5 lg:grid-cols-7">
          {ROOM_TYPES.map((r) => (
            <Shot key={r} label={`${rooms(r)}${roomRender(r) ? ' (are și imagine redată)' : ''}`}>
              <RoomCover roomTypes={[r]} size="card" source="form" sizes="160px" />
            </Shot>
          ))}
        </div>
      </Part>

      <Part name="PictureHeader, card">
        <PictureHeader
          variant="card"
          titleAs="h2"
          picture={<RoomCover roomTypes={['BATHROOM']} size="hero" ratio="fill" sizes="(min-width: 1024px) 640px, 100vw" />}
          pill={<StatusPill tone="good">În lucru</StatusPill>}
          title="Baia ta e în producție"
          subtitle="Firma a trecut lucrarea la montaj. Livrarea e programată peste două săptămâni."
          actions={<Button variant="walnut" size="xl">Vezi stadiul</Button>}
        />
      </Part>

      <Part name="PictureCard">
        <Grid />
      </Part>

      <Part name="PhotoCollage" note="una, două, trei, una ruptă, niciuna">
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
          {[1, 2, 3].map((n) => (
            <PhotoCollage key={n} photos={PHOTOS.slice(2, 2 + n).map((url) => ({ url, title: 'Lucrare' }))} />
          ))}
          <PhotoCollage photos={[BROKEN, PHOTOS[5], PHOTOS[6]].map((url) => ({ url, title: 'Lucrare' }))} />
          <PhotoCollage photos={[{ url: null, title: 'Lucrare' }]} fallback={<div className="grid aspect-[3/2] w-full place-items-center rounded-lg bg-walnut-soft font-serif text-3xl text-walnut-deep">F</div>} />
        </div>
      </Part>

      <Part name="SafeRender" note="prima imagine publicată din listă; dacă nu e niciuna, ce dai tu">
        <div className="grid gap-4 sm:grid-cols-2">
          <SafeRender name={['nu-exista-inca', 'kitchen-exploded']} alt="" sizes="(max-width: 639px) 100vw, 540px" className="rounded-xl" />
          <SafeRender name="nu-exista-inca" alt="" sizes="100vw" fallback={<RoomCover roomTypes={['LIVING']} size="card" ratio="3/2" />} />
        </div>
      </Part>

      <Part name="EmptyState și LoadError">
        <EmptyState
          variant="card"
          picture={<RoomCover roomTypes={['DRESSING']} size="card" ratio="fill" sizes="320px" />}
          title="Nicio cerere încă"
          hint="Descrie camera, iar firmele îți răspund cu oferte."
          action={<Button variant="walnut" size="lg">Începe o cerere</Button>}
        />
        <div className="grid gap-4 lg:grid-cols-3">
          <EmptyState variant="card" icon={Inbox} title="Fără poză" hint="Un rând care spune ce urmează." />
          <EmptyState variant="dashed" icon={Mail} title="Cu chenar punctat" hint="Un rând care spune ce urmează." />
          <LoadError onRetry={() => {}} />
        </div>
      </Part>

      <Part name="CtaBand">
        <CtaBand title="Ai o cameră de mobilat?" body="Descrie-o în câteva minute. Firmele îți răspund cu oferte pe care le poți compara." href="/requests/new" label="Începe o cerere" />
        <CtaBand
          title="Ai o cameră de mobilat?"
          body="Descrie-o în câteva minute. Firmele îți răspund cu oferte pe care le poți compara."
          href="/requests/new"
          label="Începe o cerere"
          picture={<RoomCover roomTypes={['KITCHEN']} size="hero" ratio="fill" />}
        />
      </Part>
    </div>
  );
}

function Shot({ label, children }: { label: string; children: ReactNode }) {
  return (
    <figure className="flex min-w-0 flex-col gap-1.5">
      {children}
      <figcaption className="text-xs text-muted-foreground">{label}</figcaption>
    </figure>
  );
}
