import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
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

test('pagination visible labels satisfy WCAG 2.2 SC 2.5.3 Label in Name for every locale', () => {
  assert.equal(ui.en.previousPage, 'Previous')
  assert.equal(ui.en.nextPage, 'Next')
  assert.equal(ui.zh.previousPage, '上一页')
  assert.equal(ui.zh.nextPage, '下一页')
  assert.equal(ui.ja.previousPage, '前のページ')
  assert.equal(ui.ja.nextPage, '次のページ')

  for (const locale of Object.keys(langMap) as Array<keyof typeof langMap>) {
    const translation = ui[locale]
    const prevVisible = translation.previousPage ?? translation.ariaPreviousPage
    const nextVisible = translation.nextPage ?? translation.ariaNextPage

    assert.ok(prevVisible.length > 0, `ui.${locale} previous page visible label should be non-empty`)
    assert.ok(nextVisible.length > 0, `ui.${locale} next page visible label should be non-empty`)
    assert.ok(
      translation.ariaPreviousPage.toLowerCase().includes(prevVisible.toLowerCase()),
      `ui.${locale}.ariaPreviousPage ("${translation.ariaPreviousPage}") must contain visible label ("${prevVisible}")`,
    )
    assert.ok(
      translation.ariaNextPage.toLowerCase().includes(nextVisible.toLowerCase()),
      `ui.${locale}.ariaNextPage ("${translation.ariaNextPage}") must contain visible label ("${nextVisible}")`,
    )

    if (locale !== 'en' && locale !== 'zh' && locale !== 'ja') {
      assert.equal(translation.previousPage, undefined, `ui.${locale} should fall back to ariaPreviousPage`)
      assert.equal(translation.nextPage, undefined, `ui.${locale} should fall back to ariaNextPage`)
      assert.equal(prevVisible, ariaLabels.en.ariaPreviousPage)
      assert.equal(nextVisible, ariaLabels.en.ariaNextPage)
    }
  }

  const paginationSource = readFileSync(resolve(process.cwd(), 'src/components/Pagination.astro'), 'utf-8')
  assert.doesNotMatch(paginationSource, /<span class="pagination-text">Prev<\/span>/)
  assert.doesNotMatch(paginationSource, /<span class="pagination-text">Next<\/span>/)
  assert.match(paginationSource, /currentUI\.previousPage \?\? currentUI\.ariaPreviousPage/)
  assert.match(paginationSource, /currentUI\.nextPage \?\? currentUI\.ariaNextPage/)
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

    const expectedPrevVisible = expected.previousPage ?? expected.ariaPreviousPage
    const expectedNextVisible = expected.nextPage ?? expected.ariaNextPage
    const page2 = lang === 'zh' ? '2.html' : `${lang}/2.html`
    const paginatedFiles = [home, ...(existsSync(resolve(DIST_DIR, page2)) ? [page2] : [])]

    for (const file of paginatedFiles) {
      const doc = parse(readFileSync(resolve(DIST_DIR, file), 'utf-8'))
      const paginationNav = doc.querySelector('nav.pagination')
      if (!paginationNav) {
        continue
      }

      assert.equal(
        paginationNav.getAttribute('aria-label'),
        expected.ariaPagination,
        `${file} pagination nav should have localized aria-label`,
      )

      const buttons = paginationNav.querySelectorAll('.pagination-btn')
      assert.equal(buttons.length, 2, `${file} pagination should render previous and next controls`)

      const [prevControl, nextControl] = buttons
      const prevAriaLabel = prevControl.getAttribute('aria-label') ?? ''
      const nextAriaLabel = nextControl.getAttribute('aria-label') ?? ''
      const prevText = prevControl.querySelector('.pagination-text')?.text.trim() ?? ''
      const nextText = nextControl.querySelector('.pagination-text')?.text.trim() ?? ''

      assert.equal(prevAriaLabel, expected.ariaPreviousPage, `${file} prev control aria-label`)
      assert.equal(prevText, expectedPrevVisible, `${file} prev control visible text`)
      assert.ok(
        prevAriaLabel.toLowerCase().includes(prevText.toLowerCase()),
        `${file} prev control aria-label ("${prevAriaLabel}") must include visible text ("${prevText}")`,
      )

      assert.equal(nextAriaLabel, expected.ariaNextPage, `${file} next control aria-label`)
      assert.equal(nextText, expectedNextVisible, `${file} next control visible text`)
      assert.ok(
        nextAriaLabel.toLowerCase().includes(nextText.toLowerCase()),
        `${file} next control aria-label ("${nextAriaLabel}") must include visible text ("${nextText}")`,
      )
    }
  }
})
