// api/analyze.ts — серверная функция Vercel (Edge runtime).
// Ключ Gemini живёт только здесь (GEMINI_API_KEY), браузер его не видит и в ответ он не попадает.
// Задача модели узкая: перевести реплику клиента в список операций строго по схеме.
// Модель ничего не сохраняет и не решает, что утверждать: проверка — в src/adapters/liveAnalyzer.ts.

import { z } from 'zod';

// Gemini API недоступен из части регионов (в том числе там, где я разрабатываю),
// поэтому функция закреплена за регионом США.
export const config = { runtime: 'edge', regions: ['iad1'] };

const MAX_INPUT = 800;
// Сначала модель из GEMINI_MODEL, затем закреплённая, затем алиас на актуальную flash —
// чтобы снятие модели с поддержки не роняло демо.
// Модели 2.5 новым ключам уже не выдаются (Google отвечает 404/503) — начинаем с 3.5.
const DEFAULT_MODELS = ['gemini-3.5-flash', 'gemini-3.5-flash-lite', 'gemini-flash-latest'];

const requestSchema = z.object({
  message: z.string().trim().min(1).max(MAX_INPUT),
  campaign: z.object({
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    audiences: z.array(z.enum(['professionals', 'families'])).min(1).max(2),
    texts: z.object({
      poster: z.string().max(360),
      teaser: z.string().max(360),
      landing: z.string().max(360),
      telegram: z.string().max(360),
    }),
  }),
});

// Стандартная JSON Schema для structured output (responseJsonSchema).
export const responseJsonSchema = {
  type: 'object',
  properties: {
    operations: {
      type: 'array',
      maxItems: 4,
      items: {
        type: 'object',
        properties: {
          kind: { type: 'string', enum: ['date', 'add-audience', 'rewrite-tone', 'unsupported'] },
          date: { type: 'string', description: 'ISO YYYY-MM-DD, только если дата прямо названа клиентом' },
          audience: { type: 'string', enum: ['families'] },
          quote: { type: 'string', description: 'Дословный фрагмент реплики, из которого следует операция' },
        },
        required: ['kind', 'quote'],
      },
    },
    texts: {
      type: 'object',
      description: 'Новые тексты носителей. Только если меняется аудитория или тон.',
      properties: {
        poster: { type: 'string', maxLength: 70 },
        teaser: { type: 'string', maxLength: 90 },
        landing: { type: 'string', maxLength: 70 },
        telegram: { type: 'string', maxLength: 300 },
      },
    },
    questions: { type: 'array', items: { type: 'string' } },
  },
  required: ['operations', 'questions'],
};

const audienceNames = { professionals: 'профессионалы отрасли', families: 'семьи с детьми' } as const;

export function buildPrompt(campaign: z.infer<typeof requestSchema>['campaign']) {
  return `Ты — ассистент креативного продюсера студии.
Кампания: технологический фестиваль FUTURE FORUM. Текущая дата события: ${campaign.date}.
Аудитории: ${campaign.audiences.map((a) => audienceNames[a]).join(', ')}.
Текущие тексты носителей (JSON): ${JSON.stringify(campaign.texts)}.

Переведи сообщение клиента в операции. Правила:
- Дату указывай только если клиент назвал её однозначно. Год бери из текущей даты события. Две даты или «ещё уточним» — вопрос в questions, не операция.
- В quote клади дословный фрагмент сообщения клиента, на котором основана операция. Не перефразируй.
- Если меняется аудитория или тон, перепиши тексты всех 4 носителей: poster и landing — до 60 знаков, teaser — до 80, telegram — до 280. Сохрани стиль кампании.
- Не вставляй дату в тексты: дата выводится на носителях отдельно.
- Тексты — только готовая копия на русском, одной строкой, без пояснений и рассуждений.
- Не обещай того, чего клиент не говорил: цены, бесплатный вход, подарки, скидки.
- Всё, что не про дату, аудиторию или тон, — операция unsupported.`;
}

type Env = { GEMINI_API_KEY?: string; GEMINI_MODEL?: string };

export async function handleAnalyze(req: Request, env: Env, fetchImpl: typeof fetch = fetch): Promise<Response> {
  if (req.method !== 'POST') return json({ error: 'method' }, 405);

  const body = requestSchema.safeParse(await req.json().catch(() => null));
  if (!body.success) return json({ error: 'input' }, 400);

  const key = env.GEMINI_API_KEY?.trim();
  if (!key) return json({ error: 'no-key' }, 503);

  const models = [...new Set([env.GEMINI_MODEL?.trim(), ...DEFAULT_MODELS].filter(Boolean))] as string[];
  const started = Date.now();
  const payload = JSON.stringify({
    systemInstruction: { parts: [{ text: buildPrompt(body.data.campaign) }] },
    contents: [{ role: 'user', parts: [{ text: body.data.message }] }],
    // Рассуждение модели — отдельными частями (thought), а не внутри полей ответа:
    // без этого Gemini 3 дописывал «Wait, let's…» прямо в текст анонса.
    generationConfig: { responseMimeType: 'application/json', responseJsonSchema, thinkingConfig: { thinkingLevel: 'low' } },
  });

  let failure: { status: number | null; detail: string } = { status: null, detail: 'нет ответа' };
  for (const model of models) {
    const res = await fetchImpl(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
        body: payload,
        signal: AbortSignal.timeout(12_000),
      },
    ).catch(() => null);

    if (!res?.ok) {
      // Сообщение Google («model is overloaded», «not found») ключа не содержит — отдаём его для X-RAY
      const message = res ? (await res.json().catch(() => null))?.error?.message : null;
      failure = { status: res?.status ?? null, detail: `${model}: ${String(message ?? 'таймаут или сеть').slice(0, 160)}` };
      // 404 — модель снята, 429/5xx — перегружена: пробуем следующую. 400/403 — ошибка запроса или ключа.
      if (!res || res.status === 404 || res.status === 429 || res.status >= 500) continue;
      return json({ error: 'model-unavailable', ...failure }, 502);
    }
    const data = await res.json().catch(() => null);
    const raw: string = data?.candidates?.[0]?.content?.parts
      ?.map((part: { text?: string; thought?: boolean }) => (part.thought ? '' : part.text ?? ''))
      .join('') ?? '';
    return json({
      raw,
      meta: {
        model: data?.modelVersion ?? model,
        latencyMs: Date.now() - started,
        tokens: data?.usageMetadata?.totalTokenCount ?? null,
        finishReason: data?.candidates?.[0]?.finishReason ?? null,
      },
    });
  }
  return json({ error: 'model-unavailable', ...failure }, 502);
}

export default function handler(req: Request) {
  return handleAnalyze(req, { GEMINI_API_KEY: process.env.GEMINI_API_KEY, GEMINI_MODEL: process.env.GEMINI_MODEL });
}

function json(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });
}
