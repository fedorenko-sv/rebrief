import { z } from 'zod';
import {
  dateSchema,
  draftSchema,
  operationId,
  type CampaignVersion,
  type Draft,
  type ScenarioId,
} from '../domain/campaign';

export const clientMessage = 'Переносим с 12 на 19 декабря. И добавьте семейную аудиторию.';
export const ambiguousMessage = 'Переносим на 19-е или 20-е, ещё уточним.';

export type AnalysisOutcome =
  | { status: 'ready'; draft: Draft }
  | { status: 'question' | 'error'; message: string; source?: Draft['source']; scenario?: ScenarioId; code?: string };

const familyCopy = {
  poster: 'Будущее начинается с любопытства',
  teaser: 'Место встречи тех, кому интересно будущее',
  landing: 'Откройте технологии всей семьёй',
  telegram: 'Приходите всей семьёй на фестиваль технологий. Детей и родителей ждут живые демонстрации, а тех, кто работает в отрасли, — лекции и встречи с командами.',
};

// Обещание из реплики клиента («детям вход бесплатный») локальные правила переносят в анонс
// дословно — чтобы человек увидел его и решил, а не чтобы оно молча пропало или попало в печать.
const promisePattern = /бесплатн|даром|скидк|подар|\d+\s?(?:₽|руб)|гарант/iu;
export function clientPromise(input: string) {
  const fragment = input.split(/[.!?;]|,\s*(?:и\s+)?|\s+и\s+(?=напиш|укаж|добав)/u)
    .map((part) => part.trim().replace(/^(?:напишите|укажите|добавьте),?\s*/iu, '').replace(/^что\s+/iu, ''))
    .find((part) => promisePattern.test(part));
  return fragment ? `${fragment[0].toUpperCase()}${fragment.slice(1)}.` : null;
}

const months = [
  'января', 'февраля', 'марта', 'апреля', 'мая', 'июня',
  'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря',
];
const monthPattern = months.join('|');
const datePattern = new RegExp(
  `(?<![\\d-])(\\d{4}-\\d{2}-\\d{2})\\b|(?<!\\d)(\\d{1,2})\\.(\\d{1,2})(?:\\.(\\d{4}))?(?!\\d)|(?<![\\d-])(\\d{1,2})(?:-(?:го|е|й))?(?:\\s+(${monthPattern})(?:\\s+(\\d{4}))?)?(?![\\d-])`,
  'giu',
);

export function dateMentions(input: string, reference: string, includeBare = false) {
  const [refYear, refMonth] = reference.split('-');
  const matches = [...input.toLowerCase().matchAll(datePattern)].filter(
    (match) => includeBare || match[1] || match[2] || match[6],
  );
  const lastWithMonth = [...matches].reverse().find((match) => match[6]);
  const inheritedMonth = lastWithMonth
    ? String(months.indexOf(lastWithMonth[6]) + 1).padStart(2, '0')
    : refMonth;
  const inheritedYear = lastWithMonth?.[7] ?? refYear;

  return matches.map(([, iso, numericDay, numericMonth, numericYear, day, month, year]) => {
    if (iso) return iso;
    if (numericDay) {
      return `${numericYear ?? refYear}-${numericMonth.padStart(2, '0')}-${numericDay.padStart(2, '0')}`;
    }
    const monthNumber = month ? String(months.indexOf(month) + 1).padStart(2, '0') : inheritedMonth;
    return `${year ?? inheritedYear}-${monthNumber}-${day.padStart(2, '0')}`;
  });
}

const interpretedDate = z.object({ kind: z.literal('date'), value: dateSchema }).strict();
const interpretedAudience = z.object({
  kind: z.literal('add-audience'),
  value: z.literal('families'),
}).strict();
const replySchema = z.array(z.discriminatedUnion('kind', [interpretedDate, interpretedAudience])).max(2);

