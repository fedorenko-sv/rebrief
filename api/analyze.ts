// api/analyze.ts — серверная функция Vercel (Edge runtime).
// Ключ Gemini живёт только здесь (переменная окружения GEMINI_API_KEY), браузер его не видит.
// Задача модели узкая: перевести реплику клиента в список операций строго по схеме.
// Модель ничего не сохраняет и не решает, что утверждать.

export const config = { runtime: 'edge' };

const MODEL = 'gemini-2.5-flash'; // точное имя модели записать в AI_WORKLOG.md
const MAX_INPUT = 800;

// JSON Schema для structured output: модель физически не может вернуть другие ключи
const responseSchema = {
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
      properties: {
        poster: { type: 'string' },
        teaser: { type: 'string' },
        landing: { type: 'string' },
        telegram: { type: 'string' },
      },
    },
    questions: { type: 'array', items: { type: 'string' } },
  },
  required: ['operations', 'questions'],
};

const systemPrompt = `Ты — ассистент креативного продюсера студии.
Кампания: фестиваль FUTURE FORUM. Текущая дата события: {{date}}. Аудитории: {{audiences}}.
Текущие тексты: {{texts}}.
Переведи сообщение клиента в операции. Правила:
- Дату указывай только если клиент назвал её однозначно. Две даты или «ещё уточним» — вопрос в questions, не операция.
- В quote клади дословный фрагмент сообщения, на котором основана операция.
- Если меняется аудитория или тон, перепиши тексты для 4 носителей, сохраняя их длину и стиль.
- Не обещай того, чего клиент не говорил: цены, бесплатный вход, подарки, скидки.
- Всё, что не про дату, аудиторию или тон, — операция unsupported.`;

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== 'POST') return json({ error: 'method' }, 405);

  // Простой лимит. В проде — Upstash/KV по IP; для тестового хватит ограничения длины и частоты на клиенте
  const body = await req.json().catch(() => null) as
    | { message?: string; campaign?: { date: string; audiences: string[]; texts: Record<string, string> } }
    | null;
  const message = body?.message?.trim() ?? '';
  if (!message || message.length > MAX_INPUT || !body?.campaign) return json({ error: 'input' }, 400);

  const prompt = systemPrompt
    .replace('{{date}}', body.campaign.date)
    .replace('{{audiences}}', body.campaign.audiences.join(', '))
    .replace('{{texts}}', JSON.stringify(body.campaign.texts));

  const started = Date.now();
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY ?? '' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: prompt }] },
        contents: [{ role: 'user', parts: [{ text: message }] }],
        generationConfig: { temperature: 0.2, responseMimeType: 'application/json', responseSchema },
      }),
      signal: AbortSignal.timeout(15_000),
    },
  ).catch(() => null);

  if (!res?.ok) return json({ error: 'model-unavailable' }, 502);
  const data = await res.json();
  const raw = data?.candidates?.[0]?.content?.parts?.[0]?.text ?? '';

  // Сырой ответ отдаём как есть: проверка — на клиенте, она же показывается в X-RAY
  return json({
    raw,
    meta: {
      model: MODEL,
      latencyMs: Date.now() - started,
      tokens: data?.usageMetadata?.totalTokenCount ?? null,
    },
  });
}

function json(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });
}
