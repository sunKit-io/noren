import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { chromium, type Browser, type Page } from '@playwright/test'
import { database } from '../../../misebako/src/core/db'
import { ensureRuntimeConfig } from '../../../misebako/src/core/config/runtime-config'
import { quote } from '../../../misebako/src/modules/commerce/server/orders'
import { issueGuest, withGuest } from '../../../misebako/src/modules/identity/server/auth/guest-session'
import { claimPrice, finishPrice } from '../../../misebako/src/modules/pricing/server/input-prices'
import { readEnvelope } from '../../../misebako/tests/fixtures/fixtures'
import { createUnpaidOrder } from '../../../misebako/tests/fixtures/order-rows'

const MAIN = process.env.NOREN_E2E_MAIN_URL!
const NOREN = process.env.NOREN_E2E_URL!
const NOREN_DEV = process.env.NOREN_E2E_DEV_URL ?? ''
const creds = JSON.parse(readFileSync(process.env.NOREN_E2E_CREDS!, 'utf8'))

async function assertNoUiDefects(page: Page, label: string, checkWhiteLabel = true) {
  const diag = await page.evaluate(() => {
    const overflowPx = document.documentElement.scrollWidth - window.innerWidth
    const invisibleTexts: string[] = []
    for (const el of document.querySelectorAll('h1, h2, h3, span, p, a, button')) {
      const txt = (el.textContent ?? '').trim()
      if (!txt) continue
      const cs = getComputedStyle(el)
      if (cs.color === 'rgba(0, 0, 0, 0)' && cs.backgroundImage === 'none' && cs.visibility !== 'hidden' && cs.opacity !== '0') {
        const r = el.getBoundingClientRect()
        if (r.width > 0 && r.height > 0) invisibleTexts.push(`${el.tagName}: "${txt.slice(0, 40)}"`)
      }
    }
    const brokenImages = Array.from(document.querySelectorAll('img'))
      .filter(i => i.complete && i.naturalWidth === 0)
      .map(i => i.getAttribute('src'))
    const text = document.body.innerText ?? ''
    const title = document.title ?? ''
    const appName = document.querySelector('meta[name="application-name"]')?.getAttribute('content') ?? ''
    return { overflowPx, invisibleTexts, brokenImages, text, title, appName }
  })
  assert.ok(diag.overflowPx <= 1, `${label}: horizontal overflow ${diag.overflowPx}px`)
  assert.deepEqual(diag.invisibleTexts, [], `${label}: invisible text found`)
  assert.deepEqual(diag.brokenImages, [], `${label}: broken images found`)
  if (checkWhiteLabel) {
    for (const leaked of ['MainStore SecretBrand', '主站保密品牌', 'Misebako', '米箱']) {
      assert.ok(!diag.text.includes(leaked), `${label}: leaked main-store brand "${leaked}" in body`)
      assert.ok(!diag.title.includes(leaked), `${label}: leaked main-store brand "${leaked}" in <title> ("${diag.title}")`)
      assert.ok(!diag.appName.includes(leaked), `${label}: leaked main-store brand "${leaked}" in application-name ("${diag.appName}")`)
    }
  }
}

async function checkNotifications(page: Page) {
  const db = database()
  // 5a. Email OTP sign-in on Noren /account works for non-strong-credential emails + verify zh-CN session copy
  await page.context().addCookies([{ name: 'noren_locale', value: 'zh-CN', url: NOREN }])
  await page.goto(`${NOREN}/account`, { waitUntil: 'load' })
  const otpGuestEmail = 'guest-otp@noren-e2e.test'
  await page.locator('input[type="email"]').first().fill(otpGuestEmail)
  await page.locator('form button[type="submit"]').first().click()

  const otpBoxes = page.locator('input[inputmode="numeric"], input[autocomplete="one-time-code"]')
  await otpBoxes.first().waitFor({ state: 'visible', timeout: 15000 })

  let otpSlot: { grantDigest: string | null } | null = null
  for (let i = 0; i < 30; i++) {
    otpSlot = await db.resellerBuyerSession.findFirst({
      where: { resellerId: creds.resellerStore.id, email: otpGuestEmail, tokenDigest: { startsWith: 'otp:' } },
      orderBy: { createdAt: 'desc' },
    })
    if (otpSlot?.grantDigest?.startsWith('pending:')) break
    await page.waitForTimeout(300)
  }
  assert.ok(otpSlot?.grantDigest?.startsWith('pending:'), 'Expected pending OTP slot in ResellerBuyerSession')
  const mailRow = await db.mailMessage.findUniqueOrThrow({ where: { id: otpSlot.grantDigest.slice('pending:'.length) } })
  const otpMail = readEnvelope(mailRow)
  for (const leaked of ['MainStore SecretBrand', '主站保密品牌', 'Misebako', '米箱', '主站', '履约支持', 'powered by']) {
    assert.ok(!otpMail.text.includes(leaked) && !otpMail.subject.includes(leaked), `OTP email leaked "${leaked}"`)
  }
  const otpCode = otpMail.text.match(/\b(\d{6})\b/)?.[1]
  assert.ok(otpCode, 'Expected 6-digit OTP code in MailMessage')

  for (let i = 0; i < 6; i++) await otpBoxes.nth(i).fill(otpCode![i]!)
  await page.getByRole('button', { name: '否', exact: true }).click()
  await page.getByText(otpGuestEmail).first().waitFor({ state: 'visible', timeout: 15000 })

  const updates = page.getByRole('switch', { name: '订单更新' })
  await updates.waitFor()
  assert.equal(await updates.isChecked(), true)
  assert.equal(await page.locator('#buyer-notifications').innerText(), '通知')
  const saved = () => page.waitForResponse(response =>
    response.url().endsWith('/api/auth/notifications') && response.request().method() === 'POST' && response.ok())
  const toggle = () => page.locator('label').filter({ has: updates }).click()
  await Promise.all([saved(), toggle()])
  await page.reload()
  await updates.waitFor()
  assert.equal(await updates.isChecked(), false)
  await Promise.all([saved(), toggle()])
  await Promise.all([saved(), page.getByRole('button', { name: '撤销', exact: true }).click()])
  assert.equal(await updates.isChecked(), false)
  await Promise.all([saved(), toggle()])
  console.log('[PASS] Notification preferences persist and support undo')
  return otpGuestEmail
}

