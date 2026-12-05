type IntroProps = {
  onStart: (example?: 'canonical' | 'promise') => void
  onFrame: () => void
  onXray: () => void
}

const reasons = [
  {
    num: '01',
    title: 'Превращаю рутину студии в систему',
    text: 'Клиент пишет «переносим с 12 на 19, добавьте семьи» — и постер, лендинг, тизер и Telegram обновляются одной правкой, без ручной беготни по макетам.',
    action: 'Разобрать правку клиента',
    key: 'canonical',
  },
  {
    num: '02',
    title: 'Берегу творческие решения',
    text: 'Автоматизация не стирает выбор команды: выбранный кадр тизера переживает правку, а каждую формулировку можно поправить руками на полях.',
    action: 'Выбрать кадр тизера',
    key: 'frame',
  },
  {
    num: '03',
    title: 'Не выпускаю AI без проверки',
    text: 'Модель предлагает, код проверяет цитаты, даты и обещания, человек утверждает. «Детям вход бесплатный» не уйдёт в печать без решения продюсера.',
    action: 'Попробовать «бесплатно для детей»',
    key: 'promise',
  },
  {
    num: '04',
    title: 'Работаю с AI прозрачно',
    text: 'Все места, где AI ошибался при разработке, записаны: что было, как заметил, как исправил, в каком коммите. Плюс полный стек и время по этапам.',
    action: 'Открыть AI Workflow',
    key: 'xray',
  },
] as const

export function Intro({ onStart, onFrame, onXray }: IntroProps) {
  const act = (key: (typeof reasons)[number]['key']) => {
    if (key === 'frame') onFrame()
    else if (key === 'xray') onXray()
    else onStart(key)
  }
  return (
    <div className="intro" data-testid="intro">
      <header className="intro-head">
        <p className="label">Тестовое задание MOX · AI-first Developer · Сергей Федоренко</p>
        <h1 className="intro-title">Почему со мной стоит работать<span>?</span></h1>
        <p className="intro-lead">
          Покажу на одной клиентской правке. <strong>RE:BRIEF</strong> — рабочее место креативного продюсера:
          AI разбирает правку клиента, код её проверяет, а вы, как продюсер, правите красным карандашом
          и отправляете кампанию вымышленного фестиваля в печать.
        </p>
      </header>
      <ol className="reasons">
        {reasons.map((reason) => (
          <li key={reason.num}>
            <span className="reason-num">{reason.num}</span>
            <h2>{reason.title}</h2>
            <p>{reason.text}</p>
            <button type="button" className="link" onClick={() => act(reason.key)}>{reason.action} →</button>
          </li>
        ))}
      </ol>
      <div className="intro-actions">
        <button type="button" className="button button-ink" data-testid="start" onClick={() => onStart()}>Начать: стол продюсера <span aria-hidden="true">→</span></button>
        <span className="hand">займёт пару минут</span>
      </div>
    </div>
  )
}
