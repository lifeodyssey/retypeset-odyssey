import type { CDPSession, Page } from '@playwright/test'
import { expect, test } from '@playwright/test'

const BASE_URL = 'http://localhost:4321'

function makeGalleryCardSvg(label: string, fill: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="420" height="240" viewBox="0 0 420 240"><rect width="100%" height="100%" rx="12" fill="${fill}"/><text x="50%" y="50%" dominant-baseline="middle" text-anchor="middle" fill="#1f2937" font-family="sans-serif" font-size="24">${label}</text></svg>`
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}

const GALLERY_FIXTURE_HTML = `
  <section id="gallery-wheel-fixture">
    <h2>Gallery Wheel Fixture</h2>
    <p id="outside-gallery-copy">Paragraph outside the gallery container for verifying vertical page scroll.</p>
    <div id="test-gallery" class="gallery-container">
      <figure class="gallery-item"><img src="${makeGalleryCardSvg('Photo 1', '#dbeafe')}" width="420" height="240" alt="Photo 1" /><figcaption>Photo 1</figcaption></figure>
      <figure class="gallery-item"><img src="${makeGalleryCardSvg('Photo 2', '#dcfce7')}" width="420" height="240" alt="Photo 2" /><figcaption>Photo 2</figcaption></figure>
      <figure class="gallery-item"><img src="${makeGalleryCardSvg('Photo 3', '#fef3c7')}" width="420" height="240" alt="Photo 3" /><figcaption>Photo 3</figcaption></figure>
      <figure class="gallery-item"><img src="${makeGalleryCardSvg('Photo 4', '#fce7f3')}" width="420" height="240" alt="Photo 4" /><figcaption>Photo 4</figcaption></figure>
    </div>
    <div style="height: 1600px;">Spacer to ensure vertical page scrollability.</div>
  </section>
`

async function getWheelListeners(cdp: CDPSession, expression: string, depth = 1) {
  const evaluated = await cdp.send('Runtime.evaluate', { expression })
  if (!evaluated.result.objectId) {
    return []
  }
  const { listeners } = await cdp.send('DOMDebugger.getEventListeners', {
    objectId: evaluated.result.objectId,
    depth,
  })
  return listeners.filter(listener => listener.type === 'wheel')
}

async function mountGalleryFixture(page: Page, path: string) {
  await page.route(`**${path}`, async (route) => {
    const response = await route.fetch()
    const html = await response.text()
    const injected = html.replace(
      /<div\s+class=(?:"heti"|heti)>/,
      `<div class="heti">${GALLERY_FIXTURE_HTML}`,
    )
    await route.fulfill({ response, body: injected })
  })
  await page.goto(`${BASE_URL}${path}`, { waitUntil: 'networkidle' })
}

test.describe('Gallery wheel listener scoping and horizontal scroll behavior', () => {
  test('registers zero wheel listeners on document and all DOM nodes on non-gallery pages', async ({ page }) => {
    const cdp = await page.context().newCDPSession(page)
    const warnings: string[] = []
    page.on('console', (msg) => {
      if (msg.type() === 'warning') {
        warnings.push(msg.text())
      }
    })

    for (const route of ['/', '/en/about']) {
      await page.goto(`${BASE_URL}${route}`, { waitUntil: 'networkidle' })
      await expect(page.locator('.gallery-container')).toHaveCount(0)

      const docWheelListeners = await getWheelListeners(cdp, 'document', 1)
      const allTreeWheelListeners = await getWheelListeners(cdp, 'document', -1)

      expect(docWheelListeners, `${route} must have zero wheel listeners on document`).toHaveLength(0)
      expect(allTreeWheelListeners, `${route} must have zero wheel listeners on any DOM node`).toHaveLength(0)
    }

    const scrollBlockingWarnings = warnings.filter(text => /non-passive event listener.*wheel/i.test(text))
    expect(scrollBlockingWarnings).toHaveLength(0)
  })

  test('attaches non-passive wheel listener only to .gallery-container and preserves horizontal scroll and edge passthrough', async ({ page }) => {
    await page.setViewportSize({ width: 960, height: 720 })
    const cdp = await page.context().newCDPSession(page)
    await mountGalleryFixture(page, '/en/about')

    // Document has zero wheel listeners; .gallery-container has exactly one non-passive wheel listener
    const docWheelListeners = await getWheelListeners(cdp, 'document', 1)
    expect(docWheelListeners).toHaveLength(0)

    const galleryWheelListeners = await getWheelListeners(cdp, 'document.getElementById("test-gallery")', 1)
    expect(galleryWheelListeners).toHaveLength(1)
    expect(galleryWheelListeners[0].passive).toBe(false)

    // Verify gallery is horizontally scrollable
    const metrics = await page.evaluate(() => {
      const el = document.getElementById('test-gallery')!
      return {
        scrollWidth: el.scrollWidth,
        clientWidth: el.clientWidth,
        scrollLeft: el.scrollLeft,
      }
    })
    expect(metrics.scrollWidth).toBeGreaterThan(metrics.clientWidth)
    expect(metrics.scrollLeft).toBe(0)

    // Vertical wheel over gallery scrolls horizontally and calls preventDefault()
    const midScrollResult = await page.evaluate(() => {
      const el = document.getElementById('test-gallery')!
      const childImg = el.querySelector('img')!
      const event = new WheelEvent('wheel', { deltaY: 200, bubbles: true, cancelable: true })
      const notPrevented = childImg.dispatchEvent(event)
      return {
        defaultPrevented: !notPrevented,
        scrollLeft: el.scrollLeft,
      }
    })
    expect(midScrollResult.defaultPrevented).toBe(true)
    expect(midScrollResult.scrollLeft).toBeGreaterThan(0)

    // Reaching the right edge lets vertical scroll pass through (defaultPrevented === false)
    const rightEdgeResult = await page.evaluate(() => {
      const el = document.getElementById('test-gallery')!
      el.scrollLeft = el.scrollWidth
      const atEdgeScrollLeft = el.scrollLeft
      const event = new WheelEvent('wheel', { deltaY: 200, bubbles: true, cancelable: true })
      const notPrevented = el.dispatchEvent(event)
      return {
        defaultPrevented: !notPrevented,
        atEdgeScrollLeft,
        afterScrollLeft: el.scrollLeft,
      }
    })
    expect(rightEdgeResult.defaultPrevented).toBe(false)
    expect(rightEdgeResult.afterScrollLeft).toBe(rightEdgeResult.atEdgeScrollLeft)

    // Reaching the left edge lets upward vertical scroll pass through (defaultPrevented === false)
    const leftEdgeResult = await page.evaluate(() => {
      const el = document.getElementById('test-gallery')!
      el.scrollLeft = 0
      const event = new WheelEvent('wheel', { deltaY: -200, bubbles: true, cancelable: true })
      const notPrevented = el.dispatchEvent(event)
      return {
        defaultPrevented: !notPrevented,
        scrollLeft: el.scrollLeft,
      }
    })
    expect(leftEdgeResult.defaultPrevented).toBe(false)
    expect(leftEdgeResult.scrollLeft).toBe(0)

    // Wheel event outside .gallery-container is never prevented
    const outsideResult = await page.evaluate(() => {
      const outside = document.getElementById('outside-gallery-copy')!
      const event = new WheelEvent('wheel', { deltaY: 200, bubbles: true, cancelable: true })
      const notPrevented = outside.dispatchEvent(event)
      return { defaultPrevented: !notPrevented }
    })
    expect(outsideResult.defaultPrevented).toBe(false)
  })

  test('cleans up listeners on astro:before-swap and avoids duplicates across astro:page-load and View Transitions', async ({ page }) => {
    const cdp = await page.context().newCDPSession(page)
    await mountGalleryFixture(page, '/en/about')

    // Re-firing astro:page-load must not attach duplicate wheel listeners
    await page.evaluate(() => {
      document.dispatchEvent(new Event('astro:page-load'))
      document.dispatchEvent(new Event('astro:page-load'))
    })
    const listenersAfterReload = await getWheelListeners(cdp, 'document.getElementById("test-gallery")', 1)
    expect(listenersAfterReload).toHaveLength(1)

    // Single wheel event should advance scrollLeft by exactly one deltaY (not multiplied by duplicates)
    const scrollDelta = await page.evaluate(() => {
      const el = document.getElementById('test-gallery')!
      el.scrollLeft = 0
      el.dispatchEvent(new WheelEvent('wheel', { deltaY: 120, bubbles: true, cancelable: true }))
      return el.scrollLeft
    })
    expect(scrollDelta).toBe(120)

    // astro:before-swap removes the active gallery wheel listener
    await page.evaluate(() => {
      document.dispatchEvent(new Event('astro:before-swap'))
    })
    const listenersAfterSwap = await getWheelListeners(cdp, 'document.getElementById("test-gallery")', 1)
    expect(listenersAfterSwap).toHaveLength(0)

    // Navigating via link (Astro View Transitions) from gallery page to non-gallery page leaves zero wheel listeners
    await page.evaluate(() => {
      document.dispatchEvent(new Event('astro:page-load'))
    })
    await expect.poll(async () => (await getWheelListeners(cdp, 'document.getElementById("test-gallery")', 1)).length).toBe(1)

    const navHomeLink = page.locator('nav a[href="/en"]').first()
    await navHomeLink.click()
    await page.waitForURL('**/en')
    await expect(page.locator('.gallery-container')).toHaveCount(0)

    const allListenersAfterNav = await getWheelListeners(cdp, 'document', -1)
    expect(allListenersAfterNav).toHaveLength(0)
  })
})
