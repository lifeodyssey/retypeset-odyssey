import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { parse } from 'node-html-parser'
import { toHreflang } from '../src/i18n/config.ts'
import { isHomePage, shouldNoindex } from '../src/utils/page.ts'
import { getSupportedLangsForPage } from '../src/utils/seo.ts'
import { addXDefaultSitemapLink } from '../src/utils/sitemap.ts'

test('toHreflang maps locale keys to canonical BCP-47 hreflang codes', () => {
  assert.equal(toHreflang('zh'), 'zh')
  assert.equal(toHreflang('en'), 'en')
  assert.equal(toHreflang('ja'), 'ja')
  assert.equal(toHreflang('zh-tw'), 'zh-TW')
  assert.equal(toHreflang('de'), 'de')
  assert.equal(toHreflang('fr'), 'fr')
})

test('getSupportedLangsForPage returns only locales whose page count reaches the requested page', () => {
  const locales = ['zh', 'en', 'ja'] as const
  const totalPagesByLang = new Map([
    ['zh' as const, 14],
    ['en' as const, 11],
    ['ja' as const, 8],
  ])

  assert.deepEqual(getSupportedLangsForPage(1, totalPagesByLang, locales), ['zh', 'en', 'ja'])
  assert.deepEqual(getSupportedLangsForPage(8, totalPagesByLang, locales), ['zh', 'en', 'ja'])
  assert.deepEqual(getSupportedLangsForPage(9, totalPagesByLang, locales), ['zh', 'en'])
  assert.deepEqual(getSupportedLangsForPage(11, totalPagesByLang, locales), ['zh', 'en'])
  assert.deepEqual(getSupportedLangsForPage(12, totalPagesByLang, locales), ['zh'])
  assert.deepEqual(getSupportedLangsForPage(14, totalPagesByLang, locales), ['zh'])
  assert.deepEqual(getSupportedLangsForPage(15, totalPagesByLang, locales), [])
})

test('addXDefaultSitemapLink appends x-default without mutating shared links arrays', () => {
  const sharedLinks = [
    { lang: 'zh', url: 'https://zhenjia.dev/posts/hello' },
    { lang: 'en', url: 'https://zhenjia.dev/en/posts/hello' },
    { lang: 'ja', url: 'https://zhenjia.dev/ja/posts/hello' },
  ]
  const zhItem = { url: 'https://zhenjia.dev/posts/hello', links: sharedLinks }
  const enItem = { url: 'https://zhenjia.dev/en/posts/hello', links: sharedLinks }

  const serializedZh = addXDefaultSitemapLink(zhItem, 'zh')
  const serializedEn = addXDefaultSitemapLink(enItem, 'zh')

  // Original shared array must remain untouched
  assert.equal(sharedLinks.length, 3)

  assert.deepEqual(serializedZh.links, [
    ...sharedLinks,
    { lang: 'x-default', url: 'https://zhenjia.dev/posts/hello' },
  ])
  assert.deepEqual(serializedEn.links, [
    ...sharedLinks,
    { lang: 'x-default', url: 'https://zhenjia.dev/posts/hello' },
  ])

  // Idempotent if x-default is already present
  assert.deepEqual(addXDefaultSitemapLink(serializedZh, 'zh'), serializedZh)

  // Omits x-default when default locale is not present
  const nonDefaultItem = {
    url: 'https://zhenjia.dev/en/posts/only-en-ja',
    links: [
      { lang: 'en', url: 'https://zhenjia.dev/en/posts/only-en-ja' },
      { lang: 'ja', url: 'https://zhenjia.dev/ja/posts/only-en-ja' },
    ],
  }
  assert.deepEqual(addXDefaultSitemapLink(nonDefaultItem, 'zh'), nonDefaultItem)

  // Leaves items without links unchanged
  const noLinksItem = { url: 'https://zhenjia.dev/journals' }
  assert.deepEqual(addXDefaultSitemapLink(noLinksItem, 'zh'), noLinksItem)
})

test('built sitemap-0.xml emits canonical hreflang codes and x-default matching HTML head', async () => {
  const sitemapXml = await readFile(new URL('../dist/sitemap-0.xml', import.meta.url), 'utf8')

  assert.doesNotMatch(sitemapXml, /hreflang="(?:zh-CN|en-US|ja-JP)"/)

  const urlBlocks = [...sitemapXml.matchAll(/<url>([\s\S]*?)<\/url>/g)].map(m => m[1])
  assert.ok(urlBlocks.length > 0, 'sitemap-0.xml must contain <url> entries')

  let multilingualEntries = 0
  for (const block of urlBlocks) {
    const links = [...block.matchAll(/<xhtml:link[^>]*hreflang="([^"]+)"[^>]*href="([^"]+)"/g)]
      .map(m => ({ lang: m[1], href: m[2] }))

    if (links.length === 0) {
      continue
    }

    multilingualEntries++
    const langs = links.map(l => l.lang)
    assert.equal(langs.filter(l => l === 'x-default').length, 1, 'multilingual sitemap entry must have exactly one x-default')
    const zhLink = links.find(l => l.lang === 'zh')
    const xDefaultLink = links.find(l => l.lang === 'x-default')
    assert.ok(zhLink, 'multilingual sitemap entry must include zh link')
    assert.equal(xDefaultLink?.href, zhLink.href, 'x-default must point to the default-locale URL')
  }

  assert.ok(multilingualEntries > 0, 'expected multilingual entries in sitemap-0.xml')
})

