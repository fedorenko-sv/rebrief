import { z } from 'zod';

export const materialIds = ['poster', 'teaser', 'landing', 'telegram'] as const;
export const materialIdSchema = z.enum(materialIds);
export type MaterialId = z.infer<typeof materialIdSchema>;

export const clipSchema = z.enum(['a', 'b']);
export type Clip = z.infer<typeof clipSchema>;
const audienceSchema = z.enum(['professionals', 'families']);
export const demoSources = z.enum(['demo', 'manual', 'fixture', 'live']);
export const scenarioSchema = z.enum(['F01', 'F02', 'F03', 'F04', 'F05', 'F06', 'F07']);
export type ScenarioId = z.infer<typeof scenarioSchema>;

export const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((date) => {
  const parsed = new Date(date);
  return !Number.isNaN(+parsed) && parsed.toISOString().slice(0, 10) === date;
}, 'Укажите существующий календарный день');

export const textSchema = z.string().trim().min(1).max(360);
const materialTexts = z.object({
  poster: textSchema,
  teaser: textSchema,
  landing: textSchema,
  telegram: textSchema,
}).strict();

export const campaignSchema = z.object({
  id: z.string().min(1),
  number: z.number().int().positive(),
  parentId: z.string().nullable(),
  restoredFromId: z.string().optional(),
  date: dateSchema,
  audiences: z.array(audienceSchema).min(1).refine((items) => new Set(items).size === items.length),
  clip: clipSchema,
  texts: materialTexts,
  createdAt: z.string(),
}).strict();

export type CampaignVersion = z.infer<typeof campaignSchema>;

export const draftSchema = z.object({
  id: z.string().min(1),
  baseId: z.string().min(1),
  input: z.string().max(800),
  source: demoSources,
  date: dateSchema.nullable(),
  addFamilies: z.boolean(),
  texts: materialTexts.partial(),
  useDate: z.boolean(),
  useAudience: z.boolean(),
  useTexts: z.boolean(),
  deferredReason: z.string().max(360),
  // Носители, где человек подтвердил рискованное обещание: «клиент согласовал».
  confirmedPromises: z.array(materialIdSchema).optional(),
  scenario: scenarioSchema.optional(),
}).strict();

export type Draft = z.infer<typeof draftSchema>;

export const campaignTitle = 'FUTURE FORUM 2026';

export const initialCampaign: CampaignVersion = {
  id: 'future-forum-v1',
  number: 1,
  parentId: null,
  date: '2026-12-12',
  audiences: ['professionals'],
  clip: 'a',
  texts: {
    poster: 'Технологии меняют индустрию',
    teaser: 'Место встречи тех, кто создаёт будущее',
    landing: 'Встречайте технологии будущего',
    telegram: 'Встречаемся на фестивале технологических решений. Лекции, живые демонстрации и разговоры с теми, кто создаёт продукты.',
  },
  createdAt: '2026-12-03T00:00:00.000Z',
};

export function formatDate(date: string, includeYear = false) {
  return new Intl.DateTimeFormat('ru-RU', {
    day: 'numeric',
    month: 'long',
    ...(includeYear ? { year: 'numeric' } : {}),
    timeZone: 'UTC',
  }).format(new Date(date));
}

export function operationId() {
  return Array.from(crypto.getRandomValues(new Uint32Array(4)), (value) =>
    value.toString(16).padStart(8, '0'),
  ).join('');
}
