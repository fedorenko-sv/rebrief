import { expect, test, type Page } from '@playwright/test'

const publicURL = '/'
const reviewURL = 'http://127.0.0.1:4174'
const materials = ['poster', 'teaser', 'landing', 'telegram'] as const
const initialDate = '2026-12-12'
const revisedDate = '2026-12-19'

async function openApp(page: Page, url = publicURL) {
  await page.goto(url)
  await expect(page.getByTestId('app-ready')).toBeVisible()
}

async function checkDates(page: Page, date: string) {
  for (const material of materials) {
    await page.getByTestId(`material-${material}`).click()
    const dateLabel = page.getByTestId('material-date')
    await expect(dateLabel).toBeVisible()
    await expect(dateLabel).toHaveAttribute('data-date', date)
    await expect(dateLabel).toContainText(date.slice(-2))
  }
}

async function analyze(page: Page) {
  await page.getByTestId('analyze').click()
  await expect(page.getByTestId('draft')).toBeVisible()
}

async function review(page: Page) {
  await page.getByTestId('review').click()
  await expect(page.getByTestId('qa-results')).toBeVisible()
}

async function confirmReview(page: Page) {
  await review(page)
  await expect(page.getByTestId('approve')).toBeDisabled()
  await page.getByTestId('review-confirm').check()
  await expect(page.getByTestId('approve')).toBeEnabled()
}

async function chooseFailure(page: Page, scenario: string) {
  await openApp(page, reviewURL)
  await page.getByTestId('scenario-select').selectOption(scenario)
}

test('campaign comparison, sign-off, persistence and restore', async ({ page }) => {
  await openApp(page)
  const viewport = await page.evaluate(() => ({
    visible: document.documentElement.clientWidth,
    content: document.documentElement.scrollWidth,
  }))
  expect(viewport.content).toBeLessThanOrEqual(viewport.visible)
  await expect(page.getByTestId('scenario-select')).toHaveCount(0)
  await page.getByTestId('frame-b').click()
  await page.getByTestId('material-teaser').click()
  const previewFrame = page.getByTestId('preview-frame')
  await expect(previewFrame).toBeVisible()
  const selectedFrame = await previewFrame.getAttribute('data-frame')
  expect(selectedFrame).toBe('b')

  await analyze(page)
  await page.getByTestId('compare-before').click()
  await checkDates(page, initialDate)
  await page.getByTestId('compare-after').click()
  await checkDates(page, revisedDate)
  await expect(previewFrame).toContainText(/приходите всей семьёй.*работает в отрасли/i)
  await page.getByTestId('material-teaser').click()
  await expect(previewFrame).toHaveAttribute('data-frame', 'b')
  const teaser = previewFrame.locator('video')
  await expect(teaser.locator('source[type="video/mp4"]')).toHaveAttribute('src', /teaser-b\.mp4$/)
  await page.getByRole('button', { name: 'Смотреть тизер' }).click()
  await expect.poll(() => teaser.evaluate((video: HTMLVideoElement) => video.currentTime)).toBeGreaterThan(0)
  await teaser.evaluate((video: HTMLVideoElement) => {
    video.currentTime = Math.min(video.duration - 0.25, 9)
  })
  await expect(page.locator('.teaser-layer-end').getByTestId('material-date'))
    .toHaveAttribute('data-date', revisedDate)

  await confirmReview(page)
  const startingVersion = await page.getByTestId('current-version').innerText()
  await page.getByTestId('approve').click()
  await expect(page.getByTestId('current-version')).not.toHaveText(startingVersion)
  await page.reload()
  await expect(page.getByTestId('app-ready')).toBeVisible()
  await checkDates(page, revisedDate)
  await page.getByTestId('material-teaser').click()
  await expect(previewFrame).toHaveAttribute('data-frame', 'b')

  await page.getByTestId('history').click()
  const history = page.getByTestId('history-panel')
  await expect(history).toBeVisible()
  const restoreInitial = history.getByTestId('restore-future-forum-v1')
  await restoreInitial.click()
  await expect(history.getByText('Версия 4', { exact: true })).toBeVisible()
  await expect(history.getByText('Версия 3', { exact: true })).toBeVisible()
  await page.getByTestId('material-poster').click()
  await expect(page.getByTestId('material-date')).toHaveAttribute('data-date', initialDate)
})

test('AI workflow and stack are accessible from the workbench', async ({ page }) => {
  await openApp(page)
  await page.getByRole('button', { name: 'AI Workflow', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'AI Workflow', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Стек', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Стек', exact: true })).toBeVisible()
})

test('an optional change needs a reason before the remaining update can be approved', async ({ page }) => {
  await openApp(page)
  await analyze(page)
  await page.getByTestId('accept-date').uncheck()
  await review(page)
  await expect(page.getByTestId('qa-results')).toContainText(/укажите причину/i)
  await expect(page.getByTestId('approve')).toBeDisabled()
  await page.getByLabel('Почему часть запроса отложена').fill('Площадка пока не подтвердила перенос.')
  await confirmReview(page)
  await page.getByTestId('approve').click()
  await expect(page.getByTestId('current-version')).toHaveText(/Версия 2/)
  await checkDates(page, initialDate)
  await expect(page.getByText('Профессионалы и семьи', { exact: true })).toBeVisible()
  await page.getByTestId('history').click()
  await page.getByText('События этой сессии', { exact: true }).click()
  await expect(page.getByText('Площадка пока не подтвердила перенос.', { exact: true })).toBeVisible()
})

