import type { ConfigService } from '@nestjs/config';

/** cheia AI a platformei e pusa pe server? Un singur raspuns pentru clientul Claude si pentru vanzarea pachetelor (D-OR-41) */
export const aiKeyConfigured = (config: Pick<ConfigService, 'get'>): boolean => !!config.get<string>('ANTHROPIC_API_KEY');