async function checkNavigationProgress(page: Page) {
  const aboutPayload = (url: URL) => url.pathname === '/about' && url.searchParams.has('_rsc')
  const gate = Promise.withResolvers<void>()
  await page.route(aboutPayload, async route => {
    await gate.promise
    await route.continue()
  })
  try {
    await page.goto(`${NOREN}/`)
    await page.getByRole('button', { name: 'Account' }).waitFor()
    const progress = page.getByRole('progressbar', { name: 'Loading Page' })
    assert.equal(await progress.isVisible(), false)
    await page.getByRole('navigation', { name: 'Main Navigation' }).getByRole('link', { name: 'About' }).click()
    await progress.waitFor({ timeout: 5000 })
    assert.equal(await progress.textContent(), '')
    const aboutHeading = page.getByRole('heading', { level: 1, name: /^About Us/ })
    assert.equal(await aboutHeading.isVisible(), false)
    gate.resolve()
    await page.waitForURL(`${NOREN}/about`)
    await aboutHeading.waitFor()
    await progress.waitFor({ state: 'hidden', timeout: 5000 })
  } finally {
    gate.resolve()
    await page.unrouteAll({ behavior: 'wait' })
  }
  console.log('[PASS] Noren shows navigation progress while waiting for server-rendered content')
}

async function checkQuoteFeedback(page: Page) {
  const db = database()
  await page.goto(`${NOREN}/products/session-quote?qty=1&locale=zh-CN`)
  const dialog = page.getByRole('dialog'), session = dialog.getByLabel('ChatGPT Session')
  await dialog.getByLabel('Plan').fill('keep')
  assert.equal(await session.evaluate(field => field.tagName), 'TEXTAREA')
  for (const dismiss of ['Escape', 'Close', 'Backdrop']) {
    await session.fill('unsubmitted-test-credential')
    if (dismiss === 'Escape') await session.press('Escape')
    else if (dismiss === 'Close') await dialog.getByRole('button', { name: '关闭对话框', exact: true }).click()
    else await page.mouse.click(4, 4)
    await dialog.waitFor({ state: 'hidden' })
    await page.getByRole('button', { name: '配置', exact: true }).click()
    assert.equal(await session.inputValue(), '')
    assert.equal(await dialog.getByLabel('Plan').inputValue(), 'keep')
  }
  for (const code of ['quote_session_expired', 'quote_plan_invalid', 'quote_undeclared_invalid', 'quote_blocked_region'] as const) {
    await session.fill('private-session-fixture')
    const created = page.waitForResponse(response => response.url().endsWith('/api/price-requests') && response.status() === 202)
    await dialog.getByRole('button', { name: '获取报价' }).click()
    const { id } = await (await created).json()
    const job = (await db.$transaction(tx => claimPrice(tx, 'feedback-test'))).job!
    assert.equal(job.id, id)
    await db.$transaction(tx => finishPrice(tx, 'feedback-test', id, { lease: job.lease, outcome: 'declined', code }))
    if (code === 'quote_session_expired') {
      await dialog.getByRole('alert').filter({ hasText: 'Session 已过期' }).waitFor()
      assert.equal(await session.inputValue(), 'private-session-fixture')
      assert.equal(await dialog.getByLabel('Plan').inputValue(), 'keep')
      assert.ok(await session.evaluate(field => field === document.activeElement))
    } else if (code === 'quote_plan_invalid') {
      await dialog.getByRole('alert').filter({ hasText: '请核对这一项' }).waitFor()
      const plan = dialog.getByLabel('Plan')
      assert.ok(await plan.evaluate(field => field === document.activeElement))
      assert.equal(await session.inputValue(), 'private-session-fixture')
      await plan.fill('updated')
      await dialog.getByRole('alert').filter({ hasText: '请核对这一项' }).waitFor({ state: 'hidden' })
    } else if (code === 'quote_undeclared_invalid') {
      await dialog.getByRole('alert').filter({ hasText: '请核对已填信息' }).waitFor()
      assert.equal(await dialog.getByLabel('Plan').inputValue(), 'updated')
      assert.equal(await session.inputValue(), 'private-session-fixture')
    }
  }
  await dialog.getByText('该账号所在地区不支持此商品，请选择其他商品。').waitFor()
  assert.equal(await dialog.getByRole('button', { name: '重新报价' }).count(), 0)
  await dialog.getByRole('button', { name: '返回商品' }).click()
  console.log('[PASS] Noren quote feedback preserves non-secret inputs and only offers actionable recovery')
}

