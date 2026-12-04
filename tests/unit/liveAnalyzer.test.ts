import { describe, expect, it, vi } from 'vitest';
import { analyzeLive } from '../../src/adapters/liveAnalyzer';
import { checkDraft, clientMessage, initialWorkspace } from '../../src/workflow';
import { handleAnalyze } from '../../api/analyze';

const base = initialWorkspace.current;
const meta = { model: 'gemini-2.5-flash', latencyMs: 812, tokens: 640, finishReason: 'STOP' };

const familyTexts = {
  poster: 'Будущее начинается с любопытства',
  teaser: 'Место встречи тех, кому интересно будущее',
  landing: 'Откройте технологии всей семьёй',
  telegram: 'Приходите всей семьёй на фестиваль технологий.',
};

function serverReturns(reply: unknown, status = 200) {
  const body = status === 200
    ? { raw: typeof reply === 'string' ? reply : JSON.stringify(reply), meta }
    : reply;
  return vi.fn(async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
}

const steps = (result: { trace: { step: string; ok: boolean }[] }) =>
  result.trace.map(({ step, ok }) => `${step}:${ok ? 'ok' : 'fail'}`);

describe('live analyzer', () => {
  it('accepts a valid grounded reply and marks the draft as live', async () => {
    const result = await analyzeLive(clientMessage, base, serverReturns({
      operations: [
        { kind: 'date', date: '2026-12-19', quote: 'с 12 на 19 декабря' },
        { kind: 'add-audience', audience: 'families', quote: 'добавьте семейную аудиторию' },
      ],
      texts: familyTexts,
      questions: [],
    }));
    expect(result).toMatchObject({
      status: 'ready', live: true,
      draft: { source: 'live', date: '2026-12-19', addFamilies: true, useTexts: true },
    });
    expect(steps(result)).toEqual(['model:ok', 'zod:ok', 'quotes:ok', 'date:ok', 'promises:ok']);
    if (result.status === 'ready') expect(checkDraft(base, result.draft)).toEqual([]);
  });

  it('falls back to the local parser when the reply is not JSON', async () => {
    const result = await analyzeLive(clientMessage, base, serverReturns('Конечно! Вот операции: ...'));
    expect(result).toMatchObject({ status: 'ready', live: false, draft: { source: 'demo' } });
    expect(steps(result)).toEqual(['model:ok', 'zod:fail', 'fallback:fail', 'promises:ok']);
    expect(result.raw).toContain('Конечно');
  });

  it('falls back when the reply breaks the contract', async () => {
    const result = await analyzeLive(clientMessage, base, serverReturns({
      operations: [{ kind: 'cancel-event', quote: 'Переносим' }], questions: [],
    }));
    expect(result.live).toBe(false);
    expect(result.trace.find((step) => step.step === 'zod')).toMatchObject({ ok: false });
  });

  it('rejects an operation that quotes text the client never wrote', async () => {
    const result = await analyzeLive('Добавьте семейную аудиторию.', base, serverReturns({
      operations: [
        { kind: 'add-audience', audience: 'families', quote: 'добавьте семейную аудиторию' },
        { kind: 'date', date: '2026-12-19', quote: 'переносим на 19 декабря' },
      ],
      questions: [],
    }));
    expect(result.live).toBe(false);
    expect(result.trace).toContainEqual(expect.objectContaining({
      step: 'quotes', ok: false, detail: 'нет в реплике: «переносим на 19 декабря»',
    }));
    // Локальный разбор берёт только то, что есть в тексте: семьи без переноса даты
    expect(result).toMatchObject({ status: 'ready', draft: { date: null, addFamilies: true } });
  });

  it('asks a question when the date is not in the message', async () => {
    const result = await analyzeLive('Переносим на неделю позже.', base, serverReturns({
      operations: [{ kind: 'date', date: '2026-12-19', quote: 'Переносим на неделю позже' }],
      questions: [],
    }));
    expect(result).toMatchObject({ status: 'question', code: 'date-not-grounded', live: true });
    expect(result.trace.at(-1)).toMatchObject({ step: 'date', ok: false, detail: '2026-12-19 не найдена в тексте' });
  });

  it('does not accept the current date as the new one even though it is quoted', async () => {
    const result = await analyzeLive(clientMessage, base, serverReturns({
      operations: [{ kind: 'date', date: '2026-12-12', quote: 'с 12 на 19 декабря' }],
      questions: [],
    }));
    expect(result).toMatchObject({ status: 'question', code: 'date-not-grounded' });
    expect(result.trace.at(-1)?.detail).toMatch(/текущая дата события/);
  });

  it('passes a model question to the human instead of guessing', async () => {
    const result = await analyzeLive('Переносим на 19-е или 20-е, ещё уточним.', base, serverReturns({
      operations: [], questions: ['Какой день выбрать: 19 или 20 декабря?'],
    }));
    expect(result).toMatchObject({ status: 'question', message: 'Какой день выбрать: 19 или 20 декабря?' });
  });

  it('flags a risky promise and blocks approval until a human resolves it', async () => {
    const result = await analyzeLive('Добавьте семейную аудиторию, детям вход бесплатный.', base, serverReturns({
      operations: [{ kind: 'add-audience', audience: 'families', quote: 'Добавьте семейную аудиторию' }],
      texts: { ...familyTexts, telegram: 'Приходите всей семьёй. Детям вход бесплатный.' },
      questions: [],
    }));
    expect(result.trace).toContainEqual(expect.objectContaining({ step: 'promises', ok: false }));
    if (result.status !== 'ready') throw new Error('expected a draft');
    expect(checkDraft(base, result.draft)).toContainEqual(expect.objectContaining({
      code: 'risky-promise', material: 'telegram', blocking: true,
    }));
    expect(checkDraft(base, { ...result.draft, confirmedPromises: ['telegram'] })).toEqual([]);
    const rewritten = { ...result.draft, texts: { ...result.draft.texts, telegram: 'Приходите всей семьёй.' } };
    expect(checkDraft(base, rewritten)).toEqual([]);
  });

  it('carries a client promise the model hid in unsupported into the announcement', async () => {
    const result = await analyzeLive('Добавьте семьи, детям вход бесплатный.', base, serverReturns({
      operations: [
        { kind: 'add-audience', audience: 'families', quote: 'Добавьте семьи' },
        { kind: 'unsupported', quote: 'детям вход бесплатный' },
      ],
      texts: familyTexts,
      questions: [],
    }));
    if (result.status !== 'ready') throw new Error('expected a draft');
    expect(result.draft.texts.telegram).toMatch(/Детям вход бесплатный\.$/);
    expect(result.draft.deferredReason).toBe('');
    expect(result.trace.at(-1)).toMatchObject({ step: 'promises', ok: false });
    expect(checkDraft(base, result.draft)).toContainEqual(expect.objectContaining({ code: 'risky-promise', material: 'telegram' }));
  });

  it('rejects copy that leaks the model\'s own reasoning', async () => {
    const result = await analyzeLive('Добавьте семейную аудиторию.', base, serverReturns({
      operations: [{ kind: 'add-audience', audience: 'families', quote: 'Добавьте семейную аудиторию' }],
      texts: { ...familyTexts, telegram: 'Приходите всей семьёй. \nWait, control tokens like \\n not allowed! Let\'s ensure no control tokens.' },
      questions: [],
    }));
    expect(result.live).toBe(false);
    expect(result.trace.find((step) => step.step === 'zod')).toMatchObject({ ok: false, detail: expect.stringContaining('texts.telegram') });
  });

  it('falls back with a readable reason when the model is unavailable', async () => {
    const result = await analyzeLive(clientMessage, base, serverReturns({ error: 'model-unavailable', status: 429 }, 502));
    expect(result).toMatchObject({ status: 'ready', live: false });
    expect(result.trace[0]).toEqual({ step: 'request', ok: false, detail: 'модель не ответила' });
    const detailed = await analyzeLive(clientMessage, base, serverReturns({ error: 'model-unavailable', status: 503, detail: 'gemini-2.5-flash: overloaded' }, 502));
    expect(detailed.trace[0].detail).toBe('модель не ответила (gemini-2.5-flash: overloaded)');
  });

  it('explains a missing server key and survives a network failure', async () => {
    const noKey = await analyzeLive(clientMessage, base, serverReturns({ error: 'no-key' }, 503));
    expect(noKey.trace[0].detail).toBe('ключ GEMINI_API_KEY не задан на сервере');
    const offline = await analyzeLive(clientMessage, base, vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    expect(offline).toMatchObject({ status: 'ready', live: false });
    expect(offline.trace[0].detail).toBe('сервер недоступен');
  });

  it('turns an out-of-scope request into a question instead of an empty draft', async () => {
    const result = await analyzeLive('Поменяйте логотип на синий.', base, serverReturns({
      operations: [{ kind: 'unsupported', quote: 'Поменяйте логотип на синий' }], questions: [],
    }));
    expect(result).toMatchObject({ status: 'question', code: 'unsupported-request' });
  });
});

describe('analyze edge function', () => {
  const request = (body: unknown) => new Request('http://localhost/api/analyze', {
    method: 'POST', body: JSON.stringify(body),
  });
  const valid = { message: clientMessage, campaign: { date: base.date, audiences: base.audiences, texts: base.texts } };
  const gemini = (text: string) => new Response(JSON.stringify({
    candidates: [{ content: { parts: [{ text }] }, finishReason: 'STOP' }],
    usageMetadata: { totalTokenCount: 321 },
    modelVersion: 'gemini-2.5-flash',
  }));

  it('rejects malformed input and a missing key without calling the model', async () => {
    const upstream = vi.fn();
    expect((await handleAnalyze(request({ message: 'x' }), { GEMINI_API_KEY: 'k' }, upstream)).status).toBe(400);
    expect((await handleAnalyze(request(valid), {}, upstream)).status).toBe(503);
    expect(upstream).not.toHaveBeenCalled();
  });

  it('keeps the key in the header and out of the response', async () => {
    const upstream = vi.fn(async () => gemini('{"operations":[],"questions":[]}'));
    const response = await handleAnalyze(request(valid), { GEMINI_API_KEY: 'secret-key' }, upstream as unknown as typeof fetch);
    const text = await response.text();
    expect(response.status).toBe(200);
    expect(text).not.toContain('secret-key');
    expect(JSON.parse(text)).toMatchObject({ raw: '{"operations":[],"questions":[]}', meta: { tokens: 321 } });
    const [url, init] = upstream.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).not.toContain('secret-key');
    expect((init.headers as Record<string, string>)['x-goog-api-key']).toBe('secret-key');
  });

  it('tries the next model when one is retired', async () => {
    const upstream = vi.fn()
      .mockResolvedValueOnce(new Response('{}', { status: 404 }))
      .mockResolvedValueOnce(gemini('{}'));
    const response = await handleAnalyze(request(valid), { GEMINI_API_KEY: 'k' }, upstream);
    expect(response.status).toBe(200);
    expect(upstream.mock.calls.map(([url]) => String(url).match(/models\/([^:]+)/)?.[1]))
      .toEqual(['gemini-3.5-flash', 'gemini-3.5-flash-lite']);
  });

  it('reports a request error at once with Google\'s reason and no key', async () => {
    const upstream = vi.fn(async () => new Response('{"error":{"message":"User location is not supported"}}', { status: 400 }));
    const response = await handleAnalyze(request(valid), { GEMINI_API_KEY: 'secret-key' }, upstream as unknown as typeof fetch);
    expect(response.status).toBe(502);
    expect(upstream).toHaveBeenCalledTimes(1);
    const body = await response.text();
    expect(body).not.toContain('secret-key');
    expect(JSON.parse(body)).toEqual({ error: 'model-unavailable', status: 400, detail: 'gemini-3.5-flash: User location is not supported' });
  });

  it('moves on to the next model when one is overloaded', async () => {
    const upstream = vi.fn()
      .mockResolvedValueOnce(new Response('{"error":{"message":"The model is overloaded."}}', { status: 503 }))
      .mockResolvedValueOnce(gemini('{}'));
    const response = await handleAnalyze(request(valid), { GEMINI_API_KEY: 'k' }, upstream);
    expect(response.status).toBe(200);
    expect(upstream).toHaveBeenCalledTimes(2);
  });
});
