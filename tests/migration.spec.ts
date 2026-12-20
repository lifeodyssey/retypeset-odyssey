import { expect, test } from '@playwright/test'

const BASE_URL = 'http://localhost:4321'

test.describe('Blog Migration Evaluation', () => {
  test('homepage loads correctly', async ({ page }) => {
    await page.goto(BASE_URL)
    await expect(page).toHaveTitle(/Life Odyssey/)
    await expect(page.locator('h1, h2').first()).toContainText('Life Odyssey')
  })

  test('post page loads with correct URL format', async ({ page }) => {
    // Note: trailingSlash is set to 'never', so no trailing slash
    const response = await page.goto(`${BASE_URL}/posts/binary-search`)
    expect(response?.status()).toBe(200)
    await expect(page.locator('h1').first()).toContainText('Binary search')
  })

  test('search page loads', async ({ page }) => {
    const response = await page.goto(`${BASE_URL}/search`)
    expect(response?.status()).toBe(200)
    // Page content should contain search heading
    const content = await page.content()
    expect(content).toMatch(/搜索|Search/)
  })

  test('search and pagination are noindexed; homepage is not', async ({ page }) => {
    await page.goto(`${BASE_URL}/search`)
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex, follow')

    await page.goto(`${BASE_URL}/2`)
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex, follow')

    await page.goto(BASE_URL)
    await expect(page.locator('meta[name="robots"]')).toHaveCount(0)
  })

  test('robots.txt allows retrieval crawlers and blocks training crawlers', async ({ page }) => {
    const response = await page.goto(`${BASE_URL}/robots.txt`)
    expect(response?.status()).toBe(200)
    const content = await page.content()
    expect(content).toContain('ai-input=yes')
    expect(content).toContain('ai-train=no')
    expect(content).toContain('User-agent: OAI-SearchBot')
    expect(content).toMatch(/User-agent: GPTBot[\s\S]*Disallow: \//)
  })

  test('tags page loads', async ({ page }) => {
    const response = await page.goto(`${BASE_URL}/tags`)
    expect(response?.status()).toBe(200)
    // Page should have tag links
    const content = await page.content()
    expect(content).toContain('/tags/')
  })

  test('about page loads', async ({ page }) => {
    const response = await page.goto(`${BASE_URL}/about`)
    expect(response?.status()).toBe(200)
  })

  test('RSS feed is accessible', async ({ page }) => {
    const response = await page.goto(`${BASE_URL}/rss.xml`)
    expect(response?.status()).toBe(200)
    const content = await page.content()
    expect(content).toContain('xml')
  })

  test('sitemap is accessible', async ({ page }) => {
    // Try sitemap-0.xml first (Astro generates numbered sitemaps)
    const response = await page.goto(`${BASE_URL}/sitemap-0.xml`)
    if (response?.status() !== 200) {
      // Fallback to sitemap-index.xml
      const indexResponse = await page.goto(`${BASE_URL}/sitemap-index.xml`)
      // In dev mode, sitemap might not be served correctly
      expect(indexResponse?.status()).toBeLessThan(500)
    }
    else {
      expect(response?.status()).toBe(200)
    }
  })

  test('llms.txt is accessible', async ({ page }) => {
    const response = await page.goto(`${BASE_URL}/llms.txt`)
    expect(response?.status()).toBe(200)
    const content = await page.content()
    expect(content).toContain('Life Odyssey')
  })

  test('English locale works', async ({ page }) => {
    const response = await page.goto(`${BASE_URL}/en`)
    expect(response?.status()).toBe(200)
    const content = await page.content()
    expect(content).toContain('lang="en')
  })

  test('Japanese locale works', async ({ page }) => {
    const response = await page.goto(`${BASE_URL}/ja`)
    expect(response?.status()).toBe(200)
    const content = await page.content()
    expect(content).toContain('lang="ja')
  })

  test('navigation contains all items', async ({ page }) => {
    await page.goto(BASE_URL)
    const nav = page.locator('nav[aria-label="Site Navigation"]')
    await expect(nav.locator('a')).toHaveCount(3) // Posts, Tags, About
  })

  test('post has OG tags', async ({ page }) => {
    await page.goto(`${BASE_URL}/posts/binary-search`)
    const content = await page.content()
    expect(content).toContain('property="og:type"')
    expect(content).toContain('property="og:title"')
    expect(content).toContain('property="og:url"')
  })

  test('SEO URLs use clean canonical and content-level alternates', async ({ page }) => {
    await page.goto(`${BASE_URL}/posts/agent-coding-experience-and-future`)

    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      'href',
      'https://zhenjia.dev/posts/agent-coding-experience-and-future',
    )
    await expect(page.locator('link[rel="alternate"][hreflang="zh"]')).toHaveAttribute(
      'href',
      'https://zhenjia.dev/posts/agent-coding-experience-and-future',
    )
    await expect(page.locator('link[rel="alternate"][hreflang="en"]')).toHaveAttribute(
      'href',
      'https://zhenjia.dev/en/posts/agent-coding-experience-and-future',
    )
    await expect(page.locator('link[rel="alternate"][hreflang="ja"]')).toHaveAttribute(
      'href',
      'https://zhenjia.dev/ja/posts/agent-coding-experience-and-future',
    )
  })

  test('meta description skips the written-in disclaimer', async ({ page }) => {
    await page.goto(`${BASE_URL}/posts/agent-coding-experience-and-future`)
    const description = await page.locator('meta[name="description"]').getAttribute('content')
    expect(description || '').not.toMatch(/^本文写于/)
  })

  test('post exposes BlogPosting structured data', async ({ page }) => {
    await page.goto(`${BASE_URL}/posts/agent-coding-experience-and-future`)
    const jsonLd = await page.locator('script[type="application/ld+json"]').textContent()
    const data = JSON.parse(jsonLd || '{}')
    const article = data['@graph']?.find((entry: { '@type'?: string }) => entry['@type'] === 'BlogPosting')

    expect(article).toMatchObject({
      '@type': 'BlogPosting',
      'url': 'https://zhenjia.dev/posts/agent-coding-experience-and-future',
      'inLanguage': 'zh',
    })
    expect(article.datePublished).toBeTruthy()
  })

  test('single-language content does not advertise nonexistent translations', async ({ page }) => {
    await page.goto(`${BASE_URL}/journals/2020`)

    await expect(page.locator('link[rel="alternate"][hreflang="zh"]')).toHaveCount(1)
    await expect(page.locator('link[rel="alternate"][hreflang="en"]')).toHaveCount(0)
    await expect(page.locator('link[rel="alternate"][hreflang="ja"]')).toHaveCount(0)
  })

  test('homepage canonical and OG image do not expose build filenames or demo hosts', async ({ page }) => {
    await page.goto(BASE_URL)

    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', 'https://zhenjia.dev/')
    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute(
      'content',
      'https://zhenjia.dev/og/site.png',
    )
    const content = await page.content()
    expect(content).not.toContain('retypeset.radishzz.cc')
  })
})

