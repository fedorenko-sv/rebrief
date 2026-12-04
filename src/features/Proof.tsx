import { useRef, useState, type CSSProperties } from 'react'
import {
  draftMaterialViews, formatDate, materialViews, previewDraft, riskyMaterials,
  type CampaignVersion, type Draft, type Finding, type MaterialId,
} from '../workflow'
import { Carrier, materialLabels, type Ink } from './Carriers'

export const printOrder: MaterialId[] = ['poster', 'landing', 'teaser', 'telegram']

type ProofProps = {
  base: CampaignVersion
  draft: Draft
  findings: Finding[]
  stale: boolean
  busy: boolean
  author: string
  onChange: (draft: Draft) => void
  onApprove: () => void
  onDiscard: () => void
}

export function Proof({ base, draft, findings, stale, busy, author, onChange, onApprove, onDiscard }: ProofProps) {
  const [side, setSide] = useState<'before' | 'after'>('after')
  const before = materialViews(base)
  const after = draftMaterialViews(base, draft)
  const preview = previewDraft(base, draft)
  const risky = riskyMaterials(base, draft)
  const blocking = findings.filter((finding) => finding.blocking)
  const general = blocking.filter((finding) => !finding.material)
  const dateChanged = preview.date !== base.date
  const deferred = (draft.date && !draft.useDate) || (draft.addFamilies && !draft.useAudience)
  const marks = blocking.length

  const setText = (material: MaterialId, text: string) => onChange({
    ...draft,
    texts: { ...draft.texts, [material]: text },
    confirmedPromises: (draft.confirmedPromises ?? []).filter((item) => item !== material),
  })
  const confirm = (material: MaterialId) => onChange({
    ...draft,
    confirmedPromises: [...new Set([...(draft.confirmedPromises ?? []), material])],
  })

  return (
    <div className="proof" data-testid="draft">
      <header className="proof-head">
        <div>
          <p className="label">Корректура · правка к версии {base.number}</p>
          <h1 className="proof-title">Корректура</h1>
          <p className="proof-quote">«{draft.input}»</p>
        </div>
        <div className="proof-controls">
          <div className="segmented" role="group" aria-label="Сравнение версий">
            <button type="button" data-testid="compare-before" aria-pressed={side === 'before'} onClick={() => setSide('before')}>До</button>
            <button type="button" data-testid="compare-after" aria-pressed={side === 'after'} onClick={() => setSide('after')}>После</button>
          </div>
        </div>
      </header>

      <fieldset className="operations">
        <legend className="label">Что предложено · {author}</legend>
        {draft.date && (
          <label className="operation">
            <input type="checkbox" data-testid="accept-date" checked={draft.useDate}
              onChange={(event) => onChange({ ...draft, useDate: event.target.checked })} />
            <span><strong>Перенести событие</strong><small>{formatDate(base.date)} → {formatDate(draft.date)} · все 4 носителя</small></span>
          </label>
        )}
        {draft.addFamilies && (
          <label className="operation">
            <input type="checkbox" data-testid="accept-audience" checked={draft.useAudience}
              onChange={(event) => onChange({ ...draft, useAudience: event.target.checked })} />
            <span><strong>Добавить семьи</strong><small>профессионалы остаются</small></span>
          </label>
        )}
        {Object.keys(draft.texts).length > 0 && (
          <label className="operation">
            <input type="checkbox" data-testid="accept-texts" checked={draft.useTexts}
              onChange={(event) => onChange({ ...draft, useTexts: event.target.checked })} />
            <span><strong>Новые формулировки</strong><small>можно править на полях</small></span>
          </label>
        )}
        {deferred && (
          <label className="deferred">
            <span className="hand">почему часть отложена?</span>
            <textarea rows={2} maxLength={320} value={draft.deferredReason} aria-label="Почему часть запроса отложена"
              onChange={(event) => onChange({ ...draft, deferredReason: event.target.value })} />
          </label>
        )}
      </fieldset>

      <ol className="sheets" aria-label="Носители на корректуре">
        {printOrder.map((material, index) => {
          const changed = after[material].copy !== before[material].copy
          const attention = blocking.some((finding) => finding.material === material && finding.code === 'risky-promise')
          const ink: Ink = side === 'before' ? 'set' : attention ? 'attention' : changed ? 'draft' : 'set'
          return (
            <li key={material} className="sheet" data-testid={`proof-${material}`} style={{ '--i': index } as CSSProperties}>
              <Carrier
                material={material}
                campaign={side === 'before' ? base : preview}
                view={side === 'before' ? before[material] : after[material]}
                previousDate={side === 'after' && dateChanged ? base.date : undefined}
                ink={ink}
                compact
              />
              <Margin
                material={material}
                side={side}
                changed={changed}
                oldText={before[material].copy}
                text={after[material].copy}
                editable={draft.useTexts && draft.texts[material] !== undefined}
                author={author}
                findings={blocking.filter((finding) => finding.material === material && finding.code !== 'risky-promise')}
                attention={attention}
                confirmed={risky.includes(material) && !attention}
                onText={(text) => setText(material, text)}
                onConfirm={() => confirm(material)}
              />
            </li>
          )
        })}
      </ol>

      <footer className="proof-bar">
        <div className="proof-status" aria-live="polite">
          {stale
            ? <p className="mark-red">За это время утверждена другая версия. Верните правку на доработку и разберите заново.</p>
            : marks
              ? <p><span className="mark-count" data-testid="marks">{marks}</span> {plural(marks)} — снимите, чтобы утвердить</p>
              : <p><span className="tick" aria-hidden="true">✓</span> Пометок нет. Можно в печать.</p>}
          {general.length > 0 && <ul className="general-marks">{general.map((finding) => <li key={finding.code}>{finding.message}</li>)}</ul>}
        </div>
        <div className="proof-actions">
          <button type="button" className="button button-line" onClick={onDiscard} disabled={busy}>На доработку</button>
          <button type="button" className="button button-red" data-testid="approve" onClick={onApprove} disabled={busy || stale || marks > 0}>
            <span>Утвердить<span className="wide-only"> и в печать</span></span> <span aria-hidden="true">→</span>
          </button>
        </div>
      </footer>
    </div>
  )
}

