import type { CSSProperties } from 'react'
import { formatDate, materialViews, riskyMaterials, type CampaignVersion, type Draft, type MaterialId } from '../workflow'
import { Carrier, materialLabels } from './Carriers'
import { printOrder } from './Proof'

/** flagged — носители, где разбор нашёл рискованное обещание (до правок человека). */
export type Pressed = { before: CampaignVersion; after: CampaignVersion; draft: Draft; flagged: MaterialId[] }

type PressProps = Pressed & {
  onAgain: () => void
  onXray: () => void
  onHistory: () => void
}

export function Press({ before, after, draft, flagged, onAgain, onXray, onHistory }: PressProps) {
  const views = materialViews(after)
  const dateMoved = before.date !== after.date
  const familiesAdded = !before.audiences.includes('families') && after.audiences.includes('families')
  const confirmed = riskyMaterials(before, draft).filter((material) => draft.confirmedPromises?.includes(material))
  const rewritten = flagged.filter((material) => !confirmed.includes(material))
  const names = (list: MaterialId[]) => list.map((m) => materialLabels[m]).join(', ')

  const lines = [
    {
      title: 'Одна правка → четыре носителя',
      text: dateMoved
        ? `Дата ${formatDate(before.date)} → ${formatDate(after.date)} на постере, лендинге, тизере и в Telegram.`
        : familiesAdded ? 'Семьи добавлены к аудитории на всех четырёх носителях.' : 'Тексты обновлены на всех четырёх носителях.',
      action: onHistory,
      link: 'версии в истории',
    },
    {
      title: 'Ваш кадр сохранён',
      text: `Тизер по-прежнему открывается кадром ${after.clip.toUpperCase()} — правка его не тронула.`,
      action: onHistory,
      link: 'событие в истории',
    },
    {
      title: 'Система остановила необещанное',
      text: rewritten.length
        ? `Обещание в носителе «${names(rewritten)}» не ушло в печать: утверждение ждало, пока вы перепишете текст.`
        : confirmed.length
          ? `Обещание в носителе «${names(confirmed)}» ушло в печать только после вашей отметки «клиент согласовал».`
          : 'Тексты проверены на цены, скидки и бесплатный вход: новых обещаний нет.',
      action: onXray,
      link: 'проверки в X-RAY',
    },
  ]

  return (
    <div className="press" data-testid="press">
      <header className="press-head">
        <p className="label">Колофон · версия {after.number}</p>
        <h1 className="press-title">В печать<span>.</span></h1>
        <p className="press-sub">Future Forum 2026 · {formatDate(after.date, true).replace(/ г\.$/, "")} · {after.audiences.includes('families') ? 'профессионалы и семьи' : 'профессионалы'}</p>
      </header>
      <ol className="press-prints" aria-label="Утверждённые носители">
        {printOrder.map((material, index) => (
          <li key={material} style={{ '--i': index } as CSSProperties} data-testid={`press-${material}`}>
            <Carrier material={material} campaign={after} view={views[material]} ink="approved" compact />
            <span className="label">{materialLabels[material]}</span>
          </li>
        ))}
      </ol>
      <ol className="press-lines">
        {lines.map((line, index) => (
          <li key={line.title}>
            <span className="press-num">0{index + 1}</span>
            <div>
              <h2>{line.title}</h2>
              <p>{line.text}</p>
              <button type="button" className="link" onClick={line.action}>{line.link} →</button>
            </div>
          </li>
        ))}
      </ol>
      <div className="press-actions">
        <button type="button" className="button button-ink" onClick={onAgain}>Попробовать свою правку</button>
        <button type="button" className="button button-line" onClick={onXray}>Открыть X-RAY</button>
        <button type="button" className="button button-line" onClick={onHistory}>История версий</button>
      </div>
    </div>
  )
}