test('F02 asks for clarification before allowing a date change', async ({ page }) => {
  await openApp(page)
  await page.getByTestId('client-message').fill('Переносим с 12 на 19 или 20 декабря, ещё уточним.')
  await page.getByTestId('analyze').click()
  await expect(page.getByRole('alert')).toContainText(/несколько возможных дат/i)
  await expect(page.locator('[data-testid="approve"]:enabled')).toHaveCount(0)
  await page.getByTestId('client-message').fill('Переносим с 12 на 19 декабря.')
  await analyze(page)
  await page.getByTestId('compare-after').click()
  await checkDates(page, revisedDate)
})

test('F06 denies a stale draft from a second tab', async ({ page, context }) => {
  const second = await context.newPage()
  await openApp(page)
  await openApp(second)
  await analyze(page)
  await analyze(second)
  await confirmReview(page)
  await confirmReview(second)
  const startingVersion = await page.getByTestId('current-version').innerText()
  await page.getByTestId('approve').click()
  await expect(page.getByTestId('current-version')).not.toHaveText(startingVersion)
  const winningVersion = await page.getByTestId('current-version').innerText()

  await second.getByTestId('approve').click()
  await expect(second.getByRole('alert')).toContainText(/верси|черновик|вкладк/i)
  await second.reload()
  await expect(second.getByTestId('current-version')).toHaveText(winningVersion)
  await second.getByTestId('client-message').fill('Переносим с 19 на 20 декабря.')
  await analyze(second)
  await confirmReview(second)
  await second.getByTestId('approve').click()
  await expect(second.getByTestId('current-version')).not.toHaveText(winningVersion)
  await checkDates(second, '2026-12-20')
})

test('F01 blocks an incomplete analyzer response', async ({ page }) => {
  await chooseFailure(page, 'F01')
  const startingVersion = await page.getByTestId('current-version').innerText()
  await page.getByTestId('analyze').click()
  await expect(page.getByRole('alert')).toBeVisible()
  await expect(page.getByTestId('current-version')).toHaveText(startingVersion)
  await expect(page.locator('[data-testid="approve"]:enabled')).toHaveCount(0)
  await page.getByTestId('scenario-select').selectOption('')
  await analyze(page)
  await confirmReview(page)
})

test('F03 lets the reviewer edit an unsupported promise', async ({ page }) => {
  await chooseFailure(page, 'F03')
  await analyze(page)
  const copy = page.getByTestId('text-telegram')
  await expect(copy).toHaveValue(/вход бесплатный/i)
  await copy.fill('Приглашаем специалистов и семьи на фестиваль технологических открытий.')
  await page.getByTestId('material-telegram').click()
  await expect(page.getByTestId('preview-frame')).toContainText('Приглашаем специалистов и семьи на фестиваль технологических открытий.')
  await confirmReview(page)
})

for (const scenario of ['F04', 'F05']) {
  test(`${scenario} stops publication with a failed material check`, async ({ page }) => {
    await chooseFailure(page, scenario)
    await page.getByTestId('frame-b').click()
    await analyze(page)
    await review(page)
    const results = page.getByTestId('qa-results')
    await expect(results).toContainText(scenario === 'F04' ? /дат/i : /кадр/i)
    await expect(page.locator('[data-testid="approve"]:enabled')).toHaveCount(0)
    await page.reload()
    await expect(page.getByTestId('app-ready')).toBeVisible()
    await page.getByTestId('history').click()
    const history = page.getByTestId('history-panel')
    await history.getByText('События этой сессии', { exact: true }).click()
    const event = scenario === 'F04' ? /носителе осталась прежняя дата/i : /потерян выбранный первый кадр/i
    await expect(history.getByText(event)).toBeVisible()
  })
}

test('F07 keeps the version unchanged after a failed save and accepts a retry', async ({ page }) => {
  await chooseFailure(page, 'F07')
  await analyze(page)
  await confirmReview(page)
  const startingVersion = await page.getByTestId('current-version').innerText()
  await page.getByTestId('approve').click()
  await expect(page.getByRole('alert')).toContainText(/сохран/i)
  await expect(page.getByTestId('current-version')).toHaveText(startingVersion)
  await page.getByTestId('approve').click()
  await expect(page.getByTestId('current-version')).not.toHaveText(startingVersion)
  const approvedVersion = await page.getByTestId('current-version').innerText()
  await page.reload()
  await expect(page.getByTestId('current-version')).toHaveText(approvedVersion)
  await checkDates(page, revisedDate)
  await page.getByTestId('history').click()
  const history = page.getByTestId('history-panel')
  await expect(history.locator('.versions > li')).toHaveCount(2)
  await history.getByText('События этой сессии', { exact: true }).click()
  await expect(history.getByText('Проверочная транзакция прервана до завершения.', { exact: true })).toBeVisible()
  await expect(history.getByText('Предложение подтверждено.', { exact: true })).toHaveCount(1)
})
