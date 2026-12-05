import { expect, test, type Page } from '@playwright/test'

const initialDate = '2026-12-12'
const revisedDate = '2026-12-19'
const proofOrder = ['poster', 'landing', 'teaser', 'telegram'] as const
const meta = { model: 'gemini-2.5-flash', latencyMs: 640, tokens: 512, finishReason: 'STOP' }

const familyTexts = {
  poster: 'Будущее начинается с любопытства',
  teaser: 'Место встречи тех, кому интересно будущее',
  landing: 'Откройте технологии всей семьёй',
  telegram: 'Приходите всей семьёй на фестиваль технологий. Детей ждут живые демонстрации.',
}

/** Подменяет ответ модели на сервере: e2e не зависят от ключа и региона. */
async function modelReplies(page: Page, reply: unknown) {
  await page.route('**/api/analyze', (route) => route.fulfill({ json: { raw: JSON.stringify(reply), meta } }))
}

async function modelFails(page: Page, status: number, error: string) {
  await page.route('**/api/analyze', (route) => route.fulfill({ status, json: { error } }))
}

async function openApp(page: Page) {
  await page.addInitScript(() => localStorage.setItem('rebrief-intro-seen', '1'))
  await page.goto('/')
  await expect(page.getByTestId('app-ready')).toBeVisible()
}

async function analyze(page: Page, message?: string) {
  if (message !== undefined) await page.getByTestId('client-message').fill(message)
  await page.getByTestId('analyze').click()
}

async function expectNoHorizontalScroll(page: Page) {
  const size = await page.evaluate(() => ({ visible: document.documentElement.clientWidth, content: document.documentElement.scrollWidth }))
  expect(size.content).toBeLessThanOrEqual(size.visible)
}

async function expectProofDates(page: Page, date: string) {
  for (const material of proofOrder) {
    await expect(page.getByTestId(`proof-${material}`).getByTestId('material-date')).toHaveAttribute('data-date', date)
  }
}

test('own edit → live reply → proof → approve → reload keeps the version and the chosen frame', async ({ page }) => {
  await modelReplies(page, {
    operations: [
      { kind: 'date', date: revisedDate, quote: 'на 19 декабря' },
      { kind: 'add-audience', audience: 'families', quote: 'позовите семьи с детьми' },
    ],
    texts: familyTexts,
    questions: [],
  })
  await openApp(page)
  await expectNoHorizontalScroll(page)

  await page.getByTestId('material-teaser').click()
  await page.getByTestId('frame-b').click()
  await expect(page.getByTestId('current-version')).toHaveText('Версия 2')
  await expect(page.getByTestId('stage').getByTestId('preview-frame')).toHaveAttribute('data-frame', 'b')

  await analyze(page, 'Сдвигаем фестиваль на 19 декабря и позовите семьи с детьми.')
  await expect(page.getByTestId('draft')).toBeVisible()
  await expect(page.getByTestId('draft')).toContainText(`предложено AI · ${meta.model}`)
  await expectNoHorizontalScroll(page)

  await page.getByTestId('compare-before').click()
  await expectProofDates(page, initialDate)
  await page.getByTestId('compare-after').click()
  await expectProofDates(page, revisedDate)
  await expect(page.getByTestId('proof-teaser').getByTestId('preview-frame')).toHaveAttribute('data-frame', 'b')
  await expect(page.getByTestId('proof-telegram')).toContainText('Приходите всей семьёй')

  await page.getByTestId('approve').click()
  const press = page.getByTestId('press')
  await expect(press).toBeVisible()
  await expect(press).toContainText('кадром B')
  await expect(page.getByTestId('current-version')).toHaveText('Версия 3')
  await expectNoHorizontalScroll(page)

  await page.reload()
  await expect(page.getByTestId('app-ready')).toBeVisible()
  await expect(page.getByTestId('current-version')).toHaveText('Версия 3')
  for (const material of ['poster', 'landing', 'teaser', 'telegram'] as const) {
    await page.getByTestId(`material-${material}`).click()
    await expect(page.getByTestId('stage').getByTestId('material-date')).toHaveAttribute('data-date', revisedDate)
  }
  await expect(page.getByTestId('stage').getByTestId('preview-frame')).toHaveAttribute('data-frame', 'b')

  await page.getByTestId('history').click()
  const history = page.getByTestId('history-panel')
  await history.getByTestId('restore-future-forum-v1').click()
  await expect(page.getByTestId('current-version')).toHaveText('Версия 4')
  await expect(history.getByText('Восстановлено содержимое версии 1.')).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByTestId('material-poster').click()
  await expect(page.getByTestId('stage').getByTestId('material-date')).toHaveAttribute('data-date', initialDate)
})

