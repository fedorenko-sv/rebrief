import { useEffect, useRef } from 'react'
import type { TraceStep } from '../adapters/liveAnalyzer'

export type LastRun = {
  at: string
  input: string
  live: boolean
  status: string
  message?: string
  trace: TraceStep[]
  raw?: string
  meta?: { model: string; latencyMs: number; tokens: number | null }
}

const traceKey = 'rebrief-last-trace'

export function saveLastRun(run: LastRun) {
  try { localStorage.setItem(traceKey, JSON.stringify(run)) } catch { /* приватный режим: X-RAY покажет текущую сессию */ }
}

export function loadLastRun(): LastRun | null {
  try {
    const value = localStorage.getItem(traceKey)
    return value ? JSON.parse(value) as LastRun : null
  } catch {
    return null
  }
}

const chain: { id: string; label: string; note: string; steps: TraceStep['step'][] }[] = [
  { id: 'input', label: 'Реплика', note: 'текст клиента, до 800 знаков', steps: [] },
  { id: 'model', label: 'Модель', note: 'Gemini, structured output, ключ только на сервере', steps: ['request', 'model'] },
  { id: 'zod', label: 'Zod', note: 'ответ сверяется с контрактом операций', steps: ['zod'] },
  { id: 'quotes', label: 'Цитаты', note: 'каждая операция — дословный фрагмент реплики', steps: ['quotes'] },
  { id: 'date', label: 'Дата', note: 'новая дата есть в тексте и не равна текущей', steps: ['date'] },
  { id: 'promises', label: 'Обещания', note: 'цены, скидки, «бесплатно» — к человеку', steps: ['promises'] },
  { id: 'human', label: 'Человек', note: 'красные пометки сняты → утверждение', steps: [] },
]

const lessons = [
  {
    title: 'Старая дата сходила за новую',
    before: 'mentioned.includes(dateOp.date)',
    wrong: 'В «с 12 на 19 декабря» упомянуты обе даты. Если модель вернёт 12, проверка «дата есть в тексте» пройдёт, и событие «перенесут» на тот же день.',
    noticed: 'При чтении заготовки liveAnalyzer, до первого запуска. Закрепил тестом.',
    fix: 'Новая дата должна быть в реплике и отличаться от текущей. Иначе — вопрос человеку.',
    commit: '37731c1',
  },
  {
    title: 'Обещание помечалось, но не останавливало',
    before: 'trace.push({ step: "promises", ok: false })',
    wrong: '«Детям вход бесплатный» попадал только в trace, кнопка «Утвердить» оставалась активной. Правку человека повторно не проверяли.',
    noticed: 'Сверил заготовку с разделом «Приёмка» брифа.',
    fix: 'Проверка в checkDraft блокирует утверждение, пока текст не исправлен или не отмечено «клиент согласовал».',
    commit: '37731c1',
  },
  {
    title: 'Модель дописала своё рассуждение в анонс',
    before: '"…для всей семьи. Context length test. No, let\'s keep it proper length."',
    wrong: 'Gemini 3 «думал вслух» прямо в поле telegram. Ответ формально проходил схему, и мусор попал бы на корректуру как черновик AI.',
    noticed: 'Вызывал продакшен вручную после деплоя. Моки такого не предусматривали.',
    fix: 'Тексты с переносами и латинскими служебными фразами — нарушение контракта. Рассуждение вынесено в отдельные части (thinkingLevel), в схеме задан maxLength.',
    commit: 'd433ef6',
  },
  {
    title: 'Gemini не отвечает из моего региона',
    before: "export const config = { runtime: 'edge' }",
    wrong: 'Первый реальный запрос вернул 400 «User location is not supported». Edge-функция исполняется рядом с пользователем, и тот же отказ получил бы и посетитель.',
    noticed: 'Первый живой вызов API с ключом.',
    fix: 'Функция закреплена за регионом iad1. Локально живой путь покрыт тестами с замоканным fetch.',
    commit: '37731c1',
  },
  {
    title: 'Поле правки исчезало посреди набора',
    before: '{attention ? <textarea … /> : <button>Править</button>}',
    wrong: 'Поле показывалось, пока на носителе есть красная пометка. Стоило стереть «бесплатный» — пометка снималась, и textarea пропадала под курсором.',
    noticed: 'Упал e2e «детям вход бесплатный»: повторный ввод в поле не дождался элемента.',
    fix: 'После первого фокуса или ввода поле остаётся открытым, пометка снимается рядом с ним.',
    commit: '523859b',
  },
]

