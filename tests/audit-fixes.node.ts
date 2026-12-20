import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { parse } from 'node-html-parser'
import { normalizeBase, withBase } from '../src/utils/base.ts'
import { renderFeedMarkdown, sanitizeFeedHtml } from '../src/utils/feed-markdown.ts'
import { shouldIncludeInSitemap } from '../src/utils/sitemap.ts'

test('production pages include skip-to-content link, main landmark id, and exact aria-current', async () => {
  const pages = [
    {
      file: 'index.html',
      lang: 'zh',
      skipText: '跳至正文',
      navHref: '/',
      rssHref: '/rss.xml',
      atomHref: '/atom.xml',
      ogLocale: 'zh_CN',
      copyLabel: '复制代码',
      copiedLabel: '代码已复制到剪贴板',
      copyFailedLabel: '复制代码失败',
    },
    {
      file: 'en.html',
      lang: 'en',
      skipText: 'Skip to main content',
      navHref: '/en',
      rssHref: '/en/rss.xml',
      atomHref: '/en/atom.xml',
      ogLocale: 'en_US',
      copyLabel: 'Copy code',
      copiedLabel: 'Code copied to clipboard',
      copyFailedLabel: 'Failed to copy code',
    },
    {
      file: 'ja.html',
      lang: 'ja',
      skipText: '本文へスキップ',
      navHref: '/ja',
      rssHref: '/ja/rss.xml',
      atomHref: '/ja/atom.xml',
      ogLocale: 'ja_JP',
      copyLabel: 'コードをコピー',
      copiedLabel: 'コードをクリップボードにコピーしました',
      copyFailedLabel: 'コードのコピーに失敗しました',
    },
  ]

  for (const { file, skipText, navHref, rssHref, atomHref, ogLocale, copyLabel, copiedLabel, copyFailedLabel } of pages) {
    const html = parse(await readFile(new URL(`../dist/${file}`, import.meta.url), 'utf8'))

    const skipLink = html.querySelector('a.skip-link')
    assert.ok(skipLink, `${file} must render a skip-to-content link`)
    assert.equal(skipLink.getAttribute('href'), '#main-content')
    assert.equal(skipLink.textContent.trim(), skipText)

    const main = html.querySelector('main#main-content')
    assert.ok(main, `${file} must have <main id="main-content">`)

    const activeNavLinks = html.querySelectorAll('nav[aria-label="Site Navigation"] a[aria-current="page"]')
    assert.equal(activeNavLinks.length, 1, `${file} must mark exactly one nav link with aria-current="page"`)
    assert.equal(activeNavLinks[0].getAttribute('href'), navHref, `${file} must mark the current page nav link`)

    const rss = html.querySelector('head link[rel="alternate"][type="application/rss+xml"]')
    const atom = html.querySelector('head link[rel="alternate"][type="application/atom+xml"]')
    assert.equal(rss?.getAttribute('href'), rssHref, `${file} must advertise localized RSS feed`)
    assert.equal(atom?.getAttribute('href'), atomHref, `${file} must advertise localized Atom feed`)

    const sitemapLink = html.querySelector('head link[rel="sitemap"]')
    assert.equal(sitemapLink?.getAttribute('href'), '/sitemap-index.xml', `${file} must not emit protocol-relative sitemap link`)

    const localeMeta = html.querySelector('head meta[property="og:locale"]')
    assert.equal(localeMeta?.getAttribute('content'), ogLocale, `${file} must expose og:locale`)

    const altLocales = html.querySelectorAll('head meta[property="og:locale:alternate"]')
    assert.equal(altLocales.length, 2, `${file} must expose og:locale:alternate for sibling locales`)

    // Performance: SearchModal must not eagerly load Pagefind CSS/JS on initial render
    assert.equal(
      html.querySelector('link[href*="/pagefind/pagefind-ui.css"]'),
      null,
      `${file} must not eagerly load pagefind-ui.css`,
    )
    assert.equal(
      html.querySelector('script[src*="/pagefind/pagefind-ui.js"]'),
      null,
      `${file} must not eagerly load pagefind-ui.js`,
    )

    // Button a11y attributes and WCAG 2.2 SC 2.5.8 target-size classes (24x24px minimum)
    const searchBtn = html.querySelector('#search-button')
    assert.equal(searchBtn?.getAttribute('type'), 'button')
    assert.equal(searchBtn?.getAttribute('aria-haspopup'), 'dialog')
    assert.equal(searchBtn?.getAttribute('aria-controls'), 'search-modal')

    const langBtn = html.querySelector('#language-switcher')
    assert.ok(langBtn, `${file} must render #language-switcher`)

    const themeBtn = html.querySelector('#theme-toggle-button')
    assert.equal(themeBtn?.getAttribute('type'), 'button')
    assert.ok(themeBtn?.hasAttribute('data-theme-toggle'))
    assert.equal(themeBtn?.getAttribute('aria-pressed'), 'false')

    for (const [selector, el] of [
      ['#search-button', searchBtn],
      ['#language-switcher', langBtn],
      ['#theme-toggle-button', themeBtn],
    ] as const) {
      const classes = (el?.getAttribute('class') ?? '').split(/\s+/)
      assert.ok(classes.includes('min-w-6'), `${file} ${selector} must include min-w-6 for 24px target width`)
      assert.ok(classes.includes('min-h-6'), `${file} ${selector} must include min-h-6 for 24px target height`)
    }

    // Code copy live region a11y attributes (WCAG 2.2 SC 4.1.3)
    const copyStatus = html.querySelector('#code-copy-status')
    assert.ok(copyStatus, `${file} must render persistent #code-copy-status live region`)
    assert.equal(copyStatus.getAttribute('role'), 'status')
    assert.equal(copyStatus.getAttribute('aria-live'), 'polite')
    assert.equal(copyStatus.getAttribute('aria-atomic'), 'true')
    assert.ok(
      copyStatus.classNames.split(/\s+/).includes('sr-only'),
      `${file} #code-copy-status must have sr-only class`,
    )
    assert.equal(copyStatus.getAttribute('data-copy-label'), copyLabel)
    assert.equal(copyStatus.getAttribute('data-copied-label'), copiedLabel)
    assert.equal(copyStatus.getAttribute('data-copy-failed-label'), copyFailedLabel)
  }
})

