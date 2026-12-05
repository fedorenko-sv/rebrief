// Разделы «AI Workflow» и «Стек» — обязательные по заданию MOX.
// Здесь только то, что реально было: подробности и источники — в AI_WORKLOG.md.
import type { ReactNode } from 'react'

const tools = [
  ['Codex · GPT‑6.2 Sol', 'Этап 1: план, каркас, домен, первый UI, тесты. Три параллельных субагента: домен и хранение, интерфейс, QA.'],
  ['Claude Code · Claude Opus 5.5', 'Этап 2–3: проверка заготовок живого AI, редизайн «Корректура», e2e, деплой, эти разделы.'],
  ['Gemini 3.x Flash', 'Внутри продукта: разбирает реплику клиента в операции по JSON-схеме.'],
  ['ImageGen · FFmpeg', 'Кадры A/B и два 12-секундных монтажа тизера. Новые изображения v2 — по моим промптам.'],
]

const plugins = [
  ['Навыки PDF и imagegen', 'Этап 1: чтение резюме и постановка задачи для фото кампании.'],
  ['MCP встроенного браузера', 'Скриншоты на 1440 и 360 px после каждого шага, проверка продакшена руками модели.'],
  ['MCP терминала', 'Вход в Vercel CLI — авторизацию подтверждал я сам.'],
  ['GitHub CLI · Vercel CLI', 'Ветка, пуши, проект Vercel, ключ в переменных окружения.'],
]

const prompts = [
  { who: 'я → Codex', text: '«Намеренно нужно заложить ошибки или места отказа, которые „будут проверены человеком“, и это надо логировать и документировать».' },
  { who: 'я → Codex', text: '«Приступай по плану к выполнению, можешь сабагентов запускать».' },
  { who: 'я → Claude Code', text: '«Заготовки написаны как пример, не запускались — проверь и доведи до рабочего состояния. Напиши unit-тесты с замоканным fetch: выдуманная цитата, дата не из текста, рискованное обещание…»' },
  { who: 'я → Claude Code', text: '«После каждого крупного шага делай скриншоты на 1440 и 360 px, смотри на них сам и исправляй, пока не будет выглядеть как работа дизайн-студии».' },
  { who: 'я → Claude Code', text: '«Ничего не выдумывай в Worklog: каждую найденную и исправленную ошибку отмечай отдельно».' },
]

const mine = [
  'Выбрал RE:BRIEF из 30 концепций и связал его с моим опытом ручного контроля публикаций.',
  'Задал формат с намеренными отказами F01–F07, которые проверяет человек.',
  'Утвердил бриф «Корректура»: метафора корректорского листа, палитра, шрифты, вау-момент с датой.',
  'Сгенерировал новые изображения кампании и дал ключ Gemini.',
  'Посмотрел на готовый сайт и спросил: «А зачем он?» Так появились вводный экран и эти разделы.',
]

const stages = [
  ['3 дек.', 'Ребриф, план, каркас и первая версия', '~13 мин реализации (12:20–12:33) + неизмеренный анализ'],
  ['5 дек.', 'Живой разбор: проверка заготовок, 15 тестов', '~5 мин'],
  ['5 дек.', 'Редизайн «Корректура» и скриншоты', '~11 мин'],
  ['5 дек.', 'e2e, чистка, документы', '~6 мин'],
  ['5 дек.', 'Деплой и отладка живой модели на проде', '~25 мин'],
  ['5 дек.', 'Сверка с заданием: вводный экран, AI Workflow, Стек', '~17 мин'],
]

