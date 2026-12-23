import type { Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { expect, test } from '@playwright/test'
import katex from 'katex'

const BASE_URL = 'http://localhost:4321'
const require = createRequire(import.meta.url)
const KATEX_CSS = readFileSync(require.resolve('katex/dist/katex.min.css'), 'utf8')

const SHORT_INLINE_MATH = katex.renderToString(String.raw`R^2 \neq r^2`, {
  displayMode: false,
  throwOnError: true,
})

const TALL_INLINE_MATH = katex.renderToString(String.raw`\frac{1}{n}\sum_{k=1}^{n} X_{k} \stackrel{P}{\longrightarrow} \mu`, {
  displayMode: false,
  throwOnError: true,
})

const WIDE_INLINE_MATH = katex.renderToString(
  String.raw`\left(a_0 + a_1 X_1 + a_2 X_2^2 + a_3 X_3^3 + a_4 X_4^4 + a_5 X_5^5 + a_6 X_6^6 + a_7 X_7^7 + a_8 X_8^8 + a_9 X_9^9\right)`,
  {
    displayMode: false,
    throwOnError: true,
  },
)

const DISPLAY_MATH = katex.renderToString(
  String.raw`\mathrm{SS}_{\mathrm{res}} = \sum_{i=1}^{n} (y_i - f_i)^2 = \sum_{i=1}^{n} e_i^2, \quad R^2 = 1 - \frac{\mathrm{SS}_{\mathrm{res}}}{\mathrm{SS}_{\mathrm{tot}}}`,
  {
    displayMode: true,
    throwOnError: true,
  },
)

const REFLOW_FIXTURE_HTML = `
  <section id="reflow-containment-fixture">
    <h2>Reflow Containment Fixture</h2>
    <p id="short-math-paragraph">
      In linear regression, note that <span id="short-math-host">${SHORT_INLINE_MATH}</span> does not always hold, and the sample mean converges as <span id="tall-math-host">${TALL_INLINE_MATH}</span> in probability.
    </p>
    <p id="wide-math-paragraph">
      The mixture density expands inline as <span id="wide-math-host">${WIDE_INLINE_MATH}</span> within a standard prose paragraph.
    </p>
    <p id="short-baseline-paragraph"><span class="baseline-probe" aria-hidden="true" style="display:inline-block;width:0;height:0;vertical-align:baseline"></span><span id="short-baseline-math-host">${SHORT_INLINE_MATH}</span></p>
    <p id="tall-baseline-paragraph"><span class="baseline-probe" aria-hidden="true" style="display:inline-block;width:0;height:0;vertical-align:baseline"></span><span id="tall-baseline-math-host">${TALL_INLINE_MATH}</span></p>
    <div id="display-math-host">${DISPLAY_MATH}</div>
    <p>Raw fixed 560x315 iframe embed:</p>
    <iframe
      id="raw-iframe-16x9"
      width="560"
      height="315"
      title="Sample 16:9 raw video embed"
      srcdoc="<!doctype html><body style='margin:0;background:#1e293b;color:#f8fafc;display:grid;place-items:center;height:100vh;font-family:sans-serif'>16:9 Video</body>"
    ></iframe>
    <p>Raw non-16:9 fixed 400x400 iframe embed:</p>
    <iframe
      id="raw-iframe-square"
      width="400"
      height="400"
      title="Sample 1:1 raw embed"
      srcdoc="<!doctype html><body style='margin:0;background:#334155;color:#f8fafc;display:grid;place-items:center;height:100vh;font-family:sans-serif'>1:1 Embed</body>"
    ></iframe>
    <p>Raw iframe without explicit dimensions:</p>
    <iframe
      id="raw-iframe-default"
      title="Sample dimensionless raw embed"
      srcdoc="<!doctype html><body style='margin:0;background:#475569;color:#f8fafc;display:grid;place-items:center;height:100vh;font-family:sans-serif'>Default Embed</body>"
    ></iframe>
    <figure>
      <iframe
        id="directive-bilibili"
        class="bilibili-player"
        title="Bilibili video player"
        srcdoc="<!doctype html><body style='margin:0;background:#0f172a;color:#f8fafc;display:grid;place-items:center;height:100vh;font-family:sans-serif'>Bilibili</body>"
      ></iframe>
    </figure>
    <figure>
      <iframe
        id="directive-spotify"
        class="spotify-embed"
        height="352"
        title="Spotify Embed"
        srcdoc="<!doctype html><body style='margin:0;background:#14532d;color:#f8fafc;display:grid;place-items:center;height:100vh;font-family:sans-serif'>Spotify</body>"
      ></iframe>
    </figure>
    <figure>
      <iframe
        id="directive-codepen"
        class="codepen-embed"
        title="CodePen Embed"
        srcdoc="<!doctype html><body style='margin:0;background:#1e1b4b;color:#f8fafc;display:grid;place-items:center;height:100vh;font-family:sans-serif'>CodePen</body>"
      ></iframe>
    </figure>
  </section>
`

async function mountReflowFixture(page: Page) {
  await page.route('**/en/about', async (route) => {
    const response = await route.fetch()
    const html = await response.text()
    const withKatexCss = html.replace('</head>', `<style>${KATEX_CSS}</style></head>`)
    const injected = withKatexCss.replace(
      /<div\s+class=(?:"heti"|heti)(?:\s[^>]*)?>/,
      (match) => `${match}${REFLOW_FIXTURE_HTML}`,
    )
    await route.fulfill({ response, body: injected })
  })
  await page.goto(`${BASE_URL}/en/about`, { waitUntil: 'networkidle' })
}

test.describe('Responsive CSS containment for inline KaTeX and raw iframes (WCAG 2.2 SC 1.4.10)', () => {
  for (const { label, viewport } of [
    { label: '320px reflow viewport', viewport: { width: 320, height: 568 } },
    { label: '390px mobile viewport', viewport: { width: 390, height: 844 } },
  ]) {
    test(`contains inline KaTeX and raw iframes without clipping on ${label}`, async ({ page }) => {
      await page.setViewportSize(viewport)
      await mountReflowFixture(page)

      // Page itself must not introduce horizontal overflow beyond the viewport
      const pageOverflow = await page.evaluate(() => ({
        docScrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }))
      expect(pageOverflow.docScrollWidth).toBeLessThanOrEqual(pageOverflow.innerWidth)

      // Wide inline KaTeX must fit inside the viewport and scroll horizontally
      const wideMetrics = await page.locator('#wide-math-host > .katex').evaluate((el) => {
        const rect = el.getBoundingClientRect()
        const initialScrollLeft = el.scrollLeft
        el.scrollLeft = 80
        const scrolledLeft = el.scrollLeft
        el.scrollLeft = 0
        return {
          left: rect.left,
          right: rect.right,
          width: rect.width,
          scrollWidth: el.scrollWidth,
          clientWidth: el.clientWidth,
          initialScrollLeft,
          scrolledLeft,
          hasMathML: el.querySelector('.katex-mathml') !== null,
        }
      })
      expect(wideMetrics.left).toBeGreaterThanOrEqual(0)
      expect(wideMetrics.right).toBeLessThanOrEqual(viewport.width + 0.5)
      expect(wideMetrics.scrollWidth).toBeGreaterThan(wideMetrics.clientWidth)
      expect(wideMetrics.scrolledLeft).toBeGreaterThan(wideMetrics.initialScrollLeft)
      expect(wideMetrics.hasMathML).toBe(true)

      // Short and tall inline KaTeX must fit without horizontal scrolling or vertical clipping
      for (const hostId of ['#short-math-host', '#tall-math-host']) {
        const inlineMetrics = await page.locator(`${hostId} > .katex`).evaluate((el) => {
          const rect = el.getBoundingClientRect()
          return {
            right: rect.right,
            scrollWidth: el.scrollWidth,
            clientWidth: el.clientWidth,
            scrollHeight: el.scrollHeight,
            clientHeight: el.clientHeight,
            hasMathML: el.querySelector('.katex-mathml') !== null,
          }
        })
        expect(inlineMetrics.right, `${hostId} must not overflow viewport`).toBeLessThanOrEqual(viewport.width + 0.5)
        expect(inlineMetrics.scrollWidth, `${hostId} should not require horizontal scroll`).toBeLessThanOrEqual(inlineMetrics.clientWidth + 1)
        expect(inlineMetrics.scrollHeight, `${hostId} must not clip vertically`).toBeLessThanOrEqual(inlineMetrics.clientHeight + 2)
        expect(inlineMetrics.hasMathML, `${hostId} must preserve MathML`).toBe(true)
      }

      // Inline KaTeX must keep its math baseline aligned with surrounding text
      const baselineMetrics = await page.evaluate(() => {
        const results: Record<string, { textBaseline: number; mathBaseline: number; delta: number }> = {}
        for (const key of ['short', 'tall']) {
          const paragraph = document.querySelector(`#${key}-baseline-paragraph`)
          const probe = paragraph?.querySelector('.baseline-probe')?.getBoundingClientRect()
          const katexEl = paragraph?.querySelector('.katex')
          const strut = katexEl?.querySelector('.katex-strut, .strut') as HTMLElement | null
          if (!probe || !katexEl || !strut) {
            throw new Error(`Missing baseline alignment fixture elements for ${key} inline math`)
          }
          const strutRect = strut.getBoundingClientRect()
          const verticalAlign = getComputedStyle(strut).verticalAlign
          const depth = verticalAlign.endsWith('px') ? -Number.parseFloat(verticalAlign) : 0
          const mathBaseline = strutRect.bottom - depth
          results[key] = {
            textBaseline: probe.bottom,
            mathBaseline,
            delta: mathBaseline - probe.bottom,
          }
        }
        return results
      })
      for (const key of ['short', 'tall']) {
        const { textBaseline, mathBaseline, delta } = baselineMetrics[key]
        expect(
          Math.abs(delta),
          `${key} inline math baseline (${mathBaseline.toFixed(2)}px) must stay aligned with sibling text baseline (${textBaseline.toFixed(2)}px); delta ${delta.toFixed(2)}px`,
        ).toBeLessThanOrEqual(2)
      }

      // Block .katex-display must remain contained and horizontally scrollable
      const displayMetrics = await page.locator('#display-math-host .katex-display').evaluate((el) => {
        const rect = el.getBoundingClientRect()
        const style = getComputedStyle(el)
        return {
          right: rect.right,
          overflowX: style.overflowX,
        }
      })
      expect(displayMetrics.right).toBeLessThanOrEqual(viewport.width + 0.5)
      expect(displayMetrics.overflowX).toBe('auto')

      // Raw 560x315 iframe must scale within viewport and keep proportional 16:9 height
      const raw16x9 = await page.locator('#raw-iframe-16x9').evaluate((el) => {
        const rect = el.getBoundingClientRect()
        return { left: rect.left, right: rect.right, width: rect.width, height: rect.height }
      })
      expect(raw16x9.left).toBeGreaterThanOrEqual(0)
      expect(raw16x9.right).toBeLessThanOrEqual(viewport.width + 0.5)
      expect(raw16x9.height).toBeGreaterThan(100)
      expect(raw16x9.width / raw16x9.height).toBeCloseTo(560 / 315, 1)

      // Non-16:9 400x400 raw iframe must scale proportionally without 16:9 distortion
      const rawSquare = await page.locator('#raw-iframe-square').evaluate((el) => {
        const rect = el.getBoundingClientRect()
        return { right: rect.right, width: rect.width, height: rect.height }
      })
      expect(rawSquare.right).toBeLessThanOrEqual(viewport.width + 0.5)
      expect(rawSquare.width / rawSquare.height).toBeCloseTo(1, 1)

      // Dimensionless raw iframe must stay inside viewport without collapsing height
      const rawDefault = await page.locator('#raw-iframe-default').evaluate((el) => {
        const rect = el.getBoundingClientRect()
        return { right: rect.right, width: rect.width, height: rect.height }
      })
      expect(rawDefault.right).toBeLessThanOrEqual(viewport.width + 0.5)
      expect(rawDefault.height).toBeGreaterThanOrEqual(150)

      // Directive embeds must preserve their extension.css sizing rules
      const bilibili = await page.locator('#directive-bilibili').evaluate((el) => {
        const rect = el.getBoundingClientRect()
        return { right: rect.right, width: rect.width, height: rect.height }
      })
      expect(bilibili.right).toBeLessThanOrEqual(viewport.width + 0.5)
      expect(bilibili.width / bilibili.height).toBeCloseTo(16 / 9, 1)

      const spotify = await page.locator('#directive-spotify').evaluate((el) => {
        const rect = el.getBoundingClientRect()
        return { right: rect.right, height: rect.height }
      })
      expect(spotify.right).toBeLessThanOrEqual(viewport.width + 0.5)
      expect(Math.round(spotify.height)).toBe(352)

      const codepen = await page.locator('#directive-codepen').evaluate((el) => {
        const rect = el.getBoundingClientRect()
        return { right: rect.right, height: rect.height }
      })
      expect(codepen.right).toBeLessThanOrEqual(viewport.width + 0.5)
      expect(codepen.height).toBeGreaterThanOrEqual(300)
    })
  }
})
