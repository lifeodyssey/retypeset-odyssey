import type { Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'

const BASE_URL = 'http://localhost:4321'

const VIEWPORTS = [
  { label: 'mobile-320', width: 320, height: 568 },
  { label: 'mobile-375', width: 375, height: 812 },
  { label: 'mobile-414', width: 414, height: 896 },
  { label: 'tablet-768', width: 768, height: 1024 },
  { label: 'desktop-lg-1024', width: 1024, height: 768 },
  { label: 'desktop-xl-1280', width: 1280, height: 800 },
  { label: 'desktop-1440', width: 1440, height: 900 },
  { label: 'desktop-2xl-1536', width: 1536, height: 900 },
] as const

const SHORT_VIEWPORTS = [
  { label: 'short-lg-1024x600', width: 1024, height: 600 },
  { label: 'short-xl-1280x640', width: 1280, height: 640 },
] as const

// 200% browser zoom on a 1440x900 window halves the CSS viewport to 720x450.
const ZOOM_VIEWPORT = { label: 'zoom-200-1440x900-as-720x450', width: 720, height: 450 } as const

interface Box {
  x: number
  y: number
  width: number
  height: number
  right: number
  bottom: number
}

function overlaps(a: Box | null, b: Box | null): boolean {
  if (!a || !b) {
    return false
  }
  return (
    a.x < b.right - 0.5
    && a.right > b.x + 0.5
    && a.y < b.bottom - 0.5
    && a.bottom > b.y + 0.5
  )
}

async function openContentPage(page: Page): Promise<'post' | 'timeline'> {
  await page.goto(BASE_URL, { waitUntil: 'networkidle' })
  const firstPost = page.locator('a[href*="/posts/"]').first()
  if (await firstPost.count() > 0) {
    const href = await firstPost.getAttribute('href')
    if (href) {
      await page.goto(new URL(href, BASE_URL).toString(), { waitUntil: 'networkidle' })
      return 'post'
    }
  }
  await page.goto(`${BASE_URL}/timeline`, { waitUntil: 'networkidle' })
  return 'timeline'
}

async function measureLayout(page: Page) {
  return await page.evaluate(() => {
    const selectors = {
      header: 'body > div > header',
      nav: 'body > div > nav',
      actions: '.shell-actions',
      main: 'main#main-content',
      footer: 'body > footer',
      toc: '#toc-container',
    }

    const rawRect = (el: Element | null) => {
      if (!el) {
        return null
      }
      const rect = el.getBoundingClientRect()
      return {
        x: rect.x,
        y: rect.y,
        width: rect.width,
        height: rect.height,
        right: rect.right,
        bottom: rect.bottom,
      }
    }

    const clippedRect = (el: Element) => {
      const rect = el.getBoundingClientRect()
      let left = rect.left
      let top = rect.top
      let right = rect.right
      let bottom = rect.bottom
      let parent = el.parentElement
      while (parent && parent !== document.documentElement) {
        const style = getComputedStyle(parent)
        if (/auto|scroll|hidden|clip/.test(`${style.overflowX} ${style.overflowY}`)) {
          const parentRect = parent.getBoundingClientRect()
          left = Math.max(left, parentRect.left)
          top = Math.max(top, parentRect.top)
          right = Math.min(right, parentRect.right)
          bottom = Math.min(bottom, parentRect.bottom)
        }
        parent = parent.parentElement
      }
      if (right - left <= 0.5 || bottom - top <= 0.5) {
        return null
      }
      return {
        x: left,
        y: top,
        width: right - left,
        height: bottom - top,
        right,
        bottom,
      }
    }

    const raw: Record<string, Box | null> = {}
    const visible: Record<string, Box | null> = {}
    for (const [name, selector] of Object.entries(selectors)) {
      const el = document.querySelector(selector)
      raw[name] = rawRect(el)
      visible[name] = el ? clippedRect(el) : null
    }

    const tocEl = document.querySelector('#toc-container')
    return {
      raw,
      visible,
      tocPosition: tocEl ? getComputedStyle(tocEl).position : null,
      scrollY: window.scrollY,
      scrollHeight: document.documentElement.scrollHeight,
      innerHeight: window.innerHeight,
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }
  })
}

test.describe('Semantic footer order, fixed right rail, and responsive layout', () => {
  test('DOM order is header -> nav -> actions -> main -> footer at every viewport', async ({ page }) => {
    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height })
      await page.goto(`${BASE_URL}/timeline`, { waitUntil: 'networkidle' })

      const order = await page.evaluate(() => {
        const rail = document.querySelector('body > div')
        const header = document.querySelector('body > div > header')
        const nav = document.querySelector('body > div > nav')
        const actions = document.querySelector('.shell-actions')
        const main = document.querySelector('main#main-content')
        const footer = document.querySelector('body > footer')
        if (!rail || !header || !nav || !actions || !main || !footer) {
          return null
        }
        const chain = [header, nav, actions, main, footer]
        return {
          railContainsFooter: rail.contains(footer),
          railContainsMain: rail.contains(main),
          footerIsDirectBodyChild: footer.parentElement === document.body,
          mainBeforeFooter: Boolean(main.compareDocumentPosition(footer) & Node.DOCUMENT_POSITION_FOLLOWING),
          sequence: chain.slice(1).every((el, index) =>
            Boolean(chain[index].compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING),
          ),
        }
      })

      expect(order, `DOM order at ${vp.label}`).toEqual({
        railContainsFooter: false,
        railContainsMain: false,
        footerIsDirectBodyChild: true,
        mainBeforeFooter: true,
        sequence: true,
      })
    }
  })

  for (const vp of VIEWPORTS) {
    test(`Tab and Shift+Tab visit skip-link -> header -> nav -> actions -> main -> footer at ${vp.label}`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height })
      await page.goto(`${BASE_URL}/timeline`, { waitUntil: 'networkidle' })

      const readFocusedRegion = async () => await page.evaluate(() => {
        const el = document.activeElement
        if (!el || el === document.body) {
          return 'body'
        }
        if (el.classList.contains('skip-link')) {
          return 'skip'
        }
        if (el.closest('body > div > header')) {
          return 'header'
        }
        if (el.closest('body > div > nav')) {
          return 'nav'
        }
        if (el.closest('.shell-actions')) {
          return 'actions'
        }
        if (el.closest('main#main-content')) {
          return 'main'
        }
        if (el.closest('body > footer')) {
          return 'footer'
        }
        return 'other'
      })

      const forwardRegions: string[] = []
      let lastRegion = ''
      for (let i = 0; i < 80; i++) {
        await page.keyboard.press('Tab')
        const region = await readFocusedRegion()
        if (region === 'body') {
          break
        }
        if (region !== lastRegion) {
          forwardRegions.push(region)
          lastRegion = region
        }
        if (region === 'footer') {
          break
        }
      }

      const hasMainFocusables = await page.evaluate(
        () => document.querySelectorAll('main#main-content a[href], main#main-content button, main#main-content [tabindex="0"]').length > 0,
      )
      const expectedForward = hasMainFocusables
        ? ['skip', 'header', 'nav', 'actions', 'main', 'footer']
        : ['skip', 'header', 'nav', 'actions', 'footer']
      expect(forwardRegions, `forward regions at ${vp.label}`).toEqual(expectedForward)

      const reverseRegions = ['footer']
      lastRegion = 'footer'
      for (let i = 0; i < 80; i++) {
        await page.keyboard.press('Shift+Tab')
        const region = await readFocusedRegion()
        if (region === 'body') {
          break
        }
        if (region !== lastRegion) {
          reverseRegions.push(region)
          lastRegion = region
        }
        if (region === 'skip') {
          break
        }
      }
      expect(reverseRegions, `reverse regions at ${vp.label}`).toEqual([...expectedForward].reverse())
    })
  }

  test('desktop scroll parity: fixed right rail, footer, and xl TOC keep identical viewport coordinates', async ({ page }) => {
    for (const vp of VIEWPORTS.filter(viewport => viewport.width >= 1024)) {
      await page.setViewportSize({ width: vp.width, height: vp.height })
      await openContentPage(page)

      const spaceToScroll = await page.evaluate(
        () => document.documentElement.scrollHeight - window.innerHeight,
      )
      if (spaceToScroll < 800) {
        await page.evaluate(() => {
          const main = document.querySelector('main#main-content')
          if (main instanceof HTMLElement) {
            main.style.minHeight = '3000px'
          }
          document.documentElement.style.scrollBehavior = 'auto'
        })
      }
      else {
        await page.evaluate(() => {
          document.documentElement.style.scrollBehavior = 'auto'
        })
      }

      const before = await measureLayout(page)
      await page.evaluate(() => window.scrollBy(0, 800))
      await page.waitForTimeout(50)
      const after = await measureLayout(page)

      expect(after.scrollY, `page scrolled at ${vp.label}`).toBeGreaterThan(0)

      for (const name of ['header', 'nav', 'actions', 'footer'] as const) {
        expect(before.raw[name], `${name} before scroll at ${vp.label}`).not.toBeNull()
        expect(after.raw[name], `${name} after scroll at ${vp.label}`).not.toBeNull()
        expect(Math.abs(after.raw[name]!.x - before.raw[name]!.x), `${name} x at ${vp.label}`).toBeLessThanOrEqual(0.75)
        expect(Math.abs(after.raw[name]!.y - before.raw[name]!.y), `${name} y at ${vp.label}`).toBeLessThanOrEqual(0.75)
        expect(Math.abs(after.raw[name]!.width - before.raw[name]!.width), `${name} width at ${vp.label}`).toBeLessThanOrEqual(0.75)
        expect(Math.abs(after.raw[name]!.height - before.raw[name]!.height), `${name} height at ${vp.label}`).toBeLessThanOrEqual(0.75)
        expect(Math.abs(after.raw[name]!.bottom - before.raw[name]!.bottom), `${name} bottom at ${vp.label}`).toBeLessThanOrEqual(0.75)
      }

      expect(before.raw.main, `main before scroll at ${vp.label}`).not.toBeNull()
      expect(after.raw.main, `main after scroll at ${vp.label}`).not.toBeNull()
      expect(Math.abs((before.raw.main!.y - after.raw.main!.y) - after.scrollY), `main scroll delta at ${vp.label}`).toBeLessThanOrEqual(1.5)

      if (vp.width >= 1280 && before.raw.toc) {
        expect(before.tocPosition, `TOC fixed at ${vp.label}`).toBe('fixed')
        expect(after.raw.toc, `TOC after scroll at ${vp.label}`).not.toBeNull()
        expect(Math.abs(after.raw.toc!.x - before.raw.toc!.x), `TOC x at ${vp.label}`).toBeLessThanOrEqual(0.75)
        expect(Math.abs(after.raw.toc!.y - before.raw.toc!.y), `TOC y at ${vp.label}`).toBeLessThanOrEqual(0.75)
        expect(Math.abs(after.raw.toc!.bottom - before.raw.toc!.bottom), `TOC bottom at ${vp.label}`).toBeLessThanOrEqual(0.75)
      }
    }
  })

  for (const vp of [...VIEWPORTS, ...SHORT_VIEWPORTS, ZOOM_VIEWPORT]) {
    test(`no overlap and no horizontal overflow at ${vp.label}`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height })
      await openContentPage(page)
      const layout = await measureLayout(page)

      expect(layout.scrollWidth, `horizontal overflow at ${vp.label}`).toBeLessThanOrEqual(layout.innerWidth + 1)

      for (const name of ['header', 'nav', 'actions', 'main', 'footer'] as const) {
        expect(layout.raw[name], `${name} exists at ${vp.label}`).not.toBeNull()
        expect(layout.raw[name]!.width, `${name} width at ${vp.label}`).toBeGreaterThan(0)
        expect(layout.raw[name]!.height, `${name} height at ${vp.label}`).toBeGreaterThan(0)
      }

      const visible = layout.visible
      const raw = layout.raw
      const pairs: Array<[string, string]> = [
        ['main', 'header'],
        ['main', 'nav'],
        ['main', 'actions'],
        ['main', 'footer'],
        ['footer', 'header'],
        ['footer', 'nav'],
        ['footer', 'actions'],
        ['header', 'nav'],
        ['header', 'actions'],
        ['nav', 'actions'],
      ]
      for (const [a, b] of pairs) {
        expect(overlaps(visible[a], visible[b]), `${a} overlaps ${b} at ${vp.label}`).toBe(false)
      }

      if (raw.toc) {
        for (const name of ['header', 'nav', 'actions', 'footer'] as const) {
          expect(overlaps(visible.toc, visible[name]), `TOC overlaps ${name} at ${vp.label}`).toBe(false)
        }
        if (layout.tocPosition === 'fixed') {
          expect(overlaps(visible.toc, visible.main), `TOC overlaps main at ${vp.label}`).toBe(false)
        }
      }

      if (vp.width < 1024) {
        expect(raw.header!.bottom, `header before nav at ${vp.label}`).toBeLessThanOrEqual(raw.nav!.y + 0.5)
        expect(raw.nav!.bottom, `nav before main at ${vp.label}`).toBeLessThanOrEqual(raw.main!.y + 0.5)
        expect(raw.main!.bottom, `main before footer at ${vp.label}`).toBeLessThanOrEqual(raw.footer!.y + 0.5)
      }
      else {
        expect(raw.main!.right, `main left of rail at ${vp.label}`).toBeLessThanOrEqual(raw.header!.x + 0.5)
        expect(raw.main!.right, `main left of footer at ${vp.label}`).toBeLessThanOrEqual(raw.footer!.x + 0.5)
        expect(raw.header!.bottom, `header before nav at ${vp.label}`).toBeLessThanOrEqual(raw.nav!.y + 0.5)
        expect(raw.footer!.bottom, `footer anchored at 5rem at ${vp.label}`).toBeCloseTo(layout.innerHeight - 80, 0)
        expect(raw.header!.x, `header/footer share rail x at ${vp.label}`).toBeCloseTo(raw.footer!.x, 0)
        expect(raw.nav!.x, `nav/footer share rail x at ${vp.label}`).toBeCloseTo(raw.footer!.x, 0)
        expect(raw.actions!.x, `actions/footer share rail x at ${vp.label}`).toBeCloseTo(raw.footer!.x, 0)
        expect(raw.header!.width, `rail width 14rem at ${vp.label}`).toBeCloseTo(224, 0)
        expect(raw.footer!.width, `footer width 14rem at ${vp.label}`).toBeCloseTo(224, 0)

        if (visible.actions) {
          expect(raw.nav!.bottom, `nav before actions at ${vp.label}`).toBeLessThanOrEqual(raw.actions!.y + 0.5)
          expect(visible.nav!.bottom, `visible nav above fixed footer at ${vp.label}`).toBeLessThanOrEqual(visible.footer!.y + 0.5)
          expect(visible.actions!.bottom, `visible actions above fixed footer at ${vp.label}`).toBeLessThanOrEqual(visible.footer!.y + 0.5)
        }
      }

      if (vp.width >= 1024 && vp.height < 700) {
        const overflowInfo = await page.evaluate(() => {
          const rail = document.querySelector('body > div') as HTMLElement | null
          const footer = document.querySelector('body > footer')
          if (!rail || !footer) {
            return null
          }
          const footerTop = footer.getBoundingClientRect().top
          const railRect = rail.getBoundingClientRect()
          rail.scrollTop = rail.scrollHeight
          const actionsRect = document.querySelector('.shell-actions')!.getBoundingClientRect()
          return {
            railScrollable: rail.scrollHeight > rail.clientHeight,
            railScrollTop: rail.scrollTop,
            railBottom: railRect.bottom,
            footerTop,
            actionsTop: actionsRect.top,
            actionsBottom: actionsRect.bottom,
          }
        })
        expect(overflowInfo, `short rail info at ${vp.label}`).not.toBeNull()
        expect(overflowInfo!.railScrollable, `rail scrolls on short viewport at ${vp.label}`).toBe(true)
        expect(overflowInfo!.railScrollTop, `rail scrolls to bottom at ${vp.label}`).toBeGreaterThan(0)
        expect(overflowInfo!.railBottom, `rail stops at footer top at ${vp.label}`).toBeLessThanOrEqual(overflowInfo!.footerTop + 0.75)
        expect(overflowInfo!.actionsTop, `actions reachable above footer at ${vp.label}`).toBeGreaterThan(0)
        expect(overflowInfo!.actionsBottom, `actions stay above footer at ${vp.label}`).toBeLessThanOrEqual(overflowInfo!.footerTop + 0.75)
      }
    })
  }

  test('zero horizontal overflow across 320/375/414/768/1024/1280/1440/1536', async ({ page }) => {
    for (const width of [320, 375, 414, 768, 1024, 1280, 1440, 1536]) {
      await page.setViewportSize({ width, height: width < 768 ? 844 : 900 })
      await openContentPage(page)
      const widths = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        bodyScrollWidth: document.body.scrollWidth,
        innerWidth: window.innerWidth,
      }))
      expect(widths.scrollWidth, `document scrollWidth at ${width}px`).toBeLessThanOrEqual(widths.innerWidth + 1)
      expect(widths.bodyScrollWidth, `body scrollWidth at ${width}px`).toBeLessThanOrEqual(widths.innerWidth + 1)
    }
  })

  test('axe-core reports zero landmark or focus-order violations on desktop and mobile', async ({ page }) => {
    for (const vp of [
      { width: 390, height: 844 },
      { width: 1440, height: 900 },
    ]) {
      await page.setViewportSize(vp)
      await page.goto(BASE_URL, { waitUntil: 'networkidle' })
      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
        .analyze()

      const landmarkViolations = results.violations.filter(violation =>
        ['landmark-one-main', 'landmark-no-duplicate-main', 'landmark-unique', 'region', 'tabindex', 'bypass'].includes(violation.id),
      )
      expect(landmarkViolations, `axe violations at ${vp.width}x${vp.height}`).toEqual([])
    }
  })
})