async function checkCartCheckout(browser: Browser) {
  const context = await browser.newContext({ locale: 'en-US', serviceWorkers: 'block' })
  try {
    await context.addCookies([{ name: 'noren_locale', value: 'en-US', url: NOREN }])
    let cartCheckoutId = ''
    const requests: { items: { skuId: string; quantity: number }[]; cartCheckoutId?: string }[] = []
    await context.route('**/api/checkout', async route => {
      const body = route.request().postDataJSON()
      requests.push(body)
      if (body.cartCheckoutId) cartCheckoutId = body.cartCheckoutId
      await route.fulfill({ json: { checkoutUrl: body.cartCheckoutId
        ? `${NOREN}/products/studio-pass`
        : `${NOREN}/orders?grant=test-direct-return` } })
    })
    await context.route('**/api/auth/exchange', route => route.fulfill({ json: { authenticated: true } }))
    const beforeHydration = await browser.newPage({ locale: 'en-US', javaScriptEnabled: false })
    try {
      await beforeHydration.goto(`${NOREN}/products/studio-pass?locale=en-US`)
      await beforeHydration.getByRole('heading', { name: 'Studio Pass', exact: true }).waitFor()
      assert.equal(await beforeHydration.getByLabel('Quantity', { exact: true }).isDisabled(), true)
      for (const name of ['Add to Cart', 'Buy']) {
        assert.equal(await beforeHydration.getByRole('button', { name, exact: true }).isDisabled(), true)
      }
    } finally {
      await beforeHydration.close()
    }
    const page = await context.newPage()
    const pageErrors: string[] = []
    page.on('pageerror', error => pageErrors.push(error.message))
    await page.goto(`${NOREN}/products/manual-svc`)
    await page.getByText('Manual Delivery', { exact: true }).waitFor()
    await page.goto(`${NOREN}/products/studio-pass`)
    const stockText = await page.getByText(/^\d+ in stock$/i).innerText()
    const stock = Number.parseInt(stockText)
    assert.ok(stock >= 2 && stock < 5)
    await page.evaluate(() => localStorage.setItem('noren.cart', JSON.stringify([{ skuId: 'studio-pass', quantity: 5 }])))
    await page.goto(`${NOREN}/cart`)
    const quantity = page.getByLabel('Quantity for Studio Pass')
    const checkout = page.getByRole('button', { name: 'Checkout', exact: true })
    await page.getByText('5 items').waitFor()
    assert.equal(await quantity.inputValue(), '5')
    assert.equal(await checkout.isDisabled(), true)
    assert.equal(await page.locator('aside').getByText(/108\.00|72\.00|180\.00/).count(), 0)
    await page.getByRole('button', { name: `Adjust to ${stock}`, exact: true }).click()
    await page.getByText(`${stock} items`).waitFor()
    await page.locator('aside').getByText(new RegExp(`${stock * 36}\\.00`)).first().waitFor()
    assert.equal(await quantity.inputValue(), String(stock))
    assert.equal(await checkout.isEnabled(), true)

    await page.goto(`${NOREN}/products/studio-pass`)
    await page.getByRole('button', { name: 'Buy', exact: true }).click()
    const directDialog = page.getByRole('dialog', { name: 'Studio Pass', exact: true })
    await directDialog.waitFor()
    await directDialog.getByText('Studio Pass × 1', { exact: true }).waitFor()
    await directDialog.getByRole('button', { name: 'Checkout', exact: true }).click()
    await page.waitForURL(url => url.pathname === '/orders' && !url.search)
    assert.equal(requests[0].cartCheckoutId, undefined)
    assert.deepEqual(requests[0].items, [{ skuId: 'studio-pass', quantity: 1 }])
    await page.goto(`${NOREN}/cart`)
    await page.getByText(`${stock} items`).waitFor()
    assert.equal(await quantity.inputValue(), String(stock))

    await quantity.fill('1')
    await page.getByText('1 item', { exact: true }).waitFor()
    await checkout.click()
    await page.waitForURL(url => url.pathname === '/products/studio-pass')
    assert.ok(cartCheckoutId)
    assert.deepEqual(requests[1].items, [{ skuId: 'studio-pass', quantity: 1 }])
    await page.getByText('1 in cart', { exact: true }).waitFor()
    await page.getByRole('button', { name: 'Add to Cart' }).click()
    await page.getByText('Added to Cart', { exact: true }).waitFor()
    await page.goto(`${NOREN}/orders?grant=test-unrelated-sign-in`)
    await page.waitForURL(url => url.pathname === '/orders' && !url.search)
    await page.goto(`${NOREN}/cart`)
    await page.getByText('2 items', { exact: true }).waitFor()
    const completed = `${NOREN}/orders?cartCheckoutId=${cartCheckoutId}`
    await page.goto(completed)
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('noren.cart')!)[0].quantity === 1)
    await page.goto(completed)
    await page.getByRole('link', { name: 'Cart (1)', exact: true }).waitFor()
    await page.goto(`${NOREN}/cart`)
    await page.getByText('1 item', { exact: true }).waitFor()
    assert.equal(await quantity.inputValue(), '1')
    assert.deepEqual(pageErrors, [])
  } finally {
    await context.close()
  }
  console.log('[PASS] Noren stock adjustments, human-readable offer labels and scoped cart returns (mocked checkout and exchange)')
}

