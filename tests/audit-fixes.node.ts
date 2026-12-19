import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { parse } from 'node-html-parser'
import { shouldIncludeInSitemap } from '../src/utils/sitemap.ts'

test('production pages include skip-to-content link, main landmark id, and aria-current', async () => {
  const pages = [
    { file: 'index.html', lang: 'zh', skipText: '跳至正文', rssHref: '/rss.xml', atomHref: '/atom.xml', ogLocale: 'zh_CN' },
    { file: 'en.html', lang: 'en', skipText: 'Skip to main content', rssHref: '/en/rss.xml', atomHref: '/en/atom.xml', ogLocale: 'en_US' },
    { file: 'ja.html', lang: 'ja', skipText: '本文へスキップ', rssHref: '/ja/rss.xml', atomHref: '/ja/atom.xml', ogLocale: 'ja_JP' },
  ]

  for (const { file, skipText, rssHref, atomHref, ogLocale } of pages) {
    const html = parse(await readFile(new URL(`../dist/${file}`, import.meta.url), 'utf8'))

    const skipLink = html.querySelector('a.skip-link')
    assert.ok(skipLink, `${file} must render a skip-to-content link`)
    assert.equal(skipLink.getAttribute('href'), '#main-content')
    assert.equal(skipLink.textContent.trim(), skipText)

    const main = html.querySelector('main#main-content')
    assert.ok(main, `${file} must have <main id="main-content">`)

    const activeNav = html.querySelector('nav[aria-label="Site Navigation"] a[aria-current="page"]')
    assert.ok(activeNav, `${file} must mark the active nav link with aria-current="page"`)

    const rss = html.querySelector('head link[rel="alternate"][type="application/rss+xml"]')
    const atom = html.querySelector('head link[rel="alternate"][type="application/atom+xml"]')
    assert.equal(rss?.getAttribute('href'), rssHref, `${file} must advertise localized RSS feed`)
    assert.equal(atom?.getAttribute('href'), atomHref, `${file} must advertise localized Atom feed`)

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

    // Button a11y attributes
    const searchBtn = html.querySelector('#search-button')
    assert.equal(searchBtn?.getAttribute('type'), 'button')
    assert.equal(searchBtn?.getAttribute('aria-haspopup'), 'dialog')
    assert.equal(searchBtn?.getAttribute('aria-controls'), 'search-modal')

    const themeBtn = html.querySelector('#theme-toggle-button')
    assert.equal(themeBtn?.getAttribute('type'), 'button')
    assert.ok(themeBtn?.hasAttribute('data-theme-toggle'))
    assert.equal(themeBtn?.getAttribute('aria-pressed'), 'false')
  }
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
  assert.ok(html.querySelector('main h2'), '404 heading should be h2 beneath site h1')
})

test('search page has single h1 and proper heading hierarchy', async () => {
  const html = parse(await readFile(new URL('../dist/search.html', import.meta.url), 'utf8'))

  assert.equal(html.querySelectorAll('h1').length, 1, 'search page must have a single h1')
  assert.ok(html.querySelector('main h2'), 'search page heading should be h2 beneath site h1')
  assert.equal(
    html.querySelector('head meta[name="robots"]')?.getAttribute('content'),
    'noindex, follow',
  )
})

test('sitemap filter excludes 404, search, pagination, and taxonomies with or without base path', () => {
  const moreLocales = ['en', 'ja']

  assert.equal(shouldIncludeInSitemap('https://example.com/404', moreLocales), false)
  assert.equal(shouldIncludeInSitemap('https://example.com/search', moreLocales), false)
  assert.equal(shouldIncludeInSitemap('https://example.com/2', moreLocales), false)
  assert.equal(shouldIncludeInSitemap('https://example.com/en/2', moreLocales), false)
  assert.equal(shouldIncludeInSitemap('https://example.com/posts/hello', moreLocales), true)

  // With non-root base path
  assert.equal(shouldIncludeInSitemap('https://example.com/blog/404', moreLocales, '/blog'), false)
  assert.equal(shouldIncludeInSitemap('https://example.com/blog/2', moreLocales, '/blog'), false)
  assert.equal(shouldIncludeInSitemap('https://example.com/blog/en/2', moreLocales, '/blog'), false)
  assert.equal(shouldIncludeInSitemap('https://example.com/blog/en/journals', moreLocales, '/blog'), false)
  assert.equal(shouldIncludeInSitemap('https://example.com/blog/posts/hello', moreLocales, '/blog'), true)
})
