import { useEffect, useMemo, useState } from 'react'
import {
  checkDraft, clientMessage, createWorkspaceStore, initialWorkspace, riskyMaterials,
  type CampaignVersion, type Draft, type MaterialId, type Workspace,
} from './workflow'
import { draftSchema } from './domain/campaign'
import { analyzeLive } from './adapters/liveAnalyzer'
import { Desk, Inbox } from './features/Desk'
import { Proof } from './features/Proof'
import { Press, type Pressed } from './features/Press'
import { XRay, loadLastRun, saveLastRun, type LastRun, type XRaySection } from './features/XRay'
import { Intro } from './features/Intro'
import { examples } from './features/Desk'
import { History } from './features/History'
import './styles.css'

type Screen = 'intro' | 'desk' | 'proof' | 'press'

const introKey = 'rebrief-intro-seen'
const introSeen = () => { try { return localStorage.getItem(introKey) === '1' } catch { return false } }

const steps: { id: Screen; label: string }[] = [
  { id: 'intro', label: 'Зачем' },
  { id: 'desk', label: 'Стол' },
  { id: 'proof', label: 'Корректура' },
  { id: 'press', label: 'В печать' },
]

function readableError(error: unknown) {
  return error instanceof Error ? error.message : 'Не удалось завершить действие. Попробуйте ещё раз.'
}

