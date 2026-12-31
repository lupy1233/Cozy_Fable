import { Module } from '@nestjs/common';
import { EntitlementsModule } from '../entitlements/entitlements.module';
import { AiMessagesService } from './ai-messages.service';

// D-OR-41: soldul de mesaje AI cumparate. Modul mic (baza, setarile si abonamentul), ca sa-l poata importa si facturarea (livreaza
// la confirmarea platii), si Ofertarea (scade la folosire), fara dependente in cerc.
@Module({
  imports: [EntitlementsModule],
  providers: [AiMessagesService],
  exports: [AiMessagesService],
})
export class AiMessagesModule {}