test('empty collection index pages emit noindex, follow and omit outbound hreflang links', async () => {
  for (const file of ['journals.html', 'en/journals.html', 'ja/journals.html']) {
    const html = parse(await readFile(new URL(`../dist/${file}`, import.meta.url), 'utf8'))
    assert.equal(
      html.querySelector('head meta[name="robots"]')?.getAttribute('content'),
      'noindex, follow',
      `${file} must render noindex, follow when empty`,
    )
    assert.equal(
      html.querySelectorAll('head link[rel="alternate"][hreflang]').length,
      0,
      `${file} must omit outbound hreflang links when empty`,
    )
    assert.equal(
      html.querySelectorAll('head meta[property="og:locale:alternate"]').length,
      0,
      `${file} must omit og:locale:alternate when empty`,
    )
    assert.ok(
      html.querySelector('head meta[property="og:locale"]')?.getAttribute('content'),
      `${file} must keep og:locale`,
    )
  }
})

async function walkHtmlFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true })
  const files: string[] = []
  for (const entry of entries) {
    const fullPath = join(dir, entry.name)
    if (entry.isDirectory()) {
      files.push(...await walkHtmlFiles(fullPath))
    }
    else if (entry.name.endsWith('.html')) {
      files.push(fullPath)
    }
  }
  return files
}

test('shouldNoindex and isHomePage classify auto-noindexed and paginated homepage routes accurately', () => {
  for (const path of [
    '/search',
    '/search.html',
    '/en/search',
    '/ja/search.html',
    '/404',
    '/404.html',
    '/2',
    '/2.html',
    '/en/2',
    '/ja/3.html',
    '/notes/page/2',
    '/en/journals/page/3',
    '/tags/AI',
    '/en/tags/AI',
    '/categories/Tech',
    '/en/categories/Tech',
  ]) {
    assert.equal(shouldNoindex(path), true, `expected shouldNoindex(${path}) to be true`)
  }

  for (const path of [
    '/',
    '/index.html',
    '/en',
    '/en.html',
    '/ja',
    '/posts/hello',
    '/notes',
    '/journals',
    '/tags',
    '/categories',
    '/about',
    '/timeline',
  ]) {
    assert.equal(shouldNoindex(path), false, `expected shouldNoindex(${path}) to be false`)
  }

  // Paginated homepage routes must still be treated as homepage so breadcrumbs stay omitted
  for (const path of ['/', '/2', '/2.html', '/en', '/en/2', '/en/2.html', '/ja/3']) {
    assert.equal(isHomePage(path), true, `expected isHomePage(${path}) to be true`)
  }
  assert.equal(isHomePage('/404'), false)
})

test('auto-noindexed built pages emit noindex, follow, keep og:locale/canonical, and omit hreflang and og:locale:alternate', async () => {
  for (const file of ['search.html', 'en/search.html', 'ja/search.html']) {
    const html = parse(await readFile(new URL(`../dist/${file}`, import.meta.url), 'utf8'))
    assert.equal(
      html.querySelector('head meta[name="robots"]')?.getAttribute('content'),
      'noindex, follow',
      `${file} must render noindex, follow`,
    )
    assert.equal(
      html.querySelectorAll('head link[rel="alternate"][hreflang]').length,
      0,
      `${file} must omit hreflang links when auto-noindexed`,
    )
    assert.equal(
      html.querySelectorAll('head meta[property="og:locale:alternate"]').length,
      0,
      `${file} must omit og:locale:alternate when auto-noindexed`,
    )
    assert.ok(
      html.querySelector('head meta[property="og:locale"]')?.getAttribute('content'),
      `${file} must keep og:locale`,
    )
    assert.ok(
      html.querySelector('head link[rel="canonical"]')?.getAttribute('href'),
      `${file} must keep self-referencing canonical`,
    )
  }

  const distDir = fileURLToPath(new URL('../dist', import.meta.url))
  const htmlFiles = await walkHtmlFiles(distDir)
  let checkedNoindexCount = 0

  for (const file of htmlFiles) {
    const html = parse(await readFile(file, 'utf8'))
    const robots = html.querySelector('head meta[name="robots"]')?.getAttribute('content') ?? ''
    if (!robots.includes('noindex')) {
      continue
    }

    checkedNoindexCount++
    assert.equal(
      html.querySelectorAll('head link[rel="alternate"][hreflang]').length,
      0,
      `${file} is noindex and must omit all hreflang links`,
    )
    assert.equal(
      html.querySelectorAll('head meta[property="og:locale:alternate"]').length,
      0,
      `${file} is noindex and must omit all og:locale:alternate tags`,
    )
    assert.ok(
      html.querySelector('head meta[property="og:locale"]')?.getAttribute('content'),
      `${file} must keep og:locale`,
    )
  }

  assert.ok(checkedNoindexCount >= 4, `expected at least 4 noindex pages in dist, found ${checkedNoindexCount}`)
})