test('section index pages mark only their own nav link and non-nav pages mark none', async () => {
  const sectionPages = [
    { file: 'notes.html', expectedHref: '/notes' },
    { file: 'about.html', expectedHref: '/about' },
    { file: 'en/notes.html', expectedHref: '/en/notes' },
    { file: 'ja/about.html', expectedHref: '/ja/about' },
  ]

  for (const { file, expectedHref } of sectionPages) {
    const html = parse(await readFile(new URL(`../dist/${file}`, import.meta.url), 'utf8'))
    const activeNavLinks = html.querySelectorAll('nav[aria-label="Site Navigation"] a[aria-current="page"]')
    assert.equal(activeNavLinks.length, 1, `${file} must mark exactly one nav link with aria-current="page"`)
    assert.equal(activeNavLinks[0].getAttribute('href'), expectedHref, `${file} must mark ${expectedHref} as current`)
  }

  for (const file of ['search.html', '404.html']) {
    const html = parse(await readFile(new URL(`../dist/${file}`, import.meta.url), 'utf8'))
    const activeNavLinks = html.querySelectorAll('nav[aria-label="Site Navigation"] a[aria-current="page"]')
    assert.equal(activeNavLinks.length, 0, `${file} must not mark any nav link with aria-current="page"`)
  }
})

