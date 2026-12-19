import type { Page } from '@playwright/test'
import { expect, test } from '@playwright/test'

const BASE_URL = 'http://localhost:4321'

async function resolveTocPostUrl(page: Page): Promise<string> {
  if (process.env.TOC_TEST_PATH) {
    return new URL(process.env.TOC_TEST_PATH, BASE_URL).toString()
  }

  await page.goto(BASE_URL)
  const firstPostHref = await page.locator('a[href*="/posts/"]').first().getAttribute('href')
  if (firstPostHref) {
    return new URL(firstPostHref, BASE_URL).toString()
  }

  return `${BASE_URL}/posts/binary-search`
}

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

test.describe('TOC disclosure button and inert panel keyboard accessibility', () => {
  test('mobile viewport collapses TOC with inert, toggles via Enter/Space, and shows visible focus', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    const postUrl = await resolveTocPostUrl(page)
    await page.goto(postUrl)

    const toggle = page.locator('#toc-toggle')
    const wrapper = page.locator('#toc-accordion-wrapper')
    const nav = page.locator('#toc-accordion-content')
    const tocLinks = page.locator('#toc-links-list a')

    await expect(toggle).toBeVisible()
    expect(await tocLinks.count()).toBeGreaterThan(0)

    // Native button semantics and localized ARIA attributes
    expect(await toggle.evaluate(el => el.tagName)).toBe('BUTTON')
    await expect(toggle).toHaveAttribute('type', 'button')
    await expect(toggle).toHaveAttribute('aria-controls', 'toc-accordion-wrapper')
    await expect(toggle).toHaveAttribute('aria-expanded', 'false')

    const toggleLabel = await toggle.getAttribute('aria-label')
    const navLabel = await nav.getAttribute('aria-label')
    expect(toggleLabel).toBeTruthy()
    expect(navLabel).toBe(toggleLabel)

    // Collapsed panel is inert and hidden from visibility
    expect(await wrapper.evaluate(el => (el as HTMLElement).inert)).toBe(true)
    expect(await wrapper.evaluate(el => getComputedStyle(el).visibility)).toBe('hidden')

    // Tab to the TOC button and verify visible keyboard focus indicator
    await tabToElement(page, '#toc-toggle')
    const focusOutline = await toggle.evaluate((el) => {
      const style = getComputedStyle(el)
      return {
        matchesFocusVisible: el.matches(':focus-visible'),
        outlineStyle: style.outlineStyle,
        outlineWidth: Number.parseFloat(style.outlineWidth),
      }
    })
    expect(focusOutline.matchesFocusVisible).toBe(true)
    expect(focusOutline.outlineStyle).not.toBe('none')
    expect(focusOutline.outlineWidth).toBeGreaterThan(0)

    // Tabbing past the collapsed toggle skips all TOC links
    await page.keyboard.press('Tab')
    const focusedInsideWrapperWhenClosed = await page.evaluate(
      () => Boolean(document.activeElement?.closest('#toc-accordion-wrapper')),
    )
    expect(focusedInsideWrapperWhenClosed).toBe(false)

    // Return to toggle and expand with Enter
    await page.keyboard.press('Shift+Tab')
    await expect(toggle).toBeFocused()
    await page.keyboard.press('Enter')

    await expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(await wrapper.evaluate(el => (el as HTMLElement).inert)).toBe(false)
    expect(await wrapper.evaluate(el => getComputedStyle(el).visibility)).toBe('visible')

    // Tabbing now enters the first TOC link
    await page.keyboard.press('Tab')
    const firstLinkFocused = await page.evaluate(
      () => document.activeElement === document.querySelector('#toc-links-list a'),
    )
    expect(firstLinkFocused).toBe(true)

    // Return to toggle and collapse with Space
    await page.keyboard.press('Shift+Tab')
    await expect(toggle).toBeFocused()
    await page.keyboard.press('Space')

    await expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(await wrapper.evaluate(el => (el as HTMLElement).inert)).toBe(true)
    expect(await wrapper.evaluate(el => getComputedStyle(el).visibility)).toBe('hidden')

    // Tabbing again skips collapsed TOC links
    await page.keyboard.press('Tab')
    const focusedInsideWrapperAfterClose = await page.evaluate(
      () => Boolean(document.activeElement?.closest('#toc-accordion-wrapper')),
    )
    expect(focusedInsideWrapperAfterClose).toBe(false)
  })

  test('2xl desktop viewport starts expanded and toggles via Enter and Space', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 900 })
    const postUrl = await resolveTocPostUrl(page)
    await page.goto(postUrl)

    const toggle = page.locator('#toc-toggle')
    const wrapper = page.locator('#toc-accordion-wrapper')

    await expect(toggle).toBeVisible()
    await expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(await wrapper.evaluate(el => (el as HTMLElement).inert)).toBe(false)
    expect(await wrapper.evaluate(el => getComputedStyle(el).visibility)).toBe('visible')

    await tabToElement(page, '#toc-toggle')
    const focusOutline = await toggle.evaluate((el) => {
      const style = getComputedStyle(el)
      return {
        matchesFocusVisible: el.matches(':focus-visible'),
        outlineStyle: style.outlineStyle,
        outlineWidth: Number.parseFloat(style.outlineWidth),
      }
    })
    expect(focusOutline.matchesFocusVisible).toBe(true)
    expect(focusOutline.outlineStyle).not.toBe('none')
    expect(focusOutline.outlineWidth).toBeGreaterThan(0)

    // Collapse with Enter
    await page.keyboard.press('Enter')
    await expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(await wrapper.evaluate(el => (el as HTMLElement).inert)).toBe(true)
    expect(await wrapper.evaluate(el => getComputedStyle(el).visibility)).toBe('hidden')

    await page.keyboard.press('Tab')
    const skippedLinks = await page.evaluate(
      () => !document.activeElement?.closest('#toc-accordion-wrapper'),
    )
    expect(skippedLinks).toBe(true)

    // Re-expand with Space
    await page.keyboard.press('Shift+Tab')
    await expect(toggle).toBeFocused()
    await page.keyboard.press('Space')
    await expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(await wrapper.evaluate(el => (el as HTMLElement).inert)).toBe(false)
    expect(await wrapper.evaluate(el => getComputedStyle(el).visibility)).toBe('visible')
  })

  test('resizing across the 1536px breakpoint resyncs aria-expanded and inert', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    const postUrl = await resolveTocPostUrl(page)
    await page.goto(postUrl)

    const toggle = page.locator('#toc-toggle')
    const wrapper = page.locator('#toc-accordion-wrapper')

    await expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(await wrapper.evaluate(el => (el as HTMLElement).inert)).toBe(true)

    // Cross into 2xl desktop
    await page.setViewportSize({ width: 1600, height: 900 })
    await expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(await wrapper.evaluate(el => (el as HTMLElement).inert)).toBe(false)

    // Cross back below 2xl
    await page.setViewportSize({ width: 1200, height: 800 })
    await expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(await wrapper.evaluate(el => (el as HTMLElement).inert)).toBe(true)
  })

  test('prefers-reduced-motion disables the accordion grid-template-rows transition', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.setViewportSize({ width: 390, height: 844 })
    const postUrl = await resolveTocPostUrl(page)
    await page.goto(postUrl)

    const wrapper = page.locator('#toc-accordion-wrapper')
    const transitionInfo = await wrapper.evaluate((el) => {
      const style = getComputedStyle(el)
      return {
        property: style.transitionProperty,
        duration: style.transitionDuration,
      }
    })
    expect(transitionInfo.property === 'none' || transitionInfo.duration === '0s').toBe(true)
  })

  test('Astro View Transitions clean up listeners without duplicate toggle bindings', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    const postUrl = await resolveTocPostUrl(page)
    await page.goto(postUrl)

    // Navigate away via client-side View Transition link and back to the post
    const homeLink = page.locator('#site-title-link')
    await expect(homeLink).toBeVisible()
    await homeLink.click()
    await page.waitForURL(url => new URL(url).pathname !== new URL(postUrl).pathname)

    await page.goBack()
    await page.waitForURL(postUrl)

    const toggle = page.locator('#toc-toggle')
    const wrapper = page.locator('#toc-accordion-wrapper')

    await expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(await wrapper.evaluate(el => (el as HTMLElement).inert)).toBe(true)

    // Single click must toggle cleanly once (would stay false if duplicate click listeners existed)
    await toggle.click()
    await expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(await wrapper.evaluate(el => (el as HTMLElement).inert)).toBe(false)
  })
})