const stack = [
  ['Frontend', 'React 19 · TypeScript · Vite 7', 'Одна SPA без лишнего: строгие типы держат доменную модель, Vite собирает за полсекунды.'],
  ['Backend', 'Vercel Edge Function', 'Одна функция — ровно столько бэкенда, сколько нужно, чтобы ключ не попал в браузер.'],
  ['Контракты', 'Zod 4', 'Одна схема проверяет и ответ модели, и черновик, и сохранённую историю.'],
  ['AI в продукте', 'Gemini Flash · structured output', 'JSON строго по схеме, ответ за 1,5–3 с, бесплатный ключ из AI Studio.'],
  ['Данные', 'IndexedDB', 'Без аккаунтов и сервера: версии и журнал в браузере, утверждение — одной транзакцией.'],
  ['Хостинг', 'Vercel · регион iad1', 'Статика, edge-функция и секреты в одном месте. iad1 — потому что Gemini отвечает не из всех регионов.'],
  ['Проверки', 'Vitest · Playwright · ESLint · GitHub Actions', 'Домен, хранение, сценарии на десктопе и телефоне — на каждый пуш.'],
  ['Разработка', 'Codex · Claude Code · MCP браузера и терминала', 'Codex быстро собрал основу параллельно, Claude Code — длинная сессия с проверкой глазами.'],
  ['Визуал', 'Onest · Unbounded · Caveat · JetBrains Mono', 'Кириллица из Google Fonts; Caveat — рука корректора.'],
]

export function WorkflowSection({ lessons }: { lessons: ReactNode }) {
  return (
    <section id="xray-workflow" className="xray-section" aria-labelledby="workflow-title">
      <h2 id="workflow-title" className="xray-h2">AI Workflow</h2>
      <p className="xray-lead">Как я делал этот проект с AI: кто что делал, какие промпты сработали, где модель ошибалась и что я менял сам.</p>
      <div className="wf-grid">
        <div>
          <h3 className="xray-h">Инструменты и модели</h3>
          <dl className="stack-grid stack-grid-1">{tools.map(([term, value]) => <div key={term}><dt>{term}</dt><dd>{value}</dd></div>)}</dl>
        </div>
        <div>
          <h3 className="xray-h">MCP, навыки, CLI</h3>
          <dl className="stack-grid stack-grid-1">{plugins.map(([term, value]) => <div key={term}><dt>{term}</dt><dd>{value}</dd></div>)}</dl>
        </div>
      </div>
      <h3 className="xray-h">Контекст и ключевые промпты</h3>
      <p className="xray-note">Этап 1: задание MOX, исследование с 30 концепциями, моё резюме. Этап 2: бриф «Корректура» и промпт с порядком шагов и правилами — оба файла в истории репозитория (коммит ea2d06c).</p>
      <ul className="prompts">{prompts.map((prompt) => <li key={prompt.text}><span className="label">{prompt.who}</span><q>{prompt.text.replace(/^«|»$/g, '')}</q></li>)}</ul>
      <h3 className="xray-h">Где AI ошибся</h3>
      {lessons}
      <div className="wf-grid">
        <div>
          <h3 className="xray-h">Что я решил и сделал сам</h3>
          <ul className="mine">{mine.map((item) => <li key={item}>{item}</li>)}</ul>
        </div>
        <div>
          <h3 className="xray-h">Как проверял</h3>
          <ul className="mine">
            <li>31 unit-тест: домен, живой адаптер с подменённой моделью, edge-функция.</li>
            <li>20 e2e-прогонов Playwright: 10 сценариев на 1440 px и Pixel 7.</li>
            <li>Скриншоты каждого экрана на 1440 и 360 px, клавиатура, reduced motion.</li>
            <li>Живые вызовы продакшена: так нашлись три ошибки, которых не видели моки.</li>
          </ul>
        </div>
      </div>
      <h3 className="xray-h">Время и токены</h3>
      <table className="stages">
        <tbody>{stages.map(([date, what, time]) => <tr key={what}><td>{date}</td><td>{what}</td><td>{time}</td></tr>)}</tbody>
      </table>
      <p className="xray-note">Токены: Claude Code к этапу 3 — около 350 тыс. токенов контекста сессии (тариф Pro, ~8% пятичасового лимита); точный расход по счёту недоступен. Codex — статистика недоступна. Gemini в продукте — около 500 токенов на разбор, видно в «Последнем разборе».</p>
    </section>
  )
}

export function StackSection() {
  return (
    <section id="xray-stack" className="xray-section" aria-labelledby="stack-title">
      <h2 id="stack-title" className="xray-h2">Стек</h2>
      <p className="xray-lead">Минимум технологий под задачу: статический фронт, одна серверная функция ради секрета, данные — в браузере.</p>
      <dl className="stack-why">
        {stack.map(([area, tech, why]) => <div key={area}><dt>{area}</dt><dd><strong>{tech}</strong><span>{why}</span></dd></div>)}
      </dl>
    </section>
  )
}
