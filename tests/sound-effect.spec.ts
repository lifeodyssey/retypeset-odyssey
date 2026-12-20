import type { Browser, BrowserContext, Page } from '@playwright/test'
import { expect, test } from '@playwright/test'

const BASE_URL = 'http://localhost:4321'
const DESKTOP_VIEWPORT = { width: 1280, height: 800 }
const DESKTOP_CHROME_UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
const CLOUDFLARE_BOT_UA = 'Mozilla/5.0 (compatible; Cloudflare-AI-Search-External/1.0)'
const SOUND_WAV_RE = /\/sounds\/(?:tap|type)_0[1-5]\.wav$/

async function createDesktopHumanContext(
  browser: Browser,
  options: { muted?: boolean, userAgent?: string, webdriver?: boolean } = {},
): Promise<BrowserContext> {
  const {
    muted = false,
    userAgent = DESKTOP_CHROME_UA,
    webdriver = false,
  } = options

  const context = await browser.newContext({
    viewport: DESKTOP_VIEWPORT,
    userAgent,
  })

  await context.addInitScript(({ isMuted, isWebdriver }) => {
    Object.defineProperty(navigator, 'webdriver', {
      configurable: true,
      get: () => isWebdriver,
    })

    if (isMuted) {
      window.localStorage.setItem('sound-muted', 'true')
    }
  }, { isMuted: muted, isWebdriver: webdriver })

  return context
}

function trackSoundRequests(page: Page) {
  const requests: string[] = []
  const responses: Array<{ status: number, url: string }> = []
  const consoleErrors: string[] = []
  const pageErrors: string[] = []

  page.on('request', (request) => {
    if (SOUND_WAV_RE.test(request.url())) {
      requests.push(request.url())
    }
  })

  page.on('response', (response) => {
    if (SOUND_WAV_RE.test(response.url())) {
      responses.push({ url: response.url(), status: response.status() })
    }
  })

  page.on('console', (message) => {
    if (message.type() === 'error') {
      consoleErrors.push(message.text())
    }
  })

  page.on('pageerror', (error) => {
    pageErrors.push(error.message)
  })

  return { requests, responses, consoleErrors, pageErrors }
}

async function waitForIdleWindow(page: Page) {
  await page.evaluate(async () => {
    if ('requestIdleCallback' in window) {
      await new Promise<void>(resolve => window.requestIdleCallback(() => resolve()))
    }
    await new Promise(resolve => setTimeout(resolve, 350))
  })
}

