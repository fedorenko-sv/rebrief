import { useEffect, useRef } from 'react'
import { formatDate, type CampaignVersion, type Workspace } from '../workflow'

type HistoryProps = {
  open: boolean
  onClose: () => void
  workspace: Workspace
  busy: boolean
  onRestore: (version: CampaignVersion) => void
}

const sourceNames: Record<string, string> = { live: 'Gemini', demo: 'демо', manual: 'правила', fixture: 'сценарий' }

export function History({ open, onClose, workspace, busy, onRestore }: HistoryProps) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const element = dialog.current
    if (!element) return
    if (open && !element.open) element.showModal()
    if (!open && element.open) element.close()
  }, [open])

  const current = workspace.current
  return (
    <dialog ref={dialog} className="drawer" aria-labelledby="history-title" onClose={onClose}
      onClick={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <div className="drawer-inner" data-testid="history-panel">
        <header className="drawer-head">
          <h2 id="history-title">История</h2>
          <button type="button" className="button button-small button-line" onClick={onClose} autoFocus>Закрыть</button>
        </header>
        <p className="label">Версии</p>
        <ul className="versions">
          {[...workspace.versions].reverse().map((version) => (
            <li key={version.id}>
              <div>
                <strong>Версия {version.number}</strong>
                <span>{formatDate(version.date)} · кадр {version.clip.toUpperCase()} · {version.audiences.includes('families') ? 'с семьями' : 'профессионалы'}</span>
              </div>
              {version.id === current.id
                ? <span className="hand">текущая</span>
                : <button type="button" className="button button-small button-line" data-testid={`restore-${version.id}`} disabled={busy} onClick={() => onRestore(version)}>Вернуть</button>}
            </li>
          ))}
        </ul>
        {workspace.events.length > 0 && <>
          <p className="label">Журнал</p>
          <ol className="events" data-testid="events">
            {[...workspace.events].reverse().map((event) => (
              <li key={event.id} data-type={event.type}>
                <time dateTime={event.at}>{new Date(event.at).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}</time>
                <span>{event.detail}</span>
                {event.source && <small>{sourceNames[event.source] ?? event.source}</small>}
              </li>
            ))}
          </ol>
        </>}
      </div>
    </dialog>
  )
}
