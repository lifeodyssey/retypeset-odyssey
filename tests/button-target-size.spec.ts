import { expect, test } from '@playwright/test'

const BASE_URL = 'http://localhost:4321'
const CONTROL_SELECTORS = ['#search-button', '#language-switcher', '#theme-toggle-button'] as const

test.describe('Header/rail icon button target size and keyboard accessibility (WCAG 2.2 SC 2.5.8)', () => {
  for (const { label, viewport } of [
    { label: 'narrow mobile (375x812)', viewport: { width: 375, height: 812 } },
    { label: 'mobile (390x844)', viewport: { width: 390, height: 844 } },
    { label: 'desktop (1440x900)', viewport: { width: 1440, height: 900 } },
  ]) {
    test(`icon controls meet >= 24x24px bounding box on ${label}`, async ({ page }) => {
      await page.setViewportSize(viewport)
      await page.goto(BASE_URL)

      for (const selector of CONTROL_SELECTORS) {
        const control = page.locator(selector)
        await expect(control).toBeVisible()

        const box = await control.boundingBox()
        expect(box, `${selector} should have a bounding box`).not.toBeNull()
        expect(box!.width, `${selector} width must be >= 24px`).toBeGreaterThanOrEqual(24)
        expect(box!.height, `${selector} height must be >= 24px`).toBeGreaterThanOrEqual(24)

        // Nested SVG icon stays 16x16px
        const svgBox = await control.locator('svg').boundingBox()
        expect(svgBox, `${selector} svg should have a bounding box`).not.toBeNull()
        expect(Math.round(svgBox!.width)).toBe(16)
        expect(Math.round(svgBox!.height)).toBe(16)
      }

      if (viewport.width < 1024) {
        const titleBox = await page.locator('#site-title-link').boundingBox()
        const searchBox = await page.locator('#search-button').boundingBox()
        const themeBox = await page.locator('#theme-toggle-button').boundingBox()

        expect(titleBox).not.toBeNull()
        expect(searchBox).not.toBeNull()
        expect(themeBox).not.toBeNull()

        // No horizontal overlap with site title on mobile
        expect(titleBox!.x + titleBox!.width).toBeLessThanOrEqual(searchBox!.x)
        // Rightmost button leaves room for :focus-visible outline inside the viewport
        expect(themeBox!.x + themeBox!.width + 4).toBeLessThanOrEqual(viewport.width)
      }
    })
  }

  test('theme toggle synchronizes aria-pressed and shows visible keyboard focus', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto(BASE_URL)

    const themeBtn = page.locator('#theme-toggle-button')
    await expect(themeBtn).toBeVisible()

    const initialPressed = await themeBtn.getAttribute('aria-pressed')
    expect(['true', 'false']).toContain(initialPressed)

    // Focus via keyboard Tab and verify visible focus indicator
    for (let i = 0; i < 20; i++) {
      await page.keyboard.press('Tab')
      const focused = await page.evaluate(() => document.activeElement?.id === 'theme-toggle-button')
      if (focused) {
        break
      }
    }
    await expect(themeBtn).toBeFocused()

    const focusStyle = await themeBtn.evaluate((el) => {
      const style = getComputedStyle(el)
      return {
        matchesFocusVisible: el.matches(':focus-visible'),
        outlineStyle: style.outlineStyle,
        outlineWidth: Number.parseFloat(style.outlineWidth),
      }
    })
    expect(focusStyle.matchesFocusVisible).toBe(true)
    expect(focusStyle.outlineStyle).not.toBe('none')
    expect(focusStyle.outlineWidth).toBeGreaterThan(0)

    await page.keyboard.press('Enter')
    const nextPressed = initialPressed === 'true' ? 'false' : 'true'
    await expect(themeBtn).toHaveAttribute('aria-pressed', nextPressed)
  })
})