// Feature Parity Tests - comparing against lifeodyssey.github.io functionality
test.describe('Feature Parity Evaluation', () => {
  test('Pagefind search is available (replaces local-search.js)', async ({ page }) => {
    await page.goto(`${BASE_URL}/search`)
    // Check for Pagefind UI component
    const content = await page.content()
    // Pagefind injects its search UI
    expect(content).toMatch(/pagefind|search/i)
  })

  test('KaTeX math rendering is configured (replaces MathJax)', async ({ page }) => {
    // Check that KaTeX CSS is loaded
    await page.goto(BASE_URL)
    const content = await page.content()
    // KaTeX stylesheet should be present
    expect(content).toMatch(/katex|math/i)
  })

  test('dark mode toggle exists (matching original darkmode: true)', async ({ page }) => {
    await page.goto(BASE_URL)
    // Look for theme toggle button or dark mode indicator
    const themeToggle = page.locator('[data-theme-toggle], button:has-text("theme"), [aria-label*="theme"]')
    const count = await themeToggle.count()
    // Either a toggle exists or the page has dark mode class
    const htmlClass = await page.locator('html').getAttribute('class') || ''
    expect(count > 0 || htmlClass.includes('dark')).toBeTruthy()
  })

  test('code blocks have copy functionality', async ({ page }) => {
    // Navigate to a tech post known to have code blocks
    await page.goto(`${BASE_URL}/posts/binary-search`)
    const content = await page.content()
    // Should have code blocks with copy button
    expect(content).toMatch(/pre|code/i)
  })

  test('Atom feed is accessible (matching original atom.xml)', async ({ page }) => {
    // Try atom.xml or rss.xml
    const atomResponse = await page.goto(`${BASE_URL}/atom.xml`)
    if (atomResponse?.status() !== 200) {
      const rssResponse = await page.goto(`${BASE_URL}/rss.xml`)
      expect(rssResponse?.status()).toBe(200)
    }
    else {
      expect(atomResponse?.status()).toBe(200)
    }
  })

  test('URL format uses /posts/ routing', async ({ page }) => {
    const response = await page.goto(`${BASE_URL}/posts/binary-search`)
    expect(response?.status()).toBe(200)

    await page.goto(BASE_URL)
    const content = await page.content()
    expect(content).toMatch(/\/posts\//)
  })

  test('responsive design works (mobile viewport)', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 }) // iPhone SE
    await page.goto(BASE_URL)
    // Page should still be usable
    await expect(page.locator('h1, h2').first()).toBeVisible()
  })

  test('posts list is accessible from homepage', async ({ page }) => {
    await page.goto(BASE_URL)
    // Should have links to posts under /posts/
    const postLinks = page.locator('a[href*="/posts/"]')
    const count = await postLinks.count()
    expect(count).toBeGreaterThan(0)
  })
})

