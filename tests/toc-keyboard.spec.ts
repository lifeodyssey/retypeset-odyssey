import type { Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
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

  test('xl desktop viewport starts expanded and toggles via Enter and Space', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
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

  test('resizing across the 1280px breakpoint resyncs aria-expanded and inert', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    const postUrl = await resolveTocPostUrl(page)
    await page.goto(postUrl)

    const toggle = page.locator('#toc-toggle')
    const wrapper = page.locator('#toc-accordion-wrapper')

    await expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(await wrapper.evaluate(el => (el as HTMLElement).inert)).toBe(true)

    // Cross into xl desktop
    await page.setViewportSize({ width: 1440, height: 900 })
    await expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(await wrapper.evaluate(el => (el as HTMLElement).inert)).toBe(false)

    // Cross back below xl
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

  test('desktop and mobile TOC links meet >= 24px target height without axe target-size violations', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    const postUrl = await resolveTocPostUrl(page)
    await page.goto(postUrl)

    const desktopLinks = page.locator('#toc-links-list a')
    const desktopCount = await desktopLinks.count()
    expect(desktopCount).toBeGreaterThan(0)

    for (let i = 0; i < desktopCount; i++) {
      const box = await desktopLinks.nth(i).boundingBox()
      expect(box, `desktop TOC link ${i} should have a bounding box`).not.toBeNull()
      expect(box!.height, `desktop TOC link ${i} height must be >= 24px`).toBeGreaterThanOrEqual(24)
    }

    const desktopAxe = await new AxeBuilder({ page })
      .include('#toc-container')
      .withRules(['target-size'])
      .analyze()
    expect(desktopAxe.violations).toEqual([])

    // Mobile floating TOC links also meet >= 24px height
    await page.setViewportSize({ width: 390, height: 844 })
    await page.evaluate(() => {
      document.body.style.minHeight = '2000px'
      window.scrollTo(0, 400)
    })

    const controls = page.locator('#floating-reading-controls')
    await expect(controls).toBeVisible()
    await page.locator('#floating-toc-trigger').click()

    const floatingLinks = page.locator('.floating-toc-link')
    const floatingCount = await floatingLinks.count()
    expect(floatingCount).toBeGreaterThan(0)

    for (let i = 0; i < floatingCount; i++) {
      const box = await floatingLinks.nth(i).boundingBox()
      expect(box, `floating TOC link ${i} should have a bounding box`).not.toBeNull()
      expect(box!.height, `floating TOC link ${i} height must be >= 24px`).toBeGreaterThanOrEqual(24)
    }

    const mobileAxe = await new AxeBuilder({ page })
      .include('#floating-toc-panel')
      .withRules(['target-size'])
      .analyze()
    expect(mobileAxe.violations).toEqual([])
  })

  test('hidden floating controls are inert, hidden from Tab order, and sync across scroll and 1280px breakpoint', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    const postUrl = await resolveTocPostUrl(page)
    await page.goto(postUrl)

    const controls = page.locator('#floating-reading-controls')
    expect(await controls.evaluate(el => (el as HTMLElement).inert)).toBe(true)
    expect(await controls.evaluate(el => (el as HTMLElement).hidden)).toBe(true)
    await expect(controls).toBeHidden()

    // Verify Tab order never lands inside hidden #floating-reading-controls
    const focusableIds = await page.evaluate(() => {
      const el = document.getElementById('floating-reading-controls')
      if (!el)
        return []
      return Array.from(el.querySelectorAll<HTMLElement>('button, a')).map(node => node.id)
    })
    expect(focusableIds).toContain('floating-toc-trigger')

    for (let i = 0; i < 60; i++) {
      await page.keyboard.press('Tab')
      const insideHiddenControls = await page.evaluate(
        () => Boolean(document.activeElement?.closest('#floating-reading-controls')),
      )
      expect(insideHiddenControls).toBe(false)
    }

    // Scroll past 260px: controls become visible and interactive
    await page.evaluate(() => {
      document.body.style.minHeight = '2000px'
      window.scrollTo(0, 400)
    })
    await expect(controls).toBeVisible()
    expect(await controls.evaluate(el => (el as HTMLElement).inert)).toBe(false)
    expect(await controls.evaluate(el => (el as HTMLElement).hidden)).toBe(false)

    // Cross >= 1280px breakpoint: controls immediately become inert and hidden
    await page.setViewportSize({ width: 1440, height: 900 })
    await expect.poll(async () => controls.evaluate(el => ({
      inert: (el as HTMLElement).inert,
      hidden: (el as HTMLElement).hidden,
    }))).toEqual({ inert: true, hidden: true })

    // Cross back below 1280px while scrolled > 260px: controls become active again
    await page.setViewportSize({ width: 390, height: 844 })
    await expect.poll(async () => controls.evaluate(el => ({
      inert: (el as HTMLElement).inert,
      hidden: (el as HTMLElement).hidden,
    }))).toEqual({ inert: false, hidden: false })
  })

  test('floating TOC drawer manages focus on open, close button, Escape, and scroll-to-top hide', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    const postUrl = await resolveTocPostUrl(page)
    await page.goto(postUrl)

    await page.evaluate(() => {
      document.body.style.minHeight = '2000px'
      window.scrollTo(0, 400)
    })

    const controls = page.locator('#floating-reading-controls')
    const trigger = page.locator('#floating-toc-trigger')
    const closeBtn = page.locator('#floating-toc-close')
    const panel = page.locator('#floating-toc-panel')

    await expect(controls).toBeVisible()

    // Pressing Escape while panel is already closed must not move focus to trigger
    const topTrigger = page.locator('#floating-top-trigger')
    await topTrigger.focus()
    await page.keyboard.press('Escape')
    await expect(topTrigger).toBeFocused()

    // Opening drawer moves focus to #floating-toc-close
    await trigger.focus()
    await page.keyboard.press('Enter')
    await expect(panel).toBeVisible()
    await expect(trigger).toHaveAttribute('aria-expanded', 'true')
    await expect(closeBtn).toBeFocused()

    // Closing via Escape restores focus to #floating-toc-trigger
    await page.keyboard.press('Escape')
    await expect(panel).toBeHidden()
    await expect(trigger).toHaveAttribute('aria-expanded', 'false')
    await expect(trigger).toBeFocused()

    // Opening again and closing via #floating-toc-close restores focus to #floating-toc-trigger
    await page.keyboard.press('Enter')
    await expect(closeBtn).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(panel).toBeHidden()
    await expect(trigger).toBeFocused()

    // Scrolling back above 260px while focus is inside drawer hides controls without focusing trigger
    await page.keyboard.press('Enter')
    await expect(closeBtn).toBeFocused()
    await page.evaluate(() => window.scrollTo(0, 0))
    await expect.poll(async () => controls.evaluate(el => ({
      inert: (el as HTMLElement).inert,
      hidden: (el as HTMLElement).hidden,
    }))).toEqual({ inert: true, hidden: true })
    await expect(panel).toBeHidden()
    const triggerFocusedAfterScrollHide = await page.evaluate(
      () => document.activeElement?.id === 'floating-toc-trigger',
    )
    expect(triggerFocusedAfterScrollHide).toBe(false)
  })

  test('reduced motion disables floating control transitions and uses auto scroll behavior', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.setViewportSize({ width: 390, height: 844 })
    const postUrl = await resolveTocPostUrl(page)
    await page.goto(postUrl)

    await page.evaluate(() => {
      document.body.style.minHeight = '2000px'
      window.scrollTo(0, 400)
    })

    const controls = page.locator('#floating-reading-controls')
    await expect(controls).toBeVisible()

    const transitionInfo = await controls.evaluate((el) => {
      const style = getComputedStyle(el)
      return {
        property: style.transitionProperty,
        duration: style.transitionDuration,
      }
    })
    expect(transitionInfo.property === 'none' || transitionInfo.duration === '0s').toBe(true)

    // Capture window.scrollTo behavior when clicking #floating-top-trigger
    await page.evaluate(() => {
      ;(window as unknown as { __scrollCalls: ScrollToOptions[] }).__scrollCalls = []
      const original = window.scrollTo.bind(window)
      window.scrollTo = ((...args: unknown[]) => {
        if (typeof args[0] === 'object' && args[0] !== null) {
          ;(window as unknown as { __scrollCalls: ScrollToOptions[] }).__scrollCalls.push(args[0] as ScrollToOptions)
        }
        return original(...(args as Parameters<typeof window.scrollTo>))
      }) as typeof window.scrollTo
    })

    await page.locator('#floating-top-trigger').click()
    const scrollCalls = await page.evaluate(
      () => (window as unknown as { __scrollCalls: ScrollToOptions[] }).__scrollCalls,
    )
    expect(scrollCalls.length).toBeGreaterThan(0)
    expect(scrollCalls[0].behavior).toBe('auto')
  })
})
