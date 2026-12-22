import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import { execFile } from 'node:child_process'
import { cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { parse } from 'node-html-parser'

const execFileAsync = promisify(execFile)
const REPO_ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)))
const ASTRO_BIN = join(REPO_ROOT, 'node_modules/.bin/astro')
const TSX_BIN = join(REPO_ROOT, 'node_modules/.bin/tsx')
const LQIP_SAMPLE_IMAGE = join(REPO_ROOT, 'assets/images/v1/retypeset-en-desktop.webp')

const FORBIDDEN_LAYOUT_PATTERNS = [
  '#twikoo',
  '#waline',
  'data-lqip',
  '--lqip',
  'lite-youtube',
  '.search-modal',
  '.heti',
  '.admonition-note',
  '.gc-container',
]

const OPTIONAL_STYLESHEET_PATTERNS = {
  markdown: /markdown\.[^/]+\.css/,
  extension: /extension\.[^/]+\.css/,
  lqip: /lqip\.[^/]+\.css/,
  comment: /comment-(?:twikoo|waline)\.[^/]+\.css/,
  searchModal: /search-modal\.[^/]+\.css/,
  liteYoutube: /lite-yt-embed\.[^/]+\.css/,
} as const

async function findAssetFiles(astroDir: string, pattern: RegExp): Promise<string[]> {
  const entries = await readdir(astroDir)
  return entries.filter(name => pattern.test(name)).map(name => join(astroDir, name))
}

function getStylesheetHrefs(html: ReturnType<typeof parse>): string[] {
  return html
    .querySelectorAll('link[rel="stylesheet"]')
    .map(link => link.getAttribute('href') ?? '')
    .filter(Boolean)
}

function hasHrefFor(hrefs: string[], pattern: RegExp): boolean {
  return hrefs.some(href => pattern.test(href))
}

async function readLoadedCss(
  doc: ReturnType<typeof parse>,
  distDir: string,
): Promise<{ hrefs: string[], css: string }> {
  const hrefs = getStylesheetHrefs(doc)
  const chunks: string[] = []
  for (const href of hrefs) {
    const filePath = join(distDir, href.replace(/^\/+/, ''))
    try {
      chunks.push(await readFile(filePath, 'utf8'))
    }
    catch {
      // External or pagefind stylesheet not under dist/_astro; ignore.
    }
  }
  for (const style of doc.querySelectorAll('head style')) {
    chunks.push(style.textContent)
  }
  return { hrefs, css: chunks.join('\n') }
}

async function createConsumerFixture(root: string, configYaml?: string): Promise<void> {
  await mkdir(join(root, 'content/posts'), { recursive: true })
  await mkdir(join(root, 'content/notes'), { recursive: true })
  await mkdir(join(root, 'content/journals'), { recursive: true })
  await mkdir(join(root, 'content/about'), { recursive: true })
  await mkdir(join(root, 'public/_astro'), { recursive: true })
  await mkdir(join(root, 'src'), { recursive: true })
  await cp(LQIP_SAMPLE_IMAGE, join(root, 'public/_astro/lqip-sample.webp'))

  await writeFile(
    join(root, 'package.json'),
    JSON.stringify({ name: 'stylesheet-scoping-fixture', type: 'module', private: true }),
  )

  await writeFile(
    join(root, 'astro.config.mjs'),
    `import { defineConfig } from 'astro/config'\nimport retypeset from '../integration.ts'\nexport default defineConfig({ integrations: [retypeset()] })\n`,
  )

  await writeFile(
    join(root, 'src/content.config.ts'),
    `export { collections } from '../../src/content.config.ts'\n`,
  )

  if (configYaml) {
    await writeFile(join(root, 'retypeset.config.yaml'), configYaml)
  }

  await writeFile(
    join(root, 'content/posts/sample-post.md'),
    `---
title: Sample Post
published: 2026-01-01
lang: en
tags:
  - Test
---

Hello world from a sample post.

<img src="/_astro/lqip-sample.webp" alt="Sample image">
`,
  )

  await writeFile(
    join(root, 'content/notes/sample-note.md'),
    `---
title: Sample Note
published: 2026-01-02
lang: en
---
Hello world from a sample note.
`,
  )

  await writeFile(
    join(root, 'content/journals/sample-journal.md'),
    `---
title: Sample Journal
published: 2026-01-03
lang: en
---
Hello world from a sample journal.
`,
  )

  await writeFile(
    join(root, 'content/about/about-en.md'),
    `---
title: About
lang: en
---
About page prose content.
`,
  )
}

async function buildConsumerFixture(root: string): Promise<void> {
  await execFileAsync(ASTRO_BIN, ['build'], { cwd: root })
}

