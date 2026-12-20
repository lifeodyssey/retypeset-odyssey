import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import process from 'node:process'
import test from 'node:test'
import { parse } from 'node-html-parser'
import {
  ariaLabels,
  formatHeadingAnchorLabel,
  getAriaLabels,
  resolveVFileLocale,
} from '../src/i18n/aria.mjs'
import { langMap } from '../src/i18n/config'
import { getUI, ui } from '../src/i18n/ui'
import { rehypeCodeCopyButton } from '../src/plugins/rehype-code-copy-button.mjs'
import { rehypeHeadingAnchor } from '../src/plugins/rehype-heading-anchor.mjs'

const DIST_DIR = resolve(process.cwd(), 'dist')

test('ui.ts provides localized ARIA labels for zh, en, and ja with safe fallback to en', () => {
  const requiredKeys = Object.keys(ariaLabels.en) as Array<keyof typeof ariaLabels.en>

  for (const locale of ['zh', 'en', 'ja'] as const) {
    for (const key of requiredKeys) {
      assert.equal(ui[locale][key], ariaLabels[locale][key], `ui.${locale}.${key} should match ariaLabels.${locale}.${key}`)
      assert.ok(ui[locale][key].length > 0, `ui.${locale}.${key} should be non-empty`)
    }
  }

  // zh and ja labels must differ from English
  for (const key of requiredKeys) {
    assert.notEqual(ui.zh[key], ui.en[key], `ui.zh.${key} should be localized`)
    assert.notEqual(ui.ja[key], ui.en[key], `ui.ja.${key} should be localized`)
  }

  // Other locales defined in config.ts safely fall back to English ARIA labels
  for (const locale of Object.keys(langMap) as Array<keyof typeof langMap>) {
    if (locale === 'zh' || locale === 'ja' || locale === 'en') {
      continue
    }
    for (const key of requiredKeys) {
      assert.equal(ui[locale][key], ariaLabels.en[key], `ui.${locale}.${key} should fall back to en`)
    }
  }

  // Unknown locales fall back to en via getUI and getAriaLabels
  assert.equal(getUI('unknown-locale').ariaSiteChrome, ariaLabels.en.ariaSiteChrome)
  assert.equal(getAriaLabels('unknown-locale').ariaCopyCode, ariaLabels.en.ariaCopyCode)
  assert.equal(getAriaLabels('zh-CN').ariaCopyCode, ariaLabels.zh.ariaCopyCode)
  assert.equal(getAriaLabels('ja-JP').ariaCopyCode, ariaLabels.ja.ariaCopyCode)
})

test('resolveVFileLocale resolves frontmatter lang, filename suffix, and defaultLocale fallback', () => {
  assert.equal(
    resolveVFileLocale({ data: { astro: { frontmatter: { lang: 'ja' } } }, path: '/posts/foo.md' }, 'zh'),
    'ja',
  )
  assert.equal(
    resolveVFileLocale({ data: { astro: { frontmatter: { lang: '' } } }, path: '/posts/foo.en.md' }, 'zh'),
    'en',
  )
  assert.equal(
    resolveVFileLocale({ path: '/content/about/about-ja.md' }, 'zh'),
    'ja',
  )
  assert.equal(
    resolveVFileLocale({ path: '/content/posts/hello.md' }, 'zh'),
    'zh',
  )
  assert.equal(
    resolveVFileLocale({}, undefined),
    'en',
  )
})

test('rehypeCodeCopyButton emits localized aria-label from VFile metadata and defaultLocale fallback', () => {
  const makeCodeTree = () => ({
    type: 'root',
    children: [
      {
        type: 'element',
        tagName: 'pre',
        properties: {},
        children: [
          {
            type: 'element',
            tagName: 'code',
            properties: {},
            children: [{ type: 'text', value: 'const x = 1' }],
          },
        ],
      },
    ],
  })

  for (const [locale, expected] of [
    ['zh', ariaLabels.zh.ariaCopyCode],
    ['en', ariaLabels.en.ariaCopyCode],
    ['ja', ariaLabels.ja.ariaCopyCode],
  ] as const) {
    const tree = makeCodeTree()
    const transform = rehypeCodeCopyButton({ defaultLocale: 'zh' })
    transform(tree, { data: { astro: { frontmatter: { lang: locale } } } })
    const wrapper = tree.children[0] as any
    assert.equal(wrapper.tagName, 'div')
    assert.equal(wrapper.children[0].properties['aria-label'], expected)
  }

  // Fallback to defaultLocale when VFile has no locale metadata
  const fallbackTree = makeCodeTree()
  rehypeCodeCopyButton({ defaultLocale: 'zh' })(fallbackTree, {})
  assert.equal((fallbackTree.children[0] as any).children[0].properties['aria-label'], ariaLabels.zh.ariaCopyCode)
})

