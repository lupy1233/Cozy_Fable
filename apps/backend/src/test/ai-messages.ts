import { ConfigService } from '@nestjs/config';
import { SettingsService } from '../common/settings/settings.service';
import type { PrismaService } from '../infra/prisma/prisma.service';
import { AiMessagesService } from '../modules/ai-messages/ai-messages.service';
import { EntitlementsService } from '../modules/entitlements/entitlements.service';

/** AiMessagesService real pe un PrismaService de test, cu cheia AI pusa sau nu */
export const aiMessagesFor = (prisma: PrismaService, opts: { aiKey?: boolean } = {}): AiMessagesService =>
  new AiMessagesService(prisma, new SettingsService(prisma), new EntitlementsService(prisma), { get: () => (opts.aiKey === false ? undefined : 'test-key') } as unknown as ConfigService);