test('standalone production build excludes optional feature rules from Layout CSS and compiles --at-apply directives', async () => {
  const astroDir = join(REPO_ROOT, 'dist/_astro')
  const layoutFiles = await findAssetFiles(astroDir, /^Layout\.[^/]+\.css$/)
  assert.ok(layoutFiles.length > 0, 'dist/_astro must contain Layout.*.css')

  for (const file of layoutFiles) {
    const css = await readFile(file, 'utf8')
    for (const forbidden of FORBIDDEN_LAYOUT_PATTERNS) {
      assert.equal(css.includes(forbidden), false, `${file} must not contain "${forbidden}"`)
    }
  }

  for (const [kind, pattern] of [
    ['markdown', /^markdown\.[^/]+\.css$/],
    ['extension', /^extension\.[^/]+\.css$/],
    ['lqip', /^lqip\.[^/]+\.css$/],
    ['search-modal', /^search-modal\.[^/]+\.css$/],
  ] as const) {
    const files = await findAssetFiles(astroDir, pattern)
    assert.ok(files.length > 0, `dist/_astro must emit standalone ${kind} CSS`)
  }

  const allCssFiles = await findAssetFiles(astroDir, /\.css$/)
  for (const file of allCssFiles) {
    const css = await readFile(file, 'utf8')
    assert.equal(css.includes('--at-apply'), false, `${file} must not contain uncompiled --at-apply directives`)
  }

  const nonArticlePages = [
    'index.html',
    'en.html',
    'ja.html',
    'tags.html',
    'en/tags.html',
    'timeline.html',
    'en/timeline.html',
    'search.html',
    'en/search.html',
    '404.html',
  ]
  for (const rel of nonArticlePages) {
    const html = parse(await readFile(join(REPO_ROOT, 'dist', rel), 'utf8'))
    const hrefs = getStylesheetHrefs(html)
    assert.equal(hasHrefFor(hrefs, OPTIONAL_STYLESHEET_PATTERNS.markdown), false, `${rel} must omit markdown CSS`)
    assert.equal(hasHrefFor(hrefs, OPTIONAL_STYLESHEET_PATTERNS.extension), false, `${rel} must omit extension CSS`)
    assert.equal(hasHrefFor(hrefs, OPTIONAL_STYLESHEET_PATTERNS.lqip), false, `${rel} must omit lqip CSS`)
    assert.equal(hasHrefFor(hrefs, OPTIONAL_STYLESHEET_PATTERNS.comment), false, `${rel} must omit comment CSS`)
    assert.equal(hasHrefFor(hrefs, OPTIONAL_STYLESHEET_PATTERNS.searchModal), false, `${rel} must omit search-modal CSS`)
    assert.equal(hasHrefFor(hrefs, OPTIONAL_STYLESHEET_PATTERNS.liteYoutube), false, `${rel} must omit lite-yt-embed CSS`)
  }

  const aboutPages = ['about.html', 'en/about.html', 'ja/about.html']
  for (const rel of aboutPages) {
    const html = parse(await readFile(join(REPO_ROOT, 'dist', rel), 'utf8'))
    const hrefs = getStylesheetHrefs(html)
    assert.equal(hasHrefFor(hrefs, OPTIONAL_STYLESHEET_PATTERNS.markdown), true, `${rel} must include markdown CSS`)
    assert.equal(hasHrefFor(hrefs, OPTIONAL_STYLESHEET_PATTERNS.extension), true, `${rel} must include extension CSS`)
    assert.equal(hasHrefFor(hrefs, OPTIONAL_STYLESHEET_PATTERNS.lqip), true, `${rel} must include lqip CSS`)
    assert.equal(hasHrefFor(hrefs, OPTIONAL_STYLESHEET_PATTERNS.comment), false, `${rel} must omit comment CSS`)
  }
})