test('rehypeHeadingAnchor emits localized ariaLabel from VFile metadata and defaultLocale fallback', () => {
  const makeHeadingTree = (text: string) => ({
    type: 'root',
    children: [
      {
        type: 'element',
        tagName: 'h2',
        properties: { id: 'section-1' },
        children: [{ type: 'text', value: text }],
      },
    ],
  })

  for (const [locale, heading] of [
    ['zh', '简介'],
    ['en', 'Introduction'],
    ['ja', 'はじめに'],
  ] as const) {
    const tree = makeHeadingTree(heading)
    const transform = rehypeHeadingAnchor({ defaultLocale: 'zh' })
    transform(tree, { data: { astro: { frontmatter: { lang: locale } } } })
    const anchor = (tree.children[0] as any).children[1]
    assert.equal(anchor.properties.ariaLabel, formatHeadingAnchorLabel(locale, heading))
  }

  // Fallback to defaultLocale when VFile has no locale metadata
  const fallbackTree = makeHeadingTree('概述')
  rehypeHeadingAnchor({ defaultLocale: 'zh' })(fallbackTree, {})
  assert.equal(
    (fallbackTree.children[0] as any).children[1].properties.ariaLabel,
    formatHeadingAnchorLabel('zh', '概述'),
  )
})

test('built static HTML outputs localized aria-label attributes for zh, en, and ja routes', () => {
  const routes = [
    { lang: 'zh', home: 'index.html', timeline: 'timeline.html' },
    { lang: 'en', home: 'en.html', timeline: 'en/timeline.html' },
    { lang: 'ja', home: 'ja.html', timeline: 'ja/timeline.html' },
  ] as const

  for (const { lang, home, timeline } of routes) {
    const expected = ui[lang]
    const homeDoc = parse(readFileSync(resolve(DIST_DIR, home), 'utf-8'))

    assert.equal(homeDoc.querySelector('body > div > nav')?.getAttribute('aria-label'), expected.ariaSiteNavigation)
    assert.equal(homeDoc.querySelector('#search-button')?.getAttribute('aria-label'), expected.search)
    assert.equal(homeDoc.querySelector('#language-switcher')?.getAttribute('aria-label'), expected.ariaSwitchLanguage)
    assert.equal(homeDoc.querySelector('#theme-toggle-button')?.getAttribute('aria-label'), expected.ariaToggleTheme)
    assert.equal(homeDoc.querySelector('#search-modal')?.getAttribute('aria-label'), expected.search)
    assert.equal(homeDoc.querySelector('#close-search-modal')?.getAttribute('aria-label'), expected.ariaClose)
    assert.equal(homeDoc.querySelector('#image-zoom-dialog')?.getAttribute('aria-label'), expected.ariaImageViewer)
    assert.equal(homeDoc.querySelector('#image-zoom-dialog')?.getAttribute('data-viewer-label'), expected.ariaImageViewer)
    assert.equal(homeDoc.querySelector('#image-zoom-dialog .zoom-close')?.getAttribute('aria-label'), expected.ariaClose)
    assert.equal(homeDoc.querySelector('.skip-link')?.text.trim(), expected.ariaSkipToContent)

    const timelineDoc = parse(readFileSync(resolve(DIST_DIR, timeline), 'utf-8'))
    assert.equal(
      timelineDoc.querySelector('main aside nav')?.getAttribute('aria-label'),
      expected.ariaYearNavigation,
    )
  }
})
