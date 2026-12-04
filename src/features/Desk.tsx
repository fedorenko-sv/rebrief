import type { ReactNode } from 'react'
import { materialIds, materialViews, type CampaignVersion, type MaterialId } from '../workflow'
import { Carrier, FramePicker, materialLabels } from './Carriers'

export const examples = [
  { label: 'Перенос и семьи', text: 'Переносим с 12 на 19 декабря. И добавьте семейную аудиторию.' },
  { label: 'Бесплатно для детей', text: 'Добавьте семьи и напишите, что детям вход бесплатный.' },
  { label: 'Две даты', text: 'Переносим на 19-е или 20-е, ещё уточним.' },
]

type InboxProps = {
  input: string
  onInput: (value: string) => void
  onAnalyze: () => void
  disabled: boolean
  busy: boolean
  question: string
}

export function Inbox({ input, onInput, onAnalyze, disabled, busy, question }: InboxProps) {
  return (
    <section className="inbox" aria-labelledby="inbox-title">
      <p className="label" id="inbox-title">Входящие · команда фестиваля</p>
      <blockquote className="client-note">
        <p>Привет! Переносим с 12 на 19 декабря. И добавьте семейную аудиторию.</p>
        <footer>Анна, Future Forum · 11:42</footer>
      </blockquote>

      <form className="reply" onSubmit={(event) => { event.preventDefault(); onAnalyze() }}>
        <label className="label" htmlFor="client-message">Правка для разбора</label>
        <textarea id="client-message" data-testid="client-message" value={input} rows={4} maxLength={800}
          onChange={(event) => onInput(event.target.value)}
          onKeyDown={(event) => { if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) onAnalyze() }} />
        <div className="chips" role="group" aria-label="Примеры правок">
          {examples.map((example) => (
            <button key={example.label} type="button" className="chip" aria-pressed={input === example.text}
              onClick={() => onInput(example.text)}>{example.label}</button>
          ))}
        </div>
        <button className="button button-ink" data-testid="analyze" type="submit" disabled={disabled || !input.trim()}>
          {busy ? <><span className="pencil-loader" aria-hidden="true" /> Модель читает правку…</> : <>Разобрать правку <span aria-hidden="true">→</span></>}
        </button>
      </form>

      {question && (
        <div className="query" role="alert" data-testid="error">
          <span className="hand">вопрос к клиенту</span>
          <p>{question}</p>
        </div>
      )}
    </section>
  )
}

type DeskProps = {
  campaign: CampaignVersion
  focus: MaterialId
  onFocus: (material: MaterialId) => void
  onClip: (clip: CampaignVersion['clip']) => void
  clipLocked: boolean
  inbox: ReactNode
}

export function Desk({ campaign, focus, onFocus, onClip, clipLocked, inbox }: DeskProps) {
  const views = materialViews(campaign)
  const rest = materialIds.filter((material) => material !== focus)
  return (
    <div className="desk">
      {inbox}
      <section className="stage" data-testid="stage" aria-label="Носитель в работе">
        <Carrier material={focus} campaign={campaign} view={views[focus]} />
        <p className="caption">
          <span>{materialLabels[focus]}</span>
          <span>утверждённая версия {campaign.number}</span>
          <span>{campaign.audiences.includes('families') ? 'профессионалы и семьи' : 'профессионалы'}</span>
        </p>
        {focus === 'teaser' && (
          <div className="stage-frames">
            <span className="label">Первый кадр тизера</span>
            <FramePicker current={campaign.clip} disabled={clipLocked} onChange={onClip} />
          </div>
        )}
      </section>
      <aside className="stack" aria-label="Другие носители">
        <p className="label">Носители кампании</p>
        <div className="material-tabs" role="group" aria-label="Носители кампании">
          {materialIds.map((material) => (
            <button key={material} type="button" data-testid={`material-${material}`} aria-pressed={material === focus}
              onClick={() => onFocus(material)}>{materialLabels[material]}</button>
          ))}
        </div>
        <ul className="stack-list">
          {rest.map((material) => (
            <li key={material}>
              <button type="button" className="stack-item" onClick={() => onFocus(material)} aria-label={`Вывести в центр: ${materialLabels[material]}`}>
                <span className="stack-thumb" aria-hidden="true" inert>
                  <Carrier material={material} campaign={campaign} view={views[material]} compact />
                </span>
                <span className="stack-name">{materialLabels[material]}</span>
              </button>
            </li>
          ))}
        </ul>
        {focus !== 'teaser' && (
          <div className="stack-frames">
            <span className="label">Первый кадр тизера</span>
            <FramePicker current={campaign.clip} disabled={clipLocked} onChange={onClip} />
          </div>
        )}
      </aside>
    </div>
  )
}