test('root base "/" never produces protocol-relative "//" URLs', async () => {
  assert.equal(normalizeBase('/'), '')
  assert.equal(normalizeBase('///'), '')
  assert.equal(normalizeBase(''), '')
  assert.equal(normalizeBase('/blog/'), '/blog')
  assert.equal(normalizeBase('/blog'), '/blog')

  assert.equal(withBase('/pagefind/pagefind-ui.js', '/'), '/pagefind/pagefind-ui.js')
  assert.equal(withBase('/pagefind/pagefind-ui.css', '/'), '/pagefind/pagefind-ui.css')
  assert.equal(withBase('/rss.xml', '/'), '/rss.xml')
  assert.equal(withBase('/atom.xml', '/'), '/atom.xml')
  assert.equal(withBase('/sitemap-index.xml', '/'), '/sitemap-index.xml')
  assert.equal(withBase('/llms-full.txt', '/'), '/llms-full.txt')
  assert.equal(withBase('/~partytown/', '/'), '/~partytown/')
  assert.equal(new URL(withBase('/sitemap-index.xml', '/'), 'https://example.com').href, 'https://example.com/sitemap-index.xml')
  assert.equal(new URL(withBase('/llms-full.txt', '/'), 'https://example.com').href, 'https://example.com/llms-full.txt')
  assert.equal(withBase('/pagefind/pagefind-ui.js', '/blog/'), '/blog/pagefind/pagefind-ui.js')

  // Verify built endpoints with default root base do not emit protocol-relative URLs
  const robotsTxt = await readFile(new URL('../dist/robots.txt', import.meta.url), 'utf8')
  assert.ok(!robotsTxt.includes('Disallow: //'), 'robots.txt must not emit protocol-relative Disallow path')
  assert.ok(!robotsTxt.includes('Sitemap: https://sitemap-index.xml'), 'robots.txt Sitemap must keep site host')
  assert.match(robotsTxt, /Sitemap: https?:\/\/[^/\s]+\/sitemap-index\.xml/)

  const llmsTxt = await readFile(new URL('../dist/llms.txt', import.meta.url), 'utf8')
  assert.ok(!llmsTxt.includes('https://llms-full.txt'), 'llms.txt must keep site host for llms-full.txt')
  assert.match(llmsTxt, /https?:\/\/[^/\s]+\/llms-full\.txt/)

  const searchHtml = parse(await readFile(new URL('../dist/search.html', import.meta.url), 'utf8'))
  assert.equal(searchHtml.querySelector('link[rel="stylesheet"][href="/pagefind/pagefind-ui.css"]')?.getAttribute('href'), '/pagefind/pagefind-ui.css')
  assert.equal(searchHtml.querySelector('script[src="/pagefind/pagefind-ui.js"]')?.getAttribute('src'), '/pagefind/pagefind-ui.js')
})

test('404 page is noindexed, omits canonical and nonexistent hreflang alternates, and keeps valid heading hierarchy', async () => {
  const html = parse(await readFile(new URL('../dist/404.html', import.meta.url), 'utf8'))

  assert.equal(
    html.querySelector('head meta[name="robots"]')?.getAttribute('content'),
    'noindex, follow',
  )
  assert.equal(html.querySelector('head link[rel="canonical"]'), null)
  assert.equal(html.querySelectorAll('head link[rel="alternate"][hreflang]').length, 0)
  assert.ok(html.querySelector('html')?.getAttribute('lang'), '404 must have a valid html lang attribute')
  assert.equal(html.querySelectorAll('h1').length, 1, '404 must have exactly one h1')
  assert.ok(html.querySelector('main h1'), '404 heading should be h1 inside main')
})

test('search page has single h1 and proper heading hierarchy', async () => {
  const html = parse(await readFile(new URL('../dist/search.html', import.meta.url), 'utf8'))

  assert.equal(html.querySelectorAll('h1').length, 1, 'search page must have a single h1')
  assert.ok(html.querySelector('main h1'), 'search page heading should be h1 inside main')
  assert.equal(
    html.querySelector('head meta[name="robots"]')?.getAttribute('content'),
    'noindex, follow',
  )
})

