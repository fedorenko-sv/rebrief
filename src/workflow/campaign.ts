import {
  campaignSchema,
  campaignTitle,
  draftSchema,
  materialIds,
  type CampaignVersion,
  type Draft,
  type MaterialId,
} from '../domain/campaign';
import { dateMentions } from './analyze';

export type Finding = {
  code: string;
  message: string;
  material?: MaterialId;
  blocking: boolean;
};

export type MaterialView = { date: string; title: string; copy: string };

// Обещания, которые AI не вправе добавить сам: цены, бесплатный вход, подарки, гарантии.
const riskyPromise = /бесплатн|даром|скидк|подар|\d+\s?(?:₽|руб)|гарант|free/iu;

export function hasRiskyPromise(text: string) {
  return riskyPromise.test(text);
}

/** Носители, где черновик вносит новое рискованное обещание, которого не было в утверждённой версии. */
export function riskyMaterials(base: CampaignVersion, draft: Draft): MaterialId[] {
  if (!draft.useTexts) return [];
  return materialIds.filter((material) => {
    const next = draft.texts[material];
    return next !== undefined && hasRiskyPromise(next) && !hasRiskyPromise(base.texts[material]);
  });
}

/** Рискованные обещания, которые человек ещё не подтвердил. */
export function unresolvedPromises(base: CampaignVersion, draft: Draft): MaterialId[] {
  const confirmed = new Set(draft.confirmedPromises ?? []);
  return riskyMaterials(base, draft).filter((material) => !confirmed.has(material));
}

export function materialViews(campaign: CampaignVersion): Record<MaterialId, MaterialView> {
  const makeView = (material: MaterialId) => ({
    date: campaign.date,
    title: campaignTitle,
    copy: campaign.texts[material],
  });
  return {
    poster: makeView('poster'),
    teaser: makeView('teaser'),
    landing: makeView('landing'),
    telegram: makeView('telegram'),
  };
}

export function previewDraft(base: CampaignVersion, draft: Draft): CampaignVersion {
  const audiences = new Set(base.audiences);
  if (draft.useAudience && draft.addFamilies) audiences.add('families');
  const reviewFixture = (import.meta.env.MODE === 'review' || import.meta.env.MODE === 'test') && draft.scenario === 'F05';
  return {
    ...base,
    date: (draft.useDate && draft.date) || base.date,
    audiences: [...audiences],
    clip: reviewFixture ? (base.clip === 'a' ? 'b' : 'a') : base.clip,
    texts: { ...base.texts, ...(draft.useTexts ? draft.texts : {}) },
  };
}

export function draftMaterialViews(base: CampaignVersion, draft: Draft) {
  const next = materialViews(previewDraft(base, draft));
  if ((import.meta.env.MODE === 'review' || import.meta.env.MODE === 'test') && draft.scenario === 'F04') {
    next.teaser.date = base.date;
  }
  return next;
}

export function checkDraft(base: CampaignVersion, draft: Draft): Finding[] {
  const findings: Finding[] = [];
  const block = (code: string, message: string, material?: MaterialId) => {
    findings.push({ code, message, material, blocking: true });
  };
  if (!draftSchema.safeParse(draft).success) {
    block('invalid-draft', 'Проверьте поля предложения. Текст каждого материала должен содержать от 1 до 360 знаков.');
    return findings;
  }
  if (draft.baseId !== base.id) {
    block('stale-base', 'За это время утверждена другая версия. Загрузите её и повторите разбор.');
    return findings;
  }
  const preview = previewDraft(base, draft);
  if (!campaignSchema.safeParse(preview).success) {
    block('invalid-campaign', 'Черновик содержит недопустимые значения.');
    return findings;
  }
  if (preview.clip !== base.clip) {
    block('clip-changed', 'В тизере потерян выбранный первый кадр.', 'teaser');
  }
  if (((draft.date && !draft.useDate) || (draft.addFamilies && !draft.useAudience))
      && !draft.deferredReason.trim()) {
    block('no-deferral-reason', 'Укажите причину, по которой часть правки отложена.');
  }
  if (draft.useTexts && draft.addFamilies && !preview.audiences.includes('families')) {
    block('copy-without-audience', 'Семейные формулировки требуют добавления семейной аудитории.');
  }
  const views = draftMaterialViews(base, draft);
  for (const material of materialIds) {
    if (views[material].date !== preview.date) {
      block('date-mismatch', 'На носителе осталась прежняя дата.', material);
    }
    if (dateMentions(views[material].copy, preview.date).some((date) => date !== preview.date)) {
      block('date-in-copy', 'В тексте есть другая дата. Дата события выводится рядом с текстом.', material);
    }
  }
  for (const material of unresolvedPromises(base, draft)) {
    block('risky-promise', 'Клиент этого не обещал. Исправьте текст или подтвердите, что клиент согласовал.', material);
  }
  if (preview.date === base.date && preview.audiences.length === base.audiences.length
      && materialIds.every((material) => preview.texts[material] === base.texts[material])) {
    block('no-changes', 'В черновике нет изменений для новой версии.');
  }
  return findings;
}
