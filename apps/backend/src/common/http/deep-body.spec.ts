import { BadRequestException, Body, Controller, Post } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import type { AddressInfo } from 'net';
import { AllExceptionsFilter } from '../filters/all-exceptions.filter';
import { refuseDeepBody } from './deep-body';

@Controller('eco')
class EchoController {
  @Post()
  echo(@Body() body: unknown) {
    return { primit: JSON.stringify(body).length };
  }
}

const nested = (levels: number): string => '{"a":'.repeat(levels) + '1' + '}'.repeat(levels);

describe('refuseDeepBody', () => {
  let app: NestExpressApplication, url: string;
  beforeAll(async () => {
    const module = await Test.createTestingModule({ controllers: [EchoController] }).compile();
    app = module.createNestApplication<NestExpressApplication>({ logger: false, rawBody: true });
    // aceeasi ordine ca in main.ts
    app.useBodyParser('json', { limit: '1mb' });
    app.use(refuseDeepBody);
    app.useGlobalFilters(new AllExceptionsFilter());
    await app.listen(0, '127.0.0.1');
    url = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}/eco`;
  });
  afterAll(() => app.close());
  const send = async (body: string) => {
    const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body });
    return { status: res.status, body: (await res.json()) as { primit?: number; error?: { code: string } } };
  };

  it('mii de niveluri, la orice adancime: 400 VALIDATION_ERROR, nu 500', async () => {
    for (const levels of [101, 1_800, 10_000, 100_000]) {
      const { status, body } = await send(nested(levels));
      expect([levels, status, body.error?.code]).toEqual([levels, 400, 'VALIDATION_ERROR']);
    }
  });

  it('cererile obisnuite trec neatinse, si cele fara corp', async () => {
    expect(await send(nested(100))).toEqual({ status: 201, body: { primit: nested(100).length } });
    expect((await send(JSON.stringify({ corpuri: Array.from({ length: 2_000 }, (_, i) => ({ id: i, optiuni: { soclu: 'plinta' } })) }))).status).toBe(201);
    const next = jest.fn();
    refuseDeepBody({ body: undefined } as never, {} as never, next);
    expect(next).toHaveBeenCalledWith(undefined);
    refuseDeepBody({ body: JSON.parse(nested(101)) } as never, {} as never, next);
    expect(next).toHaveBeenLastCalledWith(expect.any(BadRequestException));
  });
});