async function reopenCheckout(history: Page, checkoutUrl: string, total: string) {
  await history.goto(`${NOREN}/orders?locale=en-US`)
  const table = history.getByRole('list', { name: 'My Orders' })
  const resume = table.getByRole('link', { name: 'Pay', exact: true })
  await history.getByRole('button', { name: 'Delivered', exact: true }).click()
  await resume.waitFor({ state: 'hidden' })
  await history.getByRole('button', { name: 'Awaiting Payment', exact: true }).click()
  const toggle = table.getByRole('button', { name: /^Order #[A-F0-9]{8}$/ })
  if (await toggle.count()) await toggle.click()
  await resume.waitFor()
  assert.equal(await resume.getAttribute('href'), checkoutUrl)
  assert.ok((await table.innerText()).includes(total))
  const [desk] = await Promise.all([history.waitForEvent('popup'), resume.click()])
  await desk.waitForURL(checkoutUrl)
  return desk
}

async function checkGuestCheckoutRecovery(browser: Browser) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } })
  try {
    const email = `resume-${crypto.randomUUID()}@noren-e2e.test`
    const post = (path: string, data: object) => context.request.post(`${NOREN}${path}`, { headers: { origin: NOREN }, data })
    assert.equal((await post('/api/auth/send-code', { email })).status(), 200)
    const db = database()
    const slot = await db.resellerBuyerSession.findFirstOrThrow({
      where: { email, resellerId: creds.resellerStore.id, tokenDigest: { startsWith: 'otp:' } },
    })
    const mail = await db.mailMessage.findUniqueOrThrow({ where: { id: slot.grantDigest!.slice('pending:'.length) } })
    const code = readEnvelope(mail).text.match(/\b(\d{6})\b/)?.[1]
    assert.ok(code)
    assert.equal((await post('/api/auth/verify-code', { email, code })).status(), 200)
    const checkout = await post('/api/checkout', {
      items: [{ skuId: 'studio-pass', quantity: 1 }], promoCode: 'NOREN10', locale: 'en-US',
    })
    assert.equal(checkout.status(), 200)
    const history = await context.newPage()
    const desk = await reopenCheckout(history, (await checkout.json()).checkoutUrl, '32.40')
    await desk.getByText(/32\.40/).first().waitFor()
    console.log('[PASS] Mobile Noren guest verified by email reopens the original discounted checkout from My Orders')
    await desk.close()
    await history.bringToFront()
    const { pendingCheckouts: [draft] } = await (await context.request.get(`${NOREN}/api/orders`)).json()
    await ensureRuntimeConfig()
    const guest = await db.$transaction(tx => issueGuest(tx, email))
    const order = await withGuest(guest, 'orders:create', async (tx, actor) => {
      const snapshot = await quote(tx, actor, 'studio-pass', 1)
      const order = await createUnpaidOrder(tx, actor.accountId, snapshot, [{ expiresAt: new Date(Date.now() + 15_000) }])
      await tx.resellerCheckoutIntent.update({ where: { id: draft.id }, data: { state: 'AWAITING_PAYMENT', checkoutPaymentId: order.id } })
      return order
    })
    const table = history.getByRole('list', { name: 'My Orders' })
    const heading = table.getByRole('button', { name: `Order #${order.id.slice(0, 8).toUpperCase()}` })
    await heading.waitFor()
    await heading.waitFor({ state: 'hidden' })
    await history.getByRole('button', { name: 'Closed', exact: true }).click()
    await heading.click()
    await table.getByText('Expired', { exact: true }).filter({ visible: true }).waitFor()
    assert.equal(await table.getByRole('link', { name: 'Pay', exact: true }).count(), 0)
    console.log('[PASS] An expired Noren order moves to Closed without reloading and has no Pay action')
  } finally {
    await context.close()
  }
}