test.describe('SoundEffect deferred preloading and guards', () => {
  test('issues zero /sounds/*.wav requests on desktop page load and idle time', async ({ browser }) => {
    const context = await createDesktopHumanContext(browser)
    try {
      const page = await context.newPage()
      const tracker = trackSoundRequests(page)

      await page.goto(`${BASE_URL}/en/about`, { waitUntil: 'networkidle' })
      await waitForIdleWindow(page)

      expect(tracker.requests).toHaveLength(0)
      expect(tracker.consoleErrors).toHaveLength(0)
      expect(tracker.pageErrors).toHaveLength(0)
    }
    finally {
      await context.close()
    }
  })

  test('loads all 10 .wav files cleanly on first qualifying desktop click and does not re-fetch', async ({ browser }) => {
    const context = await createDesktopHumanContext(browser)
    try {
      const page = await context.newPage()
      const tracker = trackSoundRequests(page)

      await page.goto(`${BASE_URL}/en/about`, { waitUntil: 'networkidle' })
      await waitForIdleWindow(page)
      expect(tracker.requests).toHaveLength(0)

      await page.locator('#theme-toggle-button').click()

      await expect.poll(() => tracker.responses.length, { timeout: 10000 }).toBe(10)
      expect(tracker.requests).toHaveLength(10)
      expect(tracker.responses.every(r => r.status === 200)).toBe(true)

      // Subsequent pointer and keyboard interactions reuse cached buffers without re-fetching
      await page.locator('#theme-toggle-button').click()
      await page.keyboard.press('Tab')
      await page.waitForTimeout(200)

      expect(tracker.requests).toHaveLength(10)
      expect(tracker.consoleErrors).toHaveLength(0)
      expect(tracker.pageErrors).toHaveLength(0)
    }
    finally {
      await context.close()
    }
  })

  test('loads sound files on first qualifying desktop keydown interaction', async ({ browser }) => {
    const context = await createDesktopHumanContext(browser)
    try {
      const page = await context.newPage()
      const tracker = trackSoundRequests(page)

      await page.goto(`${BASE_URL}/en/about`, { waitUntil: 'networkidle' })
      await waitForIdleWindow(page)
      expect(tracker.requests).toHaveLength(0)

      await page.keyboard.press('Tab')

      await expect.poll(() => tracker.responses.length, { timeout: 10000 }).toBe(10)
      expect(tracker.responses.every(r => r.status === 200)).toBe(true)
      expect(tracker.consoleErrors).toHaveLength(0)
      expect(tracker.pageErrors).toHaveLength(0)
    }
    finally {
      await context.close()
    }
  })

  test('stays silent for headless webdriver sessions even after user interactions', async ({ page }) => {
    await page.setViewportSize(DESKTOP_VIEWPORT)
    const tracker = trackSoundRequests(page)

    await page.goto(`${BASE_URL}/en/about`, { waitUntil: 'networkidle' })
    await waitForIdleWindow(page)
    await page.locator('#theme-toggle-button').click()
    await page.keyboard.press('Tab')
    await page.waitForTimeout(250)

    expect(tracker.requests).toHaveLength(0)
    expect(tracker.consoleErrors).toHaveLength(0)
    expect(tracker.pageErrors).toHaveLength(0)
  })

  test('stays silent for Cloudflare-AI-Search-External crawler user agent', async ({ browser }) => {
    const context = await createDesktopHumanContext(browser, {
      userAgent: CLOUDFLARE_BOT_UA,
      webdriver: false,
    })
    try {
      const page = await context.newPage()
      const tracker = trackSoundRequests(page)

      await page.goto(`${BASE_URL}/en/about`, { waitUntil: 'networkidle' })
      await waitForIdleWindow(page)
      await page.locator('#theme-toggle-button').click()
      await page.keyboard.press('Tab')
      await page.waitForTimeout(250)

      expect(tracker.requests).toHaveLength(0)
      expect(tracker.consoleErrors).toHaveLength(0)
      expect(tracker.pageErrors).toHaveLength(0)
    }
    finally {
      await context.close()
    }
  })

  test('stays silent for muted desktop sessions', async ({ browser }) => {
    const context = await createDesktopHumanContext(browser, { muted: true })
    try {
      const page = await context.newPage()
      const tracker = trackSoundRequests(page)

      await page.goto(`${BASE_URL}/en/about`, { waitUntil: 'networkidle' })
      await waitForIdleWindow(page)
      await page.locator('#theme-toggle-button').click()
      await page.keyboard.press('Tab')
      await page.waitForTimeout(250)

      expect(tracker.requests).toHaveLength(0)
      expect(tracker.consoleErrors).toHaveLength(0)
      expect(tracker.pageErrors).toHaveLength(0)
    }
    finally {
      await context.close()
    }
  })

  test('handles non-OK .wav responses gracefully without calling decodeAudioData or throwing errors', async ({ browser }) => {
    const context = await createDesktopHumanContext(browser)
    try {
      await context.addInitScript(() => {
        let decodeCalls = 0
        const AudioContextClass = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
        if (AudioContextClass) {
          const originalDecode = AudioContextClass.prototype.decodeAudioData
          AudioContextClass.prototype.decodeAudioData = function (...args) {
            decodeCalls += 1
            return originalDecode.apply(this, args)
          }
        }
        ;(window as unknown as { __decodeAudioDataCalls: () => number }).__decodeAudioDataCalls = () => decodeCalls
      })

      const page = await context.newPage()
      const consoleWarnings: string[] = []
      page.on('console', (message) => {
        if (message.type() === 'warning') {
          consoleWarnings.push(message.text())
        }
      })

      const tracker = trackSoundRequests(page)
      await page.route('**/sounds/*.wav', async (route) => {
        await route.fulfill({
          status: 404,
          contentType: 'text/plain',
          body: 'Not Found',
        })
      })

      await page.goto(`${BASE_URL}/en/about`, { waitUntil: 'networkidle' })
      await page.locator('#theme-toggle-button').click()

      await expect.poll(() => tracker.responses.length, { timeout: 10000 }).toBe(10)
      await page.waitForTimeout(200)

      const decodeCalls = await page.evaluate(() => (window as unknown as { __decodeAudioDataCalls: () => number }).__decodeAudioDataCalls())
      expect(decodeCalls).toBe(0)
      expect(tracker.consoleErrors.filter(msg => !msg.includes('Failed to load resource'))).toHaveLength(0)
      expect(tracker.pageErrors).toHaveLength(0)
      expect(consoleWarnings.filter(msg => msg.includes('Sound playback failed'))).toHaveLength(0)
    }
    finally {
      await context.close()
    }
  })
})
