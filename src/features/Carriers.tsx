import { useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { hasRiskyPromise, type CampaignVersion, type MaterialId, type MaterialView } from '../workflow'

const media = `${import.meta.env.BASE_URL}media/`
export const v2 = `${media}v2/`

export const materialLabels: Record<MaterialId, string> = {
  poster: 'Постер',
  landing: 'Лендинг',
  teaser: 'Тизер',
  telegram: 'Telegram',
}

/** Состояние текста на корректурном листе. */
export type Ink = 'set' | 'draft' | 'attention' | 'approved'

const dayMonth = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', timeZone: 'UTC' })
const split = (date: string) => {
  const [day, month] = dayMonth.format(new Date(date)).split(' ')
  return { day, month, year: date.slice(0, 4) }
}

/**
 * Дата носителя. Если previous отличается — корректорская правка:
 * старое число перечёркнуто красным штрихом, новое вписано от руки.
 */
export function DateMark({ date, previous, className = '' }: { date: string; previous?: string; className?: string }) {
  const next = split(date)
  const corrected = previous && previous !== date ? split(previous) : null
  return (
    <time className={`date-mark ${className}`} data-testid="material-date" data-date={date} dateTime={date}>
      {corrected ? (
        <span className="date-fix" aria-label={`${next.day} ${next.month}, было ${corrected.day} ${corrected.month}`}>
          <span className="date-old" aria-hidden="true">
            {corrected.day}
            <svg viewBox="0 0 100 40" preserveAspectRatio="none" className="strike"><path d="M4 30 C 30 22, 60 16, 96 8" /></svg>
          </span>
          <span className="date-new" aria-hidden="true">{next.day}</span>
          <span aria-hidden="true"> {next.month}</span>
        </span>
      ) : (
        <>{next.day} {next.month}</>
      )}
    </time>
  )
}

/** Подчёркивает рискованный фрагмент красным «от руки». */
function withPencil(text: string): ReactNode {
  const sentences = text.match(/[^.!?]+[.!?]?\s*/gu) ?? [text]
  return sentences.map((sentence, index) => hasRiskyPromise(sentence)
    ? (
      <mark key={index} className="pencil">
        {sentence.trim()}
        <svg viewBox="0 0 200 12" preserveAspectRatio="none" aria-hidden="true"><path d="M2 8 C 40 2, 70 12, 110 6 S 170 3, 198 7" /></svg>
      </mark>
    )
    : <span key={index}>{sentence}</span>)
}

export function Copy({ text, ink = 'set', as: Tag = 'p', className = '' }: { text: string; ink?: Ink; as?: 'p' | 'h3' | 'span'; className?: string }) {
  return (
    <Tag className={`ink ink-${ink} ${className}`} data-ink={ink}>
      {ink === 'attention' ? withPencil(text) : text}
    </Tag>
  )
}

type CarrierProps = {
  campaign: CampaignVersion
  view: MaterialView
  previousDate?: string
  ink?: Ink
  compact?: boolean
}

function Poster({ campaign, view, previousDate, ink }: CarrierProps) {
  const families = campaign.audiences.includes('families')
  return (
    <div className="carrier poster" data-testid="preview-frame" data-frame={campaign.clip}>
      <img className="poster-art" src={`${v2}hero-${families ? 'family' : 'pro'}.webp`} alt="" />
      <div className="poster-type">
        <span className="kicker">Технологический фестиваль</span>
        <div className="poster-display" role="heading" aria-level={3}>FUTURE<br />FORUM</div>
        <Copy text={view.copy} ink={ink} className="poster-copy" />
      </div>
      <div className="poster-foot">
        <DateMark date={view.date} previous={previousDate} className="poster-date" />
        <span className="poster-year">{view.date.slice(0, 4)}</span>
      </div>
    </div>
  )
}

function Landing({ campaign, view, previousDate, ink }: CarrierProps) {
  const families = campaign.audiences.includes('families')
  return (
    <div className="carrier landing" data-testid="preview-frame" data-frame={campaign.clip}>
      <div className="landing-bar" aria-hidden="true"><i /><i /><i /><span>futureforum.demo</span></div>
      <div className="landing-hero">
        <img src={`${v2}hero-${families ? 'family' : 'pro'}.webp`} alt="" />
        <div className="landing-copy">
          <span className="kicker">Future Forum 2026</span>
          <Copy as="h3" text={view.copy} ink={ink} />
          <div className="landing-cta">
            <DateMark date={view.date} previous={previousDate} className="landing-date" />
            <span className="landing-button">Регистрация</span>
          </div>
        </div>
      </div>
    </div>
  )
}

function Teaser({ campaign, view, previousDate, ink, compact }: CarrierProps) {
  const video = useRef<HTMLVideoElement>(null)
  const [playing, setPlaying] = useState(false)
  const [endCard, setEndCard] = useState(false)
  const [failed, setFailed] = useState(false)
  const clip = campaign.clip

  async function toggle() {
    const element = video.current
    if (!element) return
    if (playing) return element.pause()
    if (element.ended) element.currentTime = 0
    setFailed(false)
    await element.play().catch(() => setFailed(true))
  }

  return (
    <div className="carrier teaser" data-testid="preview-frame" data-frame={clip}>
      <video ref={video} key={clip} muted playsInline preload="metadata" poster={`${media}frame-${clip}.webp`}
        onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onError={() => setFailed(true)}
        onTimeUpdate={(event) => setEndCard(event.currentTarget.currentTime >= 8.4)}>
        <source src={`${media}teaser-${clip}.mp4`} type="video/mp4" />
        <source src={`${media}teaser-${clip}.webm`} type="video/webm" />
      </video>
      <div className={`teaser-layer${endCard ? ' teaser-end' : ''}`}>
        <span className="kicker">Future Forum 2026 · кадр {clip.toUpperCase()}</span>
        {!endCard && <Copy text={view.copy} ink={ink} className="teaser-copy" />}
        <DateMark date={view.date} previous={previousDate} className="teaser-date" />
      </div>
      {!compact && (
        <button type="button" className="teaser-play" onClick={toggle} aria-label={playing ? 'Пауза' : 'Смотреть тизер'}>
          <span aria-hidden="true">{playing ? '❚❚' : '▶'}</span>
        </button>
      )}
      {failed && <p className="teaser-error" role="status">Видео не загрузилось — кадр и дата видны.</p>}
    </div>
  )
}

function Telegram({ campaign, view, previousDate, ink }: CarrierProps) {
  const families = campaign.audiences.includes('families')
  return (
    <div className="carrier telegram" data-testid="preview-frame" data-frame={campaign.clip}>
      <article className="tg-bubble">
        <header><span className="tg-avatar" aria-hidden="true">FF</span><strong>Future Forum</strong><small>канал</small></header>
        <img src={`${v2}telegram-${families ? 'family' : 'pro'}.webp`} alt="" />
        <div className="tg-body">
          <strong className="tg-title">{view.title}</strong>
          <Copy text={view.copy} ink={ink} />
          <DateMark date={view.date} previous={previousDate} className="tg-date" />
        </div>
        <footer aria-hidden="true">2,4K · 12:00</footer>
      </article>
    </div>
  )
}

const carriers = { poster: Poster, landing: Landing, teaser: Teaser, telegram: Telegram }

export function Carrier({ material, style, ...props }: CarrierProps & { material: MaterialId; style?: CSSProperties }) {
  const Component = carriers[material]
  return <div className={`print print-${material}`} style={style}><Component {...props} /></div>
}

export function FramePicker({ current, disabled, onChange }: { current: CampaignVersion['clip']; disabled: boolean; onChange: (clip: CampaignVersion['clip']) => void }) {
  return (
    <div className="frame-picker" role="group" aria-label="Первый кадр тизера">
      {(['a', 'b'] as const).map((clip) => (
        <button type="button" key={clip} data-testid={`frame-${clip}`} aria-pressed={current === clip} disabled={disabled}
          aria-label={`Кадр ${clip.toUpperCase()}`} onClick={() => onChange(clip)}>
          <img alt="" src={`${media}frame-${clip}.webp`} /><span>{clip.toUpperCase()}</span>
        </button>
      ))}
    </div>
  )
}
