import { z } from 'zod';
import {
  campaignSchema,
  clipSchema,
  demoSources,
  draftSchema,
  initialCampaign,
  operationId,
  scenarioSchema,
  type CampaignVersion,
  type Clip,
  type Draft,
} from '../domain/campaign';
import type { AnalysisOutcome } from '../workflow/analyze';
import { checkDraft, previewDraft } from '../workflow/campaign';

const auditEventSchema = z.object({
  id: z.string(),
  type: z.enum([
    'clip-selected', 'analysis-completed', 'analysis-blocked',
    'check-completed', 'check-blocked', 'approval-blocked', 'approved', 'restored',
  ]),
  at: z.string(),
  baseId: z.string(),
  versionId: z.string().optional(),
  operationId: z.string().optional(),
  detail: z.string(),
  codes: z.array(z.string()).optional(),
  source: demoSources.optional(),
  scenario: scenarioSchema.optional(),
});

const workspaceSchema = z.object({
  current: campaignSchema,
  versions: z.array(campaignSchema).min(1),
  draft: draftSchema.nullable(),
  events: z.array(auditEventSchema),
});

export type AuditEvent = z.infer<typeof auditEventSchema>;
export type Workspace = z.infer<typeof workspaceSchema>;

export const initialWorkspace: Workspace = {
  current: initialCampaign,
  versions: [initialCampaign],
  draft: null,
  events: [],
};

export class WorkflowError extends Error {
  constructor(public readonly code: string, message: string) {
    super(message);
    this.name = 'WorkflowError';
  }
}

const staleDraft = () => new WorkflowError(
  'stale-base',
  'За это время утверждена другая версия. Загрузите её и повторите разбор.',
);
const saveError = () => new WorkflowError('not-saved', 'Не сохранено. Повторите действие.');
const storeName = 'campaign';
const workspaceKey = 'future-forum';

function appendEvent(workspace: Workspace, event: Omit<AuditEvent, 'id' | 'at'>) {
  return {
    ...workspace,
    events: [...workspace.events, { ...event, id: operationId(), at: new Date().toISOString() }],
  };
}

function newVersion(workspace: Workspace, content: CampaignVersion, restoredFromId?: string) {
  return {
    id: operationId(),
    number: workspace.current.number + 1,
    parentId: workspace.current.id,
    date: content.date,
    audiences: [...content.audiences],
    clip: content.clip,
    texts: { ...content.texts },
    createdAt: new Date().toISOString(),
    ...(restoredFromId ? { restoredFromId } : {}),
  };
}

function commitVersion(
  workspace: Workspace,
  version: CampaignVersion,
  event: Omit<AuditEvent, 'id' | 'at' | 'baseId' | 'versionId'>,
) {
  return appendEvent({
    current: version,
    versions: [...workspace.versions, version],
    draft: null,
    events: workspace.events,
  }, { ...event, baseId: workspace.current.id, versionId: version.id });
}

function parseWorkspace(value: unknown): Workspace {
  if (value === undefined) return initialWorkspace;
  const parsed = workspaceSchema.safeParse(value);
  if (!parsed.success || parsed.data.current.id !== parsed.data.versions.at(-1)?.id) {
    throw new WorkflowError('invalid-storage', 'Локальная история повреждена. Продолжить запись невозможно.');
  }
  return parsed.data;
}