test('«детям вход бесплатный» gets a red mark and blocks approval until a human decides', async ({ page }) => {
  await modelReplies(page, {
    operations: [{ kind: 'add-audience', audience: 'families', quote: 'Добавьте семьи' }],
    texts: { ...familyTexts, telegram: 'Приходите всей семьёй. Детям вход бесплатный.' },
    questions: [],
  })
  await openApp(page)
  await analyze(page, 'Добавьте семьи, детям вход бесплатный.')

  const telegram = page.getByTestId('proof-telegram')
  await expect(telegram.locator('.pencil')).toContainText('Детям вход бесплатный')
  await expect(telegram).toContainText('клиент этого не обещал')
  await expect(page.getByTestId('marks')).toHaveText('1')
  await expect(page.getByTestId('approve')).toBeDisabled()

  // Исправление текста снимает пометку
  await page.getByTestId('text-telegram').fill('Приходите всей семьёй на фестиваль технологий.')
  await expect(telegram.locator('.pencil')).toHaveCount(0)
  await expect(page.getByTestId('approve')).toBeEnabled()

  // Вернули обещание — пометка снова, снимаем подтверждением
  await page.getByTestId('text-telegram').fill('Приходите всей семьёй. Детям вход бесплатный.')
  await expect(page.getByTestId('approve')).toBeDisabled()
  await page.getByTestId('confirm-telegram').click()
  await expect(telegram).toContainText('клиент согласовал')
  await page.getByTestId('approve').click()
  await expect(page.getByTestId('press')).toContainText('«клиент согласовал»')
})

test('the local fallback also stops a client promise when the model is unavailable', async ({ page }) => {
  await modelFails(page, 502, 'model-unavailable')
  await openApp(page)
  await page.getByRole('button', { name: 'Бесплатно для детей' }).click()
  await analyze(page)
  await expect(page.getByTestId('proof-telegram').locator('.pencil')).toContainText('вход бесплатный')
  await expect(page.getByTestId('approve')).toBeDisabled()
  await expect(page.getByTestId('draft')).toContainText('правила · без модели')
})

test('without a key the app falls back and X-RAY says why', async ({ page }) => {
  await modelFails(page, 503, 'no-key')
  await openApp(page)
  await analyze(page)
  await expect(page.getByTestId('draft')).toBeVisible()
  await page.getByTestId('open-xray').click()
  const xray = page.getByTestId('xray')
  await expect(xray).toBeVisible()
  await expect(page.getByTestId('xray-fallback')).toContainText('ключ GEMINI_API_KEY не задан на сервере')
  await expect(page.getByTestId('xray-trace')).toContainText('fallback')
  await page.keyboard.press('Escape')
  await expect(xray).toBeHidden()
  await expect(page.getByTestId('open-xray')).toBeFocused()
})

test('a model that invents a date is stopped and the question goes to the human', async ({ page }) => {
  await modelReplies(page, {
    operations: [{ kind: 'date', date: revisedDate, quote: 'Переносим на неделю' }],
    questions: [],
  })
  await openApp(page)
  await analyze(page, 'Переносим на неделю позже.')
  await expect(page.getByRole('alert')).toContainText(/дату, которой нет в сообщении/)
  await expect(page.getByTestId('draft')).toHaveCount(0)
  await page.getByTestId('open-xray').click()
  await expect(page.getByTestId('xray-trace')).toContainText('2026-12-19 не найдена в тексте')
})

test('an ambiguous date becomes a question, then a clear one goes through', async ({ page }) => {
  await modelFails(page, 502, 'model-unavailable')
  await openApp(page)
  await page.getByRole('button', { name: 'Две даты' }).click()
  await analyze(page)
  await expect(page.getByRole('alert')).toContainText(/несколько возможных дат/i)
  await expect(page.getByTestId('approve')).toHaveCount(0)
  await analyze(page, 'Переносим с 12 на 19 декабря.')
  await expectProofDates(page, revisedDate)
})

test('a deferred part of the request needs a reason before approval', async ({ page }) => {
  await modelFails(page, 502, 'model-unavailable')
  await openApp(page)
  await analyze(page)
  await page.getByTestId('accept-date').uncheck()
  await expect(page.getByTestId('approve')).toBeDisabled()
  await expect(page.getByTestId('draft')).toContainText(/укажите причину/i)
  await page.getByLabel('Почему часть запроса отложена').fill('Площадка пока не подтвердила перенос.')
  await page.getByTestId('approve').click()
  await expect(page.getByTestId('press')).toBeVisible()
  await expect(page.getByTestId('press-poster').getByTestId('material-date')).toHaveAttribute('data-date', initialDate)
  await page.getByTestId('history').click()
  await expect(page.getByTestId('events')).toContainText('Площадка пока не подтвердила перенос.')
})