test('consumer build scopes prose stylesheets, preserves LQIP CSS after apply-lqip, and omits optional assets elsewhere', async (t) => {
  const root = await mkdtemp(join(REPO_ROOT, '.tmp-stylesheet-scoping-'))
  t.after(() => rm(root, { recursive: true, force: true }))

  await createConsumerFixture(root)
  await buildConsumerFixture(root)

  const astroDir = join(root, 'dist/_astro')
  const layoutFiles = await findAssetFiles(astroDir, /^Layout\.[^/]+\.css$/)
  assert.ok(layoutFiles.length > 0, 'consumer dist/_astro must contain Layout.*.css')

  for (const file of layoutFiles) {
    const css = await readFile(file, 'utf8')
    assert.ok(
      Buffer.byteLength(css, 'utf8') < 50_000,
      `consumer Layout CSS should stay compact (< 50 KiB), got ${Buffer.byteLength(css, 'utf8')} bytes`,
    )
    for (const forbidden of FORBIDDEN_LAYOUT_PATTERNS) {
      assert.equal(css.includes(forbidden), false, `${file} must not contain "${forbidden}"`)
    }
  }

  const nonArticlePages = ['en.html', 'en/tags.html', 'en/timeline.html', 'en/search.html']
  for (const rel of nonArticlePages) {
    const html = parse(await readFile(join(root, 'dist', rel), 'utf8'))
    const hrefs = getStylesheetHrefs(html)
    assert.equal(hasHrefFor(hrefs, OPTIONAL_STYLESHEET_PATTERNS.markdown), false, `${rel} must omit markdown CSS`)
    assert.equal(hasHrefFor(hrefs, OPTIONAL_STYLESHEET_PATTERNS.extension), false, `${rel} must omit extension CSS`)
    assert.equal(hasHrefFor(hrefs, OPTIONAL_STYLESHEET_PATTERNS.lqip), false, `${rel} must omit lqip CSS`)
    assert.equal(hasHrefFor(hrefs, OPTIONAL_STYLESHEET_PATTERNS.comment), false, `${rel} must omit comment CSS`)
    assert.equal(hasHrefFor(hrefs, OPTIONAL_STYLESHEET_PATTERNS.searchModal), false, `${rel} must omit search-modal CSS`)
    assert.equal(hasHrefFor(hrefs, OPTIONAL_STYLESHEET_PATTERNS.liteYoutube), false, `${rel} must omit lite-yt-embed CSS`)
  }

  const prosePages = [
    'en/posts/sample-post.html',
    'en/notes/sample-note.html',
    'en/journals/sample-journal.html',
    'en/about.html',
  ]
  for (const rel of prosePages) {
    const html = parse(await readFile(join(root, 'dist', rel), 'utf8'))
    const hrefs = getStylesheetHrefs(html)
    assert.equal(hasHrefFor(hrefs, OPTIONAL_STYLESHEET_PATTERNS.markdown), true, `${rel} must include markdown CSS`)
    assert.equal(hasHrefFor(hrefs, OPTIONAL_STYLESHEET_PATTERNS.extension), true, `${rel} must include extension CSS`)
    assert.equal(hasHrefFor(hrefs, OPTIONAL_STYLESHEET_PATTERNS.lqip), true, `${rel} must include lqip CSS`)
    assert.equal(hasHrefFor(hrefs, OPTIONAL_STYLESHEET_PATTERNS.comment), false, `${rel} must omit comment CSS`)
    assert.equal(hasHrefFor(hrefs, OPTIONAL_STYLESHEET_PATTERNS.searchModal), false, `${rel} must omit search-modal CSS`)
    assert.equal(hasHrefFor(hrefs, OPTIONAL_STYLESHEET_PATTERNS.liteYoutube), false, `${rel} must omit lite-yt-embed CSS`)
  }

  const markdownFiles = await findAssetFiles(astroDir, /^markdown\.[^/]+\.css$/)
  assert.ok(markdownFiles.length > 0, 'consumer dist/_astro must emit markdown.*.css')
  const markdownCss = await readFile(markdownFiles[0], 'utf8')
  assert.ok(markdownCss.includes('.heti'), 'markdown.*.css must contain compiled .heti rules')
  assert.equal(markdownCss.includes('--at-apply'), false, 'markdown.*.css must not contain raw --at-apply')

  const extensionFiles = await findAssetFiles(astroDir, /^extension\.[^/]+\.css$/)
  assert.ok(extensionFiles.length > 0, 'consumer dist/_astro must emit extension.*.css')
  const extensionCss = await readFile(extensionFiles[0], 'utf8')
  assert.ok(extensionCss.includes('.admonition-note'), 'extension.*.css must contain compiled admonition rules')
  assert.equal(extensionCss.includes('lite-youtube'), false, 'extension.*.css must not contain lite-youtube rules')
  assert.equal(extensionCss.includes('--at-apply'), false, 'extension.*.css must not contain raw --at-apply')

  // Regression: `pnpm apply-lqip` injects inline `--lqip` values after the Astro
  // build, so every built HTML file that receives one must still load LQIP CSS.
  await execFileAsync(TSX_BIN, [join(REPO_ROOT, 'scripts/apply-lqip.ts')], { cwd: root })

  const postHtml = parse(await readFile(join(root, 'dist/en/posts/sample-post.html'), 'utf8'))
  const lqipImage = postHtml.querySelector('img[src="/_astro/lqip-sample.webp"]')
  assert.ok(lqipImage, 'fixture post must render the sample image')
  assert.match(
    lqipImage.getAttribute('style') ?? '',
    /--lqip:#[0-9a-f]+/i,
    'apply-lqip must inject --lqip into built post HTML',
  )

  const distFiles = await discoverHtmlFiles(join(root, 'dist'))
  const lqipHtmlFiles: string[] = []
  for (const file of distFiles) {
    const raw = await readFile(file, 'utf8')
    if (!raw.includes('--lqip') && !raw.includes('data-lqip')) {
      continue
    }
    lqipHtmlFiles.push(file)
    const html = parse(raw)
    const hrefs = getStylesheetHrefs(html)
    const lqipHref = hrefs.find(href => OPTIONAL_STYLESHEET_PATTERNS.lqip.test(href))
    assert.ok(lqipHref, `${file} contains --lqip/data-lqip but does not load LQIP CSS`)
    const lqipCss = await readFile(join(root, 'dist', lqipHref.replace(/^\/+/, '')), 'utf8')
    assert.ok(lqipCss.includes('--lqip'), `${lqipHref} must contain compiled --lqip rules`)
    assert.ok(lqipCss.includes('[data-lqip]'), `${lqipHref} must contain compiled [data-lqip] rules`)
  }
  assert.ok(lqipHtmlFiles.length > 0, 'fixture build after apply-lqip must contain HTML with --lqip')
})

