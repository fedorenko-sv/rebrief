// src/adapters/liveAnalyzer.ts — клиентская часть живого разбора.
// Принцип: AI предлагает → код проверяет → человек утверждает.
// Каждая проверка попадает в trace, а trace показывается в X-RAY.

import { z } from 'zod';
import { dateSchema, draftSchema, operationId, textSchema, type CampaignVersion, type MaterialId } from '../domain/campaign';
import { analyzeMessage, clientPromise, dateMentions, type AnalysisOutcome } from '../workflow/analyze';
import { hasRiskyPromise, riskyMaterials } from '../workflow/campaign';

// Копия для носителя: без переносов строк и без служебных фраз модели на латинице
// (живой ответ однажды принёс в анонс «Wait, control tokens like \n not allowed!»).
const allowedLatin = /^(?:future|forum|telegram|ai)$/i;
const copySchema = textSchema
  .refine((text) => !/[\n\r]|\\n/.test(text), 'в тексте перенос строки')
  .refine((text) => (text.match(/[a-z]{2,}/gi) ?? []).filter((word) => !allowedLatin.test(word)).length <= 2, 'в тексте служебные слова модели');

const modelReply = z.object({
  operations: z.array(z.object({
    kind: z.enum(['date', 'add-audience', 'rewrite-tone', 'unsupported']),
    date: dateSchema.optional(),
    audience: z.literal('families').optional(),
    quote: z.string().trim().min(2),
  })).max(4),
  texts: z.object({
    poster: copySchema, teaser: copySchema, landing: copySchema, telegram: copySchema,
  }).partial().optional(),
  questions: z.array(z.string()).default([]),
});

const metaSchema = z.object({
  model: z.string(),
  latencyMs: z.number(),
  tokens: z.number().nullable(),
  finishReason: z.string().nullable().optional(),
});

export type TraceStep = {
  step: 'request' | 'model' | 'zod' | 'quotes' | 'date' | 'questions' | 'promises' | 'fallback';
  ok: boolean;
  detail: string;
};
export type LiveMeta = z.infer<typeof metaSchema>;
export type LiveResult = AnalysisOutcome & {
  trace: TraceStep[];
  raw?: string;
  meta?: LiveMeta;
  live: boolean;
};

const serverReasons: Record<string, string> = {
  'no-key': 'ключ GEMINI_API_KEY не задан на сервере',
  'model-unavailable': 'модель не ответила',
  input: 'сервер отклонил запрос',
};

