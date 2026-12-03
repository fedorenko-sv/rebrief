import { useRef, useState } from 'react'
import type { CampaignVersion, MaterialId, MaterialView } from '../workflow'

const media = `${import.meta.env.BASE_URL}media/`
const dateFormat = new Intl.DateTimeFormat('ru-RU', {
  day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC',
})

const materialOptions: { id: MaterialId; label: string; symbol: string }[] = [
  { id: 'poster', label: 'Постер', symbol: '▤' },
  { id: 'teaser', label: 'Тизер', symbol: '▷' },
  { id: 'landing', label: 'Лендинг', symbol: '▱' },
  { id: 'telegram', label: 'Telegram', symbol: '➤' },
]

function DateStamp({ date }: { date: string }) {
  return <time data-testid="material-date" data-date={date} dateTime={date}>{dateFormat.format(new Date(date)).replace(/ г\.$/, '')}</time>
}

export function MaterialTabs({ active, onChange }: { active: MaterialId; onChange: (id: MaterialId) => void }) {
  return (
    <div className="material-tabs" role="group" aria-label="Носители кампании">
      {materialOptions.map(({ id, label, symbol }) => (
        <button key={id} type="button" data-testid={`material-${id}`} aria-pressed={id === active} onClick={() => onChange(id)}>
          <span aria-hidden="true">{symbol}</span>{label}
        </button>
      ))}
    </div>
  )
}

function Teaser({ clip, view }: { clip: CampaignVersion['clip']; view: MaterialView }) {
  const video = useRef<HTMLVideoElement>(null)
  const [isPlaying, setPlaying] = useState(false)
  const [completed, setCompleted] = useState(false)
  const [showEnd, setShowEnd] = useState(false)
  const [videoError, setVideoError] = useState(false)
  const [muted, setMuted] = useState(true)

  async function togglePlayback() {
    if (!video.current) return
    if (isPlaying) {
      video.current.pause()
      return
    }
    if (completed) video.current.currentTime = 0
    setCompleted(false)
    setVideoError(false)
    try {
      await video.current.play()
    } catch {
      setVideoError(true)
    }
  }

  return (
    <div className="creative teaser-creative" data-testid="preview-frame" data-frame={clip}>
      <video ref={video} className="creative-art" preload="metadata" muted={muted} playsInline poster={`${media}frame-${clip}.webp`}
        onError={() => setVideoError(true)}
        onPause={() => setPlaying(false)}
        onPlay={() => setPlaying(true)}
        onEnded={() => { setCompleted(true); setPlaying(false) }}
        onTimeUpdate={(event) => setShowEnd(event.currentTarget.currentTime >= 8.4)}>
        <source src={`${media}teaser-${clip}.mp4`} type="video/mp4" />
        <source src={`${media}teaser-${clip}.webm`} type="video/webm" />
      </video>
      <div className={showEnd ? 'teaser-layer teaser-layer-end' : 'teaser-layer'}>
        <span className="poster-kicker"><span aria-hidden="true">✳</span> FUTURE FORUM 2026</span>
        {!showEnd && <p className="teaser-caption">{view.copy}</p>}
        <div className="teaser-date"><DateStamp date={view.date} /></div>
      </div>
      <div className="media-controls">
        <button type="button" className="play-button" onClick={togglePlayback}>
          <span aria-hidden="true">{isPlaying ? 'Ⅱ' : '▶'}</span> {isPlaying ? 'Пауза' : completed ? 'Повторить' : 'Смотреть тизер'}
        </button>
        <button type="button" aria-pressed={!muted} className="sound-button" onClick={() => setMuted(!muted)}>
          {muted ? 'Без звука' : 'Со звуком'}
        </button>
      </div>
      {videoError && <p className="teaser-error" role="status">Тизер не загрузился. Кадр и дата доступны в предпросмотре.</p>}
    </div>
  )
}

function Poster({ campaign, view }: { campaign: CampaignVersion; view: MaterialView }) {
  return (
    <div className="creative poster-creative" data-testid="preview-frame" data-frame={campaign.clip}>
      <img className="creative-art poster-art" src={`${media}frame-a.webp`} alt="" fetchPriority="high" />
      <div className="poster-body">
        <div className="poster-kicker"><span aria-hidden="true">✳</span> ТЕХНОЛОГИЧЕСКИЙ ФЕСТИВАЛЬ</div>
        <div className="poster-display" role="heading" aria-level={3}>FUTURE<br />FORUM<span>.</span></div>
        <p>{view.copy}</p>
      </div>
      <div className="poster-bottom"><DateStamp date={view.date} /><span aria-hidden="true">↗</span></div>
    </div>
  )
}

function Landing({ campaign, view }: { campaign: CampaignVersion; view: MaterialView }) {
  const families = campaign.audiences.includes('families')
  return (
    <div className="creative landing-creative" data-testid="preview-frame" data-frame={campaign.clip}>
      <div className="web-bar"><span aria-hidden="true">● ● ●</span><span>futureforum.demo</span></div>
      <div className="landing-body">
        <div>
          <span className="landing-label">Future Forum 2026</span>
          <h3>{view.copy}</h3>
          <DateStamp date={view.date} />
        </div>
        <img src={`${media}frame-${families ? 'b' : 'a'}.webp`} alt="" />
      </div>
    </div>
  )
}

function Telegram({ campaign, view }: { campaign: CampaignVersion; view: MaterialView }) {
  return (
    <div className="creative telegram-creative" data-testid="preview-frame" data-frame={campaign.clip}>
      <article className="message-preview">
        <header><span className="client-avatar">FF</span><div><strong>Future Forum</strong><br /><small>Превью анонса</small></div></header>
        <img src={`${media}frame-a.webp`} alt="" />
        <div><h3>{view.title}</h3><p>{view.copy}</p><DateStamp date={view.date} /></div>
      </article>
    </div>
  )
}

export function CampaignStage({ material, campaign, view }: { material: MaterialId; campaign: CampaignVersion; view: MaterialView }) {
  return (
    <div className="creative-mat">
      {material === 'teaser' && <Teaser key={campaign.clip} clip={campaign.clip} view={view} />}
      {material === 'poster' && <Poster campaign={campaign} view={view} />}
      {material === 'landing' && <Landing campaign={campaign} view={view} />}
      {material === 'telegram' && <Telegram campaign={campaign} view={view} />}
    </div>
  )
}

export function FramePicker({ current, disabled, onChange }: { current: CampaignVersion['clip']; disabled: boolean; onChange: (clip: CampaignVersion['clip']) => void }) {
  return (
    <div className="frame-picker">
      <div><h3>Первый кадр тизера</h3><p>Выберите ракурс перед правкой клиента</p></div>
      <div className="frame-options" role="group" aria-label="Первый кадр тизера">
        {(['a', 'b'] as const).map((clip) => (
          <button type="button" key={clip} data-testid={`frame-${clip}`} aria-pressed={current === clip} disabled={disabled}
            aria-label={`Кадр ${clip.toUpperCase()}`} onClick={() => onChange(clip)}>
            <img alt="" src={`${media}frame-${clip}.webp`} /><span>{clip.toUpperCase()}</span>
          </button>
        ))}
      </div>
    </div>
  )
}