async function main() {
  const db = database()
  const browser = await chromium.launch({ headless: true })
  const pageErrors: string[] = []
  const consoleErrors: string[] = []

  try {
    // 1. Optional Vite dev smoke-test if NOREN_E2E_DEV_URL is set (otherwise verified in test-e2e.sh before prod build)
    if (NOREN_DEV) {
      const devRes = await fetch(`${NOREN_DEV}/`)
      assert.equal(devRes.status, 200, `Noren vite dev GET / must return 200 (got ${devRes.status})`)
      const devHtml = await devRes.text()
      assert.ok(devHtml.includes('Noren Digital'), 'Noren vite dev must render store name Noren Digital')
      console.log('[PASS] Noren Vite dev returns HTTP 200 without MantineProvider crash')
    }

    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } })
    const page = await ctx.newPage()
    let allowExpected409 = false
    page.on('pageerror', err => pageErrors.push(err.message))
    page.on('console', msg => {
      if (msg.type() === 'error') {
        const t = msg.text()
        if (t.includes('status of 404')) return
        if (allowExpected409 && t.includes('status of 409')) return
        consoleErrors.push(t)
      }
    })

    const selectedCase = process.env.NOREN_E2E_CASE
    if (selectedCase === 'notifications') {
      await checkNotifications(page)
      assert.deepEqual(pageErrors, [])
      assert.deepEqual(consoleErrors, [])
      return
    }
    if (!selectedCase || selectedCase === 'pending-checkout') await checkGuestCheckoutRecovery(browser)
    if (selectedCase === 'pending-checkout') return
    if (!selectedCase || selectedCase === 'cart-checkout') await checkCartCheckout(browser)
    if (selectedCase === 'cart-checkout') return
    if (!selectedCase || selectedCase === 'navigation-progress') await checkNavigationProgress(page)
    if (!selectedCase || selectedCase === 'quote-feedback') await checkQuoteFeedback(page)
    if (selectedCase === 'quote-feedback' || selectedCase === 'navigation-progress') {
      assert.deepEqual(pageErrors, [])
      assert.deepEqual(consoleErrors, [])
      return
    }

    // 2. Audit all Noren routes at 1280px & 320px + Light & Dark mode Hero visibility
    for (const route of ['/', '/products', '/products/studio-pass', '/products/manual-svc', '/cart', '/orders', '/account', '/help', '/help/getting-started', '/about', '/privacy']) {
      await page.setViewportSize({ width: 1280, height: 800 })
      const res = await page.goto(`${NOREN}${route}`, { waitUntil: 'load' })
      assert.equal(res?.status(), 200, `Noren ${route} must return 200`)
      await page.waitForTimeout(250)
      await assertNoUiDefects(page, `Noren ${route} (1280px)`)
      const hero = page.getByRole('region', { name: /Noren Digital/ })
      if (route === '/') {
        const heading = await hero.getByRole('heading', { level: 1 }).boundingBox()
        const search = await hero.getByRole('searchbox').boundingBox()
        assert.ok(heading && search && search.x >= heading.x + heading.width)
        assert.equal(await hero.locator('summary').isVisible(), false)
      }

      await page.setViewportSize({ width: 320, height: 720 })
      await page.waitForTimeout(150)
      await assertNoUiDefects(page, `Noren ${route} (320px)`)
      if (route === '/') {
        const heading = await hero.getByRole('heading', { level: 1 }).boundingBox()
        const search = await hero.getByRole('searchbox').boundingBox()
        const details = hero.locator('details')
        const disclosure = await details.locator('summary').boundingBox()
        assert.ok(heading && search && disclosure && heading.y + heading.height <= search.y && search.y + search.height <= disclosure.y)
        assert.equal(await details.getAttribute('open'), null)
        await details.locator('summary').press('Enter')
        await details.getByRole('listitem').first().waitFor()
      }
    }
    console.log('[PASS] All 11 Noren routes (incl. /help/getting-started) pass 200, white-label, zero invisible text, and 320px/1280px overflow checks')
    if (selectedCase === 'storefront-layout') {
      assert.deepEqual(pageErrors, [])
      assert.deepEqual(consoleErrors, [])
      return
    }

    // 2b. Verify /help article content and /products search + category filtering
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.goto(`${NOREN}/help/getting-started`, { waitUntil: 'load' })
    assert.ok((await page.locator('main').innerText()).includes('How Digital Delivery Works'), 'Noren /help/getting-started must render published help article')
    await page.goto(`${NOREN}/products?q=Studio&category=passes`, { waitUntil: 'load' })
    const filteredText = await page.locator('main').innerText()
    assert.ok(filteredText.includes('Studio Pass'), 'Filtered /products?q=Studio must show Studio Pass')
    assert.ok(!filteredText.includes('Concierge Setup'), 'Filtered /products?q=Studio must filter out Concierge Setup')
    console.log('[PASS] Noren /help/[slug] article & /products search/category filtering verified')

    // 3. Verify Hero highlight gradient is visible in BOTH light and dark mode
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.emulateMedia({ colorScheme: 'light' })
    await ctx.addCookies([{ name: 'noren_scheme', value: 'dark', url: NOREN }])
    await page.goto(`${NOREN}/`, { waitUntil: 'load' })
    const heroLightBg = await page.locator('.misebako-hero-highlight').evaluate(el => getComputedStyle(el).backgroundImage)
    assert.notEqual(heroLightBg, 'none', 'Noren hero highlight background-image must not be none in light mode')
    await page.getByRole('button', { name: 'Appearance' }).click()
    assert.equal(await page.getByRole('menuitemradio', { name: 'System' }).isChecked(), true)
    assert.equal(await page.locator('html').getAttribute('data-mantine-color-scheme'), 'light')
    await page.getByRole('menuitemradio', { name: 'Dark' }).click()
    assert.ok(!(await ctx.cookies()).some(cookie => cookie.name === 'noren_scheme'))
    const reload = await page.reload()
    assert.doesNotMatch(await reload!.request().headerValue('cookie') ?? '', /(?:^|;\s*)(?:noren_scheme|undefined)=/)
    await page.locator('html[data-mantine-color-scheme="dark"]').waitFor()
    const heroDarkBg = await page.locator('.misebako-hero-highlight').evaluate(el => getComputedStyle(el).backgroundImage)
    assert.notEqual(heroDarkBg, 'none', 'Noren hero highlight background-image must not be none in dark mode')
    await page.getByRole('button', { name: 'Appearance' }).click()
    await page.getByRole('menuitemradio', { name: 'Light' }).click()
    console.log('[PASS] Noren hero highlight gradient visibly rendered in both light and dark mode')

    // 4. Verify MANUAL SKU shows retail markup price $60.00 and Studio Pass shows $36.00
    await page.goto(`${NOREN}/products/manual-svc`, { waitUntil: 'load' })
    assert.ok((await page.locator('main').innerText()).includes('$60.00'), 'Manual SKU should show $60.00 on Noren')
    await page.goto(`${NOREN}/products/studio-pass`, { waitUntil: 'load' })
    assert.ok((await page.locator('main').innerText()).includes('$36.00'), 'Studio Pass should show $36.00 markup on Noren')
    console.log('[PASS] Retail markup prices ($36.00 & $60.00 MANUAL) verified')

    const otpGuestEmail = await checkNotifications(page)

    const zhAccountText = await page.locator('main').innerText()
    assert.ok(zhAccountText.includes(otpGuestEmail), 'Signed-in email must be displayed on /account')
    assert.ok(zhAccountText.includes('浏览器会话'), 'zh-CN session card must use "浏览器会话"')
    assert.ok(!zhAccountText.includes('其他设备'), 'zh-CN active current session must NEVER display "其他设备"')
    const accountNav = page.getByRole('navigation', { name: '账户', exact: true })
    await accountNav.waitFor({ state: 'attached', timeout: 15000 })
    assert.equal(await accountNav.getByRole('link', { name: '设置', exact: true }).getAttribute('aria-current'), 'page')
    await accountNav.getByRole('link', { name: '我的订单', exact: true }).click()
    await page.waitForURL(u => u.pathname === '/orders')
    assert.equal(await accountNav.getByRole('link', { name: '我的订单', exact: true }).getAttribute('aria-current'), 'page')
    if (process.env.NOREN_E2E_SCREENSHOTS) {
      await page.screenshot({ path: `${process.env.NOREN_E2E_SCREENSHOTS}/noren-orders-desktop.png` })
      await page.goto(`${NOREN}/account`, { waitUntil: 'load' })
      await page.screenshot({ path: `${process.env.NOREN_E2E_SCREENSHOTS}/noren-account-desktop.png` })
    }
    await page.goto(`${NOREN}/account`, { waitUntil: 'load' })
    console.log('[PASS] Noren Email OTP sign-in & zh-CN session copy verified')

    // 5b. Strong-credential (OPAQUE password) buyer on Noren /account redirects to main-site /r-auth -> password login -> direct grant handoff back to Noren
    await page.evaluate(() => fetch('/api/auth/logout', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ scope: 'current' }) }))
    await page.goto(`${NOREN}/account`, { waitUntil: 'load' })
    await page.locator('input[type="email"]').first().fill(creds.buyer.email)

    let handoffUrl = ''
    let resolveHandoff!: () => void
    const handoffCaptured = new Promise<void>(resolve => { resolveHandoff = resolve })
    await page.route('http://noren-e2e.example.test/**', async route => {
      handoffUrl = route.request().url()
      resolveHandoff()
      await route.fulfill({ status: 200, contentType: 'text/html', body: 'ok' })
    })

    await page.locator('form button[type="submit"]').first().click()
    await page.waitForURL(u => u.pathname === '/account' && (u.searchParams.get('next') ?? '').startsWith('/r-auth/'), { timeout: 15000 })
    await assertNoUiDefects(page, 'Reseller auth handoff /account?next=/r-auth/... (1280px)', true)
    assert.equal(await page.locator('header, footer').count(), 0, 'Reseller auth handoff /account must be chromeless (no main-store header/footer)')
    assert.ok((await page.locator('main').innerText()).includes('Noren Digital'), 'Reseller auth handoff /account should show reseller store name')
    assert.equal(await page.locator('input[type="email"]').first().inputValue(), creds.buyer.email, 'Main /account should pre-fill target email')
    await page.locator('form button[type="submit"]').first().click()
    await page.locator('input[type="password"]').first().waitFor({ state: 'visible', timeout: 10000 })
    await page.locator('input[type="password"]').first().fill(creds.buyer.password)
    await page.locator('form button[type="submit"]').first().click()

    await Promise.race([
      handoffCaptured,
      new Promise((_, reject) => setTimeout(() => reject(new Error('Timed out waiting for reseller auth handoff redirect')), 20000)),
    ])
    await page.unroute('http://noren-e2e.example.test/**')

    const parsedHandoff = new URL(handoffUrl)
    assert.equal(parsedHandoff.hostname, 'noren-e2e.example.test')
    assert.equal(parsedHandoff.pathname, '/account')
    const handoffGrant = parsedHandoff.searchParams.get('grant')
    assert.ok(handoffGrant, 'Expected single-use grant on reseller handoff redirectUrl')

    await page.goto(`${NOREN}/account?grant=${encodeURIComponent(handoffGrant)}`, { waitUntil: 'load' })
    await page.getByText(creds.buyer.email).first().waitFor({ state: 'visible', timeout: 15000 })
    console.log('[PASS] Password-protected buyer completed direct main-site /r-auth handoff into Noren /account')

    // 6. Cart: quantity persistence across reload, below-wholesale promo FLOORBLOCK blocked, valid promo NOREN10 discounts $36 -> $32.40
    await ctx.addCookies([{ name: 'noren_locale', value: 'en-US', url: NOREN }])
    await page.goto(`${NOREN}/products/studio-pass`, { waitUntil: 'load' })
    await page.getByRole('button', { name: /Add to cart/i }).click()
    await page.waitForTimeout(400)
    await page.goto(`${NOREN}/cart`, { waitUntil: 'load' })
    const qtyInput = page.locator('main input[inputmode="numeric"], main input[type="text"][aria-label*="Quantity"]').first()
    await qtyInput.fill('2')
    await page.getByText(/72\.00/).first().waitFor({ state: 'visible', timeout: 8000 })
    await page.reload({ waitUntil: 'load' })
    await page.getByText(/72\.00/).first().waitFor({ state: 'visible', timeout: 8000 })
    const qtyReloaded = page.locator('main input[inputmode="numeric"], main input[type="text"][aria-label*="Quantity"]').first()
    await qtyReloaded.fill('1')
    await page.getByText(/36\.00/).first().waitFor({ state: 'visible', timeout: 8000 })
    console.log('[PASS] Noren /cart quantity update (1 -> 2 -> reload -> 1) and live subtotal verified')

    const promoInput = page.getByLabel(/Promo code/i).first()
    allowExpected409 = true
    const floorPromoRes = page.waitForResponse(r => r.url().includes('/api/promo') && r.request().method() === 'POST', { timeout: 15000 })
    await promoInput.fill('FLOORBLOCK')
    await floorPromoRes
    await page.waitForTimeout(250)
    allowExpected409 = false
    assert.equal(await page.getByRole('button', { name: /Checkout/i }).isDisabled(), true, 'Below-floor promo must disable Checkout')

    const validPromoRes = page.waitForResponse(r => r.url().includes('/api/promo') && r.request().method() === 'POST', { timeout: 15000 })
    await promoInput.fill('NOREN10')
    await validPromoRes
    await page.getByText(/32\.40/).first().waitFor({ state: 'visible', timeout: 10000 })
    console.log('[PASS] Noren promo floor guard (FLOORBLOCK blocked) & valid promo (NOREN10 -> $32.40) verified')

    // 7. Checkout -> Main Store chromeless /c/[token] -> Wallet Pay (buyer is already signed in on main store from Step 5b!) -> Worker Delivery -> Noren /orders/[id] Reveal code!
    await page.goto(`${NOREN}/products/manual-svc`)
    await page.getByRole('button', { name: 'Add to Cart', exact: true }).click()
    await page.getByText('Added to Cart', { exact: true }).waitFor()
    await page.goto(`${NOREN}/cart`)
    await promoInput.fill('NOREN10')
    await page.getByText(/86\.40/).first().waitFor()
    let checkoutMarker = ''
    await page.route(`${NOREN}/api/checkout`, route => {
      const body = route.request().postDataJSON()
      checkoutMarker = body.cartCheckoutId
      return route.continue({ postData: JSON.stringify({
        ...body,
        returnUrl: 'http://noren-e2e.example.test/orders?ref={orderId}&label=cart%20test&%63artCheckoutId=forged#receipt',
      }) })
    }, { times: 1 })
    await page.getByRole('button', { name: /Checkout/i }).click()
    await page.waitForURL(u => u.pathname.startsWith('/c/'), { timeout: 15000 })
    await assertNoUiDefects(page, 'Checkout desk /c/[token] (1280px)', true)

    const history = await ctx.newPage()
    const reopened = await reopenCheckout(history, page.url(), '86.40')
    const balanceOption = (desk: Page) => desk.getByRole('alert').filter({ has: desk.getByRole('checkbox', { name: 'Use Balance', exact: true }) })
    await balanceOption(reopened).getByText(/Amount Due: .*86\.40/).waitFor()
    await balanceOption(reopened).getByRole('button', { name: 'Pay', exact: true }).waitFor()
    assert.equal(await reopened.getByRole('button', { name: 'Pay', exact: true }).count(), 1)
    const useBalance = reopened.getByRole('checkbox', { name: 'Use Balance', exact: true })
    await useBalance.uncheck()
    await reopened.getByRole('alert').filter({ hasText: 'No online payment methods are available' }).waitFor()
    assert.equal(await reopened.getByRole('button', { name: 'Pay', exact: true }).count(), 0)
    await useBalance.check()
    await balanceOption(reopened).getByRole('button', { name: 'Pay', exact: true }).waitFor()
    assert.equal(await reopened.getByRole('button', { name: 'Pay', exact: true }).count(), 1)
    await reopened.close()
    await history.close()
    console.log('[PASS] Noren My Orders reopens the original unfinished checkout with its discounted total')

    const walletPayment = page.waitForResponse(response =>
      response.url().startsWith(`${MAIN}/api/v1/reseller-checkout/`) && response.request().method() === 'POST')
    await balanceOption(page).getByRole('button', { name: 'Pay', exact: true }).click()
    const paymentResponse = await walletPayment
    assert.equal(paymentResponse.status(), 200)
    const returned = new URL((await paymentResponse.json()).returnUrl)
    let deliveredId = ''
    for (let i = 0; i < 30; i++) {
      const p = await db.purchase.findFirst({ where: { resellerId: creds.resellerStore.id, quote: { skuId: 'studio-pass' } }, orderBy: { createdAt: 'desc' } })
      if (p?.status === 'DELIVERED') { deliveredId = p.id; break }
      await page.waitForTimeout(400)
    }
    assert.ok(deliveredId, 'Worker must auto-deliver reseller order')
    assert.ok(checkoutMarker)
    assert.equal(returned.searchParams.get('ref'), '')
    assert.equal(returned.searchParams.has('orderId'), false)
    assert.equal(returned.searchParams.get('label'), 'cart test')
    assert.deepEqual(returned.searchParams.getAll('cartCheckoutId'), [checkoutMarker])
    assert.equal(returned.hash, '#receipt')
    console.log(`[PASS] Chromeless /c/[token] wallet pay & worker fulfillment verified (${deliveredId})`)

    // 8. View delivered order on Noren /orders, click into /orders/[id], reveal redeem code, then sign out cleanly via UI
    const newTitle = '新版工作室通行证'
    await db.skuTranslation.update({ where: { skuId_locale: { skuId: 'studio-pass', locale: 'zh-CN' } }, data: { title: newTitle } })
    const receipt = await page.request.get(`${NOREN}/api/orders/${deliveredId}?locale=zh-CN`)
    const item = (await receipt.json()).order
    assert.equal(item.title, newTitle)
    const orderNumber = `#${item.orderId.slice(0, 8).toUpperCase()}`
    await page.goto(`${NOREN}/orders?locale=zh-CN`, { waitUntil: 'load' })
    const translatedGroup = page.getByRole('button', { name: `订单 ${orderNumber}`, exact: true })
    assert.equal(await translatedGroup.getAttribute('aria-expanded'), 'false')
    await translatedGroup.click()
    const translatedProduct = page.getByRole('link', { name: newTitle, exact: true })
    await translatedProduct.waitFor()
    assert.equal(await translatedProduct.getAttribute('href'), '/products/studio-pass')
    await translatedGroup.click()
    await translatedProduct.waitFor({ state: 'hidden' })
    const refundStatus = await page.request.get(`${NOREN}/api/orders/${deliveredId}/original-refund`)
    assert.equal(refundStatus.status(), 200)
    assert.deepEqual(await refundStatus.json(), { details: null })
    await page.goto(`${NOREN}/orders?locale=en-US`, { waitUntil: 'load' })
    const myOrders = page.getByRole('list', { name: 'My Orders' })
    const group = myOrders.getByRole('button', { name: `Order ${orderNumber}`, exact: true })
    for (const search of [orderNumber, deliveredId]) {
      await page.getByLabel('Order No. or Item ID', { exact: true }).fill(search)
      await page.getByRole('button', { name: 'Search', exact: true }).click()
      await page.waitForURL(url => url.searchParams.get('orderId') === search)
      assert.equal(await group.getAttribute('aria-expanded'), 'true')
      assert.equal(await myOrders.getByRole('button').count(), 1)
      assert.ok((await group.innerText()).includes('86.40'))
      await myOrders.getByRole('link', { name: 'Studio Pass', exact: true }).waitFor()
      await myOrders.getByRole('link', { name: 'Concierge Setup', exact: true }).waitFor()
    }
    await page.getByRole('button', { name: 'Delivered', exact: true }).click()
    await myOrders.getByRole('link', { name: 'Concierge Setup', exact: true }).waitFor()
    await page.getByRole('link', { name: 'View Studio Pass', exact: true }).click()
    await page.waitForURL(u => u.pathname === `/orders/${deliveredId}`, { timeout: 10000 })
    await page.waitForTimeout(600)
    await page.getByRole('button', { name: /Reveal/i }).click()
    await page.waitForTimeout(800)
    const revealedText = await page.locator('main').innerText()
    assert.ok(revealedText.includes('NOREN-CODE-'), `Expected revealed redeem code on Noren /orders/[id], got: ${revealedText.slice(0, 400)}`)
    await page.getByRole('button', { name: 'Hide', exact: true }).click()
    assert.ok(!(await page.locator('main').innerText()).includes('NOREN-CODE-'))
    console.log('[PASS] Noren /orders -> /orders/[id] navigation & encrypted redeem code reveal verified!')

    await page.goto(`${NOREN}/account`, { waitUntil: 'load' })
    await page.getByText(creds.buyer.email).first().waitFor({ state: 'visible', timeout: 10000 })
    const currentSession = page.getByRole('group', { name: 'Current Device', exact: true })
    await currentSession.getByRole('button', { name: 'Sign Out', exact: true }).click()
    await currentSession.getByRole('button', { name: 'Back', exact: true }).waitFor()
    await currentSession.getByRole('button', { name: 'Sign Out', exact: true }).click()
    await page.locator('input[type="email"]').first().waitFor({ state: 'visible', timeout: 10000 })
    console.log('[PASS] Noren /account UI sign-out verified cleanly')

    // 9. Security checks: CSRF cross-origin POST & unsigned /_noren/revalidate
    const csrfRes = await fetch(`${NOREN}/api/checkout`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'https://evil.example' },
      body: JSON.stringify({ items: [] }),
    })
    assert.equal(csrfRes.status, 403, 'Cross-origin POST /api/checkout must return 403')
    const revalRes = await fetch(`${NOREN}/_noren/revalidate`, { method: 'POST', body: '{}' })
    assert.ok(revalRes.status === 401 || revalRes.status === 403, `Unsigned /_noren/revalidate must return 401/403 (got ${revalRes.status})`)
    console.log('[PASS] Noren CSRF (403) & revalidate auth (401) verified')

    // 10. Zero React hydration errors (#418) or uncaught runtime page errors across entire Noren journey!
    assert.deepEqual(pageErrors, [], `Unexpected page errors on Noren: ${pageErrors.join('; ')}`)
    assert.deepEqual(consoleErrors, [], `Unexpected console errors on Noren: ${consoleErrors.join('; ')}`)
    console.log('[PASS] ZERO page errors & ZERO React #418 hydration errors across full Noren E2E!')

    await ctx.close()
  } catch (err) {
    console.error('[diag] pageErrors:', pageErrors, 'consoleErrors:', consoleErrors)
    throw err
  } finally {
    await browser.close()
    await db.$disconnect()
  }
}

main().then(() => process.exit(0)).catch(err => { console.error('NOREN E2E FAILED:', err); process.exit(1) })
