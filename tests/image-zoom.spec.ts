import type { Page } from '@playwright/test'
import { expect, test } from '@playwright/test'

const BASE_URL = 'http://localhost:4321'

function makeSvgDataUri(width: number, height: number, fill: string, label: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect width="100%" height="100%" fill="${fill}"/><text x="50%" y="50%" dominant-baseline="middle" text-anchor="middle" fill="#1f2937" font-family="sans-serif" font-size="20">${label}</text></svg>`
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}

const LARGE_IMAGE_A = makeSvgDataUri(320, 200, '#e5e7eb', 'Diagram A')
const LARGE_IMAGE_B = makeSvgDataUri(360, 220, '#dbeafe', 'Figure B')
const SMALL_IMAGE = makeSvgDataUri(48, 48, '#fde68a', 'Icon')
const LINKED_IMAGE = makeSvgDataUri(240, 160, '#dcfce7', 'Linked')
const NO_HETI_IMAGE = makeSvgDataUri(240, 160, '#fce7f3', 'No Heti')

const TEST_ARTICLE_HTML = `
  <section id="image-zoom-fixture">
    <h2>Image Zoom Fixture</h2>
    <p><img id="standalone-img" src="${LARGE_IMAGE_A}" width="320" height="200" alt="Architecture diagram" /></p>
    <figure id="figure-fixture">
      <img id="figure-img" src="${LARGE_IMAGE_B}" width="360" height="220" alt="System flow" />
      <figcaption id="figure-caption">Figure 1: System flow</figcaption>
    </figure>
    <p><img id="small-img" src="${SMALL_IMAGE}" width="48" height="48" alt="Small icon" /></p>
    <p><a id="linked-anchor" href="#linked"><img id="linked-img" src="${LINKED_IMAGE}" width="240" height="160" alt="Linked banner" /></a></p>
    <div class="no-heti"><img id="no-heti-img" src="${NO_HETI_IMAGE}" width="240" height="160" alt="Excluded image" /></div>
  </section>
`

async function mountArticleFixture(
  page: Page,
  path: string,
  extraHtml = '',
  waitUntil: 'load' | 'domcontentloaded' | 'networkidle' = 'networkidle',
) {
  await page.route(`**${path}`, async (route) => {
    const response = await route.fetch()
    const html = await response.text()
    const injected = html.replace(
      /<div\s+class=(?:"heti"|heti)>/,
      `<div class="heti">${TEST_ARTICLE_HTML}${extraHtml}`,
    )
    await route.fulfill({ response, body: injected })
  })
  await page.goto(`${BASE_URL}${path}`, { waitUntil })
}

test.describe('ImageZoom accessible dialog and keyboard interaction', () => {
  test('wraps only eligible .heti images with localized labels and preserves figure spacing', async ({ page }) => {
    await mountArticleFixture(page, '/en/about')

    // Eligible images are wrapped in <button type="button" class="zoom-trigger">
    const standaloneTrigger = page.locator('button.zoom-trigger:has(#standalone-img)')
    const figureTrigger = page.locator('#figure-fixture > button.zoom-trigger:has(#figure-img)')
    await expect(standaloneTrigger).toHaveCount(1)
    await expect(figureTrigger).toHaveCount(1)
    await expect(standaloneTrigger).toHaveAttribute('type', 'button')
    await expect(standaloneTrigger).toHaveAttribute('aria-label', 'Zoom image: Architecture diagram')
    await expect(figureTrigger).toHaveAttribute('aria-label', 'Zoom image: System flow')

    // Ineligible images remain unwrapped
    await expect(page.locator('button.zoom-trigger:has(#small-img)')).toHaveCount(0)
    await expect(page.locator('button.zoom-trigger:has(#linked-img)')).toHaveCount(0)
    await expect(page.locator('button.zoom-trigger:has(#no-heti-img)')).toHaveCount(0)

    // Dialog and close button have English labels
    const dialog = page.locator('dialog.zoom-overlay')
    await expect(dialog).toHaveAttribute('aria-label', 'Image Viewer')
    await expect(dialog.locator('button.zoom-close')).toHaveAttribute('aria-label', 'Close')

    // Figure and figcaption spacing remain intact
    const spacing = await page.evaluate(() => {
      const figure = document.getElementById('figure-fixture')!
      const caption = document.getElementById('figure-caption')!
      const figureStyle = window.getComputedStyle(figure)
      const captionStyle = window.getComputedStyle(caption)
      return {
        figureMarginTop: Number.parseFloat(figureStyle.marginTop),
        figureMarginBottom: Number.parseFloat(figureStyle.marginBottom),
        captionMarginTop: Number.parseFloat(captionStyle.marginTop),
      }
    })
    expect(spacing.figureMarginTop).toBeGreaterThan(0)
    expect(spacing.figureMarginBottom).toBeGreaterThan(0)
    expect(spacing.captionMarginTop).toBeGreaterThan(0)

    // Re-firing astro:page-load must not double-wrap images
    await page.evaluate(() => {
      document.dispatchEvent(new Event('astro:page-load'))
    })
    await expect(page.locator('button.zoom-trigger button.zoom-trigger')).toHaveCount(0)
    await expect(page.locator('button.zoom-trigger')).toHaveCount(2)
  })

  test('localizes dialog, close button, and trigger labels for zh and ja', async ({ page }) => {
    await mountArticleFixture(page, '/about')
    await expect(page.locator('dialog.zoom-overlay')).toHaveAttribute('aria-label', '图片预览')
    await expect(page.locator('dialog.zoom-overlay button.zoom-close')).toHaveAttribute('aria-label', '关闭')
    await expect(page.locator('button.zoom-trigger:has(#standalone-img)')).toHaveAttribute(
      'aria-label',
      '放大查看图片：Architecture diagram',
    )

    await page.unroute('**/about')
    await mountArticleFixture(page, '/ja/about')
    await expect(page.locator('dialog.zoom-overlay')).toHaveAttribute('aria-label', '画像ビューアー')
    await expect(page.locator('dialog.zoom-overlay button.zoom-close')).toHaveAttribute('aria-label', '閉じる')
    await expect(page.locator('button.zoom-trigger:has(#standalone-img)')).toHaveAttribute(
      'aria-label',
      '画像を拡大表示：Architecture diagram',
    )
  })

  test('wraps lazy-loaded images once they finish loading', async ({ page }) => {
    const delayedImgUrl = `${BASE_URL}/__test-lazy-image.svg`
    let fulfillImage: (() => void) | null = null
    const imageReady = new Promise<void>((resolve) => {
      fulfillImage = resolve
    })

    await page.route(delayedImgUrl, async (route) => {
      await imageReady
      await route.fulfill({
        status: 200,
        contentType: 'image/svg+xml',
        body: `<svg xmlns="http://www.w3.org/2000/svg" width="280" height="180"><rect width="100%" height="100%" fill="#c7d2fe"/></svg>`,
      })
    })

    await mountArticleFixture(
      page,
      '/en/about',
      `<p><img id="lazy-img" src="${delayedImgUrl}" alt="Lazy diagram" /></p>`,
      'domcontentloaded',
    )

    // Before the image finishes loading, it should not be wrapped yet
    await expect(page.locator('button.zoom-trigger:has(#lazy-img)')).toHaveCount(0)

    fulfillImage!()

    // Once loaded, the one-time load handler wraps it
    const lazyTrigger = page.locator('button.zoom-trigger:has(#lazy-img)')
    await expect(lazyTrigger).toHaveCount(1)
    await expect(lazyTrigger).toHaveAttribute('aria-label', 'Zoom image: Lazy diagram')
  })

  test('supports Tab focus, Enter/Space open, dialog focus containment, Escape/close button/backdrop close, and focus restoration', async ({ page }) => {
    await mountArticleFixture(page, '/en/about')

    const trigger = page.locator('button.zoom-trigger:has(#standalone-img)')
    const dialog = page.locator('dialog.zoom-overlay')
    const closeBtn = dialog.locator('button.zoom-close')

    // Verify Tab can reach .zoom-trigger naturally
    await page.locator('body').focus()
    let reachedTrigger = false
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press('Tab')
      const isFocused = await trigger.evaluate(el => document.activeElement === el)
      if (isFocused) {
        reachedTrigger = true
        break
      }
    }
    expect(reachedTrigger).toBe(true)

    // Open with Enter
    await page.keyboard.press('Enter')
    await expect(dialog).toHaveAttribute('open', '')
    await expect(dialog.locator('img.zoom-img')).toHaveCount(1)
    await expect(closeBtn).toBeVisible()
    await expect(closeBtn).toBeFocused()

    // Focus stays contained inside <dialog> on Tab and Shift+Tab
    await page.keyboard.press('Tab')
    expect(await dialog.evaluate(el => el.contains(document.activeElement))).toBe(true)
    await page.keyboard.press('Shift+Tab')
    expect(await dialog.evaluate(el => el.contains(document.activeElement))).toBe(true)

    // Close with Escape (handled via dialog cancel event) and verify focus restoration
    await page.keyboard.press('Escape')
    await expect(dialog).not.toHaveAttribute('open', '')
    await expect(dialog.locator('img.zoom-img')).toHaveCount(0)
    await expect(trigger).toBeFocused()

    // Open with Space
    await page.keyboard.press('Space')
    await expect(dialog).toHaveAttribute('open', '')
    await expect(closeBtn).toBeFocused()

    // Close via visible close button and verify focus restoration
    await closeBtn.click()
    await expect(dialog).not.toHaveAttribute('open', '')
    await expect(dialog.locator('img.zoom-img')).toHaveCount(0)
    await expect(trigger).toBeFocused()

    // Open again and close via backdrop click on dialog
    await page.keyboard.press('Enter')
    await expect(dialog).toHaveAttribute('open', '')
    await dialog.click({ position: { x: 10, y: 10 } })
    await expect(dialog).not.toHaveAttribute('open', '')
    await expect(trigger).toBeFocused()
  })

  test('closes open dialog cleanly on astro:before-swap', async ({ page }) => {
    await mountArticleFixture(page, '/en/about')

    const trigger = page.locator('button.zoom-trigger:has(#standalone-img)')
    const dialog = page.locator('dialog.zoom-overlay')

    await trigger.click()
    await expect(dialog).toHaveAttribute('open', '')
    await expect(dialog.locator('img.zoom-img')).toHaveCount(1)

    await page.evaluate(() => {
      document.dispatchEvent(new Event('astro:before-swap'))
    })

    await expect(dialog).not.toHaveAttribute('open', '')
    await expect(dialog.locator('img.zoom-img')).toHaveCount(0)
    const bodyOverflow = await page.evaluate(() => document.body.style.overflow)
    expect(bodyOverflow).toBe('')
  })

  test('batches layout reads before DOM writes on astro:page-load without per-image reflows', async ({ page }) => {
    const batchCount = 20
    await mountArticleFixture(page, '/en/about')

    // Append 20 completed eligible images and 1 ineligible small image before dispatching astro:page-load
    await page.evaluate(({ count, largeSrc, smallSrc }) => {
      const container = document.getElementById('image-zoom-fixture')!
      const batchSection = document.createElement('div')
      batchSection.id = 'batch-zoom-fixture'

      for (let i = 0; i < count; i++) {
        const p = document.createElement('p')
        const img = document.createElement('img')
        img.id = `batch-img-${i}`
        img.src = largeSrc
        img.width = 320
        img.height = 200
        img.alt = `Batch diagram ${i + 1}`
        p.appendChild(img)
        batchSection.appendChild(p)
      }

      const smallP = document.createElement('p')
      const smallImg = document.createElement('img')
      smallImg.id = 'batch-small-img'
      smallImg.src = smallSrc
      smallImg.width = 48
      smallImg.height = 48
      smallImg.alt = 'Batch small icon'
      smallP.appendChild(smallImg)
      batchSection.appendChild(smallP)

      container.appendChild(batchSection)
    }, { count: batchCount, largeSrc: LARGE_IMAGE_A, smallSrc: SMALL_IMAGE })

    await page.waitForFunction((count) => {
      for (let i = 0; i < count; i++) {
        const img = document.getElementById(`batch-img-${i}`) as HTMLImageElement | null
        if (!img || !img.complete || img.naturalWidth === 0) {
          return false
        }
      }
      const smallImg = document.getElementById('batch-small-img') as HTMLImageElement | null
      return Boolean(smallImg && smallImg.complete && smallImg.naturalWidth > 0)
    }, batchCount)

    // Flush layout once so we isolate layout recalculations caused by setupImageZoom
    await page.evaluate(() => {
      void document.body.offsetHeight
    })

    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Performance.enable')

    const getLayoutCount = async () => {
      const { metrics } = await cdp.send('Performance.getMetrics')
      return metrics.find(metric => metric.name === 'LayoutCount')?.value ?? 0
    }

    const layoutCountBefore = await getLayoutCount()
    await page.evaluate(() => {
      document.dispatchEvent(new Event('astro:page-load'))
    })
    const layoutCountAfter = await getLayoutCount()

    // Batched reads followed by writes should trigger at most 1 layout recalculation
    expect(layoutCountAfter - layoutCountBefore).toBeLessThanOrEqual(1)

    // Verify all eligible batch images were wrapped with exact accessibility attributes
    const batchTriggers = page.locator('#batch-zoom-fixture button.zoom-trigger')
    await expect(batchTriggers).toHaveCount(batchCount)
    for (let i = 0; i < batchCount; i++) {
      const trigger = page.locator(`#batch-zoom-fixture button.zoom-trigger:has(#batch-img-${i})`)
      await expect(trigger).toHaveCount(1)
      await expect(trigger).toHaveAttribute('type', 'button')
      await expect(trigger).toHaveAttribute('aria-haspopup', 'dialog')
      await expect(trigger).toHaveAttribute('aria-label', `Zoom image: Batch diagram ${i + 1}`)
    }
    await expect(page.locator('#batch-zoom-fixture button.zoom-trigger:has(#batch-small-img)')).toHaveCount(0)

    // Re-firing astro:page-load must not double-wrap any batch images
    await page.evaluate(() => {
      document.dispatchEvent(new Event('astro:page-load'))
    })
    await expect(page.locator('#batch-zoom-fixture button.zoom-trigger button.zoom-trigger')).toHaveCount(0)
    await expect(batchTriggers).toHaveCount(batchCount)
  })
})