const stack = [
  ['Интерфейс', 'React 19 · TypeScript · Vite 7'],
  ['Контракты', 'Zod 4 на клиенте и на сервере'],
  ['Модель', 'Gemini Flash · structured output'],
  ['Сервер', 'Vercel Edge Function'],
  ['Хранение', 'IndexedDB · атомарное утверждение'],
  ['Проверки', 'Vitest · Playwright · ESLint'],
  ['Разработка', 'Codex — каркас · Claude Code — редизайн'],
  ['Медиа', 'генерация по промптам · FFmpeg'],
]

function status(run: LastRun | null, steps: TraceStep['step'][], id: string, approved: boolean) {
  if (!run) return 'idle'
  if (id === 'input') return 'ok'
  if (id === 'human') return approved ? 'ok' : run.status === 'ready' ? 'wait' : 'idle'
  const found = run.trace.filter((step) => steps.includes(step.step))
  if (found.some((step) => !step.ok)) return 'fail'
  if (found.length) return 'ok'
  return run.trace.some((step) => step.step === 'fallback') ? 'skip' : 'idle'
}

export function XRay({ open, onClose, run, approved }: { open: boolean; onClose: () => void; run: LastRun | null; approved: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const element = dialog.current
    if (!element) return
    if (open && !element.open) element.showModal()
    if (!open && element.open) element.close()
  }, [open])

  const fallback = run?.trace.find((step) => step.step === 'fallback')

  return (
    <dialog ref={dialog} className="xray" aria-labelledby="xray-title" data-testid="xray" onClose={onClose}
      onClick={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <div className="xray-inner">
        <header className="xray-head">
          <div>
            <p className="label">Изнанка · как это устроено</p>
            <h2 id="xray-title">X-RAY</h2>
          </div>
          <button type="button" className="button button-ghost" onClick={onClose} autoFocus>Закрыть <kbd>Esc</kbd></button>
        </header>

        <section aria-labelledby="xray-chain">
          <h3 id="xray-chain" className="xray-h">AI предлагает → код проверяет → человек утверждает</h3>
          <ol className="chain">
            {chain.map((node) => (
              <li key={node.id} data-state={status(run, node.steps, node.id, approved)}>
                <strong>{node.label}</strong>
                <span>{node.note}</span>
              </li>
            ))}
          </ol>
        </section>

        <div className="xray-grid">
          <section aria-labelledby="xray-trace">
            <h3 id="xray-trace" className="xray-h">Последний разбор</h3>
            {run ? (
              <>
                <p className="xray-meta">
                  {new Date(run.at).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                  {' · '}{run.live ? `живой · ${run.meta?.model}` : 'запасной разбор'}
                  {run.meta ? ` · ${run.meta.latencyMs} мс · токенов ${run.meta.tokens ?? '—'}` : ''}
                </p>
                <p className="xray-input">«{run.input}»</p>
                {fallback && <p className="xray-why" data-testid="xray-fallback">Почему без модели: {run.trace.find((step) => !step.ok)?.detail}. Черновик собрали локальные правила.</p>}
                <ol className="trace" data-testid="xray-trace">
                  {run.trace.map((step, index) => (
                    <li key={index} data-ok={step.ok}><code>{step.step}</code><span>{step.detail}</span></li>
                  ))}
                </ol>
                {run.message && <p className="xray-meta">Итог: {run.message}</p>}
                <details className="raw">
                  <summary>Сырой ответ модели</summary>
                  <pre>{run.raw ? pretty(run.raw) : 'Модель не ответила — сырого ответа нет.'}</pre>
                </details>
              </>
            ) : <p className="xray-meta">Разберите правку — здесь появится каждый шаг проверки.</p>}
          </section>

          <section aria-labelledby="xray-stack">
            <h3 id="xray-stack" className="xray-h">Стек</h3>
            <dl className="stack-grid">
              {stack.map(([term, value]) => <div key={term}><dt>{term}</dt><dd>{value}</dd></div>)}
            </dl>
          </section>
        </div>

        <section aria-labelledby="xray-lessons">
          <h3 id="xray-lessons" className="xray-h">Где AI ошибся при разработке</h3>
          <ul className="lessons">
            {lessons.map((lesson) => (
              <li key={lesson.title}>
                <h4>{lesson.title}</h4>
                <code className="lesson-before">{lesson.before}</code>
                <dl>
                  <dt>Что не так</dt><dd>{lesson.wrong}</dd>
                  <dt>Как заметил</dt><dd>{lesson.noticed}</dd>
                  <dt>Исправление</dt><dd>{lesson.fix}</dd>
                </dl>
                <span className="lesson-commit">коммит {lesson.commit}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </dialog>
  )
}

function pretty(raw: string) {
  try { return JSON.stringify(JSON.parse(raw), null, 2) } catch { return raw }
}
