import type { Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'

const BASE_URL = 'http://localhost:4321'

async function tabToElement(page: Page, selector: string, maxTabs = 40) {
  for (let i = 0; i < maxTabs; i++) {
    await page.keyboard.press('Tab')
    const isFocused = await page.evaluate(
      sel => document.activeElement?.matches(sel) ?? false,
      selector,
    )
    if (isFocused) {
      return
    }
  }
  throw new Error(`Could not reach ${selector} via Tab within ${maxTabs} presses`)
}

test.describe('Search modal keyboard focus, close focus restoration, and input labeling', () => {
  test('shows visible :focus-visible outline on search input and restores focus across all close paths', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto(`${BASE_URL}/en`, { waitUntil: 'networkidle' })

    const searchButton = page.locator('#search-button')
    const modal = page.locator('#search-modal')
    const closeButton = page.locator('#close-search-modal')
    const searchInput = modal.locator('.pagefind-ui__search-input')

    // 1. Open via keyboard on #search-button
    await tabToElement(page, '#search-button')
    await expect(searchButton).toBeFocused()
    await page.keyboard.press('Enter')

    await expect(modal).toHaveAttribute('open', '')
    await expect(searchInput).toBeVisible()
    await expect(searchInput).toBeFocused()

    // Verify :focus-visible outline on .pagefind-ui__search-input (WCAG 2.2 SC 2.4.7)
    const focusOutline = await searchInput.evaluate((el) => {
      const style = getComputedStyle(el)
      return {
        matchesFocusVisible: el.matches(':focus-visible'),
        outlineStyle: style.outlineStyle,
        outlineWidth: Number.parseFloat(style.outlineWidth),
        outlineOffset: Number.parseFloat(style.outlineOffset),
      }
    })
    expect(focusOutline.matchesFocusVisible).toBe(true)
    expect(focusOutline.outlineStyle).toBe('solid')
    expect(focusOutline.outlineWidth).toBeGreaterThan(0)
    expect(focusOutline.outlineOffset).toBeGreaterThanOrEqual(2)

    // 2. Close via Escape -> focus returns to #search-button
    await page.keyboard.press('Escape')
    await expect(modal).not.toHaveAttribute('open', '')
    await expect(searchButton).toBeFocused()

    // 3. Re-open and close via #close-search-modal button -> focus returns to #search-button
    await page.keyboard.press('Enter')
    await expect(modal).toHaveAttribute('open', '')
    await expect(searchInput).toBeFocused()
    await closeButton.click()
    await expect(modal).not.toHaveAttribute('open', '')
    await expect(searchButton).toBeFocused()

    // 4. Re-open and close via backdrop click -> focus returns to #search-button
    await page.keyboard.press('Enter')
    await expect(modal).toHaveAttribute('open', '')
    await expect(searchInput).toBeFocused()
    await page.mouse.click(10, 10)
    await expect(modal).not.toHaveAttribute('open', '')
    await expect(searchButton).toBeFocused()

    // 5. Re-open and close via Ctrl+K -> focus returns to #search-button
    await page.keyboard.press('Enter')
    await expect(modal).toHaveAttribute('open', '')
    await expect(searchInput).toBeFocused()
    await page.keyboard.press('Control+k')
    await expect(modal).not.toHaveAttribute('open', '')
    await expect(searchButton).toBeFocused()
  })

  test('restores focus to triggering element on Ctrl+K and falls back to #search-button if disconnected', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto(`${BASE_URL}/en`, { waitUntil: 'networkidle' })

    const modal = page.locator('#search-modal')
    const searchInput = modal.locator('.pagefind-ui__search-input')
    const searchButton = page.locator('#search-button')
    const siteTitleLink = page.locator('#site-title-link')

    // Focus another interactive element and open via Ctrl+K
    await siteTitleLink.focus()
    await expect(siteTitleLink).toBeFocused()
    await page.keyboard.press('Control+k')
    await expect(modal).toHaveAttribute('open', '')
    await expect(searchInput).toBeFocused()

    // Close via Escape -> focus returns to #site-title-link
    await page.keyboard.press('Escape')
    await expect(modal).not.toHaveAttribute('open', '')
    await expect(siteTitleLink).toBeFocused()

    // Disconnected trigger edge case: open from a temporary button, remove it, then close
    await page.evaluate(() => {
      const tempBtn = document.createElement('button')
      tempBtn.id = 'temp-search-trigger'
      tempBtn.type = 'button'
      tempBtn.textContent = 'Temp trigger'
      document.body.appendChild(tempBtn)
      tempBtn.focus()
    })
    await page.keyboard.press('Control+k')
    await expect(modal).toHaveAttribute('open', '')
    await expect(searchInput).toBeFocused()

    await page.evaluate(() => {
      document.getElementById('temp-search-trigger')?.remove()
    })
    await page.keyboard.press('Escape')
    await expect(modal).not.toHaveAttribute('open', '')
    await expect(searchButton).toBeFocused()
  })

  test('labels modal Pagefind input in zh, en, and ja with zero axe label-title-only violations', async ({ page }) => {
    const cases = [
      { path: '/', expectedLabel: '搜索' },
      { path: '/en', expectedLabel: 'Search' },
      { path: '/ja', expectedLabel: '検索' },
    ]

    for (const { path, expectedLabel } of cases) {
      await page.goto(`${BASE_URL}${path}`, { waitUntil: 'networkidle' })
      await page.locator('#search-button').click()

      const modal = page.locator('#search-modal')
      const searchInput = modal.locator('.pagefind-ui__search-input')
      await expect(modal).toHaveAttribute('open', '')
      await expect(searchInput).toBeVisible()
      await expect(searchInput).toHaveAttribute('aria-label', expectedLabel)

      const axeResults = await new AxeBuilder({ page })
        .include('#search-modal')
        .withRules(['label-title-only', 'label'])
        .analyze()

      expect(axeResults.violations).toEqual([])

      await page.keyboard.press('Escape')
      await expect(modal).not.toHaveAttribute('open', '')
    }
  })

  test('labels /search and /en/search Pagefind inputs with zero axe label-title-only violations', async ({ page }) => {
    const cases = [
      { path: '/search', expectedLabel: '搜索' },
      { path: '/en/search', expectedLabel: 'Search' },
    ]

    for (const { path, expectedLabel } of cases) {
      await page.goto(`${BASE_URL}${path}`, { waitUntil: 'networkidle' })

      const searchInput = page.locator('#search .pagefind-ui__search-input')
      await expect(searchInput).toBeVisible()
      await expect(searchInput).toHaveAttribute('aria-label', expectedLabel)

      const axeResults = await new AxeBuilder({ page })
        .include('#search')
        .withRules(['label-title-only', 'label'])
        .analyze()

      expect(axeResults.violations).toEqual([])
    }
  })
})