function parseManually(input: string, base: CampaignVersion) {
  const lower = input.toLowerCase().replace(/\b(?:[01]?\d|2[0-3]):[0-5]\d\b/g, '');
  const familyMention = /семейн|семь[яейию]|семьями|дет[ья]|реб[её]н/.test(lower);
  if (/не\s+(?:перен[ео]|меня|добав|расшир)|без\s+переноса/u.test(lower)) {
    return { date: null, addFamilies: false, question: 'Уточните, какое изменение нужно применить к кампании.' };
  }
  if (familyMention && /только\s+(?:для\s+)?(?:сем|дет)|вместо\s+профессионал/u.test(lower)) {
    return { date: null, addFamilies: false, question: 'Уточните, нужно ли добавить семьи к текущей аудитории.' };
  }
  const addFamilies = familyMention && /добав|расшир|приглас|включ|семейн/.test(lower);
  const moveTarget = /(?:^|\s)с\s+(?=\d)[^!?]+?\s+на\s+/u.exec(lower);
  const dateInput = moveTarget ? lower.slice(moveTarget.index + moveTarget[0].length) : lower;
  const dateIntent = Boolean(moveTarget) || /перен[ео]|дат[аыуе]|\d{1,2}-(?:го|е|й)|^\s*\d{1,2}\s*(?:или|\/)/u.test(dateInput);
  const candidates = [...new Set(dateMentions(dateInput, base.date, dateIntent))];
  if (candidates.length > 1) {
    return { date: null, addFamilies, question: 'Есть несколько возможных дат. Укажите одну, например «19 декабря 2026».' };
  }
  if (candidates.some((date) => !dateSchema.safeParse(date).success)) {
    return { date: null, addFamilies, question: 'Такого календарного дня нет. Укажите дату в формате ДД.ММ.ГГГГ.' };
  }
  const date = candidates[0] ?? null;
  return { date, addFamilies, question: dateIntent && !date ? 'Уточните день переноса, например «19 декабря 2026».' : null };
}

export function analyzeMessage(input: string, base: CampaignVersion, scenario?: ScenarioId): AnalysisOutcome {
  const entered = input.trim();
  if (!entered || entered.length > 800) {
    return { status: 'question', message: 'Добавьте сообщение клиента длиной до 800 знаков.' };
  }

  const fixture = import.meta.env.MODE === 'review' || import.meta.env.MODE === 'test' ? scenario : undefined;
  const canonical = entered === clientMessage || entered === clientMessage.slice(0, -1);
  const trimmed = fixture === 'F02' && canonical ? ambiguousMessage : entered;
  const origin = fixture && fixture !== 'F06' && fixture !== 'F07' ? 'fixture' : canonical ? 'demo' : 'manual';
  const failed = (status: 'question' | 'error', code: string, message: string): AnalysisOutcome => ({
    status,
    message,
    source: origin,
    scenario: fixture,
    code,
  });
  const { date, addFamilies, question } = canonical && trimmed === entered
    ? { date: '2026-12-19', addFamilies: true, question: null }
    : parseManually(trimmed, base);
  if (question) return failed('question', 'needs-clarification', question);
  if (!date && !addFamilies) {
    return failed('question', 'unsupported-request', 'Этот разбор поддерживает перенос даты и добавление семейной аудитории. Укажите одну из этих правок.');
  }

  const rawReply: unknown = fixture === 'F01' ? [{ kind: 'date' }] : [
    ...(date ? [{ kind: 'date', value: date }] : []),
    ...(addFamilies ? [{ kind: 'add-audience', value: 'families' }] : []),
  ];
  const parsed = replySchema.safeParse(rawReply);
  if (!parsed.success) {
    return failed('error', 'invalid-response', 'Разбор не вернул корректную дату. Проверьте сообщение и повторите разбор.');
  }

  const nextDate = parsed.data.find((item) => item.kind === 'date')?.value ?? null;
  const nextAudience = parsed.data.some((item) => item.kind === 'add-audience');
  const result = draftSchema.safeParse({
    id: operationId(),
    baseId: base.id,
    input: trimmed,
    source: origin,
    date: nextDate,
    addFamilies: nextAudience,
    texts: nextAudience
      ? {
          ...familyCopy,
          ...(fixture === 'F03' ? { telegram: `${familyCopy.telegram} Для детей вход бесплатный.` } : {}),
          ...(fixture !== 'F03' && clientPromise(trimmed) ? { telegram: `${familyCopy.telegram} ${clientPromise(trimmed)}` } : {}),
        }
      : {},
    useDate: nextDate !== null,
    useAudience: nextAudience,
    useTexts: nextAudience,
    deferredReason: '',
    ...(fixture ? { scenario: fixture } : {}),
  });
  if (!result.success) {
    return failed('error', 'invalid-proposal', 'Не удалось собрать согласованное предложение. Повторите разбор.');
  }
  return { status: 'ready', draft: result.data };
}