export function createWorkspaceStore(
  databaseName = import.meta.env.MODE === 'review' ? 'rebrief-review-workspace' : 'rebrief-workspace',
  factory = globalThis.indexedDB,
) {
  let opening: Promise<IDBDatabase> | undefined;
  const open = () => {
    opening ??= new Promise<IDBDatabase>((resolve, reject) => {
      if (!factory) {
        reject(new WorkflowError('storage-unavailable', 'Браузер не предоставил доступ к локальному хранилищу.'));
        return;
      }
      const request = factory.open(databaseName, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(storeName);
      request.onsuccess = () => {
        const database = request.result;
        database.onversionchange = () => {
          database.close();
          opening = undefined;
        };
        resolve(database);
      };
      request.onerror = () => reject(new WorkflowError('storage-unavailable', 'Локальное хранилище недоступно.'));
      request.onblocked = () => reject(new WorkflowError('storage-unavailable', 'Закройте другие вкладки RE:BRIEF и повторите.'));
    }).catch((error: unknown) => {
      opening = undefined;
      if (error instanceof WorkflowError) throw error;
      throw new WorkflowError('storage-unavailable', 'Локальное хранилище недоступно.');
    });
    return opening;
  };

  async function readOrWrite(update?: (value: Workspace) => Workspace, abortAttempt?: () => boolean) {
    const database = await open();
    return new Promise<Workspace>((resolve, reject) => {
      const transaction = database.transaction(storeName, update ? 'readwrite' : 'readonly');
      const store = transaction.objectStore(storeName);
      const request = store.get(workspaceKey);
      let next: Workspace;
      let issue: unknown;

      request.onsuccess = () => {
        try {
          const current = parseWorkspace(request.result);
          next = update ? update(current) : current;
          if (update && next !== current) store.put(next, workspaceKey);
          if (abortAttempt?.()) transaction.abort();
        } catch (error) {
          issue = error;
          transaction.abort();
        }
      };
      transaction.oncomplete = () => resolve(next);
      transaction.onabort = () => reject(issue instanceof WorkflowError ? issue : saveError());
    });
  }

  return {
    load: () => readOrWrite(),

    async saveDraft(draft: Draft | null, expectedDraftId?: string) {
      await readOrWrite((workspace) => {
        if (draft?.baseId && draft.baseId !== workspace.current.id) throw staleDraft();
        if (expectedDraftId && workspace.draft?.id !== expectedDraftId) return workspace;
        if (draft && !draftSchema.safeParse(draft).success) {
          // Empty edits can be re-opened and corrected, but never persisted as valid state.
          throw new WorkflowError('invalid-draft', 'Проверьте длину текста и значения полей черновика.');
        }
        return { ...workspace, draft };
      });
    },

    recordAnalysis(baseId: string, outcome: AnalysisOutcome) {
      return readOrWrite((workspace) => {
        if (outcome.status === 'ready') {
          if (workspace.events.some((event) => event.operationId === outcome.draft.id
              && event.type === 'analysis-completed')) return workspace;
          return appendEvent(workspace, {
            type: 'analysis-completed',
            baseId,
            operationId: outcome.draft.id,
            source: outcome.draft.source,
            scenario: outcome.draft.scenario,
            detail: 'Подготовлено предложение правок.',
          });
        }
        return appendEvent(workspace, {
          type: 'analysis-blocked',
          baseId,
          detail: outcome.message,
          source: outcome.source,
          scenario: outcome.scenario,
          codes: [outcome.code ?? outcome.status],
        });
      });
    },

    recordCheck(draft: Draft) {
      return readOrWrite((workspace) => {
        const findings = checkDraft(workspace.current, draft).filter((finding) => finding.blocking);
        return appendEvent(workspace, {
          type: findings.length > 0 ? 'check-blocked' : 'check-completed',
          baseId: draft.baseId,
          source: draft.source,
          scenario: draft.scenario,
          operationId: draft.id,
          detail: findings.length > 0 ? findings.map((finding) => finding.message).join(' ') : 'Технические проверки пройдены.',
          codes: findings.map((finding) => finding.code),
        });
      });
    },

    selectClip(clip: Clip, baseId: string) {
      return readOrWrite((workspace) => {
        if (baseId !== workspace.current.id) throw staleDraft();
        if (!clipSchema.safeParse(clip).success) {
          throw new WorkflowError('invalid-clip', 'Первый кадр отсутствует в комплекте медиа.');
        }
        if (clip === workspace.current.clip) return workspace;
        const version = newVersion(workspace, { ...workspace.current, clip });
        return commitVersion(workspace, version, { type: 'clip-selected', detail: `Выбран кадр ${clip.toUpperCase()}.` });
      });
    },

    async approve(draft: Draft, simulateWriteFailure = false) {
      let rejection: WorkflowError | undefined;
      let interrupted = false;
      let result: Workspace;
      try {
        result = await readOrWrite((workspace) => {
          const priorApproval = workspace.events.some((event) =>
            event.type === 'approved' && event.operationId === draft.id,
          );
          if (priorApproval) return workspace;
          const findings = checkDraft(workspace.current, draft).filter((finding) => finding.blocking);
          if (findings.length > 0) {
            rejection = new WorkflowError(findings[0].code, findings[0].message);
            return appendEvent(workspace, {
              type: 'approval-blocked',
              baseId: draft.baseId,
              operationId: draft.id,
              source: draft.source,
              scenario: draft.scenario,
              detail: rejection.message,
              codes: findings.map((finding) => finding.code),
            });
          }
          interrupted = (import.meta.env.MODE === 'review' || import.meta.env.MODE === 'test') && simulateWriteFailure;
          const version = newVersion(workspace, previewDraft(workspace.current, draft));
          return commitVersion(workspace, version, {
            type: 'approved',
            detail: draft.deferredReason.trim() || 'Предложение подтверждено.',
            operationId: draft.id,
            source: draft.source,
            scenario: draft.scenario,
          });
        }, () => interrupted);
      } catch (error) {
        if ((import.meta.env.MODE === 'review' || import.meta.env.MODE === 'test') && interrupted) {
          try {
            await readOrWrite((workspace) => appendEvent(workspace, {
              type: 'approval-blocked',
              baseId: draft.baseId,
              operationId: draft.id,
              source: 'fixture',
              scenario: draft.scenario,
              detail: 'Проверочная транзакция прервана до завершения.',
              codes: ['not-saved'],
            }));
          } catch {
            // Storage can be unavailable after an interrupted write.
          }
        }
        throw error;
      }
      if (rejection) throw rejection;
      return result;
    },

    restore(versionId: string, baseId: string) {
      return readOrWrite((workspace) => {
        if (baseId !== workspace.current.id) throw staleDraft();
        const oldVersion = workspace.versions.find((version) => version.id === versionId);
        if (!oldVersion) throw new WorkflowError('missing-version', 'Версии нет в истории кампании.');
        if (oldVersion.id === workspace.current.id) return workspace;
        const version = newVersion(workspace, oldVersion, oldVersion.id);
        return commitVersion(workspace, version, {
          type: 'restored',
          detail: `Восстановлено содержимое версии ${oldVersion.number}.`,
        });
      });
    },
  };
}
