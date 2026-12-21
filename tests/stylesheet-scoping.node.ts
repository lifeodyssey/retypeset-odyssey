import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { parse } from 'node-html-parser'

const execFileAsync = promisify(execFile)
const REPO_ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)))

const FORBIDDEN_LAYOUT_PATTERNS = [
  '#twikoo',
  '#waline',
  'data-lqip',
  '--lqip:',
  'lite-youtube',
  '.search-modal',
  '.heti',
]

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

async function createConsumerFixture(root: string, configYaml?: string): Promise<void> {
  await mkdir(join(root, 'content/posts'), { recursive: true })
  await mkdir(join(root, 'content/notes'), { recursive: true })
  await mkdir(join(root, 'content/journals'), { recursive: true })
  await mkdir(join(root, 'content/about'), { recursive: true })
  await mkdir(join(root, 'src'), { recursive: true })
  await symlink(join(REPO_ROOT, 'public'), join(root, 'public'))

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

test('standalone production build excludes optional feature rules from Layout CSS and compiles all --at-apply directives', async () => {
  const astroDir = join(REPO_ROOT, 'dist/_astro')
  const layoutFiles = await findAssetFiles(astroDir, /^Layout\.[^/]+\.css$/)
  assert.ok(layoutFiles.length > 0, 'dist/_astro must contain Layout.*.css')

  for (const file of layoutFiles) {
    const css = await readFile(file, 'utf8')
    for (const forbidden of FORBIDDEN_LAYOUT_PATTERNS) {
      assert.equal(
        css.includes(forbidden),
        false,
        `${file} must not contain "${forbidden}"`,
      )
    }
  }

  const allCssFiles = await findAssetFiles(astroDir, /\.css$/)
  for (const file of allCssFiles) {
    const css = await readFile(file, 'utf8')
    assert.equal(
      css.includes('--at-apply'),
      false,
      `${file} must not contain uncompiled --at-apply directives`,
    )
  }

  const nonArticlePages = ['index.html', 'en.html', 'tags.html', 'timeline.html', 'search.html', '404.html']
  for (const rel of nonArticlePages) {
    const html = parse(await readFile(join(REPO_ROOT, 'dist', rel), 'utf8'))
    const hrefs = getStylesheetHrefs(html)
    assert.equal(hrefs.some(h => /markdown\.[^/]+\.css/.test(h)), false, `${rel} must omit markdown CSS`)
    assert.equal(hrefs.some(h => /extension\.[^/]+\.css/.test(h)), false, `${rel} must omit extension CSS`)
    assert.equal(hrefs.some(h => /comment\.[^/]+\.css/.test(h)), false, `${rel} must omit comment CSS`)
    assert.equal(hrefs.some(h => /search-modal\.[^/]+\.css/.test(h)), false, `${rel} must omit search-modal CSS`)
    assert.equal(hrefs.some(h => /lite-yt-embed\.[^/]+\.css/.test(h)), false, `${rel} must omit lite-yt-embed CSS`)
  }

  const aboutPages = ['about.html', 'en/about.html', 'ja/about.html']
  for (const rel of aboutPages) {
    const html = parse(await readFile(join(REPO_ROOT, 'dist', rel), 'utf8'))
    const hrefs = getStylesheetHrefs(html)
    assert.equal(hrefs.some(h => /markdown\.[^/]+\.css/.test(h)), true, `${rel} must include markdown CSS`)
    assert.equal(hrefs.some(h => /extension\.[^/]+\.css/.test(h)), true, `${rel} must include extension CSS`)
    assert.equal(hrefs.some(h => /comment\.[^/]+\.css/.test(h)), false, `${rel} must omit comment CSS`)
  }
})

test('consumer build scopes prose stylesheets to prose routes and keeps Layout CSS free of disabled feature selectors', async (t) => {
  const root = await mkdtemp(join(REPO_ROOT, '.tmp-stylesheet-scoping-'))
  t.after(() => rm(root, { recursive: true, force: true }))

  await createConsumerFixture(root)

  const astroBin = join(REPO_ROOT, 'node_modules/.bin/astro')
  await execFileAsync(astroBin, ['build'], { cwd: root })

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

  const nonArticlePages = ['en.html', 'en/tags.html', 'en/timeline.html']
  for (const rel of nonArticlePages) {
    const html = parse(await readFile(join(root, 'dist', rel), 'utf8'))
    const hrefs = getStylesheetHrefs(html)
    assert.equal(hrefs.some(h => /markdown\.[^/]+\.css/.test(h)), false, `${rel} must omit markdown CSS`)
    assert.equal(hrefs.some(h => /extension\.[^/]+\.css/.test(h)), false, `${rel} must omit extension CSS`)
    assert.equal(hrefs.some(h => /comment\.[^/]+\.css/.test(h)), false, `${rel} must omit comment CSS`)
    assert.equal(hrefs.some(h => /search-modal\.[^/]+\.css/.test(h)), false, `${rel} must omit search-modal CSS`)
    assert.equal(hrefs.some(h => /lite-yt-embed\.[^/]+\.css/.test(h)), false, `${rel} must omit lite-yt-embed CSS`)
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
    assert.equal(hrefs.some(h => /markdown\.[^/]+\.css/.test(h)), true, `${rel} must include markdown CSS`)
    assert.equal(hrefs.some(h => /extension\.[^/]+\.css/.test(h)), true, `${rel} must include extension CSS`)
    assert.equal(hrefs.some(h => /comment\.[^/]+\.css/.test(h)), false, `${rel} must omit comment CSS`)
    assert.equal(hrefs.some(h => /search-modal\.[^/]+\.css/.test(h)), false, `${rel} must omit search-modal CSS`)
    assert.equal(hrefs.some(h => /lite-yt-embed\.[^/]+\.css/.test(h)), false, `${rel} must omit lite-yt-embed CSS`)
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
})

test('consumer build with comments enabled loads compiled comment stylesheet only on post routes', async (t) => {
  const root = await mkdtemp(join(REPO_ROOT, '.tmp-stylesheet-comments-'))
  t.after(() => rm(root, { recursive: true, force: true }))

  await createConsumerFixture(
    root,
    `comment:\n  enabled: true\n  twikoo:\n    envId: https://example.com/twikoo\n`,
  )

  const astroBin = join(REPO_ROOT, 'node_modules/.bin/astro')
  await execFileAsync(astroBin, ['build'], { cwd: root })

  const postHtml = parse(await readFile(join(root, 'dist/en/posts/sample-post.html'), 'utf8'))
  const postHrefs = getStylesheetHrefs(postHtml)
  const commentHref = postHrefs.find(h => /comment\.[^/]+\.css/.test(h))
  assert.ok(commentHref, 'post page with comments enabled must include comment.*.css stylesheet link')

  const homeHtml = parse(await readFile(join(root, 'dist/en.html'), 'utf8'))
  const homeHrefs = getStylesheetHrefs(homeHtml)
  assert.equal(
    homeHrefs.some(h => /comment\.[^/]+\.css/.test(h)),
    false,
    'non-post page must still omit comment.*.css when comments are enabled',
  )

  const commentCss = await readFile(join(root, 'dist', commentHref.replace(/^\//, '')), 'utf8')
  assert.ok(commentCss.includes('#twikoo'), 'comment.*.css must contain compiled #twikoo rules')
  assert.equal(commentCss.includes('--at-apply'), false, 'comment.*.css must not contain raw --at-apply')
})
