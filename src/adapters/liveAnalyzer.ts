// src/adapters/liveAnalyzer.ts — клиентская часть живого разбора.
// Принцип: AI предлагает → код проверяет → человек утверждает.
// Каждая проверка попадает в trace, а trace показывается в X-RAY.

import { z } from 'zod';
import { dateSchema, textSchema, type CampaignVersion } from '../domain/campaign';
import { analyzeMessage, dateMentions, type AnalysisOutcome } from '../workflow/analyze';

const modelReply = z.object({
  operations: z.array(z.object({
    kind: z.enum(['date', 'add-audience', 'rewrite-tone', 'unsupported']),
    date: dateSchema.optional(),
    audience: z.literal('families').optional(),
    quote: z.string().min(1),
  })).max(4),
  texts: z.object({
    poster: textSchema, teaser: textSchema, landing: textSchema, telegram: textSchema,
  }).partial().optional(),
  questions: z.array(z.string()).default([]),
});

export type TraceStep = { step: string; ok: boolean; detail: string };
export type LiveResult = AnalysisOutcome & {
  trace: TraceStep[];
  raw?: string;
  meta?: { model: string; latencyMs: number; tokens: number | null };
};

// Обещания, которые модель не имеет права добавить сама: их должен прочитать человек
const RISKY = /бесплатн|скидк|подар|\d+\s?(?:₽|руб)|гарант/iu;

export async function analyzeLive(input: string, base: CampaignVersion): Promise<LiveResult> {
  const trace: TraceStep[] = [];
  const fallback = (reason: string): LiveResult => {
    trace.push({ step: 'fallback', ok: false, detail: `${reason} → локальный разбор` });
    return { ...analyzeMessage(input, base), trace };
  };

  // 1. Вызов модели через свой сервер
  const res = await fetch('/api/analyze', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ message: input, campaign: base }),
  }).catch(() => null);
  if (!res?.ok) return fallback('модель недоступна');
  const { raw, meta } = await res.json();
  trace.push({ step: 'model', ok: true, detail: `${meta.model}, ${meta.latencyMs} мс, токенов: ${meta.tokens ?? 'нет данных'}` });

  // 2. Схема: невалидный JSON не проходит дальше
  let json: unknown;
  try { json = JSON.parse(raw); } catch { return { ...fallback('ответ не JSON'), raw, meta }; }
  const parsed = modelReply.safeParse(json);
  if (!parsed.success) return { ...fallback(`схема: ${parsed.error.issues[0]?.message}`), raw, meta };
  trace.push({ step: 'zod', ok: true, detail: 'ответ соответствует контракту' });
  const reply = parsed.data;

  // 3. Цитаты: каждая операция должна опираться на реальный фрагмент реплики
  const lower = input.toLowerCase();
  const invented = reply.operations.filter((op) => !lower.includes(op.quote.toLowerCase().trim()));
  trace.push({
    step: 'quotes', ok: invented.length === 0,
    detail: invented.length ? `нет в реплике: «${invented[0].quote}»` : 'все операции подтверждены цитатой',
  });
  if (invented.length) return { ...fallback('модель сослалась на несуществующий текст'), raw, meta };

  // 4. Дата: модель не может «придумать» день, которого нет в тексте клиента
  const dateOp = reply.operations.find((op) => op.kind === 'date');
  if (dateOp?.date) {
    const mentioned = dateMentions(input, base.date, true);
    const grounded = mentioned.includes(dateOp.date);
    trace.push({ step: 'date', ok: grounded, detail: grounded ? `${dateOp.date} есть в реплике` : `${dateOp.date} не найдена в тексте` });
    if (!grounded) return { status: 'question', message: 'Модель предложила дату, которой нет в сообщении. Уточните день.', trace, raw, meta };
  }

  // 5. Вопросы модели важнее операций: неоднозначность → к человеку
  if (reply.questions.length) {
    return { status: 'question', message: reply.questions[0], trace, raw, meta };
  }

  // 6. Рискованные обещания не блокируют, а помечаются для ручного чтения
  const flagged = Object.entries(reply.texts ?? {}).filter(([, t]) => RISKY.test(t)).map(([k]) => k);
  trace.push({
    step: 'promises', ok: flagged.length === 0,
    detail: flagged.length ? `нужно прочитать человеку: ${flagged.join(', ')}` : 'новых обещаний нет',
  });

  const unsupported = reply.operations.filter((op) => op.kind === 'unsupported').map((op) => op.quote);

  return {
    status: 'ready',
    draft: {
      id: crypto.randomUUID(),
      baseId: base.id,
      input,
      source: 'manual', // в реальной правке добавить 'live' в demoSources
      date: dateOp?.date ?? null,
      addFamilies: reply.operations.some((op) => op.kind === 'add-audience'),
      texts: reply.texts ?? {},
      useDate: Boolean(dateOp?.date),
      useAudience: reply.operations.some((op) => op.kind === 'add-audience'),
      useTexts: Boolean(reply.texts && Object.keys(reply.texts).length),
      deferredReason: unsupported.length ? `Вне рамок правки: ${unsupported.join('; ')}` : '',
    },
    trace, raw, meta,
  };
}
