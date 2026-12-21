import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'

const BASE_URL = 'http://localhost:4321'

const VIEWPORTS = [
  { label: 'mobile-375', width: 375, height: 812 },
  { label: 'tablet-768', width: 768, height: 1024 },
  { label: 'desktop-lg-1024', width: 1024, height: 768 },
  { label: 'desktop-xl-1280', width: 1280, height: 800 },
  { label: 'desktop-2xl-1536', width: 1536, height: 900 },
] as const

interface Box {
  x: number
  y: number
  width: number
  height: number
}

function boxesOverlap(a: Box, b: Box, tolerance = 0.5): boolean {
  return (
    a.x < b.x + b.width - tolerance
    && a.x + a.width > b.x + tolerance
    && a.y < b.y + b.height - tolerance
    && a.y + a.height > b.y + tolerance
  )
}

test.describe('Page shell CSS Grid and semantic DOM / focus order (WCAG 2.2 SC 1.3.2 & 2.4.3)', () => {
  for (const vp of VIEWPORTS) {
    test(`Tab and Shift+Tab visit skip-link -> header -> nav -> actions -> main -> footer in order at ${vp.label}`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height })
      await page.goto(`${BASE_URL}/timeline`)

      // Verify landmark DOM sequence
      const domSequence = await page.evaluate(() => {
        const shell = document.querySelector('body > div.page-shell')
        if (!shell) {
          return []
        }
        return Array.from(shell.children)
          .filter(el => el.tagName.toLowerCase() !== 'script')
          .map((el) => {
            if (el.classList.contains('shell-actions')) {
              return 'actions'
            }
            return el.tagName.toLowerCase()
          })
      })
      expect(domSequence).toEqual(['header', 'nav', 'actions', 'main', 'footer'])

      // Collect landmark regions visited during forward Tab traversal
      const visitedRegions: string[] = []
      const visitedElements: string[] = []

      for (let i = 0; i < 60; i++) {
        await page.keyboard.press('Tab')
        const info = await page.evaluate(() => {
          const el = document.activeElement
          if (!el || el === document.body) {
            return { region: 'body', id: '' }
          }
          if (el.classList.contains('skip-link')) {
            return { region: 'skip', id: el.className }
          }
          if (el.closest('body > div.page-shell > header')) {
            return { region: 'header', id: el.id || el.textContent?.trim() || '' }
          }
          if (el.closest('body > div.page-shell > nav')) {
            return { region: 'nav', id: el.getAttribute('href') || '' }
          }
          if (el.closest('body > div.page-shell > .shell-actions')) {
            return { region: 'actions', id: el.id || '' }
          }
          if (el.closest('main#main-content')) {
            return { region: 'main', id: el.getAttribute('href') || el.id || '' }
          }
          if (el.closest('body > div.page-shell > footer')) {
            return { region: 'footer', id: el.getAttribute('href') || '' }
          }
          return { region: 'other', id: el.tagName }
        })

        if (info.region === 'body') {
          break
        }
        visitedElements.push(`${info.region}:${info.id}`)
        if (visitedRegions.at(-1) !== info.region) {
          visitedRegions.push(info.region)
        }
        if (info.region === 'footer') {
          break
        }
      }

      // First focusable element must be the skip link
      expect(visitedRegions[0]).toBe('skip')

      // Check expected monotonic landmark sequence (main may have 0 focusables if empty timeline)
      const hasMainFocusables = await page.evaluate(
        () => document.querySelectorAll('main#main-content a[href], main#main-content button').length > 0,
      )
      const expectedRegions = hasMainFocusables
        ? ['skip', 'header', 'nav', 'actions', 'main', 'footer']
        : ['skip', 'header', 'nav', 'actions', 'footer']
      expect(visitedRegions, `Visited elements: ${visitedElements.join(', ')}`).toEqual(expectedRegions)

      // Shift+Tab from first footer link must move backwards out of footer
      await page.keyboard.press('Shift+Tab')
      const backRegion = await page.evaluate(() => {
        const el = document.activeElement
        if (el?.closest('main#main-content')) {
          return 'main'
        }
        if (el?.closest('body > div.page-shell > .shell-actions')) {
          return 'actions'
        }
        return 'other'
      })
      expect(backRegion).toBe(hasMainFocusables ? 'main' : 'actions')
    })

    test(`landmarks do not overlap and fit within viewport without horizontal overflow at ${vp.label}`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height })
      await page.goto(BASE_URL)

      const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth)
      const clientWidth = await page.evaluate(() => document.documentElement.clientWidth)
      expect(scrollWidth).toBeLessThanOrEqual(clientWidth + 1)

      const headerBox = await page.locator('body > div.page-shell > header').boundingBox()
      const navBox = await page.locator('body > div.page-shell > nav').boundingBox()
      const actionsBox = await page.locator('body > div.page-shell > .shell-actions').boundingBox()
      const mainBox = await page.locator('main#main-content').boundingBox()
      const footerBox = await page.locator('body > div.page-shell > footer').boundingBox()

      expect(headerBox).not.toBeNull()
      expect(navBox).not.toBeNull()
      expect(actionsBox).not.toBeNull()
      expect(mainBox).not.toBeNull()
      expect(footerBox).not.toBeNull()

      // Main never overlaps header, nav, actions, or footer
      expect(boxesOverlap(mainBox!, headerBox!)).toBe(false)
      expect(boxesOverlap(mainBox!, navBox!)).toBe(false)
      expect(boxesOverlap(mainBox!, actionsBox!)).toBe(false)
      expect(boxesOverlap(mainBox!, footerBox!)).toBe(false)

      // Footer never overlaps nav or actions
      expect(boxesOverlap(footerBox!, navBox!)).toBe(false)
      expect(boxesOverlap(footerBox!, actionsBox!)).toBe(false)

      if (vp.width < 1024) {
        // Single vertical column on mobile/tablet: header -> nav -> main -> footer top-to-bottom
        expect(headerBox!.y).toBeLessThan(navBox!.y)
        expect(navBox!.y).toBeLessThan(mainBox!.y)
        expect(mainBox!.y + mainBox!.height).toBeLessThanOrEqual(footerBox!.y + 1)
      }
      else {
        // Desktop grid: main is in left column, right rail stacks header -> nav -> actions -> footer
        expect(mainBox!.x + mainBox!.width).toBeLessThanOrEqual(headerBox!.x + 1)
        expect(headerBox!.y + headerBox!.height).toBeLessThanOrEqual(navBox!.y + 1)
        expect(navBox!.y + navBox!.height).toBeLessThanOrEqual(actionsBox!.y + 1)
        expect(actionsBox!.y + actionsBox!.height).toBeLessThanOrEqual(footerBox!.y + 1)
        // Right rail width is 14rem (224px)
        expect(Math.round(headerBox!.width)).toBe(224)
      }
    })
  }

  test('axe-core reports zero landmark or focus-order violations on desktop and mobile', async ({ page }) => {
    for (const vp of [
      { width: 390, height: 844 },
      { width: 1440, height: 900 },
    ]) {
      await page.setViewportSize(vp)
      await page.goto(BASE_URL)
      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
        .analyze()

      const landmarkViolations = results.violations.filter(v =>
        ['landmark-one-main', 'landmark-no-duplicate-main', 'landmark-unique', 'region', 'tabindex', 'bypass'].includes(v.id),
      )
      expect(landmarkViolations, `axe violations at ${vp.width}x${vp.height}`).toEqual([])
    }
  })
})
