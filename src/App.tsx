import { useEffect, useMemo, useState } from 'react'
import {
  ambiguousMessage, analyzeMessage, checkDraft, clientMessage, createWorkspaceStore,
  draftMaterialViews, initialWorkspace, materialViews, previewDraft,
  type CampaignVersion, type Draft, type MaterialId, type ScenarioId, type Workspace,
} from './workflow'
import { CampaignStage, FramePicker, MaterialTabs } from './features/CampaignStage'
import { ProjectNotes } from './features/ProjectNotes'
import './styles.css'

const reviewMode = import.meta.env.MODE === 'review'
const scenarios: Record<ScenarioId, string> = {
  F01: 'Неполный ответ',
  F02: 'Неоднозначная дата',
  F03: 'Лишнее обещание',
  F04: 'Старая дата в тизере',
  F05: 'Потерянный кадр',
  F06: 'Две вкладки',
  F07: 'Ошибка записи',
}

function readableError(error: unknown) {
  return error instanceof Error ? error.message : 'Не удалось завершить действие. Попробуйте ещё раз.'
}

function displayDate(date: string) {
  return new Intl.DateTimeFormat('ru-RU', {
    day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC',
  }).format(new Date(date))
}

export default function App() {
  const store = useMemo(createWorkspaceStore, [])
  const [workspace, setWorkspace] = useState<Workspace>(initialWorkspace)
  const [ready, setReady] = useState(false)
  const [busy, setBusy] = useState(false)
  const [input, setInput] = useState(clientMessage)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [material, setMaterial] = useState<MaterialId>('poster')
  const [comparison, setComparison] = useState<'before' | 'after'>('after')
  const [page, setPage] = useState<'studio' | 'workflow' | 'stack'>('studio')
  const [history, setHistory] = useState(false)
  const [review, setReview] = useState(false)
  const [reviewConfirmed, setReviewConfirmed] = useState(false)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const [scenario, setScenario] = useState<ScenarioId | undefined>()
  const [failedDraftId, setFailedDraftId] = useState('')

  const current = workspace.current
  const draftIsCurrent = draft?.baseId === current.id
  const draftCampaign = draft && draftIsCurrent ? previewDraft(current, draft) : null
  const proposedViews = draft && draftIsCurrent ? draftMaterialViews(current, draft) : null
  const findings = draft ? checkDraft(current, draft) : []
  const isBlocked = findings.some((finding) => finding.blocking)
  const showDraft = comparison === 'after' && Boolean(draftCampaign && proposedViews)
  const activeCampaign = showDraft && draftCampaign ? draftCampaign : current
  const activeViews = showDraft && proposedViews ? proposedViews : materialViews(current)

  useEffect(() => {
    let cancelled = false
    store.load().then((loaded) => {
      if (cancelled) return
      setWorkspace(loaded)
      setDraft(loaded.draft)
      if (loaded.draft) setInput(loaded.draft.input)
      setReady(true)
    }).catch((failure: unknown) => {
      if (!cancelled) setError(readableError(failure))
    })
    return () => { cancelled = true }
  }, [store])

  async function perform(action: () => Promise<void>) {
    if (busy || !ready) return
    setBusy(true)
    setError('')
    setStatus('')
    try {
      await action()
    } catch (failure) {
      setError(readableError(failure))
    } finally {
      setBusy(false)
    }
  }

  function resetReview() {
    setReview(false)
    setReviewConfirmed(false)
  }

  function chooseFrame(clip: CampaignVersion['clip']) {
    if (clip === current.clip || draft) return
    void perform(async () => {
      const updated = await store.selectClip(clip, current.id)
      setWorkspace(updated)
      setStatus('Первый кадр сохранён.')
    })
  }

  function chooseScenario(next: string) {
    const selection = (next || undefined) as ScenarioId | undefined
    setScenario(selection)
    setInput(selection === 'F02' ? ambiguousMessage : clientMessage)
    setError('')
    setStatus('')
  }

  function runAnalysis() {
    void perform(async () => {
      const latest = await store.load()
      const result = analyzeMessage(input, latest.current, reviewMode ? scenario : undefined)
      setWorkspace(await store.recordAnalysis(latest.current.id, result))
      resetReview()
      if (result.status !== 'ready') {
        await store.saveDraft(null, latest.draft?.id)
        setDraft(null)
        setError(result.message)
        return
      }
      await store.saveDraft(result.draft)
      setDraft(result.draft)
      setComparison('after')
      setStatus('Предложение готово. Сравните материалы и уточните формулировки.')
    })
  }

  function updateDraft(next: Draft) {
    setDraft(next)
    resetReview()
    setError('')
  }

  function startReview() {
    if (!draft) return
    void perform(async () => {
      setWorkspace(await store.recordCheck(draft))
      setReview(true)
      setReviewConfirmed(false)
      await store.saveDraft(draft)
    })
  }

  function discardDraft() {
    if (!draft) return
    void perform(async () => {
      await store.saveDraft(null, draft.id)
      setDraft(null)
      resetReview()
      setStatus('Предложение возвращено на доработку. Можно уточнить сообщение.')
    })
  }

  function approve() {
    if (!draft || !review || !reviewConfirmed || isBlocked) return
    void perform(async () => {
      const failThisTime = reviewMode && draft.scenario === 'F07' && failedDraftId !== draft.id
      if (failThisTime) setFailedDraftId(draft.id)
      const updated = await store.approve(draft, failThisTime).catch(async (failure: unknown) => {
        const snapshot = await store.load().catch(() => null)
        if (snapshot) setWorkspace((local) => ({ ...local, events: snapshot.events }))
        throw failure
      })
      setWorkspace(updated)
      setDraft(null)
      resetReview()
      setStatus(`Версия ${updated.current.number} утверждена и сохранена в этом браузере.`)
    })
  }

  function restore(version: CampaignVersion) {
    void perform(async () => {
      const updated = await store.restore(version.id, current.id)
      setWorkspace(updated)
      setDraft(updated.draft)
      resetReview()
      setStatus(`Версия ${version.number} восстановлена как версия ${updated.current.number}.`)
    })
  }

  function openPage(next: typeof page) {
    setPage(next)
    window.scrollTo({ top: 0, behavior: 'instant' })
  }

  return (
    <div className="shell">
      <a className="skip-link" href="#main">К рабочей области</a>
      <header className="app-header">
        <div className="header-inner">
          <button className="brand" onClick={() => openPage('studio')} aria-label="RE:BRIEF, студия">
            <span className="brand-mark" aria-hidden="true"><i /><i /><i /></span>
            RE<span className="brand-colon">:</span>BRIEF
          </button>
          <nav className="primary-nav" aria-label="Разделы">
            <button aria-current={page === 'studio' ? 'page' : undefined} onClick={() => openPage('studio')}>Студия</button>
            <button aria-current={page === 'workflow' ? 'page' : undefined} onClick={() => openPage('workflow')}>AI Workflow</button>
            <button aria-current={page === 'stack' ? 'page' : undefined} onClick={() => openPage('stack')}>Стек</button>
          </nav>
          <div className="header-end"><span className="status-dot" /> Демо-кампания</div>
        </div>
      </header>

      {page !== 'studio' ? (
        <main id="main" className="notes-main"><ProjectNotes page={page} /></main>
      ) : (
        <main id="main" className="workspace-main" data-testid={ready ? 'app-ready' : undefined}>
          <section className="campaign-heading" aria-labelledby="campaign-title">
            <div>
              <p className="eyebrow"><span /> Студия клиентских правок</p>
              <h1 id="campaign-title">Future Forum<span> 2026</span></h1>
              <p className="campaign-note">Одна правка клиента. Четыре носителя одной кампании.</p>
            </div>
            <div className="campaign-meta">
              <div className="version-chip" data-testid="current-version">
                <span className="status-dot" />
                Версия {current.number}
              </div>
              <button className="button button-secondary history-button" data-testid="history" aria-expanded={history} onClick={() => setHistory(!history)}>
                <span aria-hidden="true">↺</span> История
              </button>
            </div>
          </section>

          {reviewMode && <div className="review-banner" data-testid="mode-review">
            <label htmlFor="scenario">Стенд проверки · контрольный сценарий</label>
            <select id="scenario" data-testid="scenario-select" value={scenario ?? ''} onChange={(event) => chooseScenario(event.target.value)}>
              <option value="">Без подмены</option>
              {Object.entries(scenarios).map(([id, label]) => <option key={id} value={id}>{id} · {label}</option>)}
            </select>
          </div>}

          {history && <section className="history-panel panel" data-testid="history-panel" aria-label="История версий">
            <h2>История версий</h2>
            <ul className="versions">
              {[...workspace.versions].sort((a, b) => b.number - a.number).map((version) => (
                <li key={version.id}>
                  <div><strong>Версия {version.number}</strong><span>{displayDate(version.date)} · Кадр {version.clip.toUpperCase()}</span></div>
                  {version.id === current.id
                    ? <span className="history-current">Текущая</span>
                    : <button className="button button-secondary" data-testid={`restore-${version.id}`} onClick={() => restore(version)} disabled={busy}>Восстановить</button>}
                </li>
              ))}
            </ul>
            {workspace.events.length > 0 && <details className="event-history">
              <summary>События этой сессии</summary>
              <ul>{[...workspace.events].reverse().map((event) => <li key={event.id}>
                <time dateTime={event.at}>{new Date(event.at).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}</time>
                {' · '}<span>{event.detail}</span>
              </li>)}</ul>
            </details>}
          </section>}

          <div className="studio-grid">
            <aside className="studio-sidebar" aria-label="Работа с клиентской правкой">
              <section className="panel frame-panel" aria-label="Выбор первого кадра">
                <FramePicker current={current.clip} disabled={!ready || busy || !!draft} onChange={chooseFrame} />
              </section>
              <section className="panel client-panel">
                <div className="panel-title"><span className="panel-icon" aria-hidden="true">⌑</span><h2>Правка клиента</h2></div>
                <div className="client-identity"><span className="client-avatar">FF</span><div><strong>Команда фестиваля</strong><small>Входящее сообщение</small></div></div>
                <label className="sr-only" htmlFor="client-message">Сообщение клиента</label>
                <textarea id="client-message" data-testid="client-message" value={input} onChange={(event) => setInput(event.target.value)} maxLength={800} rows={4} />
                <button className="button button-primary analyze-button" data-testid="analyze" disabled={!ready || busy || !input.trim()} onClick={runAnalysis}>
                  Разобрать правку <span aria-hidden="true">↗</span>
                </button>
                <p className="mode-label">{draft?.source === 'manual' ? 'Демо-разбор · локальные правила' : 'Демо-разбор · подготовленный сценарий'}</p>
              </section>

              {error && <p className="notice notice-error" role="alert" data-testid="error">{error}</p>}
              {status && <p className="notice" role="status" data-testid="issue">{status}</p>}

              {draft && <section className="panel decisions-panel" data-testid="draft" aria-labelledby="draft-title">
                <div className="panel-title"><span className="panel-icon" aria-hidden="true">⇄</span><h2 id="draft-title">Предложение правок</h2></div>
                <div className="change-options">
                  {draft.date && <label>
                    <input type="checkbox" data-testid="accept-date" checked={draft.useDate} onChange={(event) => updateDraft({ ...draft, useDate: event.target.checked })} />
                    <span><strong>Перенести событие</strong><small>{displayDate(current.date)} → {displayDate(draft.date)} · 4 носителя</small></span>
                  </label>}
                  {draft.addFamilies && <label>
                    <input type="checkbox" data-testid="accept-audience" checked={draft.useAudience} onChange={(event) => updateDraft({ ...draft, useAudience: event.target.checked })} />
                    <span><strong>Добавить семьи</strong><small>Профессиональная аудитория сохраняется</small></span>
                  </label>}
                  {Object.keys(draft.texts).length > 0 && <label>
                    <input type="checkbox" checked={draft.useTexts} onChange={(event) => updateDraft({ ...draft, useTexts: event.target.checked })} />
                    <span><strong>Обновить формулировки</strong><small>Можно отредактировать анонс</small></span>
                  </label>}
                </div>

                {draft.texts.telegram !== undefined && draft.useTexts && <label className="field-label">
                  Текст Telegram-анонса
                  <textarea data-testid="text-telegram" rows={4} maxLength={320} value={draft.texts.telegram} onChange={(event) => updateDraft({ ...draft, texts: { ...draft.texts, telegram: event.target.value } })} />
                </label>}
                {((draft.date && !draft.useDate) || (draft.addFamilies && !draft.useAudience)) && <label className="field-label">
                  Почему часть запроса отложена
                  <textarea rows={2} maxLength={320} value={draft.deferredReason} onChange={(event) => updateDraft({ ...draft, deferredReason: event.target.value })} />
                </label>}

                <div className="decision-buttons">
                  <button className="button button-secondary" onClick={discardDraft} disabled={busy}>На доработку</button>
                  <button className="button button-dark" data-testid="review" onClick={startReview} disabled={busy || !draftIsCurrent}>Проверить</button>
                </div>
              </section>}
            </aside>

            <section className="campaign-panel panel" aria-labelledby="material-title">
              <div className="materials-heading">
                <div><h2 id="material-title">Материалы</h2><p>Кампания технологического фестиваля</p></div>
                {draft && <div className="comparison" aria-label="Сравнение версий">
                  <button data-testid="compare-before" aria-pressed={comparison === 'before'} onClick={() => setComparison('before')}>До</button>
                  <button data-testid="compare-after" aria-pressed={comparison === 'after'} onClick={() => setComparison('after')}>После</button>
                </div>}
              </div>
              <MaterialTabs active={material} onChange={setMaterial} />
              <CampaignStage material={material} campaign={activeCampaign} view={activeViews[material]} />
              <div className="stage-footer">
                <span><span className={showDraft ? 'draft-dot' : 'status-dot'} />{showDraft ? 'Предпросмотр черновика' : 'Утверждённая версия'}</span>
                <span>{activeCampaign.audiences.includes('families') ? 'Профессионалы и семьи' : 'Профессионалы'}</span>
              </div>
            </section>

            {draft && review && <section className="panel qa-panel" data-testid="qa-results" aria-label="Проверка перед утверждением">
              <div className="panel-title"><span className="panel-icon" aria-hidden="true">✓</span><h2>Проверка перед утверждением</h2></div>
              {findings.length
                ? <ul className="findings">{findings.map((finding, index) => <li key={`${finding.code}-${index}`} data-blocking={finding.blocking}>{finding.message}</li>)}</ul>
                : <p className="checks-ok">Версия, дата и выбранный кадр согласованы.</p>}
              {!isBlocked && <label className="review-confirm">
                <input type="checkbox" data-testid="review-confirm" checked={reviewConfirmed} onChange={(event) => setReviewConfirmed(event.target.checked)} />
                <span>Я сверил материалы и текст с сообщением клиента</span>
              </label>}
              <button className="button button-primary" data-testid="approve" disabled={busy || !draftIsCurrent || !reviewConfirmed || isBlocked} onClick={approve}>Утвердить кампанию <span aria-hidden="true">↗</span></button>
            </section>}
          </div>
        </main>
      )}
      <footer className="app-footer"><span>RE:BRIEF · Сергей Федоренко</span><span>FUTURE FORUM — вымышленная кампания</span></footer>
    </div>
  )
}
