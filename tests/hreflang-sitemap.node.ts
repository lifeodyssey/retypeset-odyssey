import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { parse } from 'node-html-parser'
import { toHreflang } from '../src/i18n/config.ts'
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