function plural(count: number) {
  const mod10 = count % 10
  const mod100 = count % 100
  if (mod10 === 1 && mod100 !== 11) return 'красная пометка'
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return 'красные пометки'
  return 'красных пометок'
}

type MarginProps = {
  material: MaterialId
  side: 'before' | 'after'
  changed: boolean
  oldText: string
  text: string
  editable: boolean
  author: string
  findings: Finding[]
  attention: boolean
  confirmed: boolean
  onText: (text: string) => void
  onConfirm: () => void
}

function Margin({ material, side, changed, oldText, text, editable, author, findings, attention, confirmed, onText, onConfirm }: MarginProps) {
  const [editing, setEditing] = useState(false)
  const field = useRef<HTMLTextAreaElement>(null)
  const open = () => {
    setEditing(true)
    requestAnimationFrame(() => field.current?.focus())
  }
  const clean = !attention && findings.length === 0

  return (
    <div className="margin">
      <p className="margin-name">{materialLabels[material]}</p>
      {side === 'after' && changed && (
        <>
          <p className="margin-ai">предложено {author}</p>
          <p className="margin-was"><span className="label">было</span> <s>{oldText}</s></p>
        </>
      )}
      {side === 'after' && attention && (
        <div className="margin-alert">
          <span className="hand hand-red">клиент этого не обещал</span>
          <div className="margin-buttons">
            <button type="button" className="button button-small button-ink" onClick={open}>Исправить</button>
            <button type="button" className="button button-small button-line" data-testid={`confirm-${material}`} onClick={onConfirm}>Клиент согласовал</button>
          </div>
        </div>
      )}
      {side === 'after' && findings.map((finding) => (
        <p key={finding.code} className="hand hand-red margin-finding">{finding.message}</p>
      ))}
      {side === 'after' && editable && (editing || attention ? (
        <label className={`margin-edit${editing ? ' is-open' : ''}`}>
          <span className="label">текст носителя</span>
          <textarea ref={field} data-testid={`text-${material}`} rows={4} maxLength={360} value={text}
            onFocus={() => setEditing(true)}
            onChange={(event) => { setEditing(true); onText(event.target.value) }} />
        </label>
      ) : (
        <button type="button" className="link" data-testid={`edit-${material}`} onClick={open}>Править текст</button>
      ))}
      {side === 'after' && clean && (
        <p className="hand margin-ok"><span aria-hidden="true">✓ </span>{confirmed ? 'клиент согласовал' : 'сверено'}</p>
      )}
    </div>
  )
}