// Кавычки и ё модель иногда нормализует — сравниваем без них.
const normalize = (text: string) => text.toLowerCase().replace(/ё/g, 'е').replace(/[«»"“”„]/g, '').replace(/\s+/g, ' ').trim();

export async function analyzeLive(
  input: string,
  base: CampaignVersion,
  fetchImpl: typeof fetch = (...args) => fetch(...args),
): Promise<LiveResult> {
  const trace: TraceStep[] = [];
  const reply: { raw?: string; meta?: LiveMeta } = {};
  const fallback = (reason: string): LiveResult => {
    trace.push({ step: 'fallback', ok: false, detail: `${reason} → локальный разбор` });
    const local = analyzeMessage(input, base);
    if (local.status === 'ready') {
      const flagged = riskyMaterials(base, local.draft);
      trace.push({
        step: 'promises', ok: flagged.length === 0,
        detail: flagged.length ? `нужно решение человека: ${flagged.join(', ')}` : 'новых обещаний нет',
      });
    }
    return { ...local, trace, ...reply, live: false };
  };
  const done = (outcome: AnalysisOutcome): LiveResult => ({ ...outcome, trace, ...reply, live: true });

  // 1. Вызов модели через свой сервер: ключа в браузере нет
  const res = await fetchImpl('/api/analyze', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      message: input,
      campaign: { date: base.date, audiences: base.audiences, texts: base.texts },
    }),
    signal: AbortSignal.timeout(20_000),
  }).catch(() => null);
  const payload: unknown = await res?.json().catch(() => null);
  if (!res?.ok) {
    const { error: code, detail } = (payload ?? {}) as { error?: string; detail?: string };
    const base = (code && serverReasons[code]) ?? (res ? `сервер ответил ${res.status}` : 'сервер недоступен');
    const reason = detail ? `${base} (${detail})` : base;
    trace.push({ step: 'request', ok: false, detail: reason });
    return fallback('живой разбор недоступен');
  }
  const envelope = z.object({ raw: z.string(), meta: metaSchema }).safeParse(payload);
  if (!envelope.success) {
    trace.push({ step: 'request', ok: false, detail: 'ответ сервера не по контракту' });
    return fallback('живой разбор недоступен');
  }
  const { raw, meta } = envelope.data;
  Object.assign(reply, envelope.data);
  trace.push({
    step: 'model', ok: true,
    detail: `${meta.model}, ${meta.latencyMs} мс, токенов: ${meta.tokens ?? 'нет данных'}`,
  });

  // 2. Схема: невалидный JSON не проходит дальше
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    trace.push({ step: 'zod', ok: false, detail: `ответ не JSON${meta.finishReason ? ` (${meta.finishReason})` : ''}` });
    return fallback('ответ модели отклонён');
  }
  const parsed = modelReply.safeParse(json);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    trace.push({ step: 'zod', ok: false, detail: `${issue?.path.join('.') || 'ответ'}: ${issue?.message}` });
    return fallback('ответ модели отклонён');
  }
  trace.push({ step: 'zod', ok: true, detail: 'ответ соответствует контракту' });
  const model = parsed.data;

  // 3. Цитаты: каждая операция должна опираться на реальный фрагмент реплики
  const source = normalize(input);
  const invented = model.operations.filter((op) => !source.includes(normalize(op.quote)));
  trace.push({
    step: 'quotes', ok: invented.length === 0,
    detail: invented.length ? `нет в реплике: «${invented[0].quote}»` : `все операции подтверждены цитатой (${model.operations.length})`,
  });
  if (invented.length) return fallback('модель сослалась на несуществующий текст');

  // 4. Дата: модель не может «придумать» день, которого нет в тексте клиента,
  // и не может «перенести» событие на текущую дату (в «с 12 на 19» упомянуты обе)
  const dateOp = model.operations.find((op) => op.kind === 'date');
  if (dateOp && !dateOp.date) {
    trace.push({ step: 'date', ok: false, detail: 'операция переноса без даты' });
    return done({ status: 'question', message: 'Модель не смогла определить новую дату. Уточните день переноса.', code: 'date-missing', source: 'live' });
  }
  if (dateOp?.date) {
    const mentioned = dateMentions(input, base.date, true);
    const grounded = mentioned.includes(dateOp.date) && dateOp.date !== base.date;
    trace.push({
      step: 'date', ok: grounded,
      detail: dateOp.date === base.date
        ? `${dateOp.date} — это текущая дата события, а не новая`
        : grounded ? `${dateOp.date} есть в реплике` : `${dateOp.date} не найдена в тексте`,
    });
    if (!grounded) {
      return done({ status: 'question', message: 'Модель предложила дату, которой нет в сообщении как новой. Уточните день переноса.', code: 'date-not-grounded', source: 'live' });
    }
  }

  // 5. Вопросы модели важнее операций: неоднозначность → к человеку
  if (model.questions.length) {
    trace.push({ step: 'questions', ok: false, detail: model.questions[0] });
    return done({ status: 'question', message: model.questions[0], code: 'needs-clarification', source: 'live' });
  }

  const addFamilies = model.operations.some((op) => op.kind === 'add-audience') && !base.audiences.includes('families');
  const texts: Partial<Record<MaterialId, string>> = { ...(model.texts ?? {}) };
  // Обещание клиента («детям вход бесплатный») модель может молча убрать в unsupported.
  // Тогда переносим его в анонс дословно: красная пометка — и решение за человеком.
  const promise = clientPromise(input);
  const carried = Boolean(promise && !Object.values(texts).some((text) => hasRiskyPromise(text)));
  if (promise && carried) {
    texts.telegram = `${texts.telegram ?? base.texts.telegram} ${promise}`.slice(0, 360);
  }
  const unsupported = model.operations.filter((op) => op.kind === 'unsupported').map((op) => op.quote);
  if (!dateOp && !addFamilies && Object.keys(texts).length === 0) {
    return done({
      status: 'question',
      message: unsupported.length
        ? `Это не про дату, аудиторию или тон: «${unsupported[0]}». Такие правки делаю вручную.`
        : 'В сообщении нет правки для кампании. Уточните, что поменять.',
      code: 'unsupported-request',
      source: 'live',
    });
  }

  // 6. Рискованные обещания не отбрасываются, а помечаются: решение — за человеком,
  // утверждение заблокировано в checkDraft, пока пометка не снята
  const flagged = Object.entries(texts).filter(([, text]) => hasRiskyPromise(text)).map(([material]) => material);
  trace.push({
    step: 'promises', ok: flagged.length === 0,
    detail: flagged.length
      ? `нужно решение человека: ${flagged.join(', ')}${carried ? ' (обещание клиента перенесено из реплики)' : ''}`
      : 'новых обещаний нет',
  });

  const deferred = carried ? unsupported.filter((quote) => !hasRiskyPromise(quote)) : unsupported;
  const draft = draftSchema.safeParse({
    id: operationId(),
    baseId: base.id,
    input,
    source: 'live',
    date: dateOp?.date ?? null,
    addFamilies,
    texts,
    useDate: Boolean(dateOp?.date),
    useAudience: addFamilies,
    useTexts: Object.keys(texts).length > 0,
    deferredReason: deferred.length ? `Вне рамок правки: ${deferred.join('; ')}`.slice(0, 360) : '',
  });
  if (!draft.success) return fallback('черновик не собрался');
  return done({ status: 'ready', draft: draft.data });
}