export default function App() {
  const store = useMemo(createWorkspaceStore, [])
  const [workspace, setWorkspace] = useState<Workspace>(initialWorkspace)
  const [ready, setReady] = useState(false)
  const [busy, setBusy] = useState(false)
  const [input, setInput] = useState(clientMessage)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [flagged, setFlagged] = useState<MaterialId[]>([])
  const [pressed, setPressed] = useState<Pressed | null>(null)
  const [focus, setFocus] = useState<MaterialId>('poster')
  const [question, setQuestion] = useState('')
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const [run, setRun] = useState<LastRun | null>(loadLastRun)
  const [xray, setXray] = useState(false)
  const [xraySection, setXraySection] = useState<XRaySection>('workflow')
  const [intro, setIntro] = useState(() => !introSeen())
  const [history, setHistory] = useState(false)
  // Экран, выбранный в меню шагов. null — экран по ходу сценария
  const [view, setView] = useState<Screen | null>(null)

  const current = workspace.current
  const reachable: Record<Screen, boolean> = { intro: true, desk: true, proof: Boolean(draft), press: Boolean(pressed) }
  const auto: Screen = pressed ? 'press' : draft ? 'proof' : intro ? 'intro' : 'desk'
  const screen: Screen = view && reachable[view] ? view : auto
  const findings = draft ? checkDraft(current, draft) : []
  const author = run?.live && run.meta ? `AI · ${run.meta.model}` : 'правила · без модели'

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

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' })
  }, [screen])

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

  function chooseClip(clip: CampaignVersion['clip']) {
    if (clip === current.clip) return
    void perform(async () => {
      setWorkspace(await store.selectClip(clip, current.id))
      setStatus(`Первый кадр ${clip.toUpperCase()} сохранён как версия.`)
    })
  }

  function analyze(text = input, hint = '') {
    if (!text.trim()) return
    void perform(async () => {
      setQuestion('')
      const latest = await store.load()
      const result = await analyzeLive(text.trim(), latest.current)
      const lastRun: LastRun = {
        at: new Date().toISOString(),
        input: text.trim(),
        live: result.live,
        status: result.status,
        message: result.status === 'ready' ? undefined : result.message,
        trace: result.trace,
        raw: result.raw,
        meta: result.meta,
      }
      setRun(lastRun)
      saveLastRun(lastRun)
      setWorkspace(await store.recordAnalysis(latest.current.id, result))
      setView(null)
      if (result.status !== 'ready') {
        await store.saveDraft(null, latest.draft?.id)
        setDraft(null)
        setQuestion(result.message)
        return
      }
      await store.saveDraft(result.draft)
      setFlagged(riskyMaterials(latest.current, result.draft))
      setDraft(result.draft)
      setPressed(null)
      if (hint) setStatus(hint)
    })
  }

  function editDraft(next: Draft) {
    setDraft(next)
    setError('')
    // Валидный черновик сохраняем сразу: правки переживают перезагрузку
    if (draftSchema.safeParse(next).success) void store.saveDraft(next, next.id).catch(() => undefined)
  }

  function discard() {
    if (!draft) return
    void perform(async () => {
      await store.saveDraft(null, draft.id)
      setDraft(null)
      setView('desk')
      setStatus('Правка возвращена на доработку.')
    })
  }

  function approve() {
    if (!draft) return
    void perform(async () => {
      const before = current
      const updated = await store.approve(draft).catch(async (failure: unknown) => {
        const snapshot = await store.load().catch(() => null)
        if (snapshot) setWorkspace((local) => ({ ...local, events: snapshot.events }))
        throw failure
      })
      setWorkspace(updated)
      setPressed({ before, after: updated.current, draft, flagged })
      setDraft(null)
      setView(null)
    })
  }

  function restore(version: CampaignVersion) {
    void perform(async () => {
      const updated = await store.restore(version.id, current.id)
      setWorkspace(updated)
      setDraft(updated.draft)
      setPressed(null)
      setView(null)
      setStatus(`Версия ${version.number} восстановлена как версия ${updated.current.number}.`)
    })
  }

  function openXray(section: XRaySection = 'workflow') {
    setXraySection(section)
    setXray(true)
  }

  function markIntroSeen() {
    try { localStorage.setItem(introKey, '1') } catch { /* приватный режим */ }
    setIntro(false)
  }

  function leaveIntro(example?: 'canonical' | 'promise') {
    markIntroSeen()
    setView('desk')
    if (example) setInput(examples[example === 'promise' ? 1 : 0].text)
    requestAnimationFrame(() => document.querySelector<HTMLElement>(example ? '[data-testid=analyze]' : '#client-message')?.focus())
  }

  const pressHint = '«В печать» открывается после утверждения: снимите красные пометки и нажмите «Утвердить».'

  /** Меню шагов: можно вернуться назад и заглянуть вперёд. */
  function goTo(target: Screen) {
    setError('')
    setStatus('')
    if (target !== 'intro') markIntroSeen()
    if (reachable[target]) { setView(target); return }
    // Корректуры ещё нет — разбираем текст из поля (или пример клиента)
    const text = input.trim() || examples[0].text
    if (!draft) {
      setInput(text)
      analyze(text, target === 'press' ? pressHint : '')
      return
    }
    setView('proof')
    setStatus(pressHint)
  }

  function startOver() {
    setPressed(null)
    setView('desk')
    setFocus('poster')
    setInput('')
    requestAnimationFrame(() => document.getElementById('client-message')?.focus())
  }

  const stale = Boolean(draft && draft.baseId !== current.id)

  return (
    <div className="app" data-screen={screen}>
      <a className="skip-link" href="#main">К рабочей области</a>
      <header className="topbar">
        <button type="button" className="wordmark" onClick={() => goTo('intro')} aria-label="RE:BRIEF — о проекте">
          RE<span>:</span>BRIEF
        </button>
        <ol className="steps" aria-label="Этапы правки">
          {steps.map((step, index) => (
            <li key={step.id}>
              <button type="button" data-testid={`step-${step.id}`} aria-current={screen === step.id ? 'step' : undefined}
                data-ready={reachable[step.id] || (step.id === 'proof' && !busy)} disabled={busy && !reachable[step.id]}
                title={reachable[step.id] ? undefined : step.id === 'proof' ? 'Разобрать текст из поля и открыть корректуру' : 'Откроется после утверждения корректуры'}
                onClick={() => goTo(step.id)}>
                <span className="step-num">0{index + 1}</span> {step.label}
              </button>
            </li>
          ))}
        </ol>
        <div className="topbar-end">
          <span className="version" data-testid="current-version">Версия {current.number}</span>
          <button type="button" className="button button-small button-line" data-testid="history" aria-haspopup="dialog" onClick={() => setHistory(true)}>История</button>
          <button type="button" className="button button-small button-xray" data-testid="open-xray" aria-haspopup="dialog" onClick={() => openXray('workflow')}>AI Workflow</button>
          <button type="button" className="button button-small button-line wide-only-header" data-testid="open-stack" aria-haspopup="dialog" onClick={() => openXray('stack')}>Стек</button>
        </div>
      </header>

      <main id="main" className="main" data-testid={ready ? 'app-ready' : undefined}>
        {(error || status) && (
          <div className="flash">
            {error && <p className="flash-error" role="alert" data-testid="error">{error}</p>}
            {status && <p role="status" data-testid="status">{status}</p>}
          </div>
        )}

        {screen === 'intro' && (
          <Intro onStart={leaveIntro} onFrame={() => { leaveIntro(); setFocus('teaser') }} onXray={() => openXray('workflow')} />
        )}

        {screen === 'desk' && (
          <Desk
            campaign={current}
            focus={focus}
            onFocus={setFocus}
            onClip={chooseClip}
            clipLocked={!ready || busy}
            inbox={<Inbox input={input} onInput={(value) => { setInput(value); setQuestion('') }} onAnalyze={() => analyze()}
              disabled={!ready || busy} busy={busy} question={question} />}
          />
        )}

        {screen === 'proof' && draft && (
          <Proof base={current} draft={draft} findings={findings} stale={stale} busy={busy} author={author}
            onChange={editDraft} onApprove={approve} onDiscard={discard} />
        )}

        {screen === 'press' && pressed && (
          <Press {...pressed} onAgain={startOver} onXray={() => openXray('run')} onHistory={() => setHistory(true)} />
        )}
      </main>

      <footer className="colophon">
        <span>RE:BRIEF — рабочее место продюсера</span>
        <span>FUTURE FORUM — вымышленная кампания</span>
        <span className="colophon-links">
          <button type="button" className="link" onClick={() => openXray('workflow')}>AI Workflow</button>
          <button type="button" className="link" onClick={() => openXray('stack')}>Стек</button>
        </span>
      </footer>

      <XRay open={xray} onClose={() => setXray(false)} run={run} approved={Boolean(pressed)} section={xraySection} />
      <History open={history} onClose={() => setHistory(false)} workspace={workspace} busy={busy} onRestore={restore} />
    </div>
  )
}
