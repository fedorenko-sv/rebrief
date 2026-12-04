import { describe, expect, it } from 'vitest';
import {
  analyzeMessage, checkDraft, clientMessage, draftMaterialViews, initialWorkspace, previewDraft,
  type CampaignVersion, type ScenarioId,
} from '../../src/workflow';

const base = initialWorkspace.current;

function readyDraft(campaign: CampaignVersion = base, scenario?: ScenarioId) {
  const result = analyzeMessage(clientMessage, campaign, scenario);
  if (result.status !== 'ready') throw new Error(result.message);
  return result.draft;
}

describe('RE:BRIEF campaign workflow', () => {
  it('updates all four dates, adds families and keeps the existing segment and selected frame', () => {
    const selected: CampaignVersion = { ...base, clip: 'b' };
    const draft = readyDraft(selected);
    const preview = previewDraft(selected, draft);
    expect(preview.audiences).toEqual(['professionals', 'families']);
    expect(preview.clip).toBe('b');
    expect(previewDraft(selected, { ...draft, useTexts: false }).texts).toEqual(selected.texts);
    expect(Object.values(draftMaterialViews(selected, draft)).map((view) => view.date))
      .toEqual(Array.from({ length: 4 }, () => '2026-12-19'));
    expect(checkDraft(selected, draft)).toEqual([]);
  });

  it('requires an explanation when part of the request is deferred and applies the date group atomically', () => {
    const draft = { ...readyDraft(), useAudience: false, useTexts: false };
    expect(checkDraft(base, draft).map(({ code }) => code)).toContain('no-deferral-reason');
    const accepted = { ...draft, deferredReason: 'Уточняем программу для детей.' };
    expect(checkDraft(base, accepted)).toEqual([]);
    expect(previewDraft(base, accepted).audiences).toEqual(['professionals']);
    expect(new Set(Object.values(draftMaterialViews(base, accepted)).map(({ date }) => date)))
      .toEqual(new Set(['2026-12-19']));
  });

  it('allows adding families alone and asks about requests to remove the original audience', () => {
    expect(analyzeMessage('Добавьте семьи', base)).toMatchObject({
      status: 'ready', draft: { date: null, addFamilies: true },
    });
    expect(analyzeMessage('Оставьте только семьи', base)).toMatchObject({ status: 'question' });
  });

  it('rejects a missing date in a staged adapter result (F01)', () => {
    expect(analyzeMessage(clientMessage, base, 'F01')).toMatchObject({ status: 'error' });
  });

  it('asks for a single valid date and accepts clarification (F02)', () => {
    expect(analyzeMessage('Переносим на 19-е или 20-е, ещё уточним.', base)).toMatchObject({ status: 'question' });
    expect(analyzeMessage('Переносим на 30 февраля 2026', base)).toMatchObject({ status: 'question' });
    expect(analyzeMessage('Переносим с 12 декабря на 19 декабря', base)).toMatchObject({
      status: 'ready', draft: { date: '2026-12-19', source: 'manual' },
    });
    expect(analyzeMessage('Переносим с 12.12.2026 на 19.12.2026', base)).toMatchObject({
      status: 'ready', draft: { date: '2026-12-19', source: 'manual' },
    });
    expect(analyzeMessage('Не переносим на 19 декабря', base)).toMatchObject({ status: 'question' });
  });

  it('blocks a free-entry promise until the human rewrites or confirms it (F03)', () => {
    const draft = readyDraft(base, 'F03');
    expect(draftMaterialViews(base, draft).telegram.copy).toContain('вход бесплатный');
    expect(checkDraft(base, draft)).toEqual([expect.objectContaining({
      code: 'risky-promise', material: 'telegram', blocking: true,
    })]);
    expect(checkDraft(base, { ...draft, confirmedPromises: ['telegram'] })).toEqual([]);
    const corrected = { ...draft, texts: { ...draft.texts, telegram: 'Приходите на фестиваль вместе с детьми.' } };
    expect(draftMaterialViews(base, corrected).telegram.copy).toBe('Приходите на фестиваль вместе с детьми.');
    expect(checkDraft(base, corrected)).toEqual([]);
  });

  it('blocks a stale teaser end card or lost opening frame (F04, F05)', () => {
    expect(checkDraft(base, readyDraft(base, 'F04'))).toContainEqual(expect.objectContaining({
      code: 'date-mismatch', material: 'teaser', blocking: true,
    }));
    const selected: CampaignVersion = { ...base, clip: 'b' };
    expect(checkDraft(selected, readyDraft(selected, 'F05'))).toContainEqual(expect.objectContaining({
      code: 'clip-changed', material: 'teaser', blocking: true,
    }));
  });

  it('blocks a manually edited copy that contradicts the event date', () => {
    const draft = readyDraft();
    const edited = { ...draft, texts: { ...draft.texts, telegram: 'Ждём вас 12 декабря.' } };
    expect(checkDraft(base, edited)).toContainEqual(expect.objectContaining({
      code: 'date-in-copy', material: 'telegram', blocking: true,
    }));
  });
});

describe('client promises in the local fallback', () => {
  it('carries the client promise into the announcement and blocks approval until a human decides', () => {
    const result = analyzeMessage('Добавьте семьи и напишите, что детям вход бесплатный.', base);
    if (result.status !== 'ready') throw new Error(result.message);
    expect(result.draft.texts.telegram).toMatch(/Детям вход бесплатный\.$/);
    expect(checkDraft(base, result.draft)).toContainEqual(expect.objectContaining({ code: 'risky-promise', material: 'telegram' }));
  });
});