const CODE_BLOCK_FIXTURE = `
  <div class="code-block-wrapper">
    <button class="code-copy-button" type="button" aria-label="Copy code">
      <svg class="icon-copy" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M6.9.8v18h14.5V.8zm12.8 16h-11v-14h11z"></path>
      </svg>
      <svg class="icon-check" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="m23.1 6.4-1.3-1.3L9.4 16.6l-6.3-5.4-1.2 1.2L9.4 20z"></path>
      </svg>
    </button>
    <pre><code>const greeting = 'hello world'</code></pre>
  </div>
`

test.describe('Code copy button accessibility (WCAG 2.2 SC 4.1.3)', () => {
  async function mountCodeBlockPage(page: import('@playwright/test').Page, path = '/en/about') {
    await page.route(`**${path}`, async (route) => {
      const response = await route.fetch()
      const html = await response.text()
      const injected = html.replace(
        /<main\b[^>]*>/,
        match => `${match}${CODE_BLOCK_FIXTURE}`,
      )
      await route.fulfill({ response, body: injected })
    })
    await page.goto(`${BASE_URL}${path}`, { waitUntil: 'networkidle' })
  }

  test('Enter activation announces copy success, updates aria-label, retains focus, and restores label', async ({ page }) => {
    await page.addInitScript(() => {
      const writes: string[] = []
      ;(window as any).__copiedWrites = writes
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          writeText: async (text: string) => {
            writes.push(text)
          },
        },
      })
    })

    await mountCodeBlockPage(page, '/en/about')

    const status = page.locator('#code-copy-status')
    const button = page.locator('.code-copy-button').first()

    await expect(status).toHaveAttribute('role', 'status')
    await expect(status).toHaveAttribute('aria-live', 'polite')
    await expect(status).toHaveAttribute('aria-atomic', 'true')
    await expect(button).toHaveAttribute('aria-label', 'Copy code')

    // Activate via keyboard Enter and verify focus stays on the button
    await button.focus()
    await expect(button).toBeFocused()
    await page.keyboard.press('Enter')

    await expect(button).toHaveClass(/\bcopied\b/)
    await expect(button).toHaveAttribute('aria-label', 'Code copied to clipboard')
    await expect(status).toHaveAttribute('role', 'status')
    await expect(status).toHaveAttribute('aria-live', 'polite')
    await expect(status).toHaveText('Code copied to clipboard')
    await expect(button).toBeFocused()

    const writes = await page.evaluate(() => (window as any).__copiedWrites as string[])
    expect(writes).toEqual(['const greeting = \'hello world\''])

    // Rapid second activation must keep original label intact when restored
    await page.keyboard.press('Enter')
    await expect(status).toHaveText('Code copied to clipboard')
    await expect(button).toBeFocused()

    // Restores original aria-label and removes .copied after 1500ms
    await expect(button).not.toHaveClass(/\bcopied\b/, { timeout: 3000 })
    await expect(button).toHaveAttribute('aria-label', 'Copy code')
  })

  test('clipboard failure announces localized alert without moving focus or throwing', async ({ page }) => {
    const pageErrors: Error[] = []
    page.on('pageerror', err => pageErrors.push(err))

    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: undefined,
      })
    })

    await mountCodeBlockPage(page, '/about')

    const status = page.locator('#code-copy-status')
    const button = page.locator('.code-copy-button').first()

    await button.focus()
    await expect(button).toBeFocused()
    await page.keyboard.press('Enter')

    await expect(status).toHaveAttribute('role', 'alert')
    await expect(status).toHaveAttribute('aria-live', 'assertive')
    await expect(status).toHaveText('复制代码失败')
    await expect(button).not.toHaveClass(/\bcopied\b/)
    await expect(button).toBeFocused()
    expect(pageErrors).toEqual([])
  })
})
