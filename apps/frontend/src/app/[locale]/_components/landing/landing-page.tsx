import { SiteFooter } from '../site-footer';
import { SiteHeader } from '../site-header';
import { Faq } from './faq';
import { FirmsBlock } from './firms-block';
import { HeroMain } from './hero-main';
import { LandingBand } from './landing-band';
import { OffersBlock } from './offers-block';
import { RealFurniture } from './real-furniture';
import { Road } from './road';
import { RoomBlock } from './room-block';
import { RoomLinks } from './room-links';
import { SeeIt } from './see-it';
import { TrustBlock } from './trust-block';

// Prima pagina (docs/07, D-E16-1). Ordinea raspunde pe rand intrebarilor unui client:
// ce e asta si ce primesc (primul ecran, tabelul), e si pentru mine (casa), ce pot sa patesc (siguranta), cum merge (drumul),
// cum arata pe bune (fotografiile), cum vad mobila dinainte (3D), ce mai am de intrebat, apoi ultimul lui buton.
// Firmele au blocul lor la urma, pe singurul fond adanc, lipit de subsol. Blocurile isi aduc singure fondul si aerul.
// Pagina are ivoriul ei, plin, fara lumina din fondul general (globals.css).
export function LandingPage() {
  return (
    <RoomLinks className="flex min-h-screen flex-col bg-background">
      <SiteHeader />
      <main className="flex-1">
        <HeroMain />
        <OffersBlock />
        <RoomBlock />
        <TrustBlock />
        <Road />
        <RealFurniture />
        <SeeIt />
        <Faq />
        <LandingBand />
        <FirmsBlock />
      </main>
      <SiteFooter />
    </RoomLinks>
  );
}