test('consumer build with Twikoo comments emits compiled comment CSS in <head> only on post routes', async (t) => {
  const root = await mkdtemp(join(REPO_ROOT, '.tmp-stylesheet-comments-'))
  t.after(() => rm(root, { recursive: true, force: true }))

  await createConsumerFixture(
    root,
    `comment:\n  enabled: true\n  giscus:\n    repo: ""\n  twikoo:\n    envId: https://example.com/twikoo\n  waline:\n    serverURL: ""\n`,
  )
  await buildConsumerFixture(root)

  const distDir = join(root, 'dist')
  const postRaw = await readFile(join(distDir, 'en/posts/sample-post.html'), 'utf8')
  const postHtml = parse(postRaw)
  const postCss = await readLoadedCss(postHtml, distDir)
  assert.ok(postCss.css.includes('#twikoo'), 'post page must load Twikoo comment CSS rules')
  assert.equal(postCss.css.includes('#waline'), false, 'Twikoo-only post page must not load Waline comment CSS rules')
  assert.equal(postCss.css.includes('--at-apply'), false, 'loaded comment CSS must be compiled')

  const headCommentHref = await findHeadStylesheetContaining(postHtml, distDir, '#twikoo')
  const inlineHeadStyle = postHtml
    .querySelectorAll('head style')
    .some(style => style.textContent.includes('#twikoo'))
  assert.ok(
    headCommentHref || inlineHeadStyle,
    'Twikoo comment CSS must be emitted in <head> (linked or inlined), not inside <body>',
  )
  if (headCommentHref) {
    const bodyLinks = postHtml
      .querySelectorAll('body link[rel="stylesheet"]')
      .map(link => link.getAttribute('href') ?? '')
    assert.equal(bodyLinks.includes(headCommentHref), false, 'comment stylesheet must not be linked inside <body>')
  }

  const homeHtml = parse(await readFile(join(distDir, 'en.html'), 'utf8'))
  const homeCss = await readLoadedCss(homeHtml, distDir)
  assert.equal(homeCss.css.includes('#twikoo'), false, 'home page must not load Twikoo comment CSS rules')
  assert.equal(homeCss.css.includes('#waline'), false, 'home page must not load Waline comment CSS rules')
  assert.equal(
    homeHtml.querySelectorAll('link[rel="stylesheet"]').length,
    homeHtml.querySelectorAll('head link[rel="stylesheet"]').length,
    'non-article pages must not link stylesheets inside <body>',
  )
})

async function findHeadStylesheetContaining(
  doc: ReturnType<typeof parse>,
  distDir: string,
  needle: string,
): Promise<string | undefined> {
  for (const link of doc.querySelectorAll('head link[rel="stylesheet"]')) {
    const href = link.getAttribute('href') ?? ''
    if (!href) {
      continue
    }
    try {
      const css = await readFile(join(distDir, href.replace(/^\/+/, '')), 'utf8')
      if (css.includes(needle)) {
        return href
      }
    }
    catch {
      // External or missing stylesheet; ignore.
    }
  }
  return undefined
}

async function discoverHtmlFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true })
  const files: string[] = []
  for (const entry of entries) {
    const fullPath = join(dir, entry.name)
    if (entry.isDirectory()) {
      if (['_astro', 'pagefind', '~partytown'].includes(entry.name)) {
        continue
      }
      files.push(...await discoverHtmlFiles(fullPath))
    }
    else if (entry.name.endsWith('.html')) {
      files.push(fullPath)
    }
  }
  return files
}
