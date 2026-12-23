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

const RAIL_CONTROL_VIEWPORTS = [
  { label: 'desktop-lg-1024x768', width: 1024, height: 768 },
  { label: 'short-lg-1024x600', width: 1024, height: 600, compact: true },
  { label: 'short-xl-1280x640', width: 1280, height: 640, compact: true },
  { label: 'desktop-1440x900', width: 1440, height: 900 },
] as const

const MOBILE_NAV_VIEWPORTS = [
  { label: 'mobile-320-post', width: 320, height: 568, route: 'content' },
  { label: 'mobile-320-timeline', width: 320, height: 568, route: 'timeline' },
  { label: 'mobile-375-post', width: 375, height: 812, route: 'content' },
  { label: 'mobile-390-post', width: 390, height: 844, route: 'content' },
  { label: 'mobile-390-timeline', width: 390, height: 844, route: 'timeline' },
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

  test('desktop rail nav links and action controls are unclipped and hit-testable', async ({ page }) => {
    for (const vp of RAIL_CONTROL_VIEWPORTS) {
      for (const route of ['content', 'timeline'] as const) {
        await page.setViewportSize({ width: vp.width, height: vp.height })
        if (route === 'timeline') {
          await page.goto(`${BASE_URL}/timeline`, { waitUntil: 'networkidle' })
        }
        else {
          await openContentPage(page)
        }

        const audit = await page.evaluate(() => {
          const rail = document.querySelector('.site-rail') as HTMLElement | null
          const footer = document.querySelector('body > footer')
          if (!rail || !footer) {
            return null
          }
          const footerRect = footer.getBoundingClientRect()
          const railRect = rail.getBoundingClientRect()

          const clippedRect = (el: Element) => {
            const rect = el.getBoundingClientRect()
            let left = Math.max(rect.left, 0)
            let top = Math.max(rect.top, 0)
            let right = Math.min(rect.right, window.innerWidth)
            let bottom = Math.min(rect.bottom, window.innerHeight)
            let parent = el.parentElement
            while (parent) {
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
            return { left, top, right, bottom, width: right - left, height: bottom - top }
          }

          const inspect = (el: Element) => {
            const raw = el.getBoundingClientRect()
            const clipped = clippedRect(el)
            const cx = raw.left + raw.width / 2
            const cy = raw.top + raw.height / 2
            const hitEl = document.elementFromPoint(cx, cy)
            const hit = Boolean(hitEl && (hitEl === el || el.contains(hitEl) || hitEl.closest('a, button') === el))
            const isClipped = clipped.left > raw.left + 0.5
              || clipped.top > raw.top + 0.5
              || clipped.right < raw.right - 0.5
              || clipped.bottom < raw.bottom - 0.5
              || clipped.width < raw.width - 0.5
              || clipped.height < raw.height - 0.5
            const overlapsFooter = raw.left < footerRect.right - 0.5
              && raw.right > footerRect.left + 0.5
              && raw.top < footerRect.bottom - 0.5
              && raw.bottom > footerRect.top + 0.5
            return {
              text: el.getAttribute('aria-label') || el.id || el.textContent?.trim() || el.tagName,
              clipped: isClipped,
              hit,
              overlapsFooter,
            }
          }

          const navLinks = Array.from(rail.querySelectorAll('nav li a'))
          const controls = Array.from(rail.querySelectorAll('.shell-actions button, .shell-actions a'))
          return {
            navCount: navLinks.length,
            nav: navLinks.map(inspect),
            controls: controls.map(inspect),
            railScrollHeight: rail.scrollHeight,
            railClientHeight: rail.clientHeight,
            railBottom: railRect.bottom,
            footerTop: footerRect.top,
          }
        })

        expect(audit, `rail audit at ${vp.label} (${route})`).not.toBeNull()
        expect(audit!.navCount, `nav link count at ${vp.label} (${route})`).toBeGreaterThanOrEqual(7)
        expect(audit!.nav.filter(item => item.clipped), `clipped nav links at ${vp.label} (${route})`).toEqual([])
        expect(audit!.nav.filter(item => !item.hit), `unhittable nav links at ${vp.label} (${route})`).toEqual([])
        expect(audit!.nav.filter(item => item.overlapsFooter), `nav links under footer at ${vp.label} (${route})`).toEqual([])
        expect(audit!.controls.length, `action control count at ${vp.label} (${route})`).toBeGreaterThanOrEqual(2)
        expect(audit!.controls.filter(item => item.clipped), `clipped action controls at ${vp.label} (${route})`).toEqual([])
        expect(audit!.controls.filter(item => !item.hit), `unhittable action controls at ${vp.label} (${route})`).toEqual([])
        expect(audit!.controls.filter(item => item.overlapsFooter), `action controls under footer at ${vp.label} (${route})`).toEqual([])
        if (route === 'timeline') {
          expect(audit!.controls.length, `3-button timeline rail at ${vp.label}`).toBe(3)
        }
        expect(audit!.railBottom, `rail bottom above footer at ${vp.label} (${route})`).toBeLessThanOrEqual(audit!.footerTop + 0.5)
        if ('compact' in vp && vp.compact) {
          expect(audit!.railScrollHeight, `short rail fits without scrolling at ${vp.label} (${route})`).toBeLessThanOrEqual(audit!.railClientHeight + 1)
        }
      }
    }
  })

  test('mobile 320/375/390 show all nav links, single-line title, and unclipped action controls', async ({ page }) => {
    for (const vp of MOBILE_NAV_VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height })
      if (vp.route === 'timeline') {
        await page.goto(`${BASE_URL}/timeline`, { waitUntil: 'networkidle' })
      }
      else {
        await openContentPage(page)
      }

      const audit = await page.evaluate(() => {
        const rail = document.querySelector('.site-rail')
        const nav = rail?.querySelector('nav')
        const title = document.querySelector('#site-title-link')
        const actions = rail?.querySelector('.shell-actions')
        const header = rail?.querySelector('header')
        if (!rail || !nav || !title || !actions || !header) {
          return null
        }
        const navRect = nav.getBoundingClientRect()
        const actionsRect = actions.getBoundingClientRect()
        const titleRect = title.getBoundingClientRect()
        const headerRect = header.getBoundingClientRect()
        const links = Array.from(nav.querySelectorAll('li a')).map((el) => {
          const raw = el.getBoundingClientRect()
          const hitEl = document.elementFromPoint(raw.left + raw.width / 2, raw.top + raw.height / 2)
          return {
            text: el.textContent?.trim() ?? '',
            clipped: raw.left < navRect.left - 0.5 || raw.right > navRect.right + 0.5 || raw.top < navRect.top - 0.5 || raw.bottom > navRect.bottom + 0.5 || raw.left < -0.5 || raw.right > window.innerWidth + 0.5,
            hit: Boolean(hitEl && (hitEl === el || el.contains(hitEl) || hitEl.closest('a') === el)),
          }
        })
        const controls = Array.from(actions.querySelectorAll('button, a')).map((el) => {
          const raw = el.getBoundingClientRect()
          const hitEl = document.elementFromPoint(raw.left + raw.width / 2, raw.top + raw.height / 2)
          return {
            id: el.id,
            clipped: raw.left < 0 || raw.right > window.innerWidth || raw.top < 0 || raw.bottom > window.innerHeight,
            hit: Boolean(hitEl && (hitEl === el || el.contains(hitEl) || hitEl.closest('a, button') === el)),
          }
        })
        const overlaps = (a: DOMRect, b: DOMRect) =>
          a.left < b.right - 0.5 && a.right > b.left + 0.5 && a.top < b.bottom - 0.5 && a.bottom > b.top + 0.5
        return {
          navCount: links.length,
          navLinks: links,
          navScrollable: nav.scrollWidth > nav.clientWidth + 1,
          titleLineCount: title.getClientRects().length,
          titleWidth: titleRect.width,
          titleRight: titleRect.right,
          actionsLeft: actionsRect.left,
          headerOverlapsActions: overlaps(headerRect, actionsRect),
          controls,
        }
      })

      expect(audit, `mobile audit at ${vp.label}`).not.toBeNull()
      expect(audit!.navCount, `nav link count at ${vp.label}`).toBe(7)
      expect(audit!.navScrollable, `nav needs no hidden horizontal scroll at ${vp.label}`).toBe(false)
      expect(audit!.navLinks.filter(item => item.clipped), `clipped nav links at ${vp.label}`).toEqual([])
      expect(audit!.navLinks.filter(item => !item.hit), `unhittable nav links at ${vp.label}`).toEqual([])
      expect(audit!.titleLineCount, `site title is single-line at ${vp.label}`).toBe(1)
      expect(audit!.titleWidth, `site title keeps full width at ${vp.label}`).toBeGreaterThanOrEqual(140)
      expect(audit!.headerOverlapsActions, `header overlaps actions at ${vp.label}`).toBe(false)
      expect(audit!.titleRight, `title clears action buttons at ${vp.label}`).toBeLessThanOrEqual(audit!.actionsLeft)
      if (vp.route === 'timeline') {
        expect(audit!.controls.length, `action count at ${vp.label}`).toBe(3)
      }
      else {
        expect(audit!.controls.length, `action count at ${vp.label}`).toBeGreaterThanOrEqual(2)
      }
      expect(audit!.controls.filter(item => item.clipped), `clipped action controls at ${vp.label}`).toEqual([])
      expect(audit!.controls.filter(item => !item.hit), `unhittable action controls at ${vp.label}`).toEqual([])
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
        const shortInfo = await page.evaluate(() => {
          const rail = document.querySelector('.site-rail') as HTMLElement | null
          const footer = document.querySelector('body > footer')
          if (!rail || !footer) {
            return null
          }
          const footerTop = footer.getBoundingClientRect().top
          const railRect = rail.getBoundingClientRect()
          const actionsRect = document.querySelector('.shell-actions')!.getBoundingClientRect()
          return {
            railFits: rail.scrollHeight <= rail.clientHeight + 1,
            railBottom: railRect.bottom,
            footerTop,
            actionsTop: actionsRect.top,
            actionsBottom: actionsRect.bottom,
          }
        })
        expect(shortInfo, `short rail info at ${vp.label}`).not.toBeNull()
        expect(shortInfo!.railFits, `rail fits on short viewport at ${vp.label}`).toBe(true)
        expect(shortInfo!.railBottom, `rail stops at footer top at ${vp.label}`).toBeLessThanOrEqual(shortInfo!.footerTop + 0.75)
        expect(shortInfo!.actionsTop, `actions visible above footer at ${vp.label}`).toBeGreaterThan(0)
        expect(shortInfo!.actionsBottom, `actions stay above footer at ${vp.label}`).toBeLessThanOrEqual(shortInfo!.footerTop + 0.75)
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

  test('WCAG 2.2 SC 1.4.12 & 2.4.11: desktop rail clears expanded footer and controls stay focusable and hit-testable', async ({ page }) => {
    const textSpacingCss = `
      * {
        line-height: 1.5 !important;
        letter-spacing: 0.12em !important;
        word-spacing: 0.16em !important;
      }
      p {
        margin-bottom: 2em !important;
      }
    `
    const viewports = [
      { label: 'desktop-lg-1024x768', width: 1024, height: 768 },
      { label: 'desktop-xl-1280x800', width: 1280, height: 800 },
      { label: 'desktop-1440x900', width: 1440, height: 900 },
    ] as const
    const routes = ['/', '/en'] as const
    const controlSelectors = ['#search-button', '#language-switcher', '#theme-toggle-button'] as const

    for (const vp of viewports) {
      for (const route of routes) {
        await page.setViewportSize({ width: vp.width, height: vp.height })
        await page.goto(`${BASE_URL}${route}`, { waitUntil: 'networkidle' })
        await page.addStyleTag({ content: textSpacingCss })

        await expect.poll(async () => {
          return await page.evaluate(() => {
            const rail = document.querySelector('.site-rail')
            const footer = document.querySelector('body > footer')
            if (!rail || !footer) {
              return null
            }
            const railRect = rail.getBoundingClientRect()
            const footerRect = footer.getBoundingClientRect()
            return railRect.bottom - footerRect.top
          })
        }, { message: `rail bottom clears expanded footer at ${vp.label} (${route})` }).toBeLessThanOrEqual(0.5)

        const geometry = await page.evaluate(() => {
          const rail = document.querySelector('.site-rail') as HTMLElement | null
          const actions = document.querySelector('.shell-actions')
          const footer = document.querySelector('body > footer')
          if (!rail || !actions || !footer) {
            return null
          }
          const railRect = rail.getBoundingClientRect()
          const footerRect = footer.getBoundingClientRect()
          const actionsRect = actions.getBoundingClientRect()
          const visibleActionsBottom = Math.min(actionsRect.bottom, railRect.bottom)
          return {
            railBottom: railRect.bottom,
            footerTop: footerRect.top,
            footerHeight: footerRect.height,
            overlap: Math.max(0, railRect.bottom - footerRect.top),
            visibleActionsOverlap: Math.max(0, visibleActionsBottom - footerRect.top),
            scrollPaddingBottom: Number.parseFloat(getComputedStyle(rail).scrollPaddingBottom || '0'),
            cssVar: document.documentElement.style.getPropertyValue('--footer-height').trim(),
          }
        })

        expect(geometry, `geometry at ${vp.label} (${route})`).not.toBeNull()
        expect(geometry!.footerHeight, `footer expanded under SC 1.4.12 at ${vp.label} (${route})`).toBeGreaterThan(100)
        expect(geometry!.railBottom, `rail bottom <= footer top at ${vp.label} (${route})`).toBeLessThanOrEqual(geometry!.footerTop + 0.5)
        expect(geometry!.overlap, `zero rail/footer overlap at ${vp.label} (${route})`).toBeLessThanOrEqual(0.5)
        expect(geometry!.visibleActionsOverlap, `zero actions/footer overlap at ${vp.label} (${route})`).toBeLessThanOrEqual(0.5)
        expect(geometry!.scrollPaddingBottom, `rail scroll-padding-bottom >= 8px at ${vp.label} (${route})`).toBeGreaterThanOrEqual(8)
        expect(Number.parseFloat(geometry!.cssVar), `--footer-height matches footer height at ${vp.label} (${route})`).toBeCloseTo(geometry!.footerHeight, 0)

        for (const selector of controlSelectors) {
          const control = page.locator(selector)
          await expect(control, `${selector} present at ${vp.label} (${route})`).toHaveCount(1)
          await control.focus()
          await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))

          const focusAudit = await page.evaluate((sel) => {
            const el = document.querySelector(sel)
            const rail = document.querySelector('.site-rail')
            const footer = document.querySelector('body > footer')
            if (!el || !rail || !footer) {
              return null
            }
            const rect = el.getBoundingClientRect()
            const railRect = rail.getBoundingClientRect()
            const footerRect = footer.getBoundingClientRect()
            const cx = rect.left + rect.width / 2
            const cy = rect.top + rect.height / 2
            const hitEl = document.elementFromPoint(cx, cy)
            return {
              isFocused: document.activeElement === el,
              withinRailTop: rect.top >= railRect.top - 0.5,
              withinRailBottom: rect.bottom <= railRect.bottom + 0.5,
              aboveFooter: rect.bottom <= footerRect.top + 0.5,
              hit: Boolean(hitEl && (hitEl === el || el.contains(hitEl) || hitEl.closest('a, button') === el)),
              hitFooter: Boolean(hitEl?.closest('footer')),
            }
          }, selector)

          expect(focusAudit, `focus audit for ${selector} at ${vp.label} (${route})`).not.toBeNull()
          expect(focusAudit!.isFocused, `${selector} is focused at ${vp.label} (${route})`).toBe(true)
          expect(focusAudit!.withinRailTop, `${selector} visible below rail top at ${vp.label} (${route})`).toBe(true)
          expect(focusAudit!.withinRailBottom, `${selector} visible above rail bottom at ${vp.label} (${route})`).toBe(true)
          expect(focusAudit!.aboveFooter, `${selector} above footer at ${vp.label} (${route})`).toBe(true)
          expect(focusAudit!.hit, `${selector} hit-testable at ${vp.label} (${route})`).toBe(true)
          expect(focusAudit!.hitFooter, `${selector} not obscured by footer at ${vp.label} (${route})`).toBe(false)
        }
      }
    }
  })

  test('Astro View Transitions keep --footer-height synced without leaking ResizeObservers and clear it below 1024px', async ({ page }) => {
    await page.addInitScript(() => {
      const NativeResizeObserver = window.ResizeObserver
      const activeFooterObservers = new Set<ResizeObserver>()
      const win = window as Window & { __getActiveFooterObserverCount?: () => number }
      win.__getActiveFooterObserverCount = () => activeFooterObservers.size

      window.ResizeObserver = class TrackedResizeObserver extends NativeResizeObserver {
        override observe(target: Element, options?: ResizeObserverOptions) {
          if (target.matches('body > footer')) {
            activeFooterObservers.add(this)
          }
          super.observe(target, options)
        }

        override unobserve(target: Element) {
          if (target.matches('body > footer')) {
            activeFooterObservers.delete(this)
          }
          super.unobserve(target)
        }

        override disconnect() {
          activeFooterObservers.delete(this)
          super.disconnect()
        }
      }
    })

    await page.setViewportSize({ width: 1280, height: 800 })
    await page.goto(`${BASE_URL}/`, { waitUntil: 'networkidle' })

    const readSyncState = async () => await page.evaluate(() => {
      const footer = document.querySelector('body > footer')
      const rail = document.querySelector('.site-rail')
      const win = window as Window & { __getActiveFooterObserverCount?: () => number }
      return {
        cssVar: document.documentElement.style.getPropertyValue('--footer-height').trim(),
        footerHeight: footer?.getBoundingClientRect().height ?? 0,
        railBottom: rail?.getBoundingClientRect().bottom ?? 0,
        footerTop: footer?.getBoundingClientRect().top ?? 0,
        activeObservers: win.__getActiveFooterObserverCount?.() ?? -1,
      }
    })

    const initial = await readSyncState()
    expect(initial.activeObservers, 'single footer ResizeObserver on initial desktop load').toBe(1)
    expect(Number.parseFloat(initial.cssVar), 'initial --footer-height matches footer').toBeCloseTo(initial.footerHeight, 0)
    expect(initial.railBottom, 'initial rail clears footer').toBeLessThanOrEqual(initial.footerTop + 0.5)

    // Navigate via Astro View Transitions to /en using the language switcher
    await page.locator('#language-switcher').click()
    await page.waitForURL(/\/en\/?$/, { timeout: 10000 })
    await page.waitForLoadState('networkidle')

    const afterNav = await readSyncState()
    expect(afterNav.activeObservers, 'single footer ResizeObserver after View Transition').toBe(1)
    expect(Number.parseFloat(afterNav.cssVar), '--footer-height matches footer after View Transition').toBeCloseTo(afterNav.footerHeight, 0)
    expect(afterNav.railBottom, 'rail clears footer after View Transition').toBeLessThanOrEqual(afterNav.footerTop + 0.5)

    // Narrow viewport below 1024px -> --footer-height must be cleared and observer disconnected
    await page.setViewportSize({ width: 768, height: 1024 })
    await expect.poll(async () => (await readSyncState()).cssVar, {
      message: '--footer-height cleared below 1024px',
    }).toBe('')
    const onTablet = await readSyncState()
    expect(onTablet.activeObservers, 'footer ResizeObserver disconnected below 1024px').toBe(0)

    // Widen back to desktop -> --footer-height and observer must be restored
    await page.setViewportSize({ width: 1280, height: 800 })
    await expect.poll(async () => (await readSyncState()).activeObservers, {
      message: 'footer ResizeObserver re-attached on desktop',
    }).toBe(1)
    const backOnDesktop = await readSyncState()
    expect(Number.parseFloat(backOnDesktop.cssVar), '--footer-height restored on desktop').toBeCloseTo(backOnDesktop.footerHeight, 0)
  })
})