test('sitemap filter excludes 404, search, pagination, and taxonomies with or without base path', () => {
  const moreLocales = ['en', 'ja']

  // Root and locale-prefixed 404/search routes are excluded
  assert.equal(shouldIncludeInSitemap('https://example.com/404', moreLocales), false)
  assert.equal(shouldIncludeInSitemap('https://example.com/en/404', moreLocales), false)
  assert.equal(shouldIncludeInSitemap('https://example.com/ja/404', moreLocales), false)
  assert.equal(shouldIncludeInSitemap('https://example.com/search', moreLocales), false)
  assert.equal(shouldIncludeInSitemap('https://example.com/en/search', moreLocales), false)
  assert.equal(shouldIncludeInSitemap('https://example.com/ja/search', moreLocales), false)

  // Valid content pages whose slug happens to be "404" or "search" must remain included
  assert.equal(shouldIncludeInSitemap('https://example.com/posts/404', moreLocales), true)
  assert.equal(shouldIncludeInSitemap('https://example.com/posts/search', moreLocales), true)
  assert.equal(shouldIncludeInSitemap('https://example.com/en/posts/404', moreLocales), true)

  assert.equal(shouldIncludeInSitemap('https://example.com/2', moreLocales), false)
  assert.equal(shouldIncludeInSitemap('https://example.com/en/2', moreLocales), false)
  assert.equal(shouldIncludeInSitemap('https://example.com/posts/hello', moreLocales), true)

  // With root base "/"
  assert.equal(shouldIncludeInSitemap('https://example.com/404', moreLocales, '/'), false)
  assert.equal(shouldIncludeInSitemap('https://example.com/posts/404', moreLocales, '/'), true)

  // With non-root base path
  assert.equal(shouldIncludeInSitemap('https://example.com/blog/404', moreLocales, '/blog'), false)
  assert.equal(shouldIncludeInSitemap('https://example.com/blog/en/404', moreLocales, '/blog'), false)
  assert.equal(shouldIncludeInSitemap('https://example.com/blog/en/search', moreLocales, '/blog'), false)
  assert.equal(shouldIncludeInSitemap('https://example.com/blog/posts/404', moreLocales, '/blog'), true)
  assert.equal(shouldIncludeInSitemap('https://example.com/blog/2', moreLocales, '/blog'), false)
  assert.equal(shouldIncludeInSitemap('https://example.com/blog/en/2', moreLocales, '/blog'), false)
  assert.equal(shouldIncludeInSitemap('https://example.com/blog/en/journals', moreLocales, '/blog'), false)
  assert.equal(shouldIncludeInSitemap('https://example.com/blog/posts/hello', moreLocales, '/blog'), true)

  // Experiment routes (root, localized, and base-prefixed) are excluded
  assert.equal(shouldIncludeInSitemap('https://example.com/experiments', moreLocales), false)
  assert.equal(shouldIncludeInSitemap('https://example.com/experiments/html-demo', moreLocales), false)
  assert.equal(shouldIncludeInSitemap('https://example.com/en/experiments', moreLocales), false)
  assert.equal(shouldIncludeInSitemap('https://example.com/en/experiments/html-demo', moreLocales), false)
  assert.equal(shouldIncludeInSitemap('https://example.com/ja/experiments/html-demo', moreLocales), false)
  assert.equal(shouldIncludeInSitemap('https://example.com/blog/experiments/html-demo', moreLocales, '/blog'), false)
  assert.equal(shouldIncludeInSitemap('https://example.com/blog/en/experiments/html-demo', moreLocales, '/blog'), false)

  // Valid posts whose slug contains "experiments" must remain included
  assert.equal(shouldIncludeInSitemap('https://example.com/posts/experiments', moreLocales), true)
  assert.equal(shouldIncludeInSitemap('https://example.com/posts/my-experiments-guide', moreLocales), true)
  assert.equal(shouldIncludeInSitemap('https://example.com/en/posts/experiments', moreLocales), true)
  assert.equal(shouldIncludeInSitemap('https://example.com/blog/posts/experiments', moreLocales, '/blog'), true)
})

test('feed markdown rendering converts footnotes cleanly and preserves footnote anchors during sanitization', () => {
  const markdownWithFootnotes = [
    'Harness paper[^cordis-paper] and repo[^cordis-repo].',
    '',
    '<!-- comment should be stripped -->',
    '',
    '[^cordis-paper]: *Spatiotemporal Composability*, https://example.com/paper',
    '[^cordis-repo]: Cordis framework',
  ].join('\n')

  const rendered = sanitizeFeedHtml(renderFeedMarkdown(markdownWithFootnotes))

  assert.doesNotMatch(rendered, /\[\^cordis-paper\]|\[\^cordis-repo\]/, 'raw footnote markers must not leak into feeds')
  assert.match(rendered, /<sup><a href="#fn1" id="fnref1">\[1\]<\/a><\/sup>/)
  assert.match(rendered, /<sup><a href="#fn2" id="fnref2">\[2\]<\/a><\/sup>/)
  assert.match(rendered, /<li id="fn1">[\s\S]*<em>Spatiotemporal Composability<\/em>[\s\S]*<a href="#fnref1">/)
  assert.match(rendered, /<li id="fn2">[\s\S]*Cordis framework[\s\S]*<a href="#fnref2">/)

  // Posts without footnotes remain unaffected
  const plain = sanitizeFeedHtml(renderFeedMarkdown('Plain **markdown** paragraph.'))
  assert.equal(plain.trim(), '<p>Plain <strong>markdown</strong> paragraph.</p>')

  // Unsafe markup is still stripped
  const unsafe = sanitizeFeedHtml('<script>alert(1)</script><p onclick="evil()">Safe</p>')
  assert.doesNotMatch(unsafe, /<script|onclick|alert\(/i)
  assert.match(unsafe, /<p>Safe<\/p>/)
})
