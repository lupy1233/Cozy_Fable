import { resultFromMessage } from './quoting-ai.client';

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
