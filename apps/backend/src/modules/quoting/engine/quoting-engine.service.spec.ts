import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { resolveCatalog, sampleKitchenL } from '@marketplace/pricing';
import { computeDraft } from '@marketplace/pricing/dist/compute/draft-compute';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { validateConfig } from '../../../config/config.schema';
import { QuotingEngineService } from './quoting-engine.service';

/* PR-1: providerul real, prin ConfigModule cu validarea de la pornire (specurile de integrare il inlocuiesc cu
   testEngineService): setarile QUOTING_ENGINE_* ajung din configuratie in piscina, iar un calcul mic trece prin worker. */
jest.setTimeout(60_000);

const required = {
  NODE_ENV: 'test',
  FRONTEND_ORIGIN: 'http://localhost:3000',
  DATABASE_URL: 'postgresql://user:pass@localhost:5432/app',
  REDIS_HOST: 'localhost',
  REDIS_PORT: '6379',
  S3_ENDPOINT: 'http://localhost:9000',
  S3_ACCESS_KEY: 'access',
  S3_SECRET_KEY: 'secret',
  S3_BUCKET: 'uploads',
  S3_REGION: 'us-east-1',
  SMTP_HOST: 'localhost',
  SMTP_PORT: '1025',
  MAIL_FROM: 'no-reply@example.com',
  JWT_ACCESS_SECRET: 'access-secret-long-enough',
  JWT_REFRESH_SECRET: 'refresh-secret-long-enough',
  IP_HASH_SALT: 'hash-salt',
};

describe('QuotingEngineService prin ConfigModule (PR-1)', () => {
  it('citeste setarile validate la pornire si calculeaza prin worker acelasi pret ca in proces', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          // doar valorile testului, nu mediul procesului
          validate: () => validateConfig({ ...required, QUOTING_ENGINE_WORKERS: '1', QUOTING_ENGINE_TIMEOUT_MS: '20000', QUOTING_ENGINE_QUEUE_MAX: '' }),
        }),
      ],
      providers: [QuotingEngineService],
    }).compile();
    const svc = moduleRef.get(QuotingEngineService);
    try {
      expect(svc.pool.settings).toMatchObject({ workers: 1, timeoutMs: 20_000, queueMax: 16, perKeyMax: 8, maxHeapMb: 512 });
      const catalog = JSON.parse(readFileSync(join(__dirname, '../../../../../../packages/pricing/test/fixtures/catalog.snapshot.json'), 'utf8'));
      const eng = { catalog, resolved: resolveCatalog(catalog, { recipeSet: 'v2' }), warnings: [] as string[] };
      const draft = sampleKitchenL();
      const viaPool = await svc.price(draft as never, eng as never, '2026-07-22', 'firma-test');
      const inline = computeDraft({ kind: 'price', draft, eng, today: '2026-07-22' } as never);
      expect(JSON.stringify(viaPool)).toBe(JSON.stringify(inline));
    } finally {
      await moduleRef.close();
    }
  });
});
