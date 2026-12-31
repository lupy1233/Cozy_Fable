import type { ConfigService } from '@nestjs/config';
import { readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { AnthropicQuotingAiClient, QUOTING_AI_DEADLINE_MS, resultFromMessage } from './quoting-ai.client';

// OR-5 (revizia): raspunsul final al stream-ului, si dupa un fallback de pe server in mijlocul raspunsului. Date inventate.
describe('OR-5: raspunsul lui Claude din mesajul final', () => {
  it('un singur bloc text: JSON-ul lui, tokenii de pe mesaj', () => {
    const r = resultFromMessage({ content: [{ type: 'thinking' }, { type: 'text', text: '{"a":1}' }], stop_reason: 'end_turn', model: 'claude-opus-5-5', usage: { input_tokens: 10, cache_read_input_tokens: 5, output_tokens: 7 } });
    expect(r).toEqual({ json: '{"a":1}', stopReason: 'end_turn', model: 'claude-opus-5-5', inputTokens: 15, outputTokens: 7 });
  });

  it('refuz in mijlocul raspunsului + fallback: bucata scrisa si continuarea se lipesc; tokenii tuturor incercarilor', () => {
    const r = resultFromMessage({
      content: [{ type: 'text', text: '{"descriereGenerala":"Bucat' }, { type: 'fallback' }, { type: 'text', text: 'arie","camere":[]}' }],
      stop_reason: 'end_turn',
      model: 'claude-opus-4-8',
      usage: { input_tokens: 100, output_tokens: 40, iterations: [{ input_tokens: 1000, output_tokens: 20 }, { input_tokens: 1100, output_tokens: 40 }] },
    });
    expect(JSON.parse(r.json!)).toEqual({ descriereGenerala: 'Bucatarie', camere: [] });
    expect([r.model, r.inputTokens, r.outputTokens]).toEqual(['claude-opus-4-8', 2100, 60]);
  });

  it('refuz inainte de orice iesire: fara text → json null', () => {
    expect(resultFromMessage({ content: [], stop_reason: 'refusal', model: 'claude-opus-5-5', usage: { input_tokens: 10, output_tokens: 0 } }).json).toBeNull();
  });
});

// D-OR-41: un raspuns venit dupa ce site-ul a taiat cererea ar costa firma mesaje cumparate, fara sa-l mai vada
describe('limita de timp a unui apel', () => {
  let server: Server;
  let calls = 0;
  const before = process.env.ANTHROPIC_BASE_URL;
  beforeAll(async () => {
    // un server local care incepe raspunsul si nu-l mai termina
    server = createServer((req, res) => {
      calls++;
      req.resume();
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.write(`event: message_start\ndata: ${JSON.stringify({ type: 'message_start', message: { id: 'm', type: 'message', role: 'assistant', model: 'claude-opus-5-5', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } })}\n\n`);
      const beat = setInterval(() => res.write('event: ping\ndata: {"type":"ping"}\n\n'), 20);
      res.on('close', () => clearInterval(beat));
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(async () => {
    if (before === undefined) delete process.env.ANTHROPIC_BASE_URL;
    else process.env.ANTHROPIC_BASE_URL = before;
    server.closeAllConnections();
    await new Promise((done) => server.close(done));
  });

  it('un raspuns inceput, dar neterminat la timp, se opreste cu TIMEOUT, fara alta incercare', async () => {
    class Hurried extends AnthropicQuotingAiClient {
      protected override deadlineMs = 250;
    }
    const client = new Hurried({ get: () => 'test-key' } as unknown as ConfigService);
    const started = Date.now();
    await expect(client.call({ model: 'claude-opus-5-5', system: 's', text: 't', images: [], schema: { type: 'object' } })).rejects.toMatchObject({ reason: 'TIMEOUT' });
    expect(Date.now() - started).toBeLessThan(3000);
    expect(calls).toBe(1);
  });

  it('limita lasa timp pentru poze si pentru calcul inainte ca site-ul sa taie cererea', () => {
    const config = readFileSync(path.join(__dirname, '../../../../../frontend/next.config.mjs'), 'utf8');
    const proxyMs = Number(/proxyTimeout: ([\d_]+)/.exec(config)?.[1].replace(/_/g, ''));
    expect(proxyMs - QUOTING_AI_DEADLINE_MS).toBeGreaterThanOrEqual(40_000);
  });
});
