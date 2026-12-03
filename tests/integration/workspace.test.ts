import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import { analyzeMessage, clientMessage, createWorkspaceStore, type CampaignVersion } from '../../src/workflow';

function proposal(base: CampaignVersion) {
  const result = analyzeMessage(clientMessage, base);
  if (result.status !== 'ready') throw new Error(result.message);
  return result.draft;
}

describe('RE:BRIEF workspace persistence', () => {
  it('restores an old snapshot as a new version and reads the append-only history after re-opening', async () => {
    const factory = new IDBFactory();
    const store = createWorkspaceStore('test', factory);
    const original = await store.load();
    const selected = await store.selectClip('b', original.current.id);
    const draft = proposal(selected.current);
    await store.saveDraft(draft);
    expect((await createWorkspaceStore('test', factory).load()).draft?.id).toBe(draft.id);

    const approved = await store.approve(draft);
    expect(approved.current).toMatchObject({ clip: 'b', date: '2026-12-19', number: 3 });
    expect(approved.draft).toBeNull();
    const restored = await store.restore(selected.current.id, approved.current.id);
    expect(restored.current).toMatchObject({
      restoredFromId: selected.current.id, parentId: approved.current.id, number: 4,
      clip: 'b', date: original.current.date,
    });
    expect((await createWorkspaceStore('test', factory).load()).versions).toEqual(restored.versions);
  });

  it('serializes writes across connections and logs the rejected stale approval (F06)', async () => {
    const factory = new IDBFactory();
    const first = createWorkspaceStore('test', factory);
    const second = createWorkspaceStore('test', factory);
    const base = (await first.load()).current;
    const a = proposal(base);
    const b = proposal(base);
    const results = await Promise.allSettled([first.approve(a), second.approve(b)]);
    expect(results.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected']);
    const loser = results.find((result) => result.status === 'rejected');
    expect(loser).toMatchObject({ reason: { code: 'stale-base' } });
    const workspace = await first.load();
    expect(workspace.versions).toHaveLength(2);
    expect(workspace.events).toContainEqual(expect.objectContaining({
      type: 'approval-blocked', codes: ['stale-base'],
    }));
  });

  it('records an invalid response and an inconsistent material as separate failures', async () => {
    const store = createWorkspaceStore('test', new IDBFactory());
    const base = (await store.load()).current;
    await store.recordAnalysis(base.id, analyzeMessage(clientMessage, base, 'F01'));
    const result = analyzeMessage(clientMessage, base, 'F04');
    if (result.status !== 'ready') throw new Error(result.message);
    const { events } = await store.recordCheck(result.draft);
    expect(events).toEqual([
      expect.objectContaining({ type: 'analysis-blocked', scenario: 'F01', codes: ['invalid-response'] }),
      expect.objectContaining({ type: 'check-blocked', scenario: 'F04', codes: ['date-mismatch'] }),
    ]);
  });

  it('rolls back an interrupted write and retries the same operation without duplication (F07)', async () => {
    const store = createWorkspaceStore('test', new IDBFactory());
    const base = (await store.load()).current;
    const draft = proposal(base);
    await store.saveDraft(draft);

    await expect(store.approve(draft, true)).rejects.toMatchObject({ code: 'not-saved' });
    const failed = await store.load();
    expect(failed.current.id).toBe(base.id);
    expect(failed.versions).toHaveLength(1);
    expect(failed.events).toContainEqual(expect.objectContaining({ type: 'approval-blocked', codes: ['not-saved'] }));
    expect(failed.draft?.id).toBe(draft.id);

    const approved = await store.approve(draft);
    expect((await store.approve(draft)).current.id).toBe(approved.current.id);
    expect((await store.load()).events.filter(({ type }) => type === 'approved')).toHaveLength(1);
    expect((await store.load()).versions).toHaveLength(2);
  });
});