test('a stale draft from a second tab cannot be approved (F06)', async ({ page, context }) => {
  const second = await context.newPage()
  // Обе вкладки открыты до разбора: черновик общий в IndexedDB, но в памяти у каждой свой
  for (const tab of [page, second]) {
    await modelFails(tab, 502, 'model-unavailable')
    await openApp(tab)
  }
  for (const tab of [page, second]) {
    await analyze(tab)
    await expect(tab.getByTestId('draft')).toBeVisible()
  }
  await page.getByTestId('approve').click()
  await expect(page.getByTestId('press')).toBeVisible()
  await second.getByTestId('approve').click()
  await expect(second.getByRole('alert')).toContainText(/другая версия/i)
  await second.reload()
  await expect(second.getByTestId('current-version')).toHaveText('Версия 2')
})

test('with reduced motion the corrected date is readable at once', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await modelFails(page, 502, 'model-unavailable')
  await openApp(page)
  await analyze(page)
  const handwritten = page.getByTestId('proof-telegram').locator('.date-new')
  await expect(handwritten).toHaveText('19')
  await expect.poll(() => handwritten.evaluate((node) => getComputedStyle(node).clipPath)).toMatch(/inset\(0(px)? -10%/)
})

test('the intro names the reasons and leads to AI Workflow, Stack and the desk', async ({ page }) => {
  await page.goto('/')
  const intro = page.getByTestId('intro')
  await expect(intro).toBeVisible()
  await expect(intro.getByRole('heading', { level: 2 })).toHaveCount(4)
  await expectNoHorizontalScroll(page)

  await intro.getByRole('button', { name: /Открыть AI Workflow/ }).click()
  const xray = page.getByTestId('xray')
  await expect(xray.getByRole('heading', { name: 'AI Workflow', exact: true })).toBeVisible()
  await expect(xray.getByRole('heading', { name: 'Стек', exact: true })).toBeAttached()
  await expect(xray).toContainText(/ключевые промпты/i)
  await page.keyboard.press('Escape')

  await intro.getByRole('button', { name: /бесплатно для детей/ }).click()
  await expect(page.getByTestId('client-message')).toHaveValue(/детям вход бесплатный/)
  await page.reload()
  await expect(page.getByTestId('client-message')).toBeVisible()
})

test('the step menu goes back and forward: desk ↔ proof ↔ press ↔ intro', async ({ page }) => {
  await modelFails(page, 502, 'model-unavailable')
  await openApp(page)
  await expect(page.getByTestId('step-desk')).toHaveAttribute('aria-current', 'step')

  // Вперёд без черновика — корректура разбирает текст из поля
  await page.getByTestId('step-proof').click()
  await expect(page.getByTestId('draft')).toBeVisible()
  await expect(page.getByTestId('step-proof')).toHaveAttribute('aria-current', 'step')

  // Назад на стол и снова к черновику — он не потерялся
  await page.getByTestId('step-desk').click()
  await expect(page.getByTestId('stage')).toBeVisible()
  await page.getByTestId('step-proof').click()
  await expect(page.getByTestId('draft')).toBeVisible()

  // «В печать» до утверждения — подсказка, а не тупик
  await page.getByTestId('step-press').click()
  await expect(page.getByTestId('status')).toContainText('после утверждения')
  await page.getByTestId('approve').click()
  await expect(page.getByTestId('press')).toBeVisible()

  await page.getByTestId('step-desk').click()
  await expect(page.getByTestId('stage')).toBeVisible()
  await page.getByTestId('step-press').click()
  await expect(page.getByTestId('press')).toBeVisible()
  await page.getByTestId('step-intro').click()
  await expect(page.getByTestId('intro')).toBeVisible()
})

test('at a medium width the inbox does not ride over the stack while scrolling', async ({ page, isMobile }) => {
  test.skip(isMobile, 'средняя ширина окна — сценарий десктопа')
  await page.setViewportSize({ width: 1000, height: 700 })
  await openApp(page)
  const inbox = page.locator('.inbox')
  const stack = page.locator('.stack')
  await stack.scrollIntoViewIfNeeded()
  await page.mouse.wheel(0, 400)
  const [a, b] = [await inbox.boundingBox(), await stack.boundingBox()]
  expect(a && b && a.y + a.height <= b.y + 1).toBe(true)
  await expectNoHorizontalScroll(page)
})
